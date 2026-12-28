import assert from 'node:assert/strict';
import { after, afterEach, beforeEach, describe, it, mock } from 'node:test';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const folder = mkdtempSync(path.join(tmpdir(), 'nightstand-retarget-on-save-'));
mkdirSync(path.join(folder, 'lowdb'));
process.env.DATA_FOLDER = `${folder}/`;
process.env.ENV = 'local';
const updates = [];
const status = { left: { isOn: true }, right: { isOn: true } };
mock.module(new URL('../routes/deviceStatus/updateDeviceStatus.js', import.meta.url).href, {
    namedExports: { updateDeviceStatus: async (value) => { updates.push(value); } },
});
mock.module(new URL('../8sleep/frankenServer.js', import.meta.url).href, {
    namedExports: {
        FrankenCommandTimeoutError: class extends Error {
        },
        connectFrankenWithin: async () => ({ getDeviceStatus: async () => status }),
        getDeviceStatusCoalesced: async () => status,
        isFrankenConnected: () => true,
    },
});
const boosted = new Set();
const realBoost = await import('../8sleep/boost.js');
mock.module(new URL('../8sleep/boost.js', import.meta.url).href, {
    namedExports: { ...realBoost, isBoosting: (side) => boosted.has(side) },
});
let smartGate = 'run';
const realCurve = await import('./rhythms/curveController.js');
mock.module(new URL('./rhythms/curveController.js', import.meta.url).href, {
    namedExports: { ...realCurve, smartTemperatureGate: () => smartGate },
});
const { default: settingsDB } = await import('../db/settings.js');
const { default: schedulesDB } = await import('../db/schedules.js');
const { loadRhythms } = await import('../db/rhythms.js');
const { activation } = await import('./rhythms/activation.js');
const { engineActivation, setEngineActivation } = await import('./scheduleQueries.js');
mock.module(new URL('./jobScheduler.js', import.meta.url).href, {
    namedExports: {
        setupJobs: async () => setEngineActivation(activation(settingsDB.data, await loadRhythms(), schedulesDB.data)),
    },
});
const { everyNight, testNight, testRhythmsDB } = await import('./rhythms/testSupport.js');
const { default: schedulesRouter } = await import('../routes/schedules/schedules.js');
const { default: rhythmsRouter } = await import('../routes/rhythms/rhythms.js');
// Sunday 23:30 UTC: the 23:00 row (70 F) is in effect.
const now = Date.parse('2026-10-04T23:30:00Z');
const night = (temperatures, alarms = ['06:30']) => testNight('22:00', '07:00', { temperatures, alarms });
const TONIGHT = { '23:00': 70, '02:00': 66 };
async function post(router, url, body) {
    // GET comes first, then POST.
    const handler = router.stack.filter(layer => layer.route?.path === url)[1]?.route?.stack[0].handle;
    assert.ok(handler);
    let code = 200;
    const res = { status(next) { code = next; return res; }, json() { return res; } };
    await handler({ body }, res, () => { });
    assert.equal(code, 200);
}
const saveWeekly = (day, schedule) => post(schedulesRouter, '/schedules', { left: { [day]: schedule } });
beforeEach(async () => {
    mock.timers.enable({ apis: ['Date'], now });
    updates.length = 0;
    boosted.clear();
    smartGate = 'run';
    status.left.isOn = status.right.isOn = true;
    settingsDB.data.timeZone = 'UTC';
    settingsDB.data.features.rhythms = false;
    for (const side of ['left', 'right']) {
        settingsDB.data[side].awayMode = false;
        settingsDB.data[side].scheduleOverrides = {
            pause: { active: false, expiresAt: '' },
            temperatureSchedules: { disabled: false, expiresAt: '' },
            alarm: { disabled: false, expiresAt: '', timeOverride: '' },
        };
        for (const day of Object.keys(schedulesDB.data[side])) {
            schedulesDB.data[side][day] = night(TONIGHT);
        }
    }
    await settingsDB.write();
    await schedulesDB.write();
    setEngineActivation({ active: false, reason: 'flag-off' });
});
afterEach(() => { mock.timers.reset(); });
after(() => rmSync(folder, { recursive: true, force: true }));
describe('weekly save during a sleep', () => {
    it('moves the on side to the changed row in effect, once, without isOn', async () => {
        await saveWeekly('sunday', night({ '23:00': 68, '02:00': 66 }));
        assert.deepEqual(updates, [{ left: { targetTemperatureF: 68 } }]);
    });
    it('applies a new row at a time already past when it is now in effect', async () => {
        await saveWeekly('sunday', night({ ...TONIGHT, '23:15': 64 }));
        assert.deepEqual(updates, [{ left: { targetTemperatureF: 64 } }]);
    });
    it('sends nothing for an alarm only save, another day or an unchanged save', async () => {
        await saveWeekly('sunday', night(TONIGHT, ['06:00']));
        await saveWeekly('monday', night({ '23:00': 60 }));
        await saveWeekly('sunday', night(TONIGHT));
        assert.deepEqual(updates, []);
    });
    const blocked = {
        'a manual change hold': () => {
            settingsDB.data.left.scheduleOverrides.temperatureSchedules = { disabled: true, expiresAt: '2026-10-05T06:00:00Z' };
        },
        'a pause': () => { settingsDB.data.left.scheduleOverrides.pause = { active: true, expiresAt: '2026-10-05T06:00:00Z' }; },
        'away mode': () => { settingsDB.data.left.awayMode = true; },
        'a boost': () => { boosted.add('left'); },
        'a side that is off': () => { status.left.isOn = false; },
    };
    for (const [name, arrange] of Object.entries(blocked)) {
        it(`sends nothing during ${name}`, async () => {
            await arrange();
            await settingsDB.write();
            await saveWeekly('sunday', night({ '23:00': 68, '02:00': 66 }));
            assert.deepEqual(updates, []);
        });
    }
});
describe('Rhythms save during a sleep', () => {
    async function startRhythms(rhythms = everyNight(night(TONIGHT))) {
        settingsDB.data.features.rhythms = true;
        await settingsDB.write();
        writeFileSync(path.join(folder, 'lowdb', 'rhythmsDB.json'), JSON.stringify(testRhythmsDB(schedulesDB.data, rhythms)));
        setEngineActivation(activation(settingsDB.data, await loadRhythms(), schedulesDB.data));
        assert.ok(engineActivation().active);
    }
    const smartNight = (baseLevel) => {
        const rhythms = everyNight(night(TONIGHT));
        const rhythm = rhythms.rhythms['every-night'];
        rhythm.temperatureMode = 'smart';
        rhythm.smart = { ...rhythm.smart, baseLevel };
        return rhythms;
    };
    it('moves the on side to an edited set point in effect', async () => {
        await startRhythms();
        await post(rhythmsRouter, '/rhythms', { left: everyNight(night({ '23:00': 67, '02:00': 66 })) });
        assert.deepEqual(updates, [{ left: { targetTemperatureF: 67 } }]);
    });
    it('sends nothing for an unchanged save', async () => {
        await startRhythms();
        await post(rhythmsRouter, '/rhythms', { left: everyNight(night(TONIGHT)) });
        assert.deepEqual(updates, []);
    });
    it('follows the Smart Schedule gate', async () => {
        await startRhythms(smartNight(0));
        await post(rhythmsRouter, '/rhythms', { left: smartNight(-3) });
        assert.equal(updates.length, 1);
        updates.length = 0;
        smartGate = 'hold';
        await post(rhythmsRouter, '/rhythms', { left: smartNight(3) });
        assert.deepEqual(updates, []);
    });
    it('moves the side when a weekly save hands tonight back to the weekly schedule', async () => {
        await startRhythms();
        await saveWeekly('sunday', night({ '23:00': 68, '02:00': 66 }));
        assert.equal(engineActivation().active, false);
        assert.deepEqual(updates, [{ left: { targetTemperatureF: 68 } }]);
    });
});
//# sourceMappingURL=retargetOnSave.test.js.map