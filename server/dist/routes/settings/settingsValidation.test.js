import assert from 'node:assert/strict';
import { describe, it, before, beforeEach, after, mock } from 'node:test';
import { mkdtempSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import express from 'express';
import moment from 'moment-timezone';
import { defaultFeatures } from '../../db/settingsSchema.js';
// Isolated DATA_FOLDER, set before the dynamic imports (config.ts reads it at
// import time). Same pattern as jobs/scheduleOverride.test.ts.
const dataFolder = mkdtempSync(path.join(tmpdir(), 'nightstand-settings-validation-'));
mkdirSync(path.join(dataFolder, 'lowdb'));
process.env.DATA_FOLDER = `${dataFolder}/`;
process.env.ENV = 'local';
// A pause with an end reads the Pod; there is none here.
mock.module(new URL('../../jobs/pauseHold.js', import.meta.url).href, {
    namedExports: { holdForPause: async () => { }, endPauseHold: async () => { }, pauseHoldUntil: () => undefined },
});
const journalSyncs = [];
mock.module(new URL('../../jobs/journalStorage.js', import.meta.url).href, {
    namedExports: { syncJournalStorage: async (inMemory) => { journalSyncs.push(inMemory); } },
});
const commitSyncs = [];
mock.module(new URL('../../jobs/flashCommit.js', import.meta.url).href, {
    namedExports: { syncFlashCommit: async (long) => { commitSyncs.push(long); } },
});
let bedReasons = [];
mock.module(new URL('../../jobs/bedInUse.js', import.meta.url).href, {
    namedExports: { bedInUseReasons: async () => bedReasons },
});
let rawSupported = true;
let rawSupportedCalls = 0;
const rawApplies = [];
let rawApplyFails = false;
let rawApplyWarning = null;
let rawApplyStopped = false;
class FirmwareNotRestartedError extends Error {
}
let rawUndone = true;
let rawUndoCalls = 0;
let lastOff = null;
mock.module(new URL('../../jobs/rawInMemory.js', import.meta.url).href, {
    namedExports: {
        rawInMemorySupported: async () => { rawSupportedCalls++; return rawSupported; },
        rawInMemoryBlocker: async () => (rawSupported === null ? undefined : rawSupported ? null : 'waiting'),
        applyRawInMemory: async (on) => {
            rawApplies.push(on);
            if (rawApplyFails)
                throw new Error('script failed');
            if (rawApplyStopped)
                throw new FirmwareNotRestartedError('Keep raw sensor data in memory is off, but the firmware did not start again.');
            return rawApplyWarning;
        },
        readLastOff: () => lastOff,
        clearLastOff: () => { lastOff = null; },
        undoFailedEnable: async () => { rawUndoCalls++; return rawUndone; },
        FirmwareNotRestartedError,
    },
});
let settingsRouter;
let rawInMemoryRouter;
let updateServices;
let server;
let baseUrl;
before(async () => {
    ({ default: settingsRouter } = await import('./settings.js'));
    ({ updateServices } = await import('../../db/services.js'));
    const app = express();
    app.use(express.json());
    app.use(settingsRouter);
    ({ default: rawInMemoryRouter } = await import('../rawInMemory/rawInMemory.js'));
    app.use('/rawInMemory', rawInMemoryRouter);
    server = createServer(app);
    await new Promise((resolve) => server.listen(0, resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
    await new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
    });
});
const postSettings = async (body) => {
    const res = await fetch(`${baseUrl}/settings`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
};
const futureIso = () => moment().add(1, 'hour').format();
const postAlarmOverride = (timeOverride, expiresAt = futureIso()) => postSettings({
    left: { scheduleOverrides: { alarm: { disabled: false, timeOverride, expiresAt } } },
});
describe('POST /settings alarm timeOverride validation', () => {
    it('rejects an out-of-range HH:mm alarm timeOverride', async () => {
        const res = await postAlarmOverride('25:00');
        assert.equal(res.status, 400, `expected 400, got ${res.status}`);
    });
    it('rejects a non-time alarm timeOverride', async () => {
        const res = await postAlarmOverride('tomorrow morning');
        assert.equal(res.status, 400, `expected 400, got ${res.status}`);
    });
    it('accepts a valid HH:mm alarm timeOverride', async () => {
        const res = await postAlarmOverride('07:00');
        assert.equal(res.status, 200, `expected 200, got ${res.status}: ${JSON.stringify(res.body)}`);
    });
    it('accepts an empty timeOverride, which is how the UI clears an override', async () => {
        const res = await postAlarmOverride('', '');
        assert.equal(res.status, 200, `expected 200, got ${res.status}: ${JSON.stringify(res.body)}`);
    });
});
describe('POST /settings expiresAt validation', () => {
    it('rejects a non-parseable alarm expiresAt', async () => {
        const res = await postAlarmOverride('07:00', 'not a date');
        assert.equal(res.status, 400, `expected 400, got ${res.status}`);
    });
    it('rejects a non-parseable temperature schedule expiresAt', async () => {
        const res = await postSettings({
            left: { scheduleOverrides: { temperatureSchedules: { disabled: true, expiresAt: 'soon' } } },
        });
        assert.equal(res.status, 400, `expected 400, got ${res.status}`);
    });
    it('accepts the offset-bearing ISO string the server itself writes', async () => {
        const res = await postSettings({
            left: { scheduleOverrides: { temperatureSchedules: { disabled: true, expiresAt: futureIso() } } },
        });
        assert.equal(res.status, 200, `expected 200, got ${res.status}: ${JSON.stringify(res.body)}`);
    });
});
describe('POST /settings one-off alarm fireAt validation', () => {
    const oneOffAlarm = (fireAt) => postSettings({
        left: {
            oneOffAlarm: {
                enabled: true, fireAt, vibrationIntensity: 50, vibrationPattern: 'rise', duration: 60,
            },
        },
    });
    it('rejects a non-ISO fireAt', async () => {
        const res = await oneOffAlarm('whenever');
        assert.equal(res.status, 400, `expected 400, got ${res.status}`);
    });
    it('rejects an HH:mm fireAt, which is not a datetime', async () => {
        const res = await oneOffAlarm('07:00');
        assert.equal(res.status, 400, `expected 400, got ${res.status}`);
    });
    it('accepts an ISO fireAt', async () => {
        const res = await oneOffAlarm(futureIso());
        assert.equal(res.status, 200, `expected 200, got ${res.status}: ${JSON.stringify(res.body)}`);
    });
    it('accepts an empty fireAt, the stored unset value', async () => {
        const res = await oneOffAlarm('');
        assert.equal(res.status, 200, `expected 200, got ${res.status}: ${JSON.stringify(res.body)}`);
    });
});
describe('POST /settings rawArchiveRetentionDays', () => {
    it('writes the archiver conf when the retention changes', async () => {
        const res = await postSettings({ rawArchiveRetentionDays: 7 });
        assert.equal(res.status, 200, `expected 200, got ${res.status}: ${JSON.stringify(res.body)}`);
        assert.equal(readFileSync(path.join(dataFolder, 'raw-archive.conf'), 'utf8'), 'RETENTION_HOURS=168\n');
    });
    for (const days of [0, 61, 2.5]) {
        it(`rejects ${days} days`, async () => {
            const res = await postSettings({ rawArchiveRetentionDays: days });
            assert.equal(res.status, 400, `expected 400, got ${res.status}`);
        });
    }
});
describe('POST /settings features.journalInMemory', () => {
    it('syncs the journal drop-in only when the switch is in the update', async () => {
        journalSyncs.length = 0;
        assert.equal((await postSettings({ features: { journalInMemory: true } })).status, 200);
        assert.equal((await postSettings({ features: { coverButtons: false } })).status, 200);
        assert.equal((await postSettings({ features: { journalInMemory: false } })).status, 200);
        assert.deepEqual(journalSyncs, [true, false]);
    });
});
describe('POST /settings features.coverAutoRestore', () => {
    it('is off by default', () => {
        assert.equal(defaultFeatures.coverAutoRestore, false);
    });
    it('accepts the switch and rejects a non-boolean', async () => {
        assert.equal((await postSettings({ features: { coverAutoRestore: true } })).status, 200);
        assert.equal((await postSettings({ features: { coverAutoRestore: false } })).status, 200);
        assert.equal((await postSettings({ features: { coverAutoRestore: 'yes' } })).status, 400);
    });
});
describe('POST /settings features.longFlashCommit', () => {
    it('is off by default and syncs the mount only when the switch is in the update', async () => {
        assert.equal(defaultFeatures.longFlashCommit, false);
        commitSyncs.length = 0;
        assert.equal((await postSettings({ features: { longFlashCommit: true } })).status, 200);
        assert.equal((await postSettings({ features: { coverButtons: false } })).status, 200);
        assert.equal((await postSettings({ features: { longFlashCommit: false } })).status, 200);
        assert.deepEqual(commitSyncs, [true, false]);
    });
});
describe('POST /settings features.targetTemperatureLabels', () => {
    it('is off by default', () => {
        assert.equal(defaultFeatures.targetTemperatureLabels, false);
    });
    it('accepts the switch and rejects a non-boolean', async () => {
        assert.equal((await postSettings({ features: { targetTemperatureLabels: true } })).status, 200);
        assert.equal((await postSettings({ features: { targetTemperatureLabels: 'yes' } })).status, 400);
    });
});
describe('POST /settings schedule pause', () => {
    const pause = (side, active, expiresAt) => postSettings({ [side]: { scheduleOverrides: { pause: { active, expiresAt } } } });
    beforeEach(async () => {
        await postSettings({
            left: { awayMode: false, scheduleOverrides: { pause: { active: false, expiresAt: '' } } },
            right: { awayMode: false, scheduleOverrides: { pause: { active: false, expiresAt: '' } } },
        });
    });
    it('saves a pause that ends tomorrow', async () => {
        const expiresAt = moment().add(1, 'day').format();
        const res = await pause('left', true, expiresAt);
        assert.equal(res.status, 200, `expected 200, got ${res.status}: ${JSON.stringify(res.body)}`);
        assert.deepEqual(res.body.left.scheduleOverrides.pause, { active: true, expiresAt });
        assert.deepEqual(res.body.right.scheduleOverrides.pause, { active: false, expiresAt: '' });
    });
    it('saves a pause until resumed', async () => {
        const res = await pause('left', true, '');
        assert.equal(res.status, 200, `expected 200, got ${res.status}: ${JSON.stringify(res.body)}`);
    });
    it('rejects an end in the past', async () => {
        const res = await pause('left', true, moment().subtract(1, 'minute').format());
        assert.equal(res.status, 400);
        assert.equal(res.body.error, 'Choose a pause end time in the future');
    });
    it('rejects an end more than 14 days away', async () => {
        const res = await pause('left', true, moment().add(15, 'days').format());
        assert.equal(res.status, 400);
        assert.equal(res.body.error, 'A pause can end at most 14 days from now');
    });
    it('rejects an end that is not a datetime', async () => {
        const res = await pause('left', true, 'tomorrow');
        assert.equal(res.status, 400);
    });
    it('rejects pausing a side in away mode and keeps the stored pause', async () => {
        await postSettings({ left: { awayMode: true } });
        const res = await pause('left', true, '');
        assert.equal(res.status, 400);
        assert.equal(res.body.error, 'Turn off away mode before pausing this side\'s schedule');
        const after = await postSettings({});
        assert.deepEqual(after.body.left.scheduleOverrides.pause, { active: false, expiresAt: '' });
    });
    it('resumes a side even while it is away', async () => {
        await pause('left', true, '');
        await postSettings({ left: { awayMode: true } });
        const res = await pause('left', false, '');
        assert.equal(res.status, 200, `expected 200, got ${res.status}: ${JSON.stringify(res.body)}`);
    });
    it('accepts a bare active flag and rejects a non-boolean one', async () => {
        const ok = await postSettings({ left: { scheduleOverrides: { pause: { active: true } } } });
        assert.equal(ok.status, 200, `expected 200, got ${ok.status}: ${JSON.stringify(ok.body)}`);
        const bad = await postSettings({ left: { scheduleOverrides: { pause: { active: 'yes' } } } });
        assert.equal(bad.status, 400);
    });
    it('does not store unknown keys inside the pause', async () => {
        const res = await postSettings({
            left: { scheduleOverrides: { pause: { active: true, expiresAt: '', note: 'x' } } },
        });
        assert.equal(res.status, 200, `expected 200, got ${res.status}: ${JSON.stringify(res.body)}`);
        assert.deepEqual(res.body.left.scheduleOverrides.pause, { active: true, expiresAt: '' });
    });
});
describe('POST /settings features.rhythms', () => {
    it('starts on for a new install and leaves turning it on or off to the Rhythms routes', async () => {
        const before = await fetch(`${baseUrl}/settings`).then(res => res.json());
        assert.equal(before.features.rhythms, true);
        const res = await postSettings({ features: { rhythms: false } });
        assert.equal(res.status, 409, `expected 409, got ${res.status}: ${JSON.stringify(res.body)}`);
        assert.equal((await postSettings({ features: { rhythms: true } })).status, 200);
        assert.equal((await postSettings({ features: { futureFeature: true } })).status, 400);
        assert.equal((await postSettings({ features: { rhythms: 'yes' } })).status, 400);
    });
});
describe('POST /settings tap gestures', () => {
    it('replaces a gesture instead of keeping fields of its previous action', async () => {
        await postSettings({ right: { taps: { doubleTap: {
                        type: 'alarm', behavior: 'snooze', snoozeDuration: 300, inactiveAlarmBehavior: 'none',
                    } } } });
        const res = await postSettings({ right: { taps: { doubleTap: { type: 'temperature', change: 'increment', amount: 3 } } } });
        assert.equal(res.status, 200);
        assert.deepEqual(res.body.right.taps.doubleTap, { type: 'temperature', change: 'increment', amount: 3 });
    });
    it('saves a gesture that sets a temperature', async () => {
        const res = await postSettings({ left: { taps: { quadTap: { type: 'set_temperature', temperatureF: 78 } } } });
        assert.equal(res.status, 200);
        assert.deepEqual(res.body.left.taps.quadTap, { type: 'set_temperature', temperatureF: 78 });
    });
    it('keeps the stored boost temperature when a patch sends only the boost length', async () => {
        await postSettings({ left: { taps: { logoDouble: { temperatureF: 60, minutes: 0 } } } });
        const res = await postSettings({ left: { taps: { logoDouble: { minutes: 5 } } } });
        assert.equal(res.status, 200);
        assert.deepEqual(res.body.left.taps.logoDouble, { temperatureF: 60, minutes: 5 });
    });
    it('still replaces a gesture whole next to the boost', async () => {
        await postSettings({ left: { taps: { quadTap: { type: 'base_control', behavior: 'toggle_preset' } } } });
        const res = await postSettings({ left: { taps: { quadTap: { type: 'set_temperature', temperatureF: 70 } } } });
        assert.equal(res.status, 200);
        assert.deepEqual(res.body.left.taps.quadTap, { type: 'set_temperature', temperatureF: 70 });
    });
    for (const logoDouble of [{ minutes: 11 }, { minutes: 2.5 }, { temperatureF: 54 }, { temperatureF: 111 }]) {
        it(`refuses a boost of ${JSON.stringify(logoDouble)}`, async () => {
            const res = await postSettings({ left: { taps: { logoDouble } } });
            assert.equal(res.status, 400);
        });
    }
    for (const temperatureF of [54, 111, 78.5, undefined]) {
        it(`refuses a set temperature of ${temperatureF}`, async () => {
            const res = await postSettings({ left: { taps: { quadTap: { type: 'set_temperature', temperatureF } } } });
            assert.equal(res.status, 400);
        });
    }
});
describe('POST /settings features.rawInMemory', () => {
    const natsSource = {
        source: 'NATS', stream: 'rawmem', storage: 'memory', firstMessageAt: null, bytes: 0,
        rawFolder: null, rawFileSeconds: null, checkedAt: '2026-12-02T09:59:30+00:00',
    };
    const setNats = (on) => updateServices((draft) => {
        if (on)
            draft.biometrics.sensorSource = natsSource;
        else
            delete draft.biometrics.sensorSource;
        delete draft.biometrics.natsFound;
    });
    const flag = async () => (await (await fetch(`${baseUrl}/settings`)).json()).features.rawInMemory;
    beforeEach(async () => {
        bedReasons = [];
        rawSupported = true;
        rawSupportedCalls = 0;
        rawApplies.length = 0;
        rawApplyFails = false;
        rawApplyWarning = null;
        rawApplyStopped = false;
        rawUndone = true;
        rawUndoCalls = 0;
        lastOff = null;
        await setNats(false);
        await postSettings({ features: { rawInMemory: false } });
        rawApplies.length = 0;
    });
    it('refuses while a side is on', async () => {
        bedReasons = ['left-on'];
        const res = await postSettings({ features: { rawInMemory: true } });
        assert.equal(res.status, 409);
        assert.equal(res.body.error, 'Turn both sides off first.');
        assert.equal(await flag(), false);
        assert.deepEqual(rawApplies, []);
    });
    it('says the bed state is unknown instead of asking to turn sides off', async () => {
        bedReasons = ['status-unknown', 'left-on'];
        const res = await postSettings({ features: { rawInMemory: true } });
        assert.equal(res.status, 409);
        assert.equal(res.body.error, "Could not read the bed's state. Try again.");
        assert.equal(await flag(), false);
    });
    it('refuses when an alarm is due soon', async () => {
        bedReasons = ['alarm-soon'];
        const res = await postSettings({ features: { rawInMemory: true } });
        assert.equal(res.status, 409);
        assert.equal(res.body.error, 'An alarm is due within 15 minutes. Try again after it.');
        assert.equal(await flag(), false);
    });
    it('turns on and clears the last turn-off note', async () => {
        lastOff = { at: '2026-12-01T00:00:00Z', reason: 'x' };
        assert.equal((await postSettings({ features: { rawInMemory: true } })).status, 200);
        assert.deepEqual(rawApplies, [true]);
        assert.equal(await flag(), true);
        assert.equal(lastOff, null);
    });
    it('refuses a change that carries any other setting', async () => {
        const res = await postSettings({ features: { rawInMemory: true, coverButtons: false } });
        assert.equal(res.status, 400);
        assert.equal(res.body.error, 'Change keeping raw sensor data in memory on its own.');
        const other = await postSettings({ features: { rawInMemory: true }, rawArchiveRetentionDays: 5 });
        assert.equal(other.status, 400);
        assert.deepEqual(rawApplies, []);
        assert.equal(await flag(), false);
    });
    it('refuses a Pod that cannot do it', async () => {
        rawSupported = false;
        const res = await postSettings({ features: { rawInMemory: true } });
        assert.equal(res.status, 409);
        assert.equal(res.body.error, 'This Pod cannot keep raw sensor data in memory.');
        assert.deepEqual(rawApplies, []);
    });
    it('saves the switch off and passes on what stayed in memory', async () => {
        assert.equal((await postSettings({ features: { rawInMemory: true } })).status, 200);
        rawApplyWarning = 'Raw sensor data is back on flash, but some RAW files could not be copied out of memory.';
        const res = await postSettings({ features: { rawInMemory: false } });
        assert.equal(res.status, 200);
        assert.equal(res.body.warning, rawApplyWarning);
        assert.equal(await flag(), false);
    });
    it('saves the switch off and says so when the firmware did not start again', async () => {
        assert.equal((await postSettings({ features: { rawInMemory: true } })).status, 200);
        lastOff = { at: '2026-12-01T00:00:00Z', reason: 'x' };
        rawApplyStopped = true;
        const res = await postSettings({ features: { rawInMemory: false } });
        assert.equal(res.status, 500);
        assert.equal(res.body.error, 'Keep raw sensor data in memory is off, but the firmware did not start again.');
        assert.equal(await flag(), false);
        assert.equal(lastOff, null);
    });
    it('keeps the switch off when the script fails', async () => {
        rawApplyFails = true;
        const res = await postSettings({ features: { rawInMemory: true } });
        assert.ok(res.status >= 400);
        assert.equal(res.body.error, 'Could not keep raw sensor data in memory. The firmware was started the usual way.');
        assert.equal(await flag(), false);
        assert.equal(rawUndoCalls, 1);
    });
    it('does not claim the usual start when a failed turn-on could not be undone', async () => {
        rawApplyFails = true;
        rawUndone = false;
        const res = await postSettings({ features: { rawInMemory: true } });
        assert.ok(res.status >= 400);
        assert.equal(res.body.error, 'Could not keep raw sensor data in memory. Run raw_in_memory.sh disable over SSH for details.');
        assert.equal(await flag(), false);
    });
    it('refuses on NATS firmware before asking the Pod', async () => {
        await setNats(true);
        const res = await postSettings({ features: { rawInMemory: true } });
        assert.equal(res.status, 409);
        assert.equal(res.body.error, 'Not available on this firmware yet.');
        assert.equal(rawSupportedCalls, 0);
        assert.deepEqual(rawApplies, []);
        assert.equal(await flag(), false);
    });
    it('still turns off on NATS firmware and drops the last turn-off note', async () => {
        assert.equal((await postSettings({ features: { rawInMemory: true } })).status, 200);
        await setNats(true);
        rawApplies.length = 0;
        lastOff = { at: '2026-12-01T00:00:00Z', reason: 'x' };
        assert.equal((await postSettings({ features: { rawInMemory: false } })).status, 200);
        assert.deepEqual(rawApplies, [false]);
        assert.equal(lastOff, null);
        assert.equal(await flag(), false);
    });
    it('reports support, why not, NATS and the last turn-off', async () => {
        const get = async () => (await fetch(`${baseUrl}/rawInMemory`)).json();
        assert.deepEqual(await get(), { supported: true, reason: null, natsFound: false, lastOff: null });
        rawSupported = false;
        assert.deepEqual(await get(), { supported: false, reason: 'waiting', natsFound: false, lastOff: null });
        rawSupported = true;
        await setNats(true);
        assert.equal((await get()).natsFound, true);
    });
});
//# sourceMappingURL=settingsValidation.test.js.map