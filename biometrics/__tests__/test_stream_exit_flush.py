"""SIGTERM flushes the open temperature minutes before the database closes."""
import os
import signal
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]

PROGRAM = r"""
import sys, time
sys.path[:0] = [sys.argv[1] + '/biometrics', sys.argv[1] + '/biometrics/stream']
import stream
from shutdown import install_shutdown_handlers
install_shutdown_handlers()
stream.install_exit_flush()
stream.temperature_log.note({'type': 'frzTemp', 'ts': int(time.time()), 'left': 2456, 'right': 2500, 'amb': 2168, 'hs': 1450})
stream.summary_writer.add({'type': 'capSense2', 'ts': int(time.time()), 'left': {'values': [10]*6+[1,1], 'status': 'good'}, 'right': {'values': [10]*6+[1,1], 'status': 'good'}})
print('ready', flush=True)
while True:
    time.sleep(1)
"""


class ExitFlush(unittest.TestCase):
    def test_sigterm_writes_the_open_minute(self):
        self.assertIn('    install_exit_flush()', (ROOT / 'biometrics/stream/stream.py').read_text())
        with tempfile.TemporaryDirectory() as folder:
            database = Path(folder) / 'free-sleep.db'
            with sqlite3.connect(database) as conn:
                for migration in sorted((ROOT / 'server/prisma/migrations').glob('*/migration.sql')):
                    conn.executescript(migration.read_text())
            env = dict(os.environ, DATA_FOLDER=folder + '/')
            child = subprocess.Popen([sys.executable, '-c', PROGRAM, str(ROOT)], env=env,
                                     stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
            try:
                if child.stdout.readline().strip() != 'ready':
                    self.fail(child.communicate(timeout=30)[1])
                child.send_signal(signal.SIGTERM)
                _, stderr = child.communicate(timeout=30)
                self.assertEqual(child.returncode, 0, stderr)
                self.assertEqual(len(list((Path(folder) / 'summaries' / 'sec').rglob('*.npz'))), 1)
                with sqlite3.connect(database) as conn:
                    self.assertEqual(conn.execute('SELECT count(*) FROM temperature_log').fetchone()[0], 2)
            finally:
                if child.poll() is None:
                    child.kill()
                child.communicate()


if __name__ == '__main__':
    unittest.main()
