import assert from 'node:assert/strict';
import { after, afterEach, beforeEach, mock, test } from 'node:test';
import fs, { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import express from 'express';
import schedule from 'node-schedule';
const folder = mkdtempSync(path.join(tmpdir(), 'nightstand-python-queue-'));
mkdirSync(path.join(folder, 'lowdb'));
process.env.DATA_FOLDER = `${folder}/`;
process.env.ENV = 'local';
const errors = [];
mock.module(new URL('../logger.js', import.meta.url).href, {
    defaultExport: { debug() { }, info() { }, error(message) { errors.push(message); } },
});
mock.module(new URL('../routes/deviceStatus/updateDeviceStatus.js', import.meta.url).href, {
    namedExports: { updateDeviceStatus: async () => { throw new Error('Unexpected hardware command'); } },
});
const calls = [];
let throwOnSpawn = false;
const record = (command, options, callback) => {
    if (throwOnSpawn) {
        throwOnSpawn = false;
        throw new Error('spawn failed synchronously');
    }
    const call = { command, options, done: false, finish(error) {
            if (call.done)
                return;
            call.done = true;
            callback(error ?? null, '', error ? 'child failed' : '');
        } };
    calls.push(call);
};
mock.module('child_process', {
    namedExports: {
        exec: record,
        spawn() { throw new Error('Unexpected service command'); },
        execFile(file, args, options, callback) {
            if (file !== '/home/dac/venv/bin/python')
                throw new Error('Unexpected privileged command');
            record([file, ...args].join(' '), options, callback);
        },
    },
});
const access = fs.promises.access.bind(fs.promises);
mock.method(fs.promises, 'access', async (file, mode) => {
    if (file === '/home/dac/venv/bin/python')
        return;
    await access(file, mode);
});
const { executePythonScript } = await import('./executePython.js');
const { executeAnalyzeSleep } = await import('./analyzeSleep.js');
const { executeCalibrateSensors } = await import('./calibrateSensors.js');
const { scheduleSleepAnalysis } = await import('./powerScheduler.js');
const { default: settings } = await import('../db/settings.js');
const { default: services, updateServices } = await import('../db/services.js');
const { default: memory } = await import('../db/memoryDB.js');
const { default: jobsRouter } = await import('../routes/jobs/jobs.js');
const app = express();
app.use(express.json(), jobsRouter);
const server = app.listen(0, '127.0.0.1');
await new Promise(resolve => server.once('listening', resolve));
const url = `http://127.0.0.1:${server.address().port}`;
const flush = () => new Promise(resolve => setImmediate(resolve));
const start = '2026-09-27T12:00:00Z';
const end = '2026-09-28T13:00:00Z';
beforeEach(() => { calls.length = 0; errors.length = 0; throwOnSpawn = false; });
afterEach(async () => {
    for (let turn = 0; turn < 5; turn++) {
        calls.forEach(call => call.finish());
        await flush();
    }
    Object.keys(schedule.scheduledJobs).forEach(name => schedule.cancelJob(name));
});
after(async () => {
    await new Promise(resolve => server.close(() => resolve()));
    rmSync(folder, { recursive: true, force: true });
});
test('the completion promise stays pending until the child exits', async () => {
    let completed = false;
    const result = executePythonScript({ script: 'analysis.py' }).then(() => { completed = true; });
    await flush();
    assert.equal(calls.length, 1);
    assert.equal(completed, false);
    calls[0].finish();
    await result;
    assert.equal(completed, true);
});
test('two analysis jobs never overlap', async () => {
    executeAnalyzeSleep('left', start, end);
    executeAnalyzeSleep('right', start, end);
    await flush();
    assert.equal(calls.length, 1);
    assert.match(calls[0].command, /analyze_sleep.py --side=left/);
    calls[0].finish();
    await flush();
    assert.equal(calls.length, 2);
    assert.match(calls[1].command, /analyze_sleep.py --side=right/);
});
test('calibration shares the analysis queue in request order', async () => {
    executeAnalyzeSleep('left', start, end);
    executeCalibrateSensors('right', start, end, true);
    executeAnalyzeSleep('right', start, end);
    await flush();
    assert.equal(calls.length, 1);
    calls[0].finish();
    await flush();
    assert.equal(calls.length, 2);
    assert.match(calls[1].command, /calibrate_sensor_thresholds.py --side=right .* --force$/);
    calls[1].finish();
    await flush();
    assert.equal(calls.length, 3);
    assert.match(calls[2].command, /analyze_sleep.py --side=right/);
});
for (const [name, detail] of [
    ['nonzero exit', { code: 1 }],
    ['crash', { signal: 'SIGKILL', killed: true }],
    ['spawn error', { errno: -2, syscall: 'spawn' }],
]) {
    test(`a child ${name} releases the next queued job`, async () => {
        executeAnalyzeSleep('left', start, end);
        executeAnalyzeSleep('right', start, end);
        await flush();
        assert.equal(calls.length, 1);
        calls[0].finish(Object.assign(new Error(name), detail));
        await flush();
        assert.equal(calls.length, 2);
        assert.match(calls[1].command, /--side=right/);
        assert.equal(errors.length, 1);
    });
}
test('a python job is stopped after two hours', async () => {
    executeAnalyzeSleep('left', start, end);
    await flush();
    assert.equal(calls[0].options.timeout, 7_200_000);
    assert.equal(calls[0].options.killSignal, 'SIGKILL');
});
test('a timed-out job is recorded as failed and the queue moves on', async () => {
    services.data.biometrics.jobs.analyzeSleepLeft.status = 'started';
    await services.write();
    executeAnalyzeSleep('left', start, end);
    executeAnalyzeSleep('right', start, end);
    await flush();
    calls[0].finish(Object.assign(new Error('Command failed'), { killed: true, signal: 'SIGKILL' }));
    await flush();
    assert.equal(calls.length, 2);
    assert.match(calls[1].command, /--side=right/);
    assert.equal(errors.length, 1);
    assert.match(errors[0], /2 hours/);
    assert.match(errors[0], /child failed$/);
    await updateServices(() => false);
    assert.equal(services.data.biometrics.jobs.analyzeSleepLeft.status, 'failed');
    assert.match(services.data.biometrics.jobs.analyzeSleepLeft.message, /2 hours/);
});
test('a timeout leaves a status the job already finished alone', async () => {
    services.data.biometrics.jobs.calibrateRight.status = 'healthy';
    services.data.biometrics.jobs.calibrateRight.message = '';
    await services.write();
    const done = executeCalibrateSensors('right', start, end);
    await flush();
    calls[0].finish(Object.assign(new Error('Command failed'), { killed: true, signal: 'SIGKILL' }));
    await done;
    await updateServices(() => false);
    assert.equal(services.data.biometrics.jobs.calibrateRight.status, 'healthy');
});
test('a manual request waits for the running noon analysis', async () => {
    settings.data.timeZone = 'UTC';
    settings.data.left.awayMode = false;
    services.data.biometrics.enabled = true;
    await services.write();
    memory.data.left.analyzeSleep = {};
    await memory.write();
    scheduleSleepAnalysis(settings.data, 'left');
    await schedule.scheduledJobs['daily-analyze-sleep-left'].invoke();
    await flush();
    assert.equal(calls.length, 1);
    const response = await fetch(`${url}/jobs`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(['analyzeSleepRight', 'biometricsCalibrationLeft']),
    });
    assert.equal(response.status, 204);
    await response.text();
    await flush();
    assert.equal(calls.length, 1);
    calls[0].finish();
    await flush();
    assert.equal(calls.length, 2);
    assert.match(calls[1].command, /analyze_sleep.py --side=right/);
    calls[1].finish();
    await flush();
    assert.equal(calls.length, 3);
    assert.match(calls[2].command, /calibrate_sensor_thresholds.py --side=left .* --force$/);
});
test('a synchronous spawn failure releases the next queued job', async () => {
    throwOnSpawn = true;
    const first = executePythonScript({ script: 'analysis.py' });
    const second = executePythonScript({ script: 'calibration.py' });
    await first;
    await flush();
    assert.equal(calls.length, 1);
    assert.match(calls[0].command, /calibration.py/);
    calls[0].finish();
    await second;
    assert.equal(errors.length, 1);
});
const postJobs = async (jobs) => {
    const response = await fetch(`${url}/jobs`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(jobs),
    });
    await response.text();
    return response.status;
};
const finishAll = async () => {
    for (let turn = 0; turn < 3; turn++) {
        calls.forEach(call => call.finish());
        await flush();
    }
};
test('repeated job names in one request queue a single run', async () => {
    assert.equal(await postJobs(Array(5000).fill('analyzeSleepLeft')), 204);
    await finishAll();
    assert.equal(calls.length, 1);
});
test('a job already queued or running for that side is refused', async () => {
    assert.equal(await postJobs(['analyzeSleepLeft', 'biometricsCalibrationRight']), 204);
    await flush();
    assert.equal(await postJobs(['analyzeSleepLeft']), 409);
    assert.equal(await postJobs(['analyzeSleepRight', 'biometricsCalibrationRight']), 409);
    assert.equal(await postJobs(['analyzeSleepRight']), 204);
    await finishAll();
    assert.equal(calls.length, 3);
    assert.equal(await postJobs(['analyzeSleepLeft']), 204);
});
test('a scheduled run is skipped while the same side is already queued', async () => {
    executeAnalyzeSleep('left', start, end);
    executeAnalyzeSleep('left', start, end);
    executeCalibrateSensors('left', start, end);
    executeCalibrateSensors('left', start, end);
    await finishAll();
    assert.equal(calls.length, 2);
});
test('the noon analysis waits while someone is still in bed', async (t) => {
    const { getPresenceData } = await import('../routes/metrics/presence.js');
    const { analysisWaiting } = await import('./analysisWaiting.js');
    settings.data.timeZone = 'UTC';
    settings.data.left.awayMode = false;
    services.data.biometrics.enabled = true;
    await services.write();
    memory.data.left.analyzeSleep = {};
    await memory.write();
    const presence = getPresenceData().left;
    Object.assign(presence, { present: true, lastUpdatedAt: new Date().toISOString() });
    const noon = Date.parse('2026-12-01T12:00:00Z');
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: noon });
    try {
        scheduleSleepAnalysis(settings.data, 'left');
        const run = schedule.scheduledJobs['daily-analyze-sleep-left'].invoke();
        assert.ok(analysisWaiting.has('left'), 'marked before the first await');
        await run;
        await flush();
        assert.equal(calls.length, 0);
        assert.ok(analysisWaiting.has('left'));
        Object.assign(presence, { present: false });
        t.mock.timers.tick(30 * 60_000);
        await flush();
        assert.equal(calls.length, 1);
        assert.ok(!analysisWaiting.has('left'));
        assert.match(calls[0].command, /analyze_sleep.py --side=left/);
        // A late run still starts where yesterday's noon run ended.
        assert.match(calls[0].command, /--start_time=2026-11-30T12:00:00\.000Z/);
    }
    finally {
        Object.assign(presence, { present: false, lastUpdatedAt: undefined });
    }
});
test('the noon analysis stops counting as waiting when it does not run', async () => {
    const { analysisWaiting } = await import('./analysisWaiting.js');
    settings.data.timeZone = 'UTC';
    settings.data.left.awayMode = false;
    services.data.biometrics.enabled = false;
    await services.write();
    try {
        scheduleSleepAnalysis(settings.data, 'left');
        await schedule.scheduledJobs['daily-analyze-sleep-left'].invoke();
        assert.ok(!analysisWaiting.has('left'));
        assert.equal(calls.length, 0);
    }
    finally {
        services.data.biometrics.enabled = true;
        await services.write();
    }
});
//# sourceMappingURL=executePython.test.js.map