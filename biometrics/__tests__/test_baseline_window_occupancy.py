"""The baseline window must be empty on BOTH sides, not just its own.

`identify_baseline_period` looked only at its own side's range and capacitive
stability. The run-time occupancy guard is whole-bed but asks about NOW, while
the window is chosen from the preceding six hours, so a side could learn its
"empty bed" floor from a stretch where the partner was in bed. That is not
hypothetical: one night's left-side window contained two of the right side's
vitals readings, and the left's measured tail rose 8x while its median held.

Run on the pod (venv has numpy/pandas; the local Mac python may lack them):
    python3 -m unittest __tests__.test_baseline_window_occupancy -v
"""
import unittest

import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

import logging
import get_logger as _gl

_gl._get_file_handler = lambda data_folder_path, name: logging.NullHandler()

from get_logger import get_logger, LOGGER_NAMES

for _name in LOGGER_NAMES:
    get_logger(_name)

import numpy as np
import pandas as pd

from piezo_data import identify_baseline_period


def _frame(minutes=30, start='2026-08-25 19:00:00'):
    """A calm frame where every window would otherwise qualify."""
    n = minutes * 60
    idx = pd.date_range(start, periods=n, freq='1s', name='ts')
    df = pd.DataFrame(index=idx)
    df['left1_range'] = 1_000.0
    for col in ('left_out', 'left_cen', 'left_in'):
        df[col] = 100.0
    return df


def _epoch(ts):
    return int(pd.Timestamp(ts).timestamp())


class TestWindowWithRepeatedTimestamps(unittest.TestCase):
    def test_two_rows_a_second_find_the_first_quiet_window(self):
        idx = pd.date_range('2026-08-25 19:00:00', periods=30 * 60, freq='1s').repeat(2).rename('ts')
        df = pd.DataFrame(index=idx)
        df['left1_range'] = 1_000.0
        df.iloc[:2 * 10 * 60, 0] = 50_000.0
        for col in ('left_out', 'left_cen', 'left_in'):
            df[col] = 100.0
        start, end = identify_baseline_period(df, 'left', empty_minutes=5)
        self.assertEqual((start, end), (pd.Timestamp('2026-08-25 19:10:00'), pd.Timestamp('2026-08-25 19:15:00')))


class TestWindowRejectsOccupiedStretches(unittest.TestCase):
    def test_without_the_guard_the_first_window_wins(self):
        # Baseline behaviour, so the tests below isolate the guard's effect.
        start, end = identify_baseline_period(_frame(), 'left', empty_minutes=5)
        self.assertEqual(start, pd.Timestamp('2026-08-25 19:00:00'))
        self.assertEqual(end, pd.Timestamp('2026-08-25 19:05:00'))

    def test_a_window_holding_the_partners_vitals_is_rejected(self):
        # The real case: someone on the other side during this side's window.
        occupied = [_epoch('2026-08-25 19:03:00')]
        start, _ = identify_baseline_period(
            _frame(), 'left', empty_minutes=5, occupied_lookup=lambda a, b: occupied,
        )
        self.assertIsNotNone(start, 'a later clean window exists and should be used')
        self.assertGreater(start, pd.Timestamp('2026-08-25 19:03:00'))

    def test_it_keeps_searching_and_finds_the_clean_window(self):
        # Occupied for the first 10 minutes, clean afterwards.
        occupied = [
            _epoch('2026-08-25 19:00:00') + s for s in range(0, 600, 30)
        ]
        start, end = identify_baseline_period(
            _frame(), 'left', empty_minutes=5, occupied_lookup=lambda a, b: occupied,
        )
        self.assertIsNotNone(start)
        self.assertGreaterEqual(start, pd.Timestamp('2026-08-25 19:09:30'))
        self.assertEqual((end - start), pd.Timedelta(minutes=5))

    def test_an_entirely_occupied_load_yields_no_window(self):
        # Skipping is the correct outcome. Calibrating against an occupied bed
        # is the failure this guard exists to prevent, so finding nothing must
        # not fall back to picking something.
        frame = _frame()
        # Every second, not a sample of them: windows at the tail of the load
        # extend past the last row, so a sparse list leaves a gap there.
        occupied = [_epoch(ts) for ts in frame.index]
        start, end = identify_baseline_period(
            frame, 'left', empty_minutes=5, occupied_lookup=lambda a, b: occupied,
        )
        self.assertIsNone(start)
        self.assertIsNone(end)

    def test_occupancy_outside_the_window_does_not_reject_it(self):
        # Only overlap matters. Rejecting on nearby-but-outside readings would
        # throw away usable windows on a night with any occupancy at all.
        occupied = [_epoch('2026-08-25 19:20:00')]
        start, _ = identify_baseline_period(
            _frame(), 'left', empty_minutes=5, occupied_lookup=lambda a, b: occupied,
        )
        self.assertEqual(start, pd.Timestamp('2026-08-25 19:00:00'))

    def test_an_empty_occupancy_list_behaves_like_no_guard(self):
        # A night with no vitals at all is the common case, not a special one.
        start, _ = identify_baseline_period(
            _frame(), 'left', empty_minutes=5, occupied_lookup=lambda a, b: [],
        )
        self.assertEqual(start, pd.Timestamp('2026-08-25 19:00:00'))

    def test_the_guard_survives_unsorted_input(self):
        # The lookup bisects, so an unsorted list would silently miss hits.
        occupied = [
            _epoch('2026-08-25 19:20:00'),
            _epoch('2026-08-25 19:02:00'),
            _epoch('2026-08-25 19:11:00'),
        ]
        start, _ = identify_baseline_period(
            _frame(), 'left', empty_minutes=5, occupied_lookup=lambda a, b: occupied,
        )
        self.assertIsNotNone(start)
        for bad in occupied:
            self.assertFalse(
                start <= pd.Timestamp(bad, unit='s') < start + pd.Timedelta(minutes=5),
                'chosen window still contains an occupied second',
            )


class TestTheLookupCoversTheWholeFrame(unittest.TestCase):
    """The frame is wider than the window that was requested.

    `load_raw_files` returns whole 15-minute RAW files, so a load asking for
    19:30 onward gets a frame beginning around 19:15, and the first candidates
    the search considers are in that margin. An occupancy range taken from the
    REQUEST instead of the FRAME leaves exactly those unchecked, which is how a
    window containing two vitals rows was accepted on a live pod. Passing a
    lookup rather than a list is what makes that mismatch impossible, so this
    pins the property rather than the implementation.
    """

    def test_the_lookup_is_asked_about_the_frames_own_span(self):
        frame = _frame()
        asked = []

        def lookup(start_ts, end_ts):
            asked.append((start_ts, end_ts))
            return []

        identify_baseline_period(frame, 'left', empty_minutes=5, occupied_lookup=lookup)

        self.assertEqual(len(asked), 1, 'the lookup should be called exactly once')
        start_ts, end_ts = asked[0]
        self.assertEqual(start_ts, int(frame.index[0].timestamp()))
        self.assertEqual(end_ts, int(frame.index[-1].timestamp()))

    def test_occupancy_before_the_requested_window_still_rejects(self):
        # The live failure, reduced: the contaminated candidate sits in the
        # frame's leading margin, which a request-derived range never covers.
        frame = _frame()
        first_second = _epoch(frame.index[0]) + 60
        start, _ = identify_baseline_period(
            frame, 'left', empty_minutes=5,
            occupied_lookup=lambda a, b: [first_second],
        )
        self.assertIsNotNone(start)
        self.assertGreater(start, pd.Timestamp(first_second, unit='s'))

    def test_no_lookup_means_no_call_and_no_guard(self):
        start, _ = identify_baseline_period(_frame(), 'left', empty_minutes=5)
        self.assertEqual(start, pd.Timestamp('2026-08-25 19:00:00'))

    def test_an_empty_frame_does_not_ask_the_lookup_about_nothing(self):
        # index[0] on an empty frame raises, and a calibration should not die
        # inside the occupancy guard.
        empty = _frame().iloc[0:0]
        called = []
        start, end = identify_baseline_period(
            empty, 'left', empty_minutes=5,
            occupied_lookup=lambda a, b: called.append((a, b)) or [],
        )
        self.assertEqual(called, [])
        self.assertIsNone(start)
        self.assertIsNone(end)



class TestNoWindowIsShorterThanAsked(unittest.TestCase):
    def test_a_noisy_load_yields_no_window_rather_than_its_last_seconds(self):
        # A centred rolling range is NaN in the last seconds, and NaN passes any ceiling.
        df = _frame()
        df['left1_range'] = 15_000.0
        df.iloc[-4:, df.columns.get_loc('left1_range')] = np.nan
        self.assertEqual(identify_baseline_period(df, 'left', threshold_range=10_000, empty_minutes=5), (None, None))

    def test_a_window_ending_on_the_last_second_still_counts(self):
        df = _frame(minutes=5)
        start, end = identify_baseline_period(df, 'left', empty_minutes=5)
        self.assertEqual((start, end), (df.index[0], df.index[0] + pd.Timedelta(minutes=5)))


if __name__ == '__main__':
    unittest.main()
