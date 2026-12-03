import os
import sqlite3
import sys
import unittest

HERE = os.path.dirname(__file__)
sys.path.insert(0, os.path.join(HERE, '..'))
sys.path.insert(0, os.path.join(HERE, '..', 'stream'))

sys.path.insert(0, HERE)
import migrated_db  # noqa: F401,E402  (quiet loggers before db loads)
from temperature_log import FLUSH_SECONDS, TemperatureLog  # noqa: E402

START = 1_790_600_400
COLUMNS = ('side', 'minute', 'water_c', 'target_c', 'cover_c', 'cover_min_c', 'cover_max_c',
           'cover_ambient_c', 'hub_ambient_c', 'pump_rpm', 'present_s', 'movement_max')


def cap(ts, left, right=(10,) * 6 + (1, 1)):
    return {'type': 'capSense2', 'ts': ts, 'left': {'values': list(left)}, 'right': {'values': list(right)}}


class TemperatureLogTest(unittest.TestCase):
    def setUp(self):
        self.rows = []
        self.now = [START]
        self.log = TemperatureLog(write=lambda r: self.rows.extend(r) or len(r), clock=lambda: self.now[0])

    def by_side(self, rows):
        return {row[0]: dict(zip(COLUMNS, row)) for row in rows}

    def test_minute_means_drop_sentinels(self):
        self.now[0] = START + 120
        note = self.log.note
        note({'type': 'frzTemp', 'ts': START, 'left': 2456, 'right': 2500, 'amb': 2168, 'hs': 1450})
        note({'type': 'frzTemp', 'ts': START + 10, 'left': 2466, 'right': -32768, 'amb': 2170, 'hs': 1450})
        note({'type': 'bedTemp2', 'ts': START + 5,
              'left': {'amb': 22.5, 'hu': 40.0, 'board': 25.0, 'temps': [30.0, 31.0, -327.68, 32.0]},
              'right': {'amb': -327.68, 'hu': 40.0, 'board': 25.0, 'temps': [-327.68] * 4}})
        note({'type': 'frzTherm', 'ts': START + 1, 'left': {'target': 27.0}})
        note({'type': 'frzTherm', 'ts': START + 30, 'left': {'target': 28.5}})
        note({'type': 'frzHealth', 'ts': START + 2, 'left': {'pump': {'rpm': 1900}}})
        note({'type': 'frzHealth', 'ts': START + 12, 'left': {'pump': {'rpm': 2000}}})
        note({'type': 'frzTemp', 'ts': START + 60, 'left': 2400, 'right': 2400, 'amb': 2100, 'hs': 1450})
        note({'type': 'frzTemp', 'ts': START + 120, 'left': 2400, 'right': 2400, 'amb': 2100, 'hs': 1450})
        self.assertEqual(self.log.flush(), 2)
        sides = self.by_side(self.rows)
        left, right = sides['left'], sides['right']
        self.assertAlmostEqual(left['water_c'], 24.61, places=6)
        self.assertEqual(left['target_c'], 28.5)
        self.assertEqual((left['cover_c'], left['cover_min_c'], left['cover_max_c']), (31.0, 30.0, 32.0))
        self.assertEqual(left['cover_ambient_c'], 22.5)
        self.assertAlmostEqual(left['hub_ambient_c'], 21.69, places=6)
        self.assertEqual(left['pump_rpm'], 1950.0)
        self.assertEqual(right['water_c'], 25.0)
        self.assertIsNone(right['cover_c'])
        self.assertIsNone(right['cover_ambient_c'])
        self.assertEqual(self.log.flush(), 0)
        self.assertEqual(self.log.flush(final=True), 4)

    def test_presence_seconds_and_movement_max(self):
        for i in range(45):
            self.log.note_presence(START + i, {'left': True, 'right': False})
        self.log.note(cap(START, [10] * 6 + [1, 1]))
        self.log.note(cap(START + 1, [12, 12, 10, 10, 10, 10, 1, 1]))
        self.log.note(cap(START + 1, [50] * 6 + [1, 1]))
        self.log.note(cap(START + 2, [12, 12, 13, 13, 10, 10, 1, 1]))
        self.log.flush(final=True)
        sides = self.by_side(self.rows)
        self.assertEqual((sides['left']['present_s'], sides['left']['movement_max']), (45, 3.0))
        self.assertEqual((sides['right']['present_s'], sides['right']['movement_max']), (0, 0.0))

    def test_a_gap_starts_movement_over(self):
        self.log.note_presence(START, {'left': True, 'right': False})
        self.log.note(cap(START, [10] * 6 + [1, 1]))
        self.log.note(cap(START + 1, [12, 12, 10, 10, 10, 10, 1, 1]))
        self.log.note(cap(START + 5, [12, 12, 13, 13, 10, 10, 1, 1]))
        self.log.flush(final=True)
        self.assertEqual(self.by_side(self.rows)['left']['movement_max'], 2.0)

    def test_presence_triggers_the_10_minute_flush(self):
        self.now[0] = START + 120
        self.log.note({'type': 'frzTemp', 'ts': START, 'left': 2400, 'right': 2400, 'amb': 2100})
        self.log.note({'type': 'frzTemp', 'ts': START + 60, 'left': 2400, 'right': 2400, 'amb': 2100})
        self.log.note({'type': 'frzTemp', 'ts': START + 120, 'left': 2400, 'right': 2400, 'amb': 2100})
        self.now[0] = START + 599
        self.log.note_presence(START + 599, {'left': True, 'right': True})
        self.assertEqual(self.rows, [])
        self.now[0] = START + 600
        self.log.note_presence(START + 600, {'left': True, 'right': True})
        self.assertEqual(len(self.rows), 2)

    def test_presence_seconds_behind_the_firmware_land_before_their_minute_closes(self):
        self.now[0] = START + 120
        self.log.note({'type': 'frzTemp', 'ts': START, 'left': 2400, 'right': 2400, 'amb': 2100})
        self.log.note({'type': 'frzTemp', 'ts': START + 60, 'left': 2400, 'right': 2400, 'amb': 2100})
        for i in range(50, 60):
            self.log.note_presence(START + i, {'left': True, 'right': False})
        self.assertEqual(self.log.flush(), 0)
        self.log.note({'type': 'frzTemp', 'ts': START + 120, 'left': 2400, 'right': 2400, 'amb': 2100})
        self.assertEqual(self.log.flush(), 2)
        sides = self.by_side(self.rows)
        self.assertEqual({row[1] for row in self.rows}, {START})
        self.assertEqual((sides['left']['present_s'], sides['right']['present_s']), (10, 0))

    def test_a_record_from_the_future_is_ignored(self):
        self.now[0] = START + 120
        for offset in (86400, 0, 60, 120):
            self.log.note({'type': 'frzTemp', 'ts': START + offset, 'left': 2400, 'right': 2400, 'amb': 2100})
        self.assertEqual(self.log.flush(), 2)
        self.assertEqual({row[1] for row in self.rows}, {START})

    def test_firmware_alone_still_flushes_when_presence_stops(self):
        for minute in range(2 * FLUSH_SECONDS // 60):
            self.now[0] = START + minute * 60
            self.log.note({'type': 'frzTemp', 'ts': self.now[0], 'left': 2400, 'right': 2400, 'amb': 2100})
        self.assertEqual(self.rows, [])
        self.now[0] = START + 2 * FLUSH_SECONDS
        self.log.note({'type': 'frzTemp', 'ts': self.now[0], 'left': 2400, 'right': 2400, 'amb': 2100})
        self.assertGreater(len(self.rows), 0)

    def test_a_failing_write_warns_once(self):
        def fail(rows):
            raise sqlite3.OperationalError('no such table')
        log = TemperatureLog(write=fail, clock=lambda: START + 180)
        with self.assertLogs('free-sleep-stream', 'WARNING') as logs:
            for offset in (0, 120):
                log.note({'type': 'frzTemp', 'ts': START + offset, 'left': 2400, 'right': 2400, 'amb': 2100})
                log.note({'type': 'frzTemp', 'ts': START + offset + 60, 'left': 2400, 'right': 2400, 'amb': 2100})
                self.assertEqual(log.flush(), 0)
        self.assertEqual(len(logs.records), 1)
        self.assertEqual(log.flush(final=True), 0)

    def test_a_failed_write_is_retried_on_the_next_flush(self):
        failing = [True]
        written = []

        def write(rows):
            if failing[0]:
                raise sqlite3.OperationalError('database is locked')
            written.extend(rows)
            return len(rows)
        log = TemperatureLog(write=write, clock=lambda: START + 180)
        log.note({'type': 'frzTemp', 'ts': START, 'left': 2400, 'right': 2400, 'amb': 2100})
        log.note({'type': 'frzTemp', 'ts': START + 120, 'left': 2400, 'right': 2400, 'amb': 2100})
        with self.assertLogs('free-sleep-stream', 'WARNING'):
            self.assertEqual(log.flush(), 0)
        failing[0] = False
        self.assertEqual(log.flush(), 2)
        self.assertEqual(sorted((row[0], row[1]) for row in written), [('left', START), ('right', START)])

    def test_a_retried_minute_keeps_its_full_rows_over_a_late_record(self):
        calls = []

        def write(rows):
            calls.append(rows)
            if len(calls) == 1:
                log.note({'type': 'frzTemp', 'ts': START + 45, 'left': 3000, 'right': 3000, 'amb': 2100})
                raise sqlite3.OperationalError('database is locked')
            return len(rows)
        log = TemperatureLog(write=write, clock=lambda: START + 180)
        for offset, water in ((0, 2400), (30, 2600)):
            log.note({'type': 'frzTemp', 'ts': START + offset, 'left': water, 'right': water, 'amb': 2100})
        log.note({'type': 'frzTemp', 'ts': START + 120, 'left': 2400, 'right': 2400, 'amb': 2100})
        with self.assertLogs('free-sleep-stream', 'WARNING'):
            self.assertEqual(log.flush(), 0)
        self.assertEqual(log.flush(), 2)
        self.assertEqual({row[0]: row[2] for row in calls[1]}, {'left': 25.0, 'right': 25.0})

    def test_a_failed_batch_is_kept_only_up_to_two_days(self):
        def fail(rows):
            raise sqlite3.OperationalError('database is locked')
        now = [START]
        log = TemperatureLog(write=fail, clock=lambda: now[0])
        with self.assertLogs('free-sleep-stream', 'WARNING'):
            for minute in range(3 * 24 * 60):
                now[0] = START + minute * 60
                log.note({'type': 'frzTemp', 'ts': now[0], 'left': 2400, 'right': 2400, 'amb': 2100})
            log.flush(final=True)
        self.assertEqual(len(log._minutes), 4 * 24 * 60)
        self.assertEqual(min(minute for minute, _ in log._minutes), START + 24 * 60 * 60)

    def test_a_failure_after_a_successful_write_warns_again(self):
        failing = [True]

        def write(rows):
            if failing[0]:
                raise sqlite3.OperationalError('database is locked')
            return len(rows)
        log = TemperatureLog(write=write, clock=lambda: START + 600)
        with self.assertLogs('free-sleep-stream', 'WARNING') as logs:
            for offset, fails in ((0, True), (120, False), (240, True)):
                failing[0] = fails
                log.note({'type': 'frzTemp', 'ts': START + offset, 'left': 2400, 'right': 2400, 'amb': 2100})
                log.note({'type': 'frzTemp', 'ts': START + offset + 60, 'left': 2400, 'right': 2400, 'amb': 2100})
                log.flush(final=True)
        self.assertEqual(len(logs.records), 2)

    def test_a_minute_without_presence_seconds_is_stored_with_zero(self):
        db = migrated_db.load_db_module('db_temperature_log_no_presence')
        log = TemperatureLog(write=db.insert_temperature_minutes, clock=lambda: START)
        log.note({'type': 'frzTemp', 'ts': START, 'left': 2400, 'right': 2400, 'amb': 2100})
        self.assertEqual(log.flush(final=True), 2)
        self.assertEqual(db.conn.execute('SELECT present_s FROM temperature_log').fetchall(), [(0,), (0,)])


if __name__ == '__main__':
    unittest.main()
