import assert from 'node:assert/strict';
import { after, beforeEach, describe, it, mock } from 'node:test';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import nodeSchedule from 'node-schedule';
const dataFolder = mkdtempSync(path.join(tmpdir(), 'nightstand-jobsched-start-'));
mkdirSync(path.join(dataFolder, 'lowdb'));
// An existing settings file, so Rhythms starts off as on an updated Pod.
writeFileSync(path.join(dataFolder, 'lowdb', 'settingsDB.json'), '{}');
process.env.DATA_FOLDER = `${dataFolder}/`;
process.env.ENV = 'local';
mock.module('chokidar', { defaultExport: { watch: () => ({ on: () => undefined }) } });
mock.module(new URL('./isSystemDateValid.js', import.meta.url).href, { namedExports: { isSystemDateValid: () => true } });
const sent = [];
mock.module(new URL('../8sleep/deviceApi.js', import.meta.url).href, {
    namedExports: {
        holdCommand: () => { },
        executeFunction: async (command, arg = 'empty') => {
            sent.push([command, typeof arg === 'function' ? arg() : arg]);
        },
    },
});
const status = { left: { isOn: false }, right: { isOn: false } };
let statusReads = 0;
const readStatus = async () => {
    statusReads++;
    return status;
};
mock.module(new URL('../8sleep/frankenServer.js', import.meta.url).href, {
    namedExports: {
        FrankenCommandTimeoutError: class extends Error {
        },
        isFrankenConnected: () => true,
        connectFrankenWithin: async () => ({ getDeviceStatus: readStatus }),
        getDeviceStatusCoalesced: readStatus,
    },
});
const { default: settingsDB } = await import('../db/settings.js');
const { default: schedulesDB } = await import('../db/schedules.js');
const { testNight } = await import('./rhythms/testSupport.js');
const cancelAll = () => Object.keys(nodeSchedule.scheduledJobs).forEach(name => nodeSchedule.cancelJob(name));
const POWER_ON = 'left-monday-22:00-power-on';
async function waitFor(done, what) {
    const deadline = performance.now() + 3_000;
    while (!done()) {
        if (performance.now() > deadline)
            assert.fail(`timed out waiting for ${what}`);
        await new Promise(resolve => setTimeout(resolve, 5));
    }
}
// A server start at `now`, a Monday night planned 22:00 to 07:00. Each start loads the scheduler afresh.
let starts = 0;
async function startAt(now) {
    mock.timers.enable({ apis: ['Date'], now: Date.parse(now) });
    await import(`./jobScheduler.js?start=${starts++}`);
    await waitFor(() => Boolean(nodeSchedule.scheduledJobs[POWER_ON]), 'the jobs');
}
beforeEach(async () => {
    mock.timers.reset();
    cancelAll();
    sent.length = 0;
    statusReads = 0;
    status.left.isOn = false;
    settingsDB.data.timeZone = 'UTC';
    settingsDB.data.features.rhythms = false;
    await settingsDB.write();
    for (const side of ['left', 'right']) {
        for (const day of Object.values(schedulesDB.data[side]))
            day.power.enabled = false;
    }
    schedulesDB.data.left.monday = testNight('22:00', '07:00');
    await schedulesDB.write();
});
after(() => {
    cancelAll();
    mock.timers.reset();
    rmSync(dataFolder, { recursive: true, force: true });
});
describe('a server start just after a scheduled turn-on', () => {
    it('leaves a night that began 30 minutes ago alone', async () => {
        await startAt('2026-10-05T22:30:00Z');
        await new Promise(resolve => setTimeout(resolve, 100));
        assert.equal(statusReads, 0);
        assert.deepEqual(sent, []);
    });
    it('leaves a side that is already on alone', async () => {
        status.left.isOn = true;
        await startAt('2026-10-05T22:01:00Z');
        await waitFor(() => statusReads > 0, 'the status read');
        await new Promise(resolve => setTimeout(resolve, 100));
        assert.deepEqual(sent, []);
    });
    it('sends the turn-on that fell while the server was stopped', async () => {
        await startAt('2026-10-05T22:01:00Z');
        await waitFor(() => sent.length > 0, 'the turn-on');
        assert.deepEqual(sent.find(([command]) => command === 'LEFT_TEMP_DURATION'), ['LEFT_TEMP_DURATION', String(9 * 3600 + 4 * 60)]);
    });
    it('still checks the other side when one day of the file is damaged', async () => {
        const rejections = [];
        const onRejection = (reason) => rejections.push(reason);
        process.on('unhandledRejection', onRejection);
        schedulesDB.data.right.monday = testNight('22:00', '07:00');
        schedulesDB.data.left.monday.power = null;
        await schedulesDB.write();
        try {
            mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-05T22:01:00Z') });
            await import(`./jobScheduler.js?start=${starts++}`);
            await waitFor(() => sent.some(([command]) => command === 'RIGHT_TEMP_DURATION') || rejections.length > 0, 'the right side');
            await new Promise(resolve => setTimeout(resolve, 100));
            assert.deepEqual(rejections, []);
            assert.ok(sent.some(([command]) => command === 'RIGHT_TEMP_DURATION'), 'the right side was not turned on');
        }
        finally {
            process.off('unhandledRejection', onRejection);
            schedulesDB.data.left.monday = testNight('22:00', '07:00');
        }
    });
});
//# sourceMappingURL=jobSchedulerStart.test.js.map