"""A window read from sensor summaries matches the RAW loader's frames and presence feed."""
import os
import shutil
import sys
import tempfile
import unittest
from collections import Counter
from datetime import datetime, timezone
from unittest import mock

import cbor2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..'))
sys.path.insert(0, os.path.join(HERE, '..', 'sleep_detection'))
sys.path.insert(0, HERE)
import migrated_db  # noqa: F401,E402  (quiet loggers)

import pandas as pd  # noqa: E402

import calibration  # noqa: E402
import load_raw_files  # noqa: E402
import sensor_summary  # noqa: E402
import sleep_detector  # noqa: E402
from cap_data import load_cap_df  # noqa: E402
from insufficient_data import InsufficientDataError  # noqa: E402
from piezo_data import load_piezo_df, trim_piezo  # noqa: E402
from presence.cap import CapBaseline  # noqa: E402
from presence.replay import FrameCollector  # noqa: E402
from sensor_summary import load_window, rebuild, slot_path  # noqa: E402

START = 1_790_600_400
SECONDS = 7200
TYPES = ['capSense', 'piezo-dual']


def utc(epoch):
    return datetime.fromtimestamp(epoch, timezone.utc)


def night():
    rng = np.random.default_rng(7)
    for second in range(SECONDS):
        ts = START + second
        left_amp = 2_000_000 if 1800 <= second < 5400 else 20_000
        left = rng.integers(-left_amp, left_amp, 500).astype(np.int32)
        right = rng.integers(-20_000, 20_000, 500).astype(np.int32)
        if second == 100:
            left[17] = 2 ** 30
        yield {'type': 'piezo-dual', 'ts': ts, 'freq': 500, 'adc': 65, 'gain': 400,
               'left1': left.tobytes(), 'right1': right.tobytes()}
        rise = 15 if 1800 <= second < 5400 else 0
        for _ in range(2):
            # Whole numbers keep pair means exact in float32.
            left_values = [float(v) for v in rng.integers(100, 110, 6) + rise] + [1.0, 1.0]
            right_values = [float(v) for v in rng.integers(100, 110, 6)] + [1.0, 1.0]
            yield {'type': 'capSense2', 'ts': ts, 'left': {'values': left_values, 'status': 'good'},
                   'right': {'values': right_values, 'status': 'good'}}
        if second == 5:
            yield {'type': 'capSenseX', 'ts': ts}


def write_night(folder):
    handles = {}
    try:
        for seq, record in enumerate(night()):
            part = (record['ts'] - START) // 900
            if part not in handles:
                handles[part] = open(os.path.join(folder, f'{part:08d}.RAW'), 'wb')
            handles[part].write(cbor2.dumps({'seq': seq, 'data': cbor2.dumps(record)}))
    finally:
        for handle in handles.values():
            handle.close()


def collector():
    baseline = CapBaseline(mean=(10.0, 10.0, 10.0), noise=0.05)
    return FrameCollector({'left': baseline, 'right': baseline})


class SummaryWindowTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._tmp = tempfile.TemporaryDirectory()
        cls.raw = os.path.join(cls._tmp.name, 'raw')
        cls.summ = os.path.join(cls._tmp.name, 'summ')
        cls.empty = os.path.join(cls._tmp.name, 'empty')
        os.makedirs(cls.raw)
        os.makedirs(cls.empty)
        write_night(cls.raw)
        with mock.patch.object(load_raw_files.logger, 'folder_path', cls.empty):
            rebuild(cls.raw, utc(START), utc(START + SECONDS), folder=cls.summ, now=START + SECONDS + 1800)

    @classmethod
    def tearDownClass(cls):
        cls._tmp.cleanup()

    def setUp(self):
        patcher = mock.patch.object(load_raw_files.logger, 'folder_path', self.empty)
        patcher.start()
        self.addCleanup(patcher.stop)

    def assert_matches_raw(self, raw, summ):
        start, end = utc(START), utc(START + 6750)
        c1, c2, f1, f2 = collector(), collector(), Counter(), Counter()
        data = load_raw_files.load_raw_files(raw, start, end, 'left', sensor_count=1, raw_data_types=TYPES,
                                             presence_collector=c1, cap_formats=f1)
        p, cap, _ = load_window(raw, start, end, 'left', c2, f2, folder=summ)
        pd.testing.assert_frame_equal(trim_piezo(p, 'left'),
                                      load_piezo_df(data, 'left', with_p2p=True)[['left1_avg', 'left1_p2p']])
        pd.testing.assert_frame_equal(cap, load_cap_df(data, 'left', with_no_reading=True), check_dtype=False)
        self.assertEqual(f1, f2)
        self.assertEqual(list(c1.frames()), list(c2.frames()))
        self.assertEqual(c1.unknown_cap, c2.unknown_cap)
        self.assertEqual(c2.unknown_cap, Counter({'capSenseX': 1}))
        self.assertEqual(c1.piezo_layout, c2.piezo_layout)

    def test_frames_match_the_raw_loader(self):
        self.assert_matches_raw(self.raw, self.summ)

    def test_a_missing_slot_falls_back_to_raw_with_the_same_frames(self):
        with tempfile.TemporaryDirectory() as tmp:
            summ = os.path.join(tmp, 'summ')
            shutil.copytree(self.summ, summ)
            os.remove(slot_path(summ, START + 1800, 'heal'))
            self.assert_matches_raw(self.raw, summ)

    def detect_both(self, raw, summ):
        start, end = utc(START), utc(START + 6750)
        baseline = {f'left_{channel}': {'mean': 10.0, 'std': 1} for channel in ('out', 'cen', 'in')}
        results = []
        with mock.patch.object(sleep_detector, '_presence_v2_setup', return_value=(None, None)), \
                mock.patch.object(sleep_detector, 'load_baseline', return_value=baseline), \
                mock.patch.object(calibration, 'provenance_matches', return_value=True), \
                mock.patch.object(sensor_summary, 'default_folder', return_value=summ):
            for source in ('raw', 'summaries'):
                merged, records, cap = sleep_detector.detect_sleep('left', start, end, raw, source=source)
                results.append((merged, records, sleep_detector.detect_movement('left', cap)))
        return results

    def assert_same_night(self, raw, summ):
        # The fixture night is shorter than a sleep record's 3 hours, so occupancy carries the comparison.
        (raw_merged, raw_records, raw_movement), (summ_merged, summ_records, summ_movement) = self.detect_both(raw, summ)
        pd.testing.assert_frame_equal(summ_merged, raw_merged, check_dtype=False)
        self.assertTrue(raw_merged['final_left_occupied'].any())
        self.assertEqual(summ_records, raw_records)
        self.assertTrue(raw_movement)
        self.assertEqual(summ_movement, raw_movement)
        return raw_merged

    def test_detect_sleep_gives_the_same_night_from_either_source(self):
        self.assert_same_night(self.raw, self.summ)

    def test_a_stored_night_missing_a_heal_file_reads_that_slot_from_raw(self):
        with tempfile.TemporaryDirectory() as tmp:
            summ = os.path.join(tmp, 'summ')
            shutil.copytree(self.summ, summ)
            os.remove(slot_path(summ, START + 2700, 'heal'))
            self.assert_same_night(self.raw, summ)

    def test_a_stored_night_missing_a_slot_and_its_raw_matches_raw(self):
        with tempfile.TemporaryDirectory() as tmp:
            raw, summ = os.path.join(tmp, 'raw'), os.path.join(tmp, 'summ')
            shutil.copytree(self.raw, raw)
            shutil.copytree(self.summ, summ)
            os.remove(os.path.join(raw, '00000003.RAW'))
            os.remove(slot_path(summ, START + 2700, 'heal'))
            merged = self.assert_same_night(raw, summ)
            seconds = (merged.index - pd.Timestamp('1970-01-01')) // pd.Timedelta(seconds=1)
            self.assertFalse(((seconds >= START + 2700) & (seconds < START + 3600)).any())

    def test_a_thin_slot_without_raw_keeps_its_live_seconds(self):
        with tempfile.TemporaryDirectory() as tmp:
            raw, summ = os.path.join(tmp, 'raw'), os.path.join(tmp, 'summ')
            shutil.copytree(self.raw, raw)
            shutil.copytree(self.summ, summ)
            os.remove(os.path.join(raw, '00000003.RAW'))
            os.remove(slot_path(summ, START + 2700, 'heal'))
            writer = sensor_summary.SummaryWriter(summ, START, '1', rolling=False, clock=lambda: START + SECONDS)
            for record in night():
                if START + 2700 <= record['ts'] < START + 3500:
                    writer.add(record)
            writer.flush()
            piezo, cap, _ = load_window(raw, utc(START), utc(START + 6750), 'left', folder=summ)
            for frame in (piezo, cap):
                seconds = (frame.index - pd.Timestamp('1970-01-01')) // pd.Timedelta(seconds=1)
                self.assertEqual(len(set(seconds[(seconds >= START + 2700) & (seconds < START + 3600)])), 800)

    def test_presence_reads_the_same_capacitance_format_from_either_source(self):
        # Past the unknown capSenseX record at second 5, which turns capacitance presence off.
        start, end = utc(START + 900), utc(START + 6750)
        cap = {f'left_{channel}': {'mean': 105.0, 'std': 1} for channel in ('out', 'cen', 'in')}
        cap.update(delta_noise=0.05, provenance={'format': 'capSense2', 'normalizationVersion': 1})
        profiles = {side: {'cap': {key.replace('left', side) if key.startswith('left') else key: value
                                   for key, value in cap.items()},
                           'cap_occupied': None, 'piezo_floors': []} for side in ('left', 'right')}
        provenances = []
        real_provenance = calibration.cap_provenance

        def spy(*args):
            provenances.append(real_provenance(*args))
            return provenances[-1]

        with mock.patch.object(sleep_detector, 'biometrics_v2_enabled', return_value=True), \
                mock.patch.object(calibration, 'load_presence_profiles', return_value=profiles), \
                mock.patch.object(calibration, 'cap_provenance', side_effect=spy), \
                mock.patch.object(calibration, 'record_occupied_level'), \
                mock.patch.object(sleep_detector, 'load_baseline', return_value=cap), \
                mock.patch.object(sensor_summary, 'default_folder', return_value=self.summ):
            for source in ('raw', 'summaries'):
                sleep_detector.detect_sleep('left', start, end, self.raw, source=source)
        self.assertEqual([provenance['format'] for provenance in provenances], ['capSense2', 'capSense2'])

    def calibrate_both(self, summ, slots_read):
        import calibrate_sensor_thresholds as cst
        saved = {}
        for patch in (
                mock.patch.object(cst, 'save_baseline', lambda side, baseline: saved.setdefault(self.source, baseline)),
                mock.patch.object(cst.calibration, 'record_run', lambda *a, **k: 1),
                mock.patch.object(cst.calibration, 'save_profile', lambda *a, **k: None),
                mock.patch.object(cst.calibration, 'occupied_seconds', lambda *a, **k: []),
                mock.patch.object(cst, 'biometrics_v2_enabled', lambda: True),
                mock.patch.object(cst.model, 'is_pod5', lambda: True),
                mock.patch.object(sensor_summary, 'default_folder', lambda: summ)):
            patch.start()
            self.addCleanup(patch.stop)
        for self.source in ('raw', 'summaries'):
            with self.assertLogs(cst.logger, 'INFO') as logs, self.assertLogs(sensor_summary.logger, 'INFO') as reads:
                cst.calibrate_sensor_thresholds('left', utc(START), utc(START + 6750), self.raw, source=self.source)
        self.assertNotIn('Sensor summaries were not enough', ''.join(logs.output))
        self.assertIn(slots_read, ''.join(reads.output))
        raw, summ = saved['raw'], saved['summaries']
        for key in ('left_out', 'left_cen', 'left_in'):
            np.testing.assert_allclose([summ[key]['mean'], summ[key]['std']], [raw[key]['mean'], raw[key]['std']],
                                       rtol=1e-4)
        self.assertEqual(set(raw) - {'provenance'}, set(summ) - {'provenance'})

    def test_calibration_gives_the_same_baseline_from_either_source(self):
        self.calibrate_both(self.summ, 'Read 8 of 8 slots from sensor summaries and 0 from RAW')

    def test_calibration_reads_an_in_progress_newest_slot_from_raw(self):
        with tempfile.TemporaryDirectory() as tmp:
            summ = os.path.join(tmp, 'summ')
            shutil.copytree(self.summ, summ)
            os.remove(slot_path(summ, START + 6300, 'heal'))
            self.calibrate_both(summ, 'Read 7 of 8 slots from sensor summaries and 1 from RAW')

    def test_no_rows_raise_insufficient_data(self):
        with tempfile.TemporaryDirectory() as tmp:
            raw, summ = os.path.join(tmp, 'raw'), os.path.join(tmp, 'summ')
            os.makedirs(raw)
            os.makedirs(summ)
            p, _, _ = load_window(raw, utc(START), utc(START + 3600), 'left', folder=summ)
            with self.assertRaises(InsufficientDataError):
                trim_piezo(p, 'left')


if __name__ == '__main__':
    unittest.main()
