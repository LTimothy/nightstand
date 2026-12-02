"""The per-minute temperature log table."""
import os
import sqlite3
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import migrated_db


class TemperatureLogTableTest(unittest.TestCase):
    def test_table_has_the_minute_columns_and_one_row_per_side_minute(self):
        db = migrated_db.load_db_module('db_temperature_table')
        columns = [row[1] for row in db.conn.execute('PRAGMA table_info(temperature_log)')]
        self.assertEqual(columns, ['id', 'side', 'minute', 'water_c', 'target_c', 'cover_c', 'cover_min_c',
                                   'cover_max_c', 'cover_ambient_c', 'hub_ambient_c', 'pump_rpm', 'present_s', 'movement_max'])
        db.conn.execute("INSERT INTO temperature_log (side, minute) VALUES ('left', 1790600400)")
        with self.assertRaises(sqlite3.IntegrityError):
            db.conn.execute("INSERT INTO temperature_log (side, minute) VALUES ('left', 1790600400)")
        self.assertEqual(db.conn.execute('SELECT present_s FROM temperature_log').fetchone()[0], 0)


if __name__ == '__main__':
    unittest.main()
