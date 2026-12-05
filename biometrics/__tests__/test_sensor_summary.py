import json
import os
import sys
import tempfile
import unittest
import zipfile
from datetime import datetime, timezone
from unittest import mock

import cbor2

import numpy as np

HERE = os.path.dirname(__file__)
sys.path.insert(0, os.path.join(HERE, '..'))
sys.path.insert(0, HERE)
import migrated_db  # noqa: F401,E402  (quiet loggers)
import load_raw_files  # noqa: E402
from sensor_summary import SummaryWriter, load_slot, rebuild  # noqa: E402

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

    def test_a_rolling_writer_saves_the_open_slot_every_10_minutes_as_one_part(self):
        now = [START]
        writer = SummaryWriter(self.tmp, START, '9', clock=lambda: now[0])
        for ts in range(START, START + 601):
            now[0] = ts
            writer.add(piezo(ts))
        # A SIGKILL here keeps what the last snapshot saved.
        self.assertEqual(load_slot(self.tmp, START, min_seconds=0)['p_ts'].tolist(), list(range(START, START + 600)))
        for ts in range(START + 601, START + 900):
            now[0] = ts
            writer.add(piezo(ts))
        writer.flush()
        self.assertEqual(self.files(), [os.path.join('2026-09-28', '1790600400-9.npz')])
        self.assertEqual(load_slot(self.tmp, START)['p_ts'].tolist(), list(range(START, START + 900)))

    def test_a_writer_that_is_not_rolling_saves_nothing_early(self):
        now = [START]
        writer = SummaryWriter(self.tmp, 0, 'heal', rolling=False, clock=lambda: now[0])
        for ts in range(START, START + 400):
            now[0] = ts
            writer.add(piezo(ts))
        self.assertEqual(self.files(), [])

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

    def test_a_row_cut_short_by_a_stop_is_left_out(self):
        writer = SummaryWriter(self.tmp, START, 't')
        writer.add(piezo(START))
        writer.add(cap2(START, (10, 10, 20, 20, 30, 30, 1, 1)))
        # A stop between column appends leaves a timestamp without its values.
        columns = writer._slots[START].columns
        columns['p_ts'].append(START + 1)
        columns['c_ts'].append(START + 1)
        writer.flush()
        with np.load(os.path.join(self.tmp, '2026-09-28', '1790600400-t.npz')) as data:
            self.assertEqual(data['p_ts'].tolist(), [START])
            self.assertEqual(data['p_avg_right'].size, 1)
            self.assertEqual(data['c_ts'].tolist(), [START])
            self.assertEqual(len(data['c_chan_right']), 1)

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


def write_raw(path, records):
    with open(path, 'wb') as handle:
        for seq, record in enumerate(records):
            handle.write(cbor2.dumps({'seq': seq, 'data': cbor2.dumps(record)}))


def utc(epoch):
    return datetime.fromtimestamp(epoch, timezone.utc)


class RebuildTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp = os.path.join(self._tmp.name, 'sec')
        self.raw = os.path.join(self._tmp.name, 'raw')
        os.makedirs(self.raw)
        archive = os.path.join(self._tmp.name, 'empty')
        os.makedirs(archive)
        patcher = mock.patch.object(load_raw_files.logger, 'folder_path', archive)
        patcher.start()
        self.addCleanup(patcher.stop)
        small = np.arange(10, dtype=np.int32).tobytes()
        # One RAW file per 15 minutes: piezo every second and two capSense2 a second.
        for part in range(4):
            records = []
            for ts in range(START + part * 900, START + (part + 1) * 900):
                records.append({'type': 'piezo-dual', 'ts': ts, 'left1': small, 'right1': small})
                records.append(cap2(ts, (10, 10, 20, 20, 30, 30, 1, 1)))
                records.append(cap2(ts, (11, 11, 20, 20, 30, 30, 1, 1)))
            write_raw(os.path.join(self.raw, f'{part:08d}.RAW'), records)

    def tearDown(self):
        self._tmp.cleanup()

    def slot_files(self):
        return sorted(name for root, _, names in os.walk(self.tmp) for name in names if name.endswith('.npz'))

    def test_rebuild_writes_heal_files_for_thin_slots_and_replaces_live_parts(self):
        writer = SummaryWriter(self.tmp, START, '1')
        for ts in range(START, START + 3):
            writer.add(piezo(ts))
        writer.flush()
        now = START + 3600 + 1800
        self.assertEqual(rebuild(self.raw, utc(START), utc(START + 3600), folder=self.tmp, now=now), 4)
        self.assertEqual(self.slot_files(), [f'{START + index * 900}-heal.npz' for index in range(4)])
        slot = load_slot(self.tmp, START)
        self.assertEqual(slot['p_ts'].size, 900)
        self.assertEqual(slot['c_ts'].size, 1800)
        self.assertEqual(rebuild(self.raw, utc(START), utc(START + 3600), folder=self.tmp, now=now), 0)

    def test_rebuild_keeps_live_parts_richer_than_raw(self):
        writer = SummaryWriter(self.tmp, START, '1')
        for ts in range(START, START + 800):
            writer.add(piezo(ts))
        writer.flush()
        for name in os.listdir(self.raw):
            os.remove(os.path.join(self.raw, name))
        small = np.arange(10, dtype=np.int32).tobytes()
        write_raw(os.path.join(self.raw, '00000000.RAW'),
                  [{'type': 'piezo-dual', 'ts': ts, 'left1': small, 'right1': small} for ts in range(START, START + 100)])
        self.assertEqual(rebuild(self.raw, utc(START), utc(START + 900), folder=self.tmp, now=START + 5400), 0)
        self.assertEqual(self.slot_files(), [f'{START}-1.npz'])
        live = np.load(os.path.join(self.tmp, '2026-09-28', f'{START}-1.npz'))['p_ts']
        self.assertEqual(live.size, 800)

    def test_rebuild_leaves_recent_slots(self):
        self.assertEqual(rebuild(self.raw, utc(START), utc(START + 3600), folder=self.tmp, now=START + 3600 + 60), 2)


class LoadSlotTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp = self._tmp.name

    def tearDown(self):
        self._tmp.cleanup()

    def test_live_parts_need_855_seconds(self):
        writer = SummaryWriter(self.tmp, START, '9')
        for ts in range(START, START + 854):
            writer.add(piezo(ts))
        writer.flush()
        self.assertIsNone(load_slot(self.tmp, START))
        later = SummaryWriter(self.tmp, START, '10')
        later.add(piezo(START + 854))
        later.flush()
        slot = load_slot(self.tmp, START)
        self.assertIsNotNone(slot)
        self.assertEqual(slot['p_ts'].tolist(), list(range(START, START + 855)))
        self.assertEqual(slot['piezo_layout'], [None, 500, 1])

    def test_an_unreadable_part_is_skipped_and_the_others_still_load(self):
        empty = os.path.join(self.tmp, '2026-09-28', f'{START}-1.npz')
        os.makedirs(os.path.dirname(empty))
        open(empty, 'wb').close()
        self.assertIsNone(load_slot(self.tmp, START, min_seconds=0))
        writer = SummaryWriter(self.tmp, START, '2')
        for ts in range(START, START + 855):
            writer.add(piezo(ts))
        writer.flush()
        self.assertEqual(load_slot(self.tmp, START)['p_ts'].tolist(), list(range(START, START + 855)))

    def test_a_part_with_torn_compressed_data_is_skipped(self):
        writer = SummaryWriter(self.tmp, START, '1')
        for ts in range(START, START + 855):
            writer.add(piezo(ts))
        [torn] = writer.flush()
        with zipfile.ZipFile(torn) as archive:
            info = archive.getinfo('p_avg_left.npy')
        with open(torn, 'r+b') as handle:
            handle.seek(info.header_offset + 26)
            name, extra = np.frombuffer(handle.read(4), '<u2')
            handle.seek(info.header_offset + 30 + int(name) + int(extra) + info.compress_size // 2)
            handle.write(b'\xff' * 16)
        self.assertIsNone(load_slot(self.tmp, START, min_seconds=0))
        writer = SummaryWriter(self.tmp, START, '2')
        for ts in range(START + 855, START + 900):
            writer.add(piezo(ts))
        writer.flush()
        self.assertEqual(load_slot(self.tmp, START, min_seconds=0)['p_ts'].tolist(), list(range(START + 855, START + 900)))

    def full_live_part(self, tag, kinds):
        writer = SummaryWriter(self.tmp, START, tag)
        for ts in range(START, START + 855):
            writer.add(piezo(ts))
        for index, kind in enumerate(kinds):
            writer.add({'type': kind, 'ts': START + index})
        writer.flush()

    def test_live_parts_merge_unknown_kinds(self):
        self.full_live_part('1', ['capSenseA', 'capSenseB'])
        self.full_live_part('2', ['capSenseB', 'capSenseC'])
        slot = load_slot(self.tmp, START)
        self.assertEqual(slot['unknown_kinds'], ['capSenseA', 'capSenseB', 'capSenseC'])
        self.assertEqual([slot['unknown_kinds'][kind] for kind in slot['u_kind']],
                         ['capSenseA', 'capSenseB', 'capSenseB', 'capSenseC'])
        self.assertEqual(slot['u_ts'].tolist(), [START, START + 1, START, START + 1])

    def test_merged_unknown_kinds_are_capped(self):
        self.full_live_part('1', [f'capSenseX{index}' for index in range(200)])
        self.full_live_part('2', [f'capSenseY{index}' for index in range(200)])
        slot = load_slot(self.tmp, START)
        self.assertEqual(len(slot['unknown_kinds']), 255)
        self.assertEqual(slot['u_kind'].size, 255)
        self.assertEqual(slot['u_ts'].size, 255)
        self.assertEqual(slot['unknown_kinds'][slot['u_kind'][-1]], 'capSenseY54')

    def test_thin_live_parts_load_when_asked(self):
        writer = SummaryWriter(self.tmp, START, '9')
        for ts in range(START, START + 800):
            writer.add(piezo(ts))
        writer.flush()
        self.assertIsNone(load_slot(self.tmp, START))
        self.assertEqual(load_slot(self.tmp, START, min_seconds=0)['p_ts'].size, 800)


class MemoryFloorTest(unittest.TestCase):
    def _gap(self, slots, available_mb):
        import sensor_summary
        sys.path.insert(0, os.path.join(HERE, '..', 'sleep_detection'))
        start = 1_790_600_400
        with tempfile.TemporaryDirectory() as summ, \
                mock.patch.object(sensor_summary, 'get_available_memory_mb', return_value=available_mb), \
                mock.patch.object(sensor_summary, 'load_raw_files', side_effect=FileNotFoundError('none')) as raw:
            sensor_summary.load_window('/raw', datetime.fromtimestamp(start, timezone.utc),
                                       datetime.fromtimestamp(start + slots * 900 - 1, timezone.utc), 'left',
                                       folder=summ)
        return raw

    def test_a_long_raw_gap_needs_the_raw_floor(self):
        with self.assertRaisesRegex(MemoryError, '800 MB'):
            self._gap(16, 799)
        self._gap(16, 800).assert_called_once()

    def test_a_short_raw_gap_keeps_the_summaries_floor(self):
        self._gap(15, 400).assert_called_once()

    def _fallback(self, available_mb, source, raw_needed=False):
        import sensor_summary
        from insufficient_data import InsufficientDataError
        reads = []

        def run(read):
            reads.append(read)
            if read == 'summaries' and raw_needed:
                raise InsufficientDataError('thin')
            return 'frames'

        with mock.patch.object(sensor_summary, 'get_available_memory_mb', return_value=available_mb):
            try:
                result = sensor_summary.with_raw_fallback(run, source)
            except MemoryError as error:
                return reads, error
        return reads, result

    def test_raw_needs_800_mb(self):
        reads, error = self._fallback(799, 'raw')
        self.assertEqual(reads, [])
        self.assertIn('800 MB', str(error))
        self.assertEqual(self._fallback(800, 'raw'), (['raw'], ('frames', 'raw')))

    def test_summaries_need_400_mb(self):
        reads, error = self._fallback(399, 'summaries')
        self.assertEqual(reads, [])
        self.assertIsInstance(error, MemoryError)
        self.assertEqual(self._fallback(400, 'summaries'), (['summaries'], ('frames', 'summaries')))

    def test_the_raw_fallback_checks_the_raw_floor_first(self):
        reads, error = self._fallback(799, 'summaries', raw_needed=True)
        self.assertEqual(reads, ['summaries'])
        self.assertIn('800 MB', str(error))
        self.assertIn('RAW', str(error))
        self.assertEqual(self._fallback(800, 'summaries', raw_needed=True), (['summaries', 'raw'], ('frames', 'raw')))


if __name__ == '__main__':
    unittest.main()
