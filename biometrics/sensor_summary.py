"""Per-second sensor summaries in 15-minute .npz files, holding what the analyzer derives from RAW."""
from __future__ import annotations

import fcntl
import glob
import hashlib
import json
import math
import os
import time
import zipfile
import zlib
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Dict, List, Optional, Tuple

import numpy as np

import calibration
from firmware_telemetry import number
from get_logger import get_logger
from insufficient_data import InsufficientDataError
from load_raw_files import (_cap_format_name, _cap_values_missing, _normalize_cap_sense2, get_current_files,
                            iter_file_records, load_raw_files)
from presence.detector import piezo_range
from presence.piezo import PiezoLayout, _calculate_avg, _calculate_p2p, keep_layout, piezo_layout
from presence.sensors import FORMATS, read_cap, unknown_cap_type
from resource_usage import get_available_memory_mb

logger = get_logger()

SLOT_SECONDS = 900
FORMAT_VERSION = 1
CAP_FORMAT_NAMES = tuple(FORMATS)
SIDES = ('left', 'right')
NAN3 = (math.nan,) * 3
# u_kind is uint8.
MAX_UNKNOWN_KINDS = 255
# Live parts covering less than 95% of a slot are rebuilt from RAW.
MIN_LIVE_SECONDS = 855
# Wait for late RAW writes and the archive timer before healing a slot.
HEAL_AFTER_SECONDS = 1800
# A rolling writer saves its open slot this often, so a SIGKILL with RAW in memory loses at most this much.
SNAPSHOT_SECONDS = 600
# A RAW file holds at most this many seconds after its first record.
RAW_FILE_SECONDS = 1800
ROW_GROUPS = (('p_ts',) + tuple(f'p_{name}_{side}' for side in SIDES for name in ('avg', 'p2p', 'range')),
              ('c_ts', 'c_fmt', 'c_feed')
              + tuple(f'c{name}_{side}' for side in SIDES for name in ('', '_noread', '_chan')),
              ('u_ts', 'u_kind'))


def default_folder() -> str:
    return os.path.join(logger.folder_path, 'summaries', 'sec')


def slot_of(epoch: float) -> int:
    return int(epoch) - int(epoch) % SLOT_SECONDS


def slot_path(folder: str, slot: int, tag: str) -> str:
    day = datetime.fromtimestamp(slot, timezone.utc).strftime('%Y-%m-%d')
    return os.path.join(folder, day, f'{slot}-{tag}.npz')


def _value(value) -> float:
    found = number(value, -math.inf, math.inf)
    return math.nan if found is None else float(found)


def _channels(channels) -> tuple:
    return NAN3 if channels is None else tuple(_value(value) for value in channels)


def _samples(raw):
    if raw is None:
        return None
    return np.frombuffer(raw, np.int32) if isinstance(raw, (bytes, bytearray)) else np.asarray(raw)


class _Slot:
    def __init__(self) -> None:
        self.columns: Dict[str, list] = defaultdict(list)
        self.unknown_kinds: List[str] = []
        self.layout: Optional[PiezoLayout] = None

    def arrays(self, slot: int, tag: str) -> dict:
        c = self.columns
        # A stop between column appends leaves one group a row short; that row is dropped.
        for keys in ROW_GROUPS:
            rows = min(len(c[key]) for key in keys)
            for key in keys:
                del c[key][rows:]
        layout = self.layout
        header = {'version': FORMAT_VERSION, 'slot': slot, 'tag': tag, 'formats': list(CAP_FORMAT_NAMES),
                  'unknown_kinds': self.unknown_kinds,
                  'piezo_layout': None if layout is None else [layout.freq, layout.samples, layout.sensors_per_side]}
        arrays = {'header': np.array(json.dumps(header)),
                  'p_ts': np.array(c['p_ts'], np.int64), 'c_ts': np.array(c['c_ts'], np.int64),
                  'c_fmt': np.array(c['c_fmt'], np.uint8), 'c_feed': np.array(c['c_feed'], bool),
                  'u_ts': np.array(c['u_ts'], np.int64), 'u_kind': np.array(c['u_kind'], np.uint8)}
        for side in SIDES:
            arrays[f'p_avg_{side}'] = np.array(c[f'p_avg_{side}'], np.float64)
            arrays[f'p_p2p_{side}'] = np.array(c[f'p_p2p_{side}'], np.float64)
            arrays[f'p_range_{side}'] = np.array(c[f'p_range_{side}'], np.float32)
            arrays[f'c_{side}'] = np.array(c[f'c_{side}'], np.float32).reshape(-1, 3)
            arrays[f'c_noread_{side}'] = np.array(c[f'c_noread_{side}'], bool)
            arrays[f'c_chan_{side}'] = np.array(c[f'c_chan_{side}'], np.float32).reshape(-1, 3)
        return arrays


class SummaryWriter:
    def __init__(self, folder: str, started_at: int, tag: str, rolling: bool = True,
                 clock: Callable[[], float] = time.time) -> None:
        self._folder = folder
        self._started_at = started_at
        self._tag = tag
        self._rolling = rolling
        self._clock = clock
        self._slots: Dict[int, _Slot] = {}
        self._last_flushed: Optional[int] = None
        self._last_snapshot = clock()

    def add(self, record: dict) -> None:
        ts = number(record.get('ts'), 0, 10 ** 11)
        # A wrong clock in one record must not roll the writer past real time.
        if ts is None or ts < self._started_at or ts > self._clock() + SLOT_SECONDS:
            return
        second = int(ts)
        slot = slot_of(second)
        # shortcut: a record arriving after its slot was written is dropped; the noon rebuild heals thin slots
        if self._last_flushed is not None and slot <= self._last_flushed:
            return
        row = self._piezo_row(record) if record.get('type') == 'piezo-dual' else None
        cap = self._cap_row(record) if row is None else None
        kind = unknown_cap_type(record) if row is None and cap is None else None
        if row is None and cap is None and kind is None:
            return
        if self._rolling and any(buffered < slot for buffered in self._slots):
            self.flush(slot)
        if self._rolling and self._clock() - self._last_snapshot >= SNAPSHOT_SECONDS:
            self._last_snapshot = self._clock()
            self.snapshot()
        target = self._slots.setdefault(slot, _Slot())
        columns = target.columns
        if row is not None:
            columns['p_ts'].append(second)
            for key, value in row.items():
                columns[key].append(value)
            target.layout = keep_layout(target.layout, piezo_layout(record))
        elif cap is not None:
            columns['c_ts'].append(second)
            for key, value in cap.items():
                columns[key].append(value)
        else:
            if kind not in target.unknown_kinds:
                if len(target.unknown_kinds) >= MAX_UNKNOWN_KINDS:
                    return
                target.unknown_kinds.append(kind)
            columns['u_ts'].append(second)
            columns['u_kind'].append(target.unknown_kinds.index(kind))

    @staticmethod
    def _piezo_row(record: dict) -> dict:
        row = {}
        for side in SIDES:
            try:
                samples = _samples(record.get(f'{side}1'))
                usable = samples is not None and samples.size > 0
                row[f'p_avg_{side}'] = _calculate_avg(samples) if usable else math.nan
                row[f'p_p2p_{side}'] = _calculate_p2p(samples) if usable else math.nan
                spread = piezo_range(samples)
            except (TypeError, ValueError):
                # The analyzer drops only the side whose samples do not decode.
                row[f'p_avg_{side}'] = row[f'p_p2p_{side}'] = math.nan
                spread = None
            row[f'p_range_{side}'] = math.nan if spread is None else spread
        return row

    @staticmethod
    def _cap_row(record: dict) -> Optional[dict]:
        name = _cap_format_name(record)
        if name not in FORMATS:
            return None
        copy = dict(record)
        missing = _cap_values_missing(copy)
        try:
            normalized = _normalize_cap_sense2(copy) if name == 'capSense2' else copy
        except (TypeError, ValueError):
            # The analyzer skips a record whose values cannot be averaged.
            return None
        if normalized.get('type') != 'capSense':
            return None
        reading = read_cap(record)
        row = {'c_fmt': CAP_FORMAT_NAMES.index(name),
               'c_feed': reading.left is not None and reading.right is not None}
        for side in SIDES:
            channel = normalized.get(side)
            values = (channel.get('out'), channel.get('cen'), channel.get('in')) if isinstance(channel, dict) else NAN3
            row[f'c_{side}'] = _channels(values)
            row[f'c_noread_{side}'] = missing[side]
            row[f'c_chan_{side}'] = _channels(getattr(reading, side))
        return row

    def flush(self, before: Optional[int] = None) -> List[str]:
        paths = []
        for slot in sorted(self._slots):
            if before is not None and slot >= before:
                break
            arrays = self._slots.pop(slot).arrays(slot, self._tag)
            self._last_flushed = slot if self._last_flushed is None else max(self._last_flushed, slot)
            path = self._save(slot, arrays)
            if path:
                paths.append(path)
        return paths

    def snapshot(self) -> List[str]:
        """Write each open slot to the path its flush will replace, and keep buffering it."""
        saved = (self._save(slot, data.arrays(slot, self._tag)) for slot, data in sorted(self._slots.items()))
        return [path for path in saved if path]

    def _save(self, slot: int, arrays: dict) -> Optional[str]:
        path = slot_path(self._folder, slot, self._tag)
        temp = f'{path}.{os.getpid()}.tmp'
        try:
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(temp, 'wb') as handle:
                np.savez_compressed(handle, **arrays)
            os.replace(temp, path)
        except OSError as error:
            logger.error(f'Could not write sensor summary {path}: {error}')
            try:
                os.remove(temp)
            except OSError:
                pass
            return None
        return path


def _read_part(path: str) -> tuple:
    with np.load(path) as data:
        part = {key: data[key] for key in data.files}
    header = json.loads(str(part.pop('header')))
    return header if header.get('version') == FORMAT_VERSION else None, part


def _slot_parts(folder: str, slot: int) -> Dict[str, str]:
    paths = glob.glob(slot_path(folder, slot, '*'))
    return {os.path.basename(path)[len(str(slot)) + 1:-len('.npz')]: path for path in paths}


def load_slot(folder: str, slot: int, min_seconds: int = MIN_LIVE_SECONDS) -> Optional[dict]:
    """A slot's summary: its heal file, else its live parts when they cover min_seconds."""
    parts = _slot_parts(folder, slot)
    if 'heal' in parts:
        tags = ['heal']
    else:
        tags = sorted((tag for tag in parts if tag.isdigit()), key=int)
    if not tags:
        return None
    formats = None
    kinds: List[str] = []
    layout: Optional[PiezoLayout] = None
    columns: Dict[str, list] = defaultdict(list)
    for tag in tags:
        try:
            header, part = _read_part(parts[tag])
        except (OSError, ValueError, KeyError, EOFError, zipfile.BadZipFile, zlib.error) as error:
            logger.warning(f'Could not read sensor summary {parts[tag]}: {error}')
            continue
        if header is None:
            continue
        formats = formats or header['formats']
        if header['piezo_layout'] is not None:
            layout = keep_layout(layout, PiezoLayout(*header['piezo_layout']))
        # Each part numbers its unknown kinds on its own; rows whose kind does not fit the cap are dropped.
        remap = []
        for kind in header['unknown_kinds']:
            if kind not in kinds and len(kinds) < MAX_UNKNOWN_KINDS:
                kinds.append(kind)
            remap.append(kinds.index(kind) if kind in kinds else -1)
        if remap:
            merged = np.array(remap, np.int64)[part['u_kind']]
            fits = merged >= 0
            part['u_kind'] = merged[fits].astype(np.uint8)
            part['u_ts'] = part['u_ts'][fits]
        for key, value in part.items():
            columns[key].append(value)
    if not columns:
        return None
    arrays = {key: np.concatenate(values) for key, values in columns.items()}
    if tags != ['heal'] and np.unique(arrays['p_ts']).size < min_seconds:
        return None
    arrays['formats'] = formats
    arrays['unknown_kinds'] = kinds
    arrays['piezo_layout'] = None if layout is None else [layout.freq, layout.samples, layout.sensors_per_side]
    return arrays


def rebuild(folder_path: str, start_time: datetime, end_time: datetime, folder: Optional[str] = None,
            now: Optional[float] = None) -> int:
    """Write heal files from RAW for settled slots in the window that live parts left thin or missing."""
    folder = default_folder() if folder is None else folder
    now = time.time() if now is None else now
    os.makedirs(folder, exist_ok=True)
    with open(os.path.join(folder, '.heal.lock'), 'w') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            logger.info('Another sensor summary rebuild is running')
            return 0
        needed = set()
        for slot in range(slot_of(start_time.timestamp()), int(end_time.timestamp()), SLOT_SECONDS):
            if (slot + SLOT_SECONDS <= now - HEAL_AFTER_SECONDS and 'heal' not in _slot_parts(folder, slot)
                    and load_slot(folder, slot) is None):
                needed.add(slot)
        if not needed:
            return 0
        writer = SummaryWriter(folder, 0, 'heal', rolling=False, clock=lambda: now)
        for path in get_current_files(folder_path):
            try:
                records = iter_file_records(path)
                for record in records:
                    first = number(record.get('ts'), 0, 10 ** 11)
                    if first is not None:
                        break
                else:
                    continue
                if not any(slot < first + RAW_FILE_SECONDS and first < slot + SLOT_SECONDS for slot in needed):
                    records.close()
                    continue
                _add_needed(writer, record, needed)
                for record in records:
                    _add_needed(writer, record, needed)
            except OSError as error:
                logger.warning(f'Could not read {path} for sensor summary rebuild: {error}')
        live = {slot: _live_seconds(folder, slot) for slot in needed}
        written = 0
        for path in writer.flush():
            slot = int(os.path.basename(path).split('-')[0])
            healed = load_slot(folder, slot)
            # RAW pruned under the free-space floor can hold less than the live parts; keep them then.
            if healed is None or np.unique(healed['p_ts']).size < live[slot]:
                try:
                    os.remove(path)
                except OSError as error:
                    logger.error(f'Could not remove thinner heal file {path}: {error}')
                continue
            written += 1
            for tag, part in _slot_parts(folder, slot).items():
                if tag != 'heal':
                    try:
                        os.remove(part)
                    except OSError as error:
                        logger.warning(f'Could not remove healed sensor summary {part}: {error}')
        return written


def _live_seconds(folder: str, slot: int) -> int:
    seconds = set()
    for tag, path in _slot_parts(folder, slot).items():
        if tag.isdigit():
            try:
                seconds.update(_read_part(path)[1]['p_ts'].tolist())
            except (OSError, ValueError, KeyError, EOFError, zipfile.BadZipFile, zlib.error):
                continue
    return len(seconds)


def _add_needed(writer: SummaryWriter, record: dict, needed: set) -> None:
    ts = number(record.get('ts'), 0, 10 ** 11)
    if ts is not None and slot_of(ts) in needed:
        writer.add(record)


def _optional(values) -> list:
    return [None if math.isnan(value) else value for value in values.tolist()]


def load_window(folder_path: str, start_time: datetime, end_time: datetime, side: str, presence_collector=None,
                cap_formats=None, folder: Optional[str] = None) -> Tuple[pd.DataFrame, pd.DataFrame, str]:
    """(piezo seconds, cap frame, cap hash) for the window from summaries, reading RAW for slots without one."""
    # sleep_detection is on the path only where the analyzer runs; pandas stays out of the stream.
    import pandas as pd
    from cap_data import cap_frame
    from piezo_data import piezo_seconds
    folder = default_folder() if folder is None else folder
    start, end = start_time.timestamp(), end_time.timestamp()
    avg, p2p = f'{side}1_avg', f'{side}1_p2p'
    piezo_parts: List[pd.DataFrame] = []
    cap_parts: List[pd.DataFrame] = []
    hasher = hashlib.sha256()
    slots = range(slot_of(start), slot_of(end) + 1, SLOT_SECONDS)
    from_raw = 0
    run: List[int] = []

    def read_raw():
        run_slots = run[:]
        run.clear()
        if len(run_slots) * SLOT_SECONDS >= LONG_RAW_GAP_SECONDS:
            require_memory('raw')
        run_start = max(start_time, datetime.fromtimestamp(run_slots[0], timezone.utc))
        run_end = min(end_time,
                      datetime.fromtimestamp(run_slots[-1] + SLOT_SECONDS, timezone.utc) - timedelta(microseconds=1))
        try:
            data = load_raw_files(folder_path, run_start, run_end, side, sensor_count=1,
                                  raw_data_types=['capSense', 'piezo-dual'],
                                  presence_collector=presence_collector, cap_formats=cap_formats)
            piezo = piezo_seconds(data, side, with_p2p=True)[[avg, p2p]]
        except FileNotFoundError as error:
            logger.warning(f'No RAW data for {run_start.isoformat()} to {run_end.isoformat()}: {error}')
            data = piezo = None
        if piezo is None or piezo.empty:
            # With RAW in memory, thin live parts can be the only copy left of these slots.
            thin = [arrays for arrays in (load_slot(folder, slot, min_seconds=0) for slot in run_slots)
                    if arrays is not None]
            for arrays in thin:
                _read_summary(arrays, start, end, side, presence_collector, cap_formats, hasher, piezo_parts, cap_parts)
            if thin or data is None:
                return
        piezo_parts.append(piezo)
        cap_parts.append(cap_frame(data, side, with_no_reading=True))
        hasher.update(calibration.source_hash(data['cap_senses']).encode())

    for slot in slots:
        arrays = load_slot(folder, slot)
        if arrays is None:
            run.append(slot)
            from_raw += 1
            continue
        if run:
            read_raw()
        _read_summary(arrays, start, end, side, presence_collector, cap_formats, hasher, piezo_parts, cap_parts)
    if run:
        read_raw()

    logger.info(f'Read {len(slots) - from_raw} of {len(slots)} slots from sensor summaries and {from_raw} from RAW')
    piezo_parts = [part for part in piezo_parts if not part.empty]
    cap_parts = [part for part in cap_parts if not part.empty]
    piezo = (pd.concat(piezo_parts) if piezo_parts
             else piezo_seconds({'piezo_dual': []}, side, with_p2p=True)).sort_index(kind='stable')
    cap = (pd.concat(cap_parts) if cap_parts
           else cap_frame({'cap_senses': []}, side, with_no_reading=True)).sort_index(kind='stable')
    return piezo, cap, hasher.hexdigest()


# MemAvailable a job needs before it loads a window from each source.
MIN_AVAILABLE_MB = {'raw': 800, 'summaries': 400}
# A summaries run that fills a gap this long from RAW needs the RAW floor.
LONG_RAW_GAP_SECONDS = 4 * 3600


def require_memory(source: str) -> None:
    floor = MIN_AVAILABLE_MB[source]
    available = get_available_memory_mb()
    if available < floor:
        name = 'RAW files' if source == 'raw' else 'sensor summaries'
        raise MemoryError(f'Available memory is {available:.0f} MB, reading {name} needs {floor} MB')


def with_raw_fallback(run: Callable[[str], Any], source: str, log=None) -> Tuple[Any, str]:
    """(run(source), source), or (run('raw'), 'raw') when summaries were not enough.
    Raises MemoryError before a read when available memory is below that source's floor."""
    require_memory(source)
    try:
        return run(source), source
    except InsufficientDataError:
        if source != 'summaries':
            raise
    (log or logger).info('Sensor summaries were not enough, reading RAW files')
    require_memory('raw')
    return run('raw'), 'raw'


def _read_summary(arrays: dict, start: float, end: float, side: str, collector, cap_formats, hasher,
                  piezo_parts: list, cap_parts: list) -> None:
    import pandas as pd
    p_ts, c_ts, u_ts = arrays['p_ts'], arrays['c_ts'], arrays['u_ts']
    p_in = (p_ts >= start) & (p_ts <= end)
    c_in = (c_ts >= start) & (c_ts <= end)
    u_in = (u_ts >= start) & (u_ts <= end)
    piezo_index = pd.Index(pd.to_datetime(p_ts[p_in], unit='s'), name='ts')
    piezo_parts.append(pd.DataFrame({f'{side}1_avg': arrays[f'p_avg_{side}'][p_in],
                                     f'{side}1_p2p': arrays[f'p_p2p_{side}'][p_in]}, index=piezo_index))
    channels = arrays[f'c_{side}'][c_in].astype(np.float64)
    cap_index = pd.Index(pd.to_datetime(c_ts[c_in], unit='s'), name='ts')
    cap_parts.append(pd.DataFrame({f'{side}_out': channels[:, 0], f'{side}_cen': channels[:, 1],
                                   f'{side}_in': channels[:, 2], f'{side}_no_reading': arrays[f'c_noread_{side}'][c_in]},
                                  index=cap_index))
    hasher.update(c_ts[c_in].tobytes())
    hasher.update(arrays[f'c_{side}'][c_in].tobytes())

    names = [arrays['formats'][index] for index in arrays['c_fmt'][c_in].tolist()]
    kinds = [arrays['unknown_kinds'][index] for index in arrays['u_kind'][u_in].tolist()]
    if cap_formats is not None:
        cap_formats.update(names)
        cap_formats['unknown'] += len(kinds)
    if collector is None:
        return
    ranges = zip(p_ts[p_in].tolist(), _optional(arrays['p_range_left'][p_in]), _optional(arrays['p_range_right'][p_in]))
    for ts, left, right in ranges:
        collector.add_piezo(ts, left, right)
    feed = arrays['c_feed'][c_in].tolist()
    lefts, rights = arrays['c_chan_left'][c_in], arrays['c_chan_right'][c_in]
    for row, (ts, name) in enumerate(zip(c_ts[c_in].tolist(), names)):
        if feed[row]:
            collector.add_cap(ts, tuple(_optional(lefts[row])), tuple(_optional(rights[row])))
            collector.note_cap_format(name)
    for kind in kinds:
        collector.note_unknown_cap(kind)
    if arrays['piezo_layout'] is not None and p_in.any():
        collector.note_piezo_layout(PiezoLayout(*arrays['piezo_layout']))
