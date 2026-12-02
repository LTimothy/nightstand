"""What the live stream reports about its sensor source."""
import asyncio
import json
import logging
import os
import sys
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, call, patch

import pytest

HERE = os.path.dirname(__file__)
sys.path.insert(0, os.path.join(HERE, '..'))
sys.path.insert(0, HERE)
import get_logger as gl

gl._get_file_handler = lambda *args: logging.NullHandler()
for name in gl.LOGGER_NAMES:
    gl.get_logger(name)

import sensor_source


@pytest.fixture(autouse=True)
def no_nats_on_this_machine(tmp_path):
    with patch.object(sensor_source, 'NATS_UNIT_FILES', (str(tmp_path / 'units' / 'nats-server.service'),)), \
            patch.object(sensor_source, '_nats_seen', False):
        yield


def test_raw_file_seconds_is_the_median_gap_between_finished_files(tmp_path):
    t0 = 1_790_000_000
    for name, offset in [('a.RAW', 0), ('b.RAW', 900), ('c.RAW', 1800), ('d.RAW', 2700), ('e.RAW', 2760), ('SEQNO.RAW', 2765)]:
        path = tmp_path / name; path.write_bytes(b''); os.utime(path, (t0 + offset, t0 + offset))
    assert sensor_source.raw_file_seconds(str(tmp_path)) == 900


def test_raw_file_seconds_needs_three_finished_files(tmp_path):
    for name, offset in [('a.RAW', 0), ('b.RAW', 900), ('c.RAW', 1000)]:
        path = tmp_path / name; path.write_bytes(b''); os.utime(path, (offset + 1e9, offset + 1e9))
    assert sensor_source.raw_file_seconds(str(tmp_path)) is None
    assert sensor_source.raw_file_seconds(str(tmp_path / 'missing')) is None


def test_stream_details_reads_stream_info_only():
    reply = SimpleNamespace(data=json.dumps({'config': {'name': 'rawmem', 'storage': 'memory'},
        'state': {'messages': 10, 'bytes': 1048576, 'first_ts': '2026-12-02T08:00:00.123456789Z'}}).encode())
    connection = Mock(request=AsyncMock(return_value=reply))
    assert asyncio.run(sensor_source.stream_details(connection, 'rawmem')) == {
        'stream': 'rawmem', 'storage': 'memory', 'firstMessageAt': '2026-12-02T08:00:00Z', 'bytes': 1048576}
    assert connection.method_calls == [call.request('$JS.API.STREAM.INFO.rawmem', b'', timeout=2.0)]


def test_an_empty_stream_has_no_first_message():
    reply = SimpleNamespace(data=json.dumps({'config': {'storage': 'file'},
        'state': {'messages': 0, 'bytes': 0, 'first_ts': '0001-01-01T00:00:00Z'}}).encode())
    details = asyncio.run(sensor_source.stream_details(Mock(request=AsyncMock(return_value=reply)), 'raw'))
    assert details == {'stream': 'raw', 'storage': 'file', 'firstMessageAt': None, 'bytes': 0}


def test_an_error_reply_raises():
    reply = SimpleNamespace(data=json.dumps({'error': {'code': 404, 'description': 'stream not found'}}).encode())
    with pytest.raises(Exception):
        asyncio.run(sensor_source.stream_details(Mock(request=AsyncMock(return_value=reply)), 'raw'))


def test_sensor_source_always_sends_every_key(tmp_path):
    keys = {'source', 'stream', 'storage', 'firstMessageAt', 'bytes', 'rawFolder', 'rawFileSeconds', 'natsFound', 'checkedAt'}
    raw = sensor_source.sensor_source('RAW', str(tmp_path))
    assert set(raw) == keys and raw['stream'] is None and raw['rawFolder'] == str(tmp_path) and raw['rawFileSeconds'] is None
    assert raw['natsFound'] is False
    nats = sensor_source.sensor_source('NATS', None, {'stream': 'rawmem', 'storage': 'memory', 'firstMessageAt': None, 'bytes': 0})
    assert set(nats) == keys and nats['stream'] == 'rawmem' and nats['rawFolder'] is None and nats['rawFileSeconds'] is None
    assert nats['natsFound'] is True


def test_nats_storage_folder_finds_nats_while_the_session_is_down(tmp_path):
    (tmp_path / 'jetstream').mkdir()
    assert sensor_source.sensor_source('RAW', str(tmp_path))['natsFound'] is True


def test_nats_unit_file_finds_nats_while_the_session_is_down(tmp_path):
    unit = tmp_path / 'units' / 'nats-server.service'
    unit.parent.mkdir(); unit.write_text('')
    assert sensor_source.sensor_source('RAW', str(tmp_path))['natsFound'] is True


def test_nats_stays_found_once_seen(tmp_path):
    sensor_source.sensor_source('NATS', None, {'stream': 'raw', 'storage': None, 'firstMessageAt': None, 'bytes': None})
    assert sensor_source.sensor_source('RAW', str(tmp_path))['natsFound'] is True
