"""The per-minute temperature log table."""
import os
import sqlite3
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import migrated_db

ROW = ('left', 1790600400, 24.61, 27.0, 31.0, 30.0, 32.0, 22.5, 21.69, 1950.0, 45, 3.0)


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

    def test_inserts_rows_in_one_transaction_and_keeps_the_first_of_a_minute(self):
        db = migrated_db.load_db_module('db_temperature_insert')
        self.assertEqual(db.insert_temperature_minutes([ROW, ('right',) + ROW[1:]]), 2)
        db.insert_temperature_minutes([ROW[:2] + (99.0,) + ROW[3:]])
        self.assertEqual(db.conn.execute('SELECT side, water_c FROM temperature_log ORDER BY side').fetchall(),
                         [('left', 24.61), ('right', 24.61)])

    def test_a_bad_row_writes_nothing(self):
        db = migrated_db.load_db_module('db_temperature_rollback')
        with self.assertRaises(sqlite3.Error):
            db.insert_temperature_minutes([ROW, ('left', 1790600460)])
        self.assertEqual(db.conn.execute('SELECT count(*) FROM temperature_log').fetchone()[0], 0)
        self.assertFalse(db.conn.in_transaction)


if __name__ == '__main__':
    unittest.main()
