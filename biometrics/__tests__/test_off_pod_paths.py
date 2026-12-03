"""The daily jobs read their data from the data folder, on or off the Pod."""
import json
import logging
import os
import subprocess
import sys
import tempfile
import time
import unittest
import unittest.mock
from datetime import datetime, timezone

BIOMETRICS = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SLEEP_DETECTION = os.path.join(BIOMETRICS, 'sleep_detection')
sys.path.insert(0, BIOMETRICS)
import get_logger as gl

gl._get_file_handler = lambda *args: logging.NullHandler()
for name in gl.LOGGER_NAMES:
    gl.get_logger(name)

import load_raw_files
import service_health


class DataFolderPathsTest(unittest.TestCase):
    def test_archive_is_read_from_the_data_folder(self):
        with tempfile.TemporaryDirectory() as folder:
            live = os.path.join(folder, 'live')
            archive = os.path.join(folder, 'data', 'raw-archive')
            os.makedirs(live)
            os.makedirs(archive)
            for path in (os.path.join(live, 'B.RAW'), os.path.join(live, 'SEQNO.RAW'),
                         os.path.join(archive, 'A.RAW'), os.path.join(archive, 'C.RAW')):
                open(path, 'wb').close()
            with unittest.mock.patch.object(load_raw_files.logger, 'folder_path', os.path.join(folder, 'data', '')):
                files = load_raw_files.get_current_files(live)
        self.assertEqual(sorted(os.path.basename(p) for p in files), ['A.RAW', 'B.RAW', 'C.RAW'])

    def test_memory_archive_is_read_beside_the_live_folder(self):
        with tempfile.TemporaryDirectory() as folder:
            live = os.path.join(folder, 'live'); os.makedirs(os.path.join(live, 'ram-archive'))
            open(os.path.join(live, 'B.RAW'), 'wb').close()
            open(os.path.join(live, 'ram-archive', 'A.RAW'), 'wb').close()
            with unittest.mock.patch.object(load_raw_files.logger, 'folder_path', os.path.join(folder, 'data', '')):
                files = load_raw_files.get_current_files(live)
        self.assertEqual([os.path.basename(p) for p in files], ['A.RAW', 'B.RAW'])

    def test_biometrics_switch_is_read_from_the_data_folder(self):
        with tempfile.TemporaryDirectory() as folder:
            os.makedirs(os.path.join(folder, 'lowdb'))
            with open(os.path.join(folder, 'lowdb', 'servicesDB.json'), 'w') as file:
                json.dump({'biometrics': {'enabled': True}}, file)
            with unittest.mock.patch.object(service_health.logger, 'folder_path', os.path.join(folder, '')):
                self.assertTrue(service_health.is_biometrics_enabled())


    def test_a_missing_or_unreadable_switch_reads_as_unknown(self):
        for content in (None, '{not json', '{}'):
            with self.subTest(content=content), tempfile.TemporaryDirectory() as folder:
                os.makedirs(os.path.join(folder, 'lowdb'))
                if content is not None:
                    with open(os.path.join(folder, 'lowdb', 'servicesDB.json'), 'w') as file:
                        file.write(content)
                with unittest.mock.patch.object(service_health.logger, 'folder_path', os.path.join(folder, '')):
                    self.assertIsNone(service_health.is_biometrics_enabled())

class RawFolderTest(unittest.TestCase):
    def setUp(self):
        self.env = unittest.mock.patch.dict(os.environ, {}, clear=False)
        self.env.start()
        os.environ.pop('POD_RAW_DIR', None)

    def tearDown(self):
        self.env.stop()

    def test_override_wins(self):
        os.environ['POD_RAW_DIR'] = '/tmp/raw'
        self.assertEqual(gl.raw_folder(), '/tmp/raw/')

    def test_memory_folder_while_marked(self):
        with tempfile.TemporaryDirectory() as ram:
            open(os.path.join(ram, '.active'), 'w').close()
            with unittest.mock.patch.object(gl, 'RAW_RAM', ram):
                self.assertEqual(gl.raw_folder(), os.path.join(ram, ''))
                self.assertTrue(gl.raw_was_in_memory(datetime.now(timezone.utc)))

    def test_persistent_otherwise(self):
        with unittest.mock.patch.object(gl, 'RAW_RAM', '/nonexistent-ns-raw'):
            self.assertEqual(gl.raw_folder(), '/persistent/')

    def test_a_night_that_left_memory_part_way_still_counts(self):
        # A turn-off at 3 am leaves the first half of the night only in summaries.
        with tempfile.TemporaryDirectory() as data:
            stamp = os.path.join(data, 'raw-in-memory.stamp')
            open(stamp, 'w').close()
            now = time.time()
            os.utime(stamp, (now, now))
            with unittest.mock.patch.object(gl, 'RAW_RAM', '/nonexistent-ns-raw'), \
                 unittest.mock.patch.object(gl, 'data_folder', lambda: os.path.join(data, '')):
                self.assertTrue(gl.raw_was_in_memory(datetime.fromtimestamp(now - 3600, timezone.utc)))
                self.assertFalse(gl.raw_was_in_memory(datetime.fromtimestamp(now + 3600, timezone.utc)))

    def test_no_reader_hardcodes_persistent(self):
        for rel in ('stream/stream.py', 'sleep_detection/analyze_sleep.py',
                    'sleep_detection/calibrate_sensor_thresholds.py', 'vitals/calculate_vitals.py'):
            with open(os.path.join(BIOMETRICS, rel)) as f:
                self.assertNotRegex(f.read(), r"""['"]/persistent/?['"]""", rel)


class ScriptsRunOffPodTest(unittest.TestCase):
    def _run(self, script, *args):
        with tempfile.TemporaryDirectory() as folder:
            env = dict(os.environ, DATA_FOLDER=folder, PYTHONDONTWRITEBYTECODE='1')
            # The analyzer stops early while Biometrics is off.
            os.makedirs(os.path.join(folder, 'lowdb'))
            with open(os.path.join(folder, 'lowdb', 'servicesDB.json'), 'w') as file:
                json.dump({'biometrics': {'enabled': True}}, file)
            # Under a journal (CI runners too) the console keeps only warnings; these checks read the info lines.
            env.pop('JOURNAL_STREAM', None)
            result = subprocess.run(
                [sys.executable, '-B', os.path.join(SLEEP_DETECTION, script), *args],
                env=env, capture_output=True, text=True, timeout=300,
            )
            logs = sorted(os.listdir(os.path.join(folder, 'logs')))
        return result, logs

    def test_analyzer_uses_its_arguments_and_the_data_folder(self):
        result, logs = self._run('analyze_sleep.py', '--side=left',
                                 '--start_time=2026-09-28T00:00:00Z', '--end_time=2026-09-28T01:00:00Z')
        self.assertIn('Loading RAW files from /persistent/ | 2026-09-28T00:00:00+00:00 -> 2026-09-28T01:00:00+00:00',
                      result.stderr)
        self.assertIn('sleep-analyzer.log', logs)

    def test_calibration_uses_its_arguments_and_the_data_folder(self):
        result, logs = self._run('calibrate_sensor_thresholds.py', '--side=left', '--force',
                                 '--start_time=2026-09-28T00:00:00Z', '--end_time=2026-09-28T01:00:00Z')
        self.assertIn('Loading RAW files from /persistent/ | 2026-09-28T00:00:00+00:00', result.stderr)
        self.assertIn('calibrate-sensor.log', logs)


if __name__ == '__main__':
    unittest.main()
