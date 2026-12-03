"""The stream's own modules load without pandas, which costs the Pod memory it keeps for as long as it runs."""
import os
import subprocess
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))

PROBE = r'''
import logging, os, sys, tempfile
here = sys.argv[1]
sys.path[:0] = [os.path.join(here, '..'), os.path.join(here, '..', 'stream'), here]
import get_logger as gl
gl._get_file_handler = lambda *args: logging.NullHandler()
folder = tempfile.mkdtemp() + '/'
for name in gl.LOGGER_NAMES:
    gl.get_logger(name).folder_path = folder
import db, sensor_summary, stream_processor, temperature_log, vitals2_stream
print('pandas' in sys.modules)
'''


class StreamImportTest(unittest.TestCase):
    def test_the_stream_modules_load_without_pandas(self):
        done = subprocess.run([sys.executable, '-c', PROBE, HERE], capture_output=True, text=True, timeout=120)
        self.assertEqual(done.returncode, 0, done.stderr[-2000:])
        self.assertEqual(done.stdout.strip().splitlines()[-1], 'False')
