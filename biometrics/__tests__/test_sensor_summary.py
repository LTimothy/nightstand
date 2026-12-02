import json
import os
import sys
import tempfile
import unittest

import numpy as np

HERE = os.path.dirname(__file__)
sys.path.insert(0, os.path.join(HERE, '..'))
sys.path.insert(0, HERE)
import migrated_db  # noqa: F401,E402  (quiet loggers)
from sensor_summary import SummaryWriter  # noqa: E402

START = 1_790_600_400
LEFT = (np.arange(500, dtype=np.int32) * 1000).tobytes()
RIGHT = np.full(500, 7, np.int32).tobytes()


def piezo(ts):
    return {'type': 'piezo-dual', 'ts': ts, 'left1': LEFT, 'right1': RIGHT}


def cap2(ts, left, right=(10, 10, 20, 20, 30, 30, 1, 1)):
    return {'type': 'capSense2', 'ts': ts, 'left': {'values': list(left)}, 'right': {'values': list(right)}}


class SummaryWriterTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp = self._tmp.name

    def tearDown(self):
        self._tmp.cleanup()

    def files(self):
        return sorted(os.path.relpath(os.path.join(root, name), self.tmp)
                      for root, _, names in os.walk(self.tmp) for name in names)

    def test_slot_file_holds_what_the_analyzer_reads(self):
        writer = SummaryWriter(self.tmp, START, 't')
        writer.add(piezo(START))
        writer.add(piezo(START + 1))
        writer.add(cap2(START, (10, 10, 20, 20, 30, 30, 1, 1)))
        writer.add(cap2(START, (-1, 10, 20, 20, 30, 30, 1, 1)))
        writer.add({'type': 'capSenseX', 'ts': START})
        writer.add(piezo(START - 1))
        writer.add(piezo(START + 900))
        self.assertEqual(self.files(), [os.path.join('2026-09-28', '1790600400-t.npz')])
        with np.load(os.path.join(self.tmp, '2026-09-28', '1790600400-t.npz')) as data:
            header = json.loads(str(data['header']))
            self.assertEqual(data['p_ts'].tolist(), [START, START + 1])
            self.assertEqual(data['p_avg_left'][0], 249500.0)
            self.assertAlmostEqual(data['p_p2p_left'][0], 479040.0, places=3)
            self.assertAlmostEqual(data['p_range_left'][0], 479040.0, places=3)
            self.assertEqual(data['p_avg_right'][0], 7.0)
            self.assertEqual(data['p_p2p_right'][0], 0.0)
            self.assertEqual(data['c_left'].tolist(), [[10, 20, 30], [4.5, 20, 30]])
            self.assertEqual(data['c_noread_left'].tolist(), [False, True])
            self.assertEqual(data['c_noread_right'].tolist(), [False, False])
            self.assertEqual(data['c_fmt'].tolist(), [0, 0])
            self.assertEqual(header['unknown_kinds'], ['capSenseX'])
            self.assertEqual(data['u_ts'].tolist(), [START])
            self.assertEqual(header['piezo_layout'], [None, 500, 1])

    def test_the_live_record_is_not_changed(self):
        record = cap2(START, (-1, 10, 20, 20, 30, 30, 1, 1))
        SummaryWriter(self.tmp, START, 't').add(record)
        self.assertEqual(record['type'], 'capSense2')
        self.assertEqual(record['left']['values'], [-1, 10, 20, 20, 30, 30, 1, 1])

    def test_final_flush_writes_the_open_slot(self):
        writer = SummaryWriter(self.tmp, START, 't')
        writer.add(piezo(START))
        self.assertEqual(len(writer.flush()), 1)

    def test_a_record_from_the_future_does_not_stop_later_records(self):
        writer = SummaryWriter(self.tmp, START, 't', clock=lambda: START + 10)
        writer.add(piezo(START))
        writer.add(piezo(START + 10 * 365 * 86400))
        writer.add(piezo(START + 1))
        paths = writer.flush()
        self.assertEqual(len(paths), 1)
        with np.load(paths[0]) as data:
            self.assertEqual(data['p_ts'].tolist(), [START, START + 1])

    def test_one_corrupt_side_keeps_the_other(self):
        writer = SummaryWriter(self.tmp, START, 't')
        writer.add({'type': 'piezo-dual', 'ts': START, 'left1': LEFT, 'right1': b'\x00\x00\x00'})
        paths = writer.flush()
        with np.load(paths[0]) as data:
            self.assertEqual(data['p_ts'].tolist(), [START])
            self.assertEqual(data['p_avg_left'][0], 249500.0)
            self.assertAlmostEqual(data['p_range_left'][0], 479040.0, places=3)
            for key in ('p_avg_right', 'p_p2p_right', 'p_range_right'):
                self.assertTrue(np.isnan(data[key][0]), key)

    def test_too_many_unknown_kinds_still_flush(self):
        writer = SummaryWriter(self.tmp, START, 't')
        for index in range(300):
            writer.add({'type': f'capSenseX{index}', 'ts': START})
        paths = writer.flush()
        with np.load(paths[0]) as data:
            self.assertEqual(len(json.loads(str(data['header']))['unknown_kinds']), 255)
            self.assertEqual(data['u_ts'].size, 255)

    def test_a_late_record_leaves_the_written_slot_alone(self):
        writer = SummaryWriter(self.tmp, START, 't')
        writer.add(piezo(START))
        path = writer.flush()[0]
        with open(path, 'rb') as handle:
            before = handle.read()
        writer.add(piezo(START + 5))
        self.assertEqual(writer.flush(), [])
        with open(path, 'rb') as handle:
            self.assertEqual(handle.read(), before)


if __name__ == '__main__':
    unittest.main()
