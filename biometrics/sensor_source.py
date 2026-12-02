"""What the live stream reads sensor data from, for System status. Reads only."""
import glob
import json
import os
import statistics
from datetime import datetime, timezone

INFO_TIMEOUT = 2.0
RAW_GAPS = 5  # finished files whose spacing is read
NATS_UNIT_FILES = tuple(os.path.join(folder, 'nats-server.service')
                        for folder in ('/etc/systemd/system', '/lib/systemd/system', '/usr/lib/systemd/system'))
# Sticky so a failed or slow NATS session never hides NATS once it was seen.
_nats_seen = False


def raw_file_seconds(folder):
    """Median seconds between the newest finished RAW files, or None below three of them."""
    try:
        times = sorted(os.path.getmtime(path) for path in glob.glob(os.path.join(folder, '*.RAW'))
                       if os.path.basename(path) != 'SEQNO.RAW')
    except OSError:
        return None
    finished = times[:-1][-RAW_GAPS:]  # the newest is still being written
    if len(finished) < 3:
        return None
    return round(statistics.median(b - a for a, b in zip(finished, finished[1:])))


async def stream_details(connection, stream):
    # The reply JSON, because nats-py's StreamState drops first_ts.
    reply = await connection.request(f'$JS.API.STREAM.INFO.{stream}', b'', timeout=INFO_TIMEOUT)
    info = json.loads(reply.data)
    if 'error' in info:
        raise RuntimeError(f'NATS stream info failed: {info["error"]}')
    state = info.get('state') or {}
    return {
        'stream': stream,
        'storage': (info.get('config') or {}).get('storage'),
        'firstMessageAt': state['first_ts'][:19] + 'Z' if state.get('messages') else None,
        'bytes': state.get('bytes'),
    }


def _nats_found(raw_folder, nats):
    global _nats_seen
    if not _nats_seen:
        _nats_seen = (nats is not None
                      or (raw_folder is not None and os.path.isdir(os.path.join(raw_folder, 'jetstream')))
                      or any(os.path.exists(path) for path in NATS_UNIT_FILES))
    return _nats_seen


def sensor_source(source, raw_folder, nats=None):
    nats_keys = nats or {}
    return {
        'source': source,
        'stream': nats_keys.get('stream'),
        'storage': nats_keys.get('storage'),
        'firstMessageAt': nats_keys.get('firstMessageAt'),
        'bytes': nats_keys.get('bytes'),
        'rawFolder': raw_folder,
        'rawFileSeconds': raw_file_seconds(raw_folder) if raw_folder is not None else None,
        'natsFound': _nats_found(raw_folder, nats),
        'checkedAt': datetime.now(timezone.utc).isoformat(),
    }
