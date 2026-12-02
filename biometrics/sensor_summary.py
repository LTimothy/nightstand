"""Per-second sensor summaries in 15-minute .npz files, holding what the analyzer derives from RAW."""
import json
import math
import os
import time
from collections import defaultdict
from datetime import datetime, timezone
from typing import Callable, Dict, List, Optional

import numpy as np

from firmware_telemetry import number
from get_logger import get_logger
from load_raw_files import _cap_format_name, _cap_values_missing, _normalize_cap_sense2
from piezo_data import _calculate_avg, _calculate_p2p
from presence.detector import piezo_range
from presence.piezo import PiezoLayout, keep_layout, piezo_layout
from presence.sensors import FORMATS, read_cap, unknown_cap_type

logger = get_logger()

SLOT_SECONDS = 900
FORMAT_VERSION = 1
CAP_FORMAT_NAMES = tuple(FORMATS)
SIDES = ('left', 'right')
NAN3 = (math.nan,) * 3
# u_kind is uint8.
MAX_UNKNOWN_KINDS = 255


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
            path = slot_path(self._folder, slot, self._tag)
            arrays = self._slots.pop(slot).arrays(slot, self._tag)
            self._last_flushed = slot if self._last_flushed is None else max(self._last_flushed, slot)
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
                continue
            paths.append(path)
        return paths
