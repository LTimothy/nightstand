import assert from 'node:assert/strict';
import { after, it, mock } from 'node:test';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import schedule from 'node-schedule';
const folder = mkdtempSync(path.join(tmpdir(), 'nightstand-rebuild-health-'));
mkdirSync(path.join(folder, 'lowdb'));
process.env.DATA_FOLDER = `${folder}/`;
process.env.ENV = 'local';
mock.module('chokidar', { defaultExport: { watch: () => ({ on: () => undefined }) } });
mock.module(new URL('../routes/deviceStatus/updateDeviceStatus.js', import.meta.url).href, {
    namedExports: { updateDeviceStatus: async () => { } },
});
after(async () => {
    await schedule.gracefulShutdown();
    rmSync(folder, { recursive: true, force: true });
});
const scheduleKeys = [
    'alarmSchedule', 'primeSchedule', 'powerSchedule', 'rebootSchedule', 'temperatureSchedule',
];
it('clears old failure messages from the schedule rows a rebuild marks healthy', async () => {
    const { default: status } = await import('../serverStatus.js');
    for (const key of scheduleKeys) {
        status.status[key].status = 'failed';
        status.status[key].message = 'Pod command failed';
    }
    await import('./jobScheduler.js');
    const deadline = Date.now() + 5000;
    while (status.status.jobs.status !== 'healthy' && status.status.jobs.status !== 'failed') {
        assert.ok(Date.now() < deadline, 'scheduler did not finish');
        await new Promise(resolve => setTimeout(resolve, 5));
    }
    for (const key of scheduleKeys) {
        assert.equal(status.status[key].status, 'healthy', key);
        assert.equal(status.status[key].message, '', key);
    }
});
it('keeps the planned jobs when a rebuild cannot read the settings', async () => {
    const { default: settingsDB } = await import('../db/settings.js');
    const { setupJobs } = await import('./jobScheduler.js');
    const planned = Object.keys(schedule.scheduledJobs);
    assert.ok(planned.length > 0);
    const read = mock.method(settingsDB, 'read', async () => { throw new Error('EIO'); });
    try {
        await setupJobs();
    }
    finally {
        read.mock.restore();
    }
    assert.deepEqual(Object.keys(schedule.scheduledJobs), planned);
});
//# sourceMappingURL=jobSchedulerHealth.test.js.map