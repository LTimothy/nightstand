import assert from 'node:assert/strict';
import { it } from 'node:test';
import { natsFound, sensorSourceStatus } from './sensorSource.js';
const now = Date.parse('2026-12-02T10:00:00Z');
const base = { source: 'RAW', stream: null, storage: null, firstMessageAt: null, bytes: null,
    rawFolder: null, rawFileSeconds: null, natsFound: false, checkedAt: '2026-12-02T09:59:30+00:00' };
it('describes a NATS stream by what it reads', () => {
    const status = sensorSourceStatus({ ...base, source: 'NATS', stream: 'rawmem', storage: 'memory',
        firstMessageAt: '2026-12-02T08:00:00Z', bytes: 125_829_120, natsFound: true }, now);
    assert.deepEqual(status, { name: 'Sensor source', status: 'healthy', description: 'Where sleep tracking reads sensor data from',
        message: 'Reads sensor data from NATS.\nNATS stream: rawmem. Storage: memory. Holds 120.0 MB, oldest message 2 hours old.',
        timestamp: '2026-12-02T09:59:30+00:00' });
});
it('describes RAW files by folder and how often a new one starts', () => {
    assert.equal(sensorSourceStatus({ ...base, rawFolder: '/persistent', rawFileSeconds: 900 }, now).message, 'Reads sensor data from RAW files in /persistent.\nA new RAW file about every 15 minutes.');
    assert.equal(sensorSourceStatus({ ...base, rawFolder: '/persistent', rawFileSeconds: 60 }, now).message, 'Reads sensor data from RAW files in /persistent.\nA new RAW file about every minute.');
});
it('lists a connected NATS stream while it reads RAW files', () => {
    const both = { ...base, stream: 'raw', storage: 'file', firstMessageAt: null, bytes: 0, rawFolder: '/persistent' };
    assert.equal(sensorSourceStatus(both, now).message, 'Reads sensor data from RAW files in /persistent.\n'
        + 'NATS stream: raw. Storage: file. Holds no messages.\nToo few RAW files to tell how often a new one starts.');
    assert.equal(sensorSourceStatus({ ...base, source: 'NATS', stream: 'rawmem' }, now).message, 'Reads sensor data from NATS.\nNATS stream: rawmem. Its details could not be read.');
});
it('finds NATS whenever a stream is named', () => {
    assert.equal(natsFound({ sensorSource: { ...base, stream: 'raw', rawFolder: '/persistent' } }), true);
    assert.equal(natsFound({ sensorSource: base }), false);
    assert.equal(natsFound({}), false);
    assert.equal(natsFound(undefined), false);
    assert.equal(natsFound(null), false);
});
it('finds NATS from its files on the Pod while no NATS session is up', () => {
    assert.equal(natsFound({ sensorSource: { ...base, rawFolder: '/persistent', natsFound: true } }), true);
});
it('finds NATS from the saved flag after a restart, before the stream reports', () => {
    assert.equal(natsFound({ natsFound: true }), true);
    assert.equal(natsFound({ natsFound: true, sensorSource: base }), true);
});
//# sourceMappingURL=sensorSource.test.js.map