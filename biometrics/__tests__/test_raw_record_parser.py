"""Tests for the manual CBOR raw record parser (Pod 5 record-skipping fix).

`_read_raw_record` manually parses the outer ``{seq, data}`` CBOR wrapper
byte-by-byte to avoid the buffering behaviour of cbor2's C extension, which
reads files in 4096-byte chunks and silently skips most records.

Adapted from throwaway31265/free-sleep PRs #46 (seanpassino) and #50
(alexuser); this fork keeps a single copy of the parser in
``load_raw_files.py`` and imports it from ``stream.py``.

Run locally (needs cbor2, numpy):
    python3 -m unittest biometrics.__tests__.test_raw_record_parser -v
(also runs under plain unittest discover, or pytest where available)

Key areas tested:
1. Normal records with varying ``data`` sizes (boundary, large, sequential)
2. Empty placeholder records (data=b'') returning None
3. Malformed / unexpected bytes -- should raise ValueError early
4. Truncated data -- should raise EOFError instead of silently
   producing corrupt bytes
5. Sequential reading correctness -- file offset advances exactly by the
   CBOR record length
"""
import signal
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from io import BytesIO

import cbor2
import numpy as np

# Make the biometrics modules importable when running from the repo root
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

# Prevent the logger from creating log folders on the test machine when
# modules call get_logger() at import time.
import logging
import get_logger as _gl

_gl._get_file_handler = lambda data_folder_path, name: logging.NullHandler()

# Set up a default logger so get_logger() works during module import
from get_logger import get_logger
get_logger('sleep-analyzer')

from load_raw_files import (
    _read_raw_record,
    _decode_cbor_file,
    _decode_piezo_data,
    load_piezo_row,
    _delete_other_side,
)


# ---------------------------------------------------------------------------
# Helpers to build minimal valid outer records
# ---------------------------------------------------------------------------

def outer_record(seq: int, data: bytes) -> bytes:
    """Build the *binary* outer ``{seq: uint, data: bytes}`` record that
    cbor2 would emit for a dict with that key/value pair."""
    return cbor2.dumps({"seq": seq, "data": data})


# ---------------------------------------------------------------------------
# 1. Normal records
# ---------------------------------------------------------------------------

class TestNormalRecords(unittest.TestCase):
    def test_simple_record(self):
        inner = {"type": "piezo-dual", "ts": 42.0, "left1": b"\x00\x01"}
        raw = outer_record(seq=1, data=cbor2.dumps(inner))
        handle = BytesIO(raw)
        result = _read_raw_record(handle)
        out = cbor2.loads(result)
        self.assertEqual(out, inner)
        self.assertEqual(handle.tell(), len(raw))

    def test_larger_than_4k(self):
        """Record > 4k ensures we are not relying on 4k buffer alignment."""
        payload = {"type": "piezo-dual", "value": "x" * 5000}
        raw = outer_record(seq=99, data=cbor2.dumps(payload))
        handle = BytesIO(raw)
        result = _read_raw_record(handle)
        out = cbor2.loads(result)
        self.assertEqual(out["value"], payload["value"])
        self.assertEqual(handle.tell(), len(raw))

    def test_exact_boundary_4096(self):
        """Record size exactly 4096 bytes (the buggy chunk size)."""
        inner = {"pad": "y" * 4074}
        raw = outer_record(seq=1, data=cbor2.dumps(inner))
        self.assertEqual(len(raw), 4096)
        handle = BytesIO(raw)
        result = _read_raw_record(handle)
        out = cbor2.loads(result)
        self.assertIn("pad", out)
        self.assertEqual(handle.tell(), len(raw))

    def test_two_records_sequential(self):
        """Two records in a single stream: both should parse and file offset
        must land correctly after the second one."""
        inner1 = {"ts": 1.0}
        inner2 = {"ts": 2.0}
        raw = outer_record(1, cbor2.dumps(inner1)) + outer_record(2, cbor2.dumps(inner2))
        handle = BytesIO(raw)

        r1 = _read_raw_record(handle)
        pos_after_1 = handle.tell()

        r2 = _read_raw_record(handle)
        pos_after_2 = handle.tell()

        self.assertEqual(cbor2.loads(r1), inner1)
        self.assertEqual(cbor2.loads(r2), inner2)
        self.assertEqual(pos_after_2, len(raw))
        self.assertLess(pos_after_1, pos_after_2)

    def test_wide_seq_encodings(self):
        """Seq numbers that force 1/2/4/8-byte uint encodings all parse.
        Real files roll seq far past the tiny-uint range."""
        inner = {"ts": 1.0}
        for seq in (0x18, 0x1234, 0x12345678, 0x123456789A):
            raw = outer_record(seq, cbor2.dumps(inner))
            handle = BytesIO(raw)
            result = _read_raw_record(handle)
            self.assertEqual(cbor2.loads(result), inner)
            self.assertEqual(handle.tell(), len(raw))


# ---------------------------------------------------------------------------
# 2. Placeholder records
# ---------------------------------------------------------------------------

class TestPlaceholderRecords(unittest.TestCase):
    def test_standard_empty_placeholder(self):
        """Empty placeholder with standard CBOR ``bytes(0)`` representation."""
        raw = outer_record(seq=5, data=b"")
        handle = BytesIO(raw)
        result = _read_raw_record(handle)
        self.assertIsNone(result)

    def test_placeholder_followed_by_real(self):
        """Placeholder then real record: real record must still be readable."""
        inner = {"ts": 3.0}
        placeholder = outer_record(seq=0, data=b"")
        real = outer_record(seq=1, data=cbor2.dumps(inner))
        raw = placeholder + real
        handle = BytesIO(raw)
        _read_raw_record(handle)          # placeholder -> None
        result = _read_raw_record(handle)  # real record
        self.assertEqual(cbor2.loads(result), inner)
        self.assertEqual(handle.tell(), len(raw))

    def test_nul_padding_between_records(self):
        """NUL padding bytes between records are skipped silently."""
        inner1 = {"ts": 1.0}
        inner2 = {"ts": 2.0}
        raw = (
            outer_record(1, cbor2.dumps(inner1))
            + b"\x00" * 64
            + outer_record(2, cbor2.dumps(inner2))
        )
        handle = BytesIO(raw)
        self.assertEqual(cbor2.loads(_read_raw_record(handle)), inner1)
        self.assertEqual(cbor2.loads(_read_raw_record(handle)), inner2)
        self.assertEqual(handle.tell(), len(raw))

    def test_trailing_nul_padding_raises_eof(self):
        """A file ending in NUL padding raises EOFError, not ValueError."""
        raw = outer_record(1, cbor2.dumps({"ts": 1.0})) + b"\x00" * 32
        handle = BytesIO(raw)
        _read_raw_record(handle)
        with self.assertRaises(EOFError):
            _read_raw_record(handle)


# ---------------------------------------------------------------------------
# 3. Truncated / malformed input
# ---------------------------------------------------------------------------

class TestMalformedInput(unittest.TestCase):
    def test_bad_first_byte(self):
        """Anything other than ``0xa2`` (CBOR map of 2 items) or NUL padding
        is an immediate error."""
        handle = BytesIO(b"\x01")
        with self.assertRaisesRegex(ValueError, "0x01"):
            _read_raw_record(handle)

    def test_truncated_after_map_header(self):
        handle = BytesIO(b"\xa2\x63seq")
        with self.assertRaises(EOFError):
            _read_raw_record(handle)

    def test_truncated_data_length(self):
        """Data length says 10 bytes but only 5 are present."""
        head = b'\xa2\x63seq\x18\x01\x64data'
        # Byte string with uint8 length = 10, only 5 bytes follow.
        raw = head + b'\x58\x0a' + b'\x00' * 5
        handle = BytesIO(raw)
        with self.assertRaises(EOFError):
            _read_raw_record(handle)

    def test_garbage_data_key(self):
        """Wrong key after seq."""
        raw = b'\xa2\x63seq\x18\x01\x64foo\x40'
        handle = BytesIO(raw)
        with self.assertRaisesRegex(ValueError, "data key"):
            _read_raw_record(handle)

    def test_data_must_be_a_byte_string(self):
        raw = b'\xa2\x63seq\x01\x64data\x18\x0a' + b'\x00' * 10
        with self.assertRaisesRegex(ValueError, 'data byte string'):
            _read_raw_record(BytesIO(raw))

    def test_corrupt_length_does_not_request_a_large_allocation(self):
        class BoundedReader(BytesIO):
            def read(reader, size=-1):
                self.assertLessEqual(size, 65536)
                return super().read(size)

        raw = b'\xa2\x63seq\x01\x64data\x5a\xff\xff\xff\xffshort'
        with self.assertRaises(EOFError):
            _read_raw_record(BoundedReader(raw))

    def test_unsupported_length_ai(self):
        """CBOR major type 2 with additional info 27 (8-byte length) is not
        supported. Parser must raise ValueError, not crash."""
        # map(2), "seq", 1-byte uint, "data", bytes with 8-byte length header
        raw = b'\xa2\x63seq\x18\x01\x64data\x5b' + b'\x00' * 8
        handle = BytesIO(raw)
        with self.assertRaisesRegex(ValueError, "Unsupported length"):
            _read_raw_record(handle)


# ---------------------------------------------------------------------------
# 4. EOF propagation
# ---------------------------------------------------------------------------

class TestEOFPropagation(unittest.TestCase):
    def test_empty_stream(self):
        handle = BytesIO(b"")
        with self.assertRaises(EOFError):
            _read_raw_record(handle)

    def test_partial_header_eof(self):
        """Stream ends after the first byte which is ``0xa2``."""
        handle = BytesIO(b"\xa2")
        with self.assertRaises(EOFError):
            _read_raw_record(handle)

    def test_eof_after_seq(self):
        handle = BytesIO(b'\xa2\x63seq\x18\x01\x64data')
        with self.assertRaises(EOFError):
            _read_raw_record(handle)


# ---------------------------------------------------------------------------
# 4b. Truncation at every byte offset
# ---------------------------------------------------------------------------

class TestTruncatedTail(unittest.TestCase):
    def test_cut_inside_key_literals_is_eof(self):
        """Cuts inside the fixed seq/data key literals are a short read,
        not corruption."""
        full = outer_record(5, b"x" * 8)
        seq_key_end = 1 + 4
        data_key_start = full.index(b"\x64data")
        for cut in list(range(2, seq_key_end)) + list(range(data_key_start + 1, data_key_start + 5)):
            with self.subTest(cut=cut):
                with self.assertRaises(EOFError):
                    _read_raw_record(BytesIO(full[:cut]))

    def test_every_cut_of_a_record_is_eof(self):
        full = outer_record(0x1234, b"payload-bytes")
        for cut in range(1, len(full)):
            with self.subTest(cut=cut):
                with self.assertRaises(EOFError):
                    _read_raw_record(BytesIO(full[:cut]))

    def test_wrong_seq_key_still_value_error(self):
        with self.assertRaisesRegex(ValueError, "seq key"):
            _read_raw_record(BytesIO(b"\xa2\x63foo\x01\x64data\x40"))

    def test_wrong_data_key_still_value_error_with_full_key(self):
        with self.assertRaisesRegex(ValueError, "data key"):
            _read_raw_record(BytesIO(b"\xa2\x63seq\x01\x64dat!\x40"))

    def test_decode_file_with_truncated_final_record(self):
        """N good records plus a final record cut at every offset yields
        exactly N rows and never spins."""
        t0 = datetime(2026, 9, 28, 12, 0, 0, tzinfo=timezone.utc)
        base = int(t0.timestamp())

        def rec(seq):
            ch = {"out": 1.0, "cen": 2.0, "in": 3.0, "status": "good"}
            inner = {"type": "capSense", "ts": base + seq, "left": dict(ch), "right": dict(ch)}
            return outer_record(seq, cbor2.dumps(inner))

        good_count = 5
        good = b"".join(rec(i) for i in range(good_count))
        last = rec(good_count)
        start, end = t0 - timedelta(hours=1), t0 + timedelta(hours=1)

        def timeout(*_):
            raise TimeoutError("decode did not terminate")

        use_alarm = hasattr(signal, "SIGALRM")
        if use_alarm:
            old = signal.signal(signal.SIGALRM, timeout)
        else:
            self.skipTest("SIGALRM unavailable")
        try:
            with tempfile.TemporaryDirectory() as tmp:
                path = os.path.join(tmp, "trunc.RAW")
                for cut in range(1, len(last)):
                    with open(path, "wb") as fh:
                        fh.write(good + last[:cut])
                    data = {"capSense": []}
                    signal.alarm(5)
                    try:
                        _decode_cbor_file(path, data, start, end, "left", 1)
                    finally:
                        signal.alarm(0)
                    self.assertEqual(len(data["capSense"]), good_count, "cut=%d" % cut)
        finally:
            signal.signal(signal.SIGALRM, old)


# ---------------------------------------------------------------------------
# 5. Existing helpers still work
# ---------------------------------------------------------------------------

class TestExistingHelpers(unittest.TestCase):
    def test_decode_piezo_data(self):
        raw = np.array([1, 2, 3], dtype=np.int32).tobytes()
        arr = _decode_piezo_data(raw)
        np.testing.assert_array_equal(arr, [1, 2, 3])

    def test_load_piezo_row(self):
        payload = {
            "type": "piezo-dual",
            "left1": np.array([1, 2], dtype=np.int32).tobytes(),
            "right1": np.array([3, 4], dtype=np.int32).tobytes(),
        }
        load_piezo_row(payload, "left")
        self.assertIsInstance(payload["left1"], np.ndarray)
        np.testing.assert_array_equal(payload["left1"], [1, 2])

    def test_delete_other_side(self):
        payload = {
            "type": "piezo-dual",
            "left1": 1,
            "left2": 2,
            "right1": 3,
            "right2": 4,
        }
        _delete_other_side(payload, "left", sensor_count=2)
        self.assertNotIn("right1", payload)
        self.assertNotIn("right2", payload)
        self.assertIn("left1", payload)
        self.assertIn("left2", payload)


if __name__ == "__main__":
    unittest.main()
