"""Per-minute temperature rows built from live firmware records."""
import threading
import time
from typing import Callable, Dict, List, Optional

from db import TEMPERATURE_COLUMNS
from firmware_telemetry import number
from get_logger import get_logger
from presence.sensors import read_cap

logger = get_logger('free-sleep-stream')

FLUSH_SECONDS = 600
MOVEMENT_GAP_SECONDS = 2
SIDES = ('left', 'right')


class _Minute:
    def __init__(self) -> None:
        self.sums: Dict[str, List[float]] = {}
        self.target: Optional[float] = None
        self.cover_min: Optional[float] = None
        self.cover_max: Optional[float] = None
        self.present = 0
        self.movement: Optional[float] = None

    def add(self, key: str, value: Optional[float]) -> None:
        if value is not None:
            total = self.sums.setdefault(key, [0.0, 0])
            total[0] += value
            total[1] += 1

    def mean(self, key: str) -> Optional[float]:
        total = self.sums.get(key)
        return total[0] / total[1] if total else None


MAX_HELD_MINUTES = 4 * 24 * 60  # two days of both sides


class TemperatureLog:
    def __init__(self, write: Callable[[List[tuple]], int], clock: Callable[[], float] = time.time) -> None:
        self._write = write
        self._clock = clock
        self._lock = threading.Lock()
        self._minutes: Dict[tuple, _Minute] = {}
        self._newest = 0
        self._last_flush = clock()
        self._warned = False
        self._cap_second: Optional[int] = None
        self._previous: Dict[str, tuple] = {}

    def _slot(self, minute: int, side: str, advance: bool = True) -> _Minute:
        if advance:
            self._newest = max(self._newest, minute)
        return self._minutes.setdefault((minute, side), _Minute())

    def note(self, record: dict) -> None:
        ts = number(record.get('ts'), 0, 10 ** 11)
        if ts is None or ts > self._clock() + 60:  # a future minute would close the one still filling
            return
        kind = record.get('type')
        with self._lock:
            minute = int(ts) // 60 * 60
            if kind == 'frzTemp':
                ambient = number(record.get('amb'), -4000, 10000)
                for side in SIDES:
                    slot = self._slot(minute, side)
                    water = number(record.get(side), -4000, 10000)
                    slot.add('water', None if water is None else water / 100)
                    slot.add('hub', None if ambient is None else ambient / 100)
            elif kind in ('frzTherm', 'frzHealth', 'bedTemp2'):
                for side in SIDES:
                    data = record.get(side)
                    if isinstance(data, dict):
                        self._note_side(kind, self._slot(minute, side), data)
            elif kind in ('capSense', 'capSense2'):
                self._note_cap(int(ts), minute, record)
        # Presence normally drives the flush; this bounds memory when it stops.
        if self._clock() - self._last_flush >= 2 * FLUSH_SECONDS:
            self.flush()

    @staticmethod
    def _note_side(kind: str, slot: _Minute, data: dict) -> None:
        if kind == 'frzTherm':
            target = number(data.get('target'))
            if target is not None:
                slot.target = target
        elif kind == 'frzHealth':
            pump = data.get('pump')
            slot.add('rpm', number(pump.get('rpm'), 0, 20000) if isinstance(pump, dict) else None)
        else:
            temps = data.get('temps')
            for value in (temps if isinstance(temps, list) else []):
                value = number(value)
                if value is not None:
                    slot.add('cover', value)
                    slot.cover_min = value if slot.cover_min is None else min(slot.cover_min, value)
                    slot.cover_max = value if slot.cover_max is None else max(slot.cover_max, value)
            slot.add('cover_ambient', number(data.get('amb')))

    def _note_cap(self, second: int, minute: int, record: dict) -> None:
        if second == self._cap_second:
            return
        self._cap_second = second
        reading = read_cap(record)
        if reading is None:
            return
        for side in SIDES:
            channels = getattr(reading, side)
            if channels is None or None in channels:
                self._previous.pop(side, None)
                continue
            before = self._previous.get(side)
            self._previous[side] = (second, channels)
            if before is not None and 0 < second - before[0] <= MOVEMENT_GAP_SECONDS:
                change = float(sum(abs(a - b) for a, b in zip(channels, before[1])))
                slot = self._slot(minute, side)
                slot.movement = change if slot.movement is None else max(slot.movement, change)

    def note_presence(self, ts: float, present: Dict[str, bool]) -> None:
        with self._lock:
            minute = int(ts) // 60 * 60
            for side in SIDES:
                slot = self._slot(minute, side, advance=False)  # only records mark a minute complete
                slot.present += 1 if present.get(side) else 0
        if self._clock() - self._last_flush >= FLUSH_SECONDS:
            self.flush()

    def flush(self, final: bool = False) -> int:
        with self._lock:
            self._last_flush = self._clock()
            # One extra minute stays open for presence seconds still queued behind firmware records.
            keys = sorted(key for key in self._minutes if final or key[0] < self._newest - 60)
            taken = [(key, self._minutes.pop(key)) for key in keys]
        if not taken:
            return 0
        rows = [(side, minute, m.mean('water'), m.target, m.mean('cover'), m.cover_min, m.cover_max,
                 m.mean('cover_ambient'), m.mean('hub'), m.mean('rpm'), m.present, m.movement)
                for (minute, side), m in taken]
        assert len(TEMPERATURE_COLUMNS) == len(rows[0])
        try:
            written = self._write(rows)
        except Exception as error:
            if not self._warned:
                self._warned = True
                logger.warning(f'Temperature rows not written yet, write failed: {error}')
            # The next flush tries again; the cap keeps the newest minutes if the database stays broken.
            # A taken minute wins over a late record that reopened it, since it holds the whole minute.
            with self._lock:
                for key, m in reversed(taken):
                    if key in self._minutes or len(self._minutes) < MAX_HELD_MINUTES:
                        self._minutes[key] = m
            return 0
        # Warn once per run of failures, so a later failure on a long-running stream is logged too.
        self._warned = False
        return written
