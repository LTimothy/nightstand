"""Opt-in: sleep analysis and calibration read a recorded night the same from RAW and from sensor summaries.

NIGHTSTAND_PARITY_RAW is a folder of RAW files, with left_cap_baseline.json and right_cap_baseline.json
when capacitance presence should run. NIGHTSTAND_PARITY_WINDOW is START/END in UTC ISO 8601.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
BIOMETRICS = os.path.join(HERE, '..')
sys.path.insert(0, BIOMETRICS)
sys.path.insert(0, os.path.join(BIOMETRICS, 'sleep_detection'))
sys.path.insert(0, HERE)
import migrated_db  # noqa: F401,E402  (quiet loggers)

import pandas as pd  # noqa: E402

import calibration  # noqa: E402
import load_raw_files  # noqa: E402
import sensor_summary  # noqa: E402
import sleep_detector  # noqa: E402
from cap_data import cap_frame  # noqa: E402
from insufficient_data import InsufficientDataError  # noqa: E402
from piezo_data import piezo_seconds  # noqa: E402
from sensor_summary import SLOT_SECONDS, load_slot, load_window, rebuild, slot_of, slot_path  # noqa: E402

RAW = os.environ.get('NIGHTSTAND_PARITY_RAW')
WINDOW = os.environ.get('NIGHTSTAND_PARITY_WINDOW')
SIDES = ('left', 'right')
SOURCES = ('raw', 'summaries')
TYPES = ['capSense', 'piezo-dual']


def window():
    def utc(text):
        moment = datetime.fromisoformat(text.strip().replace('Z', '+00:00'))
        return moment.replace(tzinfo=timezone.utc) if moment.tzinfo is None else moment.astimezone(timezone.utc)
    start, end = WINDOW.split('/')
    return utc(start), utc(end)


def recorded_baseline(side):
    path = os.path.join(RAW, f'{side}_cap_baseline.json')
    if not os.path.exists(path):
        return None
    with open(path) as handle:
        return json.load(handle)


def no_fallback(run, source, log=None):
    # A summaries read that came up short must fail the comparison, not quietly retry from RAW.
    return run(source), source


def detect(side, source, summ, empty):
    """(sleep records, movement rows) for the window, as the analyzer reads them."""
    start, end = window()
    with mock.patch.object(load_raw_files.logger, 'folder_path', empty), \
            mock.patch.object(sleep_detector, '_presence_v2_setup', return_value=(None, None)), \
            mock.patch.object(sleep_detector, 'load_baseline', return_value=recorded_baseline(side)), \
            mock.patch.object(calibration, 'provenance_matches', return_value=True), \
            mock.patch.object(sensor_summary, 'default_folder', return_value=summ):
        _, records, cap = sleep_detector.detect_sleep(side, start, end, RAW, source=source)
        return records, sleep_detector.detect_movement(side, cap)


def calibrate(side, source, summ, empty):
    """The baseline calibration saves, or None when it raises InsufficientDataError."""
    import calibrate_sensor_thresholds as cst
    _, end = window()
    saved = []
    with mock.patch.object(load_raw_files.logger, 'folder_path', empty), \
            mock.patch.object(cst, 'save_baseline', lambda side, baseline: saved.append(baseline)), \
            mock.patch.object(cst.calibration, 'record_run', lambda *a, **k: 1), \
            mock.patch.object(cst.calibration, 'save_profile', lambda *a, **k: None), \
            mock.patch.object(cst.calibration, 'occupied_seconds', lambda *a, **k: []), \
            mock.patch.object(cst, 'biometrics_v2_enabled', lambda: True), \
            mock.patch.object(cst.model, 'is_pod5', lambda: True), \
            mock.patch.object(sensor_summary, 'with_raw_fallback', no_fallback), \
            mock.patch.object(sensor_summary, 'default_folder', lambda: summ):
        try:
            cst.calibrate_sensor_thresholds(side, end - timedelta(hours=6), end, RAW, source=source)
        except InsufficientDataError:
            return None
    return saved[-1]


def rows_per_slot(frame, start, end):
    seconds = (frame.index - pd.Timestamp('1970-01-01')) // pd.Timedelta(seconds=1)
    seconds = seconds[(seconds >= start.timestamp()) & (seconds <= end.timestamp())]
    return pd.Series(seconds - seconds % SLOT_SECONDS).value_counts().sort_index().to_dict()


@unittest.skipUnless(RAW and WINDOW, 'set NIGHTSTAND_PARITY_RAW and NIGHTSTAND_PARITY_WINDOW to run')
class RecordedNightParityTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._tmp = tempfile.TemporaryDirectory()
        cls.empty = os.path.join(cls._tmp.name, 'empty')
        cls.summ = os.path.join(cls._tmp.name, 'summ')
        os.makedirs(cls.empty)
        start, end = window()
        with mock.patch.object(load_raw_files.logger, 'folder_path', cls.empty):
            rebuild(RAW, start, end, folder=cls.summ, now=end.timestamp() + 1800)
        # Two interior slots read from RAW, one in the calibration window, so both readers mix sources.
        cls.dropped = sorted({slot_of(start.timestamp() + (end - start).total_seconds() / 2),
                              slot_of((end - timedelta(hours=3)).timestamp())})
        cls.gappy = os.path.join(cls._tmp.name, 'gappy')
        shutil.copytree(cls.summ, cls.gappy)
        for slot in cls.dropped:
            os.remove(slot_path(cls.gappy, slot, 'heal'))
        cls.variants = {'all summaries': cls.summ, 'two slots from RAW': cls.gappy}

    @classmethod
    def tearDownClass(cls):
        cls._tmp.cleanup()

    def setUp(self):
        patcher = mock.patch.object(load_raw_files.logger, 'folder_path', self.empty)
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_window_was_summarized(self):
        self.assertEqual(len(self.dropped), 2)
        start, end = window()
        slots = range(slot_of(start.timestamp()), int(end.timestamp()), SLOT_SECONDS)
        missing = [slot for slot in slots if load_slot(self.summ, slot) is None]
        self.assertLess(len(missing), len(slots) / 2, f'slots without a summary: {missing}')
        for slot in self.dropped:
            self.assertIsNone(load_slot(self.gappy, slot))

    def test_rows_per_slot_match_raw(self):
        start, end = window()
        for side in SIDES:
            data = load_raw_files.load_raw_files(RAW, start, end, side, sensor_count=1, raw_data_types=TYPES)
            raw_piezo = rows_per_slot(piezo_seconds(data, side, with_p2p=True), start, end)
            raw_cap = rows_per_slot(cap_frame(data, side, with_no_reading=True), start, end)
            del data
            for name, summ in self.variants.items():
                with self.subTest(side=side, summaries=name):
                    piezo, cap, _ = load_window(RAW, start, end, side, folder=summ)
                    self.assertEqual(rows_per_slot(piezo, start, end), raw_piezo)
                    self.assertEqual(rows_per_slot(cap, start, end), raw_cap)
        for slot in self.dropped:
            self.assertGreater(raw_piezo.get(slot, 0), 0, f'dropped slot {slot} has no RAW rows')

    def test_sleep_and_movement_match_raw(self):
        for side in SIDES:
            raw_records, raw_movement = detect(side, 'raw', self.summ, self.empty)
            for name, summ in self.variants.items():
                with self.subTest(side=side, summaries=name):
                    records, movement = detect(side, 'summaries', summ, self.empty)
                    self.assertEqual(len(records), len(raw_records))
                    for ours, theirs in zip(records, raw_records):
                        for key in ('entered_bed_at', 'left_bed_at'):
                            self.assertLessEqual(abs((ours[key] - theirs[key]).total_seconds()), 60, key)
                    self.assertEqual([epoch for epoch, _ in movement], [epoch for epoch, _ in raw_movement])
                    np.testing.assert_allclose([value for _, value in raw_movement], [value for _, value in movement],
                                               rtol=1.2e-7 * 8, atol=1e-3)
            print(f'\n{side}: {len(raw_records)} sleep records, {len(raw_movement)} movement bins')

    def test_calibration_matches_raw(self):
        for side in SIDES:
            raw = calibrate(side, 'raw', self.summ, self.empty)
            for name, summ in self.variants.items():
                with self.subTest(side=side, summaries=name):
                    ours = calibrate(side, 'summaries', summ, self.empty)
                    self.assertEqual(ours is None, raw is None)
                    if raw is None:
                        continue
                    channels = [f'{side}_{channel}' for channel in ('out', 'cen', 'in')]
                    np.testing.assert_allclose([[ours[key]['mean'], ours[key]['std']] for key in channels],
                                               [[raw[key]['mean'], raw[key]['std']] for key in channels], rtol=1e-4)
            print(f'\n{side} calibration: {"insufficient data" if raw is None else "baseline saved"}')

    def test_peak_memory_per_source(self):
        # A fresh process per source, so one source's peak cannot hide the other's.
        for source in SOURCES:
            code = (f'import sys; sys.path.insert(0, {HERE!r}); import test_summary_parity_fixtures as t; '
                    f'[t.detect(side, {source!r}, {self.summ!r}, {self.empty!r}) for side in t.SIDES]; '
                    'from resource_usage import get_peak_rss_mb; print("peak", get_peak_rss_mb())')
            output = subprocess.run([sys.executable, '-c', code], capture_output=True, text=True, check=True).stdout
            peak = float(output.split('peak ')[-1])
            self.assertGreater(peak, 0)
            print(f'\npeak RSS, {source}: {peak} MB')


if __name__ == '__main__':
    unittest.main()
