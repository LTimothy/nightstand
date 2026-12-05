import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const dataFolder = mkdtempSync(path.join(tmpdir(), 'nightstand-raw-in-memory-'));
mkdirSync(path.join(dataFolder, 'lowdb'));
process.env.DATA_FOLDER = `${dataFolder}/`;
process.env.ENV = 'local';
const { parseStatus, readHealth, healthProblem, checkRawInMemory, summariesFresh, rawInMemoryLive, syncRawInMemory, applyRawInMemory, readLastOff, turnOffRawInMemory, clearLastOff, undoFailedEnable, healthTickWanted, RAW_SCRIPT_TIMEOUT_MS, FirmwareNotRestartedError, RAW_LEFT_IN_MEMORY, } = await import('./rawInMemory.js');
const { PrivilegedCommandError } = await import('./privilegedCommand.js');
const { default: logger } = await import('../logger.js');
const MIN = 60_000;
const KEPT = 'the memory folder stays until the next restart\n';
const scriptFailed = () => new PrivilegedCommandError('Unable to run raw_in_memory.sh for frank.service.', KEPT);
const temp = () => mkdtempSync(path.join(tmpdir(), 'nightstand-raw-health-'));
const newWatch = () => ({ pid: 0, pidChanges: [], inactiveChecks: 0, lowMemoryChecks: 0, activeSince: null, ticks: 0, fds: null });
const base = {
    enabled: true, active: true, sizeKb: 65536, usedKb: 20000, pid: 100, stray: 0, fellBack: false, summariesFresh: true,
};
const script = { supported: true, startScript: true };
const RESTARTS = { reason: 'The firmware restarted 3 times in 15 minutes.', urgent: true };
describe('the script timeout', () => {
    it('gives disable as long as the switch to upstream does', () => {
        const switchTool = readFileSync(path.join(import.meta.dirname, '../../../scripts/switch_services.py'), 'utf8');
        assert.match(switchTool, /'disable'\], timeout=300\)/);
        assert.equal(RAW_SCRIPT_TIMEOUT_MS, 300_000);
    });
});
describe('parseStatus', () => {
    it('reads the nine keys and ignores others', () => {
        const text = 'supported=yes\nstart_script=yes\ntested=no\n'
            + 'enabled=yes\nactive=yes\nsize_kb=65536\nused_kb=20000\npid=100\nfds=40\nstray=0\nfell_back=no\n';
        assert.deepEqual(parseStatus(text), { supported: true, startScript: true,
            enabled: true, active: true, sizeKb: 65536, usedKb: 20000, pid: 100, fds: 40, stray: 0 });
        assert.equal(parseStatus('supported=yes\n'), null);
    });
});
describe('readHealth', () => {
    it('reads the switch state from files, without sudo', async () => {
        const dir = temp();
        const paths = { ram: path.join(dir, 'ram'), dropin: path.join(dir, 'dropin.conf'), mark: path.join(dir, 'mark'),
            summaries: path.join(dir, 'sec') };
        mkdirSync(paths.ram);
        const pid = async () => 100;
        assert.deepEqual(await readHealth(paths, pid), { enabled: false, active: false, sizeKb: 0, usedKb: 0, pid: 100, stray: 0, fellBack: false, summariesFresh: false });
        writeFileSync(paths.dropin, '');
        for (const name of ['.active', 'a.RAW', 'x'])
            writeFileSync(path.join(paths.ram, name), '');
        symlinkSync('/persistent/machine.json', path.join(paths.ram, 'machine.json'));
        symlinkSync('/persistent/SEQNO.RAW', path.join(paths.ram, 'SEQNO.RAW'));
        mkdirSync(path.join(paths.ram, 'ram-archive'));
        const on = await readHealth(paths, pid);
        assert.equal(on.enabled, true);
        assert.equal(on.active, true);
        assert.equal(on.stray, 1);
        rmSync(path.join(paths.ram, 'SEQNO.RAW'));
        writeFileSync(path.join(paths.ram, 'SEQNO.RAW'), '9');
        assert.equal((await readHealth(paths, pid)).stray, 2, 'a SEQNO.RAW that is no longer a link');
        assert.ok(on.sizeKb > 0);
        writeFileSync(paths.mark, 'restart-loop\n');
        assert.equal((await readHealth(paths, pid)).fellBack, true);
    });
    it('reads no free memory while a Python job runs, so the Pod\'s own analysis is not counted as low', async () => {
        const dir = temp();
        const paths = { ram: path.join(dir, 'ram'), dropin: path.join(dir, 'dropin.conf'), mark: path.join(dir, 'mark'),
            summaries: path.join(dir, 'sec'), meminfo: path.join(dir, 'meminfo') };
        mkdirSync(paths.ram);
        writeFileSync(path.join(paths.ram, '.active'), '');
        writeFileSync(paths.meminfo, 'MemAvailable:  200000 kB\n');
        const pid = async () => 100;
        const busy = await readHealth(paths, pid, () => true, () => true);
        assert.equal(busy.memAvailableKb, undefined);
        const watch = newWatch();
        watch.lowMemoryChecks = 1;
        const healthy = { ...base, memAvailableKb: busy.memAvailableKb };
        assert.equal(healthProblem(healthy, watch, 0), null);
        assert.equal(watch.lowMemoryChecks, 0, 'a skipped reading resets the count');
        assert.equal(healthProblem(healthy, watch, MIN), null);
        assert.equal((await readHealth(paths, pid, () => true, () => false)).memAvailableKb, 200000);
    });
    it('reads free memory while the folder is in use, and none it cannot read', async () => {
        const dir = temp();
        const paths = { ram: path.join(dir, 'ram'), dropin: path.join(dir, 'dropin.conf'), mark: path.join(dir, 'mark'),
            summaries: path.join(dir, 'sec'), meminfo: path.join(dir, 'meminfo') };
        mkdirSync(paths.ram);
        writeFileSync(paths.meminfo, 'MemTotal:  2000000 kB\nMemAvailable:  200000 kB\n');
        const pid = async () => 100;
        assert.equal((await readHealth(paths, pid)).memAvailableKb, undefined, 'not read while inactive');
        writeFileSync(path.join(paths.ram, '.active'), '');
        assert.equal((await readHealth(paths, pid)).memAvailableKb, 200000);
        rmSync(paths.meminfo);
        assert.equal((await readHealth(paths, pid)).memAvailableKb, undefined);
    });
});
describe('readHealth with biometrics off', () => {
    it('counts summaries as fresh, since nothing writes or reads them', async () => {
        const dir = temp();
        const paths = { ram: path.join(dir, 'ram'), dropin: path.join(dir, 'dropin.conf'), mark: path.join(dir, 'mark'),
            summaries: path.join(dir, 'sec') };
        mkdirSync(paths.ram);
        writeFileSync(path.join(paths.ram, '.active'), '');
        const pid = async () => 100;
        assert.equal((await readHealth(paths, pid, () => true)).summariesFresh, false);
        assert.equal((await readHealth(paths, pid, () => false)).summariesFresh, true);
    });
});
describe('healthProblem', () => {
    it('names each problem', () => {
        const watch = newWatch();
        assert.equal(healthProblem(base, watch, 0), null);
        assert.deepEqual(healthProblem({ ...base, usedKb: 32768 }, watch, 0), { reason: 'Its memory folder was half full.', urgent: true });
        assert.deepEqual(healthProblem({ ...base, stray: 1 }, watch, 0), { reason: 'The firmware saved a new file in memory.', urgent: true });
        assert.deepEqual(healthProblem({ ...base, fellBack: true }, watch, 0), RESTARTS);
    });
    it('needs two checks in a row before saying the firmware started without it', () => {
        const watch = newWatch();
        assert.equal(healthProblem({ ...base, active: false }, watch, 0), null);
        assert.deepEqual(healthProblem({ ...base, active: false }, watch, MIN), { reason: 'The firmware started without it.', urgent: true });
        const other = newWatch();
        assert.equal(healthProblem({ ...base, active: false }, other, 0), null);
        assert.equal(healthProblem(base, other, MIN), null);
        assert.equal(healthProblem({ ...base, active: false }, other, 2 * MIN), null);
    });
    it('turns off on the third firmware restart within 15 minutes', () => {
        const t0 = 60 * MIN;
        const fast = newWatch();
        assert.equal(healthProblem(base, fast, 0), null);
        assert.equal(healthProblem({ ...base, pid: 101 }, fast, t0), null);
        assert.equal(healthProblem({ ...base, pid: 102 }, fast, t0 + 5 * MIN), null);
        assert.deepEqual(healthProblem({ ...base, pid: 103 }, fast, t0 + 10 * MIN), RESTARTS);
        const slow = newWatch();
        healthProblem(base, slow, 0);
        for (const [pid, at] of [[101, t0], [102, t0 + 10 * MIN], [103, t0 + 20 * MIN]]) {
            assert.equal(healthProblem({ ...base, pid }, slow, at), null);
        }
    });
    it('turns off when sensor summaries stop, once the folder has been in use 30 minutes', () => {
        const watch = newWatch();
        const stale = { ...base, summariesFresh: false };
        assert.equal(healthProblem(stale, watch, 0), null);
        assert.equal(healthProblem(stale, watch, 29 * MIN), null);
        assert.deepEqual(healthProblem(stale, watch, 30 * MIN), { reason: 'Sensor summaries stopped being saved.', urgent: true });
    });
    it('turns off when the firmware keeps more than 5 files open past its second count', () => {
        const watch = newWatch();
        assert.equal(healthProblem({ ...base, fds: 10 }, watch, 0), null);
        assert.equal(healthProblem({ ...base, fds: 10 }, watch, 15 * MIN), null);
        assert.equal(healthProblem({ ...base, fds: 15 }, watch, 30 * MIN), null);
        assert.deepEqual(healthProblem({ ...base, fds: 16 }, watch, 45 * MIN), { reason: 'The firmware kept more and more files open.', urgent: false });
        assert.equal(healthProblem({ ...base, pid: 200, fds: 30 }, watch, 60 * MIN), null, 'a new process gets a new count');
        assert.equal(healthProblem({ ...base, pid: 200, fds: 30 }, watch, 75 * MIN), null);
    });
    it('turns off after two low free memory readings in a row, without urgency', () => {
        const low = { ...base, memAvailableKb: 200 * 1024 };
        const good = { ...base, memAvailableKb: 300 * 1024 };
        const watch = newWatch();
        assert.equal(healthProblem(low, watch, 0), null);
        assert.deepEqual(healthProblem(low, watch, MIN), { reason: 'The Pod was low on memory.', urgent: false });
        const recovered = newWatch();
        assert.equal(healthProblem(low, recovered, 0), null);
        assert.equal(healthProblem(good, recovered, MIN), null);
        assert.equal(healthProblem(low, recovered, 2 * MIN), null);
        assert.equal(healthProblem(base, recovered, 3 * MIN), null, 'an unreadable reading is not low');
        const inactive = newWatch();
        const off = { ...low, enabled: true, active: false };
        // Two inactive checks are a different problem; only one runs here.
        assert.equal(healthProblem(off, inactive, 0), null);
        assert.equal(healthProblem(low, inactive, MIN), null, 'an inactive reading resets the count');
    });
    it('takes no baseline from a low first count at startup', () => {
        const watch = newWatch();
        assert.equal(healthProblem({ ...base, fds: 3 }, watch, 0), null);
        for (let i = 1; i < 5; i += 1)
            assert.equal(healthProblem({ ...base, fds: 10 }, watch, i * 15 * MIN), null);
    });
    it('starts counting ticks again when the folder goes inactive', () => {
        const watch = { ...newWatch(), ticks: 7, fds: { pid: 100, baseline: 10 } };
        healthProblem({ ...base, enabled: false, active: false }, watch, 0);
        assert.equal(watch.ticks, 0);
        assert.equal(watch.fds, null);
    });
    it('reads a missing drop-in as undone outside Nightstand, without urgency', () => {
        assert.deepEqual(healthProblem({ ...base, enabled: false, active: false }, newWatch(), 0), { reason: 'It was undone outside Nightstand.', urgent: false });
    });
});
describe('checkRawInMemory', () => {
    const run = (reading, inUse, fds) => {
        const reasons = [];
        let inUseCalls = 0, disables = 0;
        const watch = newWatch();
        const deps = {
            disable: async () => { disables += 1; },
            read: async () => reading,
            inUse: async () => { inUseCalls += 1; return (inUse.shift() ?? []); },
            turnOff: async (reason) => { reasons.push(reason); },
            status: async () => (fds === undefined ? null : { ...base, ...script, fds }),
            busy: async () => false,
            isOn: async () => true,
            now: () => 0,
        };
        return { reasons, watch, deps, inUseCalls: () => inUseCalls, disables: () => disables };
    };
    it('with the flag off, undoes a leftover set-up once the bed is empty and nothing runs, without touching the flag', async () => {
        const t = run(base, [['status-unknown'], [], []]);
        let statusCalls = 0;
        const deps = { ...t.deps, isOn: async () => false, status: async () => { statusCalls += 1; return null; } };
        await checkRawInMemory(t.watch, deps);
        assert.equal(t.disables(), 0);
        await checkRawInMemory(t.watch, { ...deps, busy: async () => true });
        assert.equal(t.disables(), 0);
        await checkRawInMemory(t.watch, deps);
        assert.equal(t.disables(), 1);
        assert.deepEqual(t.reasons, []);
        assert.equal(statusCalls, 0);
    });
    it('with the flag off and nothing set up, does nothing and runs no script', async () => {
        const t = run({ ...base, enabled: false, active: false }, []);
        let statusCalls = 0;
        await checkRawInMemory(t.watch, { ...t.deps, isOn: async () => false, status: async () => { statusCalls += 1; return null; } });
        assert.equal(t.disables(), 0);
        assert.equal(t.inUseCalls(), 0);
        assert.equal(statusCalls, 0);
        assert.deepEqual(t.reasons, []);
    });
    it('with the flag off, undoes a leftover set-up instead of turning off for its stray file', async () => {
        const t = run({ ...base, stray: 1 }, []);
        await checkRawInMemory(t.watch, { ...t.deps, isOn: async () => false });
        assert.deepEqual(t.reasons, []);
        assert.equal(t.disables(), 1);
    });
    it('ticks with the flag off only while the drop-in exists', () => {
        const dir = temp();
        const dropin = path.join(dir, 'dropin.conf');
        assert.equal(healthTickWanted(true, dropin), true);
        assert.equal(healthTickWanted(false, dropin), false);
        writeFileSync(dropin, '');
        assert.equal(healthTickWanted(false, dropin), true);
        rmSync(dir, { recursive: true, force: true });
    });
    it('turns off at once for a stray file, even with someone in bed', async () => {
        const t = run({ ...base, stray: 1 }, [['left-on']]);
        await checkRawInMemory(t.watch, { ...t.deps, busy: async () => true });
        assert.deepEqual(t.reasons, ['The firmware saved a new file in memory.']);
        assert.equal(t.inUseCalls(), 0);
    });
    it('waits for an empty bed before turning off for low memory', async () => {
        const low = { ...base, memAvailableKb: 100 * 1024 };
        const t = run(low, [['left-on'], []]);
        await checkRawInMemory(t.watch, t.deps);
        await checkRawInMemory(t.watch, t.deps);
        assert.deepEqual(t.reasons, []);
        await checkRawInMemory(t.watch, t.deps);
        assert.deepEqual(t.reasons, ['The Pod was low on memory.']);
    });
    it('turns off at once when the memory folder is half full, even with someone in bed', async () => {
        const t = run({ ...base, usedKb: 32768 }, [['left-on']]);
        await checkRawInMemory(t.watch, t.deps);
        assert.deepEqual(t.reasons, ['Its memory folder was half full.']);
        assert.equal(t.inUseCalls(), 0);
    });
    it('waits for running operations before a turn-off that is not urgent, but not for an urgent one', async () => {
        const undone = run({ ...base, enabled: false }, [[], []]);
        await checkRawInMemory(undone.watch, { ...undone.deps, busy: async () => true });
        assert.deepEqual(undone.reasons, []);
        await checkRawInMemory(undone.watch, undone.deps);
        assert.deepEqual(undone.reasons, ['It was undone outside Nightstand.']);
        const full = run({ ...base, usedKb: 32768 }, []);
        await checkRawInMemory(full.watch, { ...full.deps, busy: async () => true });
        assert.deepEqual(full.reasons, ['Its memory folder was half full.']);
    });
    it('keeps the reason when disable exits non-zero after the firmware is back on flash', async (t) => {
        const warnings = [];
        t.mock.method(logger, 'warn', (message) => { warnings.push(message); return logger; });
        rmSync(path.join(dataFolder, 'raw-in-memory-off.json'), { force: true });
        const saved = [];
        const flash = async () => ({ ...base, ...script, enabled: false, active: false, fds: 10 });
        const turnOff = (reason, scriptDone) => turnOffRawInMemory(reason, async () => { throw scriptFailed(); }, async (on) => { saved.push(on); }, scriptDone, flash);
        const t2 = run({ ...base, stray: 1 }, []);
        await checkRawInMemory(t2.watch, { ...t2.deps, turnOff });
        assert.deepEqual(saved, [false]);
        assert.equal(readLastOff()?.reason, 'The firmware saved a new file in memory.');
        assert.ok(warnings.some(line => line.includes('the memory folder stays until the next restart')), warnings.join('\n'));
    });
    it('keeps its own reason when the firmware did not start again after the turn-off', async (t) => {
        const warnings = [];
        t.mock.method(logger, 'warn', (message) => { warnings.push(message); return logger; });
        rmSync(path.join(dataFolder, 'raw-in-memory-off.json'), { force: true });
        const saved = [];
        const stopped = async () => ({ ...base, ...script, enabled: false, active: false, pid: 0, fds: 0 });
        await turnOffRawInMemory('The firmware saved a new file in memory.', async () => { throw scriptFailed(); }, async (on) => { saved.push(on); }, false, stopped);
        assert.deepEqual(saved, [false]);
        assert.equal(readLastOff()?.reason, 'The firmware saved a new file in memory.');
        assert.ok(warnings.some(line => /did not start again/.test(line)), warnings.join('\n'));
    });
    it('still turns the switch off on the next tick after a disable that failed partway', async () => {
        const lastOff = path.join(dataFolder, 'raw-in-memory-off.json');
        rmSync(lastOff, { force: true });
        const saved = [];
        let runs = 0;
        const turnOff = (reason, scriptDone) => turnOffRawInMemory(reason, async () => {
            runs += 1;
            if (runs === 1)
                throw new Error('the memory folder stays until the next restart');
        }, async (on) => { saved.push(on); }, scriptDone, async () => ({ ...base, ...script, enabled: true, active: true, fds: 10 }));
        const readings = [{ ...base, usedKb: 32768 }, { ...base, enabled: false, active: false }];
        const t = run(base, [[]]);
        const deps = { ...t.deps, read: async () => readings.shift() ?? base, turnOff };
        await assert.rejects(checkRawInMemory(t.watch, deps));
        assert.equal(readLastOff(), null);
        await checkRawInMemory(t.watch, deps);
        assert.deepEqual(saved, [false]);
        // The drop-in is already gone, so the script does not run again and restart the stream.
        assert.equal(runs, 1);
        assert.equal(readLastOff()?.reason, 'It was undone outside Nightstand.');
    });
    it('clears the last turn-off note', async () => {
        await turnOffRawInMemory('x', async () => { }, async () => { });
        assert.equal(readLastOff()?.reason, 'x');
        clearLastOff();
        assert.equal(readLastOff(), null);
        clearLastOff();
    });
    it('does nothing on a healthy reading', async () => {
        const t = run(base, []);
        await checkRawInMemory(t.watch, t.deps);
        assert.deepEqual(t.reasons, []);
    });
    it('counts open files on the first tick and every 15th after', async () => {
        let calls = 0;
        const t = run(base, []);
        const status = async () => { calls += 1; return { ...base, ...script, fds: 10 }; };
        for (let i = 0; i < 16; i += 1)
            await checkRawInMemory(t.watch, { ...t.deps, status });
        assert.equal(calls, 2);
        assert.deepEqual(t.watch.fds, { pid: 100, baseline: 10 });
    });
});
describe('summariesFresh', () => {
    it('is true only for a summary saved in the last 30 minutes', () => {
        const dir = temp();
        mkdirSync(path.join(dir, '2026-12-01'));
        const file = path.join(dir, '2026-12-01', 'a.npz');
        writeFileSync(file, '');
        const now = Date.now();
        assert.equal(summariesFresh(dir, now), true);
        utimesSync(file, (now - 31 * MIN) / 1000, (now - 31 * MIN) / 1000);
        assert.equal(summariesFresh(dir, now), false);
        assert.equal(summariesFresh(path.join(dir, 'missing'), now), false);
    });
    it('reads only the two newest day folders', () => {
        const dir = temp();
        const now = Date.now();
        const old = (now - 31 * MIN) / 1000;
        for (let day = 1; day <= 20; day += 1) {
            const folder = path.join(dir, `2026-11-${String(day).padStart(2, '0')}`);
            mkdirSync(folder);
            writeFileSync(path.join(folder, 'a.npz'), '');
            if (day >= 19)
                utimesSync(path.join(folder, 'a.npz'), old, old);
        }
        assert.equal(summariesFresh(dir, now), false, 'a fresh file in an older folder is not read');
        writeFileSync(path.join(dir, '2026-11-19', 'b.npz'), '');
        assert.equal(summariesFresh(dir, now), true);
    });
});
describe('rawInMemorySupported', () => {
    let fresh = 0;
    // A fresh module each time, so each test starts with nothing cached.
    const load = async () => {
        fresh += 1;
        return (await import(`./rawInMemory.js?fresh=${fresh}`)).rawInMemorySupported;
    };
    const counted = (startScript, ...more) => {
        let calls = 0;
        const answers = [startScript, ...more];
        const status = async () => {
            const answer = answers[Math.min(calls++, answers.length - 1)];
            return answer === null ? null : { ...base, ...script, supported: false, startScript: answer, fds: 10 };
        };
        return { status, calls: () => calls };
    };
    it('needs the start script, fresh summaries, no NATS and the live checks', async () => {
        for (const [startScript, fresh, nats, live, want] of [
            [true, true, false, true, true], [true, false, false, true, false], [true, true, true, true, false],
            [true, true, false, false, false], [false, true, false, true, false],
        ]) {
            const supported = await load();
            assert.equal(await supported(counted(startScript).status, () => fresh, () => nats, () => (live ? null : 'waiting')), want);
        }
    });
    it('runs the status script once per server process while the live checks still update', async () => {
        const supported = await load();
        const t = counted(true);
        let live = true;
        const results = await Promise.all([1, 2, 3].map(() => supported(t.status, () => true, () => false, () => (live ? null : 'waiting'))));
        assert.deepEqual(results, [true, true, true]);
        live = false;
        assert.equal(await supported(t.status, () => true, () => false, () => (live ? null : 'waiting')), false);
        live = true;
        assert.equal(await supported(t.status, () => true, () => false, () => (live ? null : 'waiting')), true);
        assert.equal(t.calls(), 1);
    });
    it('keeps a supported start script for good but asks again an hour after one that was not', async () => {
        const supported = await load();
        const t = counted(false, true);
        let now = 0;
        const ask = () => supported(t.status, () => true, () => false, () => null, () => now);
        assert.equal(await ask(), false);
        now = 59 * MIN;
        assert.equal(await ask(), false);
        assert.equal(t.calls(), 1);
        now = 61 * MIN;
        assert.equal(await ask(), true);
        now = 1000 * MIN;
        assert.equal(await ask(), true);
        assert.equal(t.calls(), 2);
    });
    it('asks again after a status it could not read', async () => {
        const supported = await load();
        const t = counted(null, true);
        assert.equal(await supported(t.status, () => true, () => false, () => null), null);
        assert.equal(await supported(t.status, () => true, () => false, () => null), true);
        assert.equal(await supported(t.status, () => true, () => false, () => null), true);
        assert.equal(t.calls(), 2);
    });
});
describe('rawInMemoryBlocker', () => {
    it('names the first check that fails, in the order the Features page explains them', async () => {
        const blocker = (await import(`./rawInMemory.js?blocker=${1}`)).rawInMemoryBlocker;
        const status = (startScript) => async () => ({ ...base, ...script, supported: false, startScript, fds: 10 });
        assert.equal(await blocker(status(true), () => false, () => true, () => 'waiting'), 'nats');
        const second = (await import(`./rawInMemory.js?blocker=${2}`)).rawInMemoryBlocker;
        assert.equal(await second(status(false), () => false, () => true, () => 'waiting'), 'startScript');
        assert.equal(await blocker(status(true), () => false, () => false, () => 'waiting'), 'biometrics');
        assert.equal(await blocker(status(true), () => true, () => false, () => 'lowMemory'), 'lowMemory');
        assert.equal(await blocker(status(true), () => true, () => false, () => null), null);
        const third = (await import(`./rawInMemory.js?blocker=${3}`)).rawInMemoryBlocker;
        assert.equal(await third(async () => null, () => true, () => false, () => null), undefined);
    });
});
describe('rawInMemoryLive', () => {
    const now = Date.parse('2026-12-01T03:00:00Z');
    const setup = ({ raws = [4_382_000, 100], memAvailable = 1_400_000 } = {}) => {
        const dir = temp();
        raws.forEach((bytes, i) => {
            const file = path.join(dir, `0000000${i}.RAW`);
            writeFileSync(file, Buffer.alloc(bytes));
            const at = new Date(now - (raws.length - 1 - i) * 15 * MIN);
            utimesSync(file, at, at);
        });
        writeFileSync(path.join(dir, 'SEQNO.RAW'), '1');
        const meminfo = path.join(dir, 'meminfo');
        writeFileSync(meminfo, `MemTotal: 2000000 kB\nMemAvailable: ${memAvailable} kB\n`);
        return { dir, meminfo };
    };
    it('needs two recent RAW files that fit, and enough free memory, and says which is missing', () => {
        const ok = setup();
        assert.equal(rawInMemoryLive(ok.dir, ok.meminfo, now), null);
        const one = setup({ raws: [100] });
        assert.equal(rawInMemoryLive(one.dir, one.meminfo, now), 'waiting');
        const big = setup({ raws: [14_680_064, 100] });
        assert.equal(rawInMemoryLive(big.dir, big.meminfo, now), 'tooBig');
        const low = setup({ memAvailable: 500_000 });
        assert.equal(rawInMemoryLive(low.dir, low.meminfo, now), 'lowMemory');
        assert.equal(rawInMemoryLive(ok.dir, path.join(ok.dir, 'missing'), now), 'lowMemory');
        assert.equal(rawInMemoryLive(path.join(ok.dir, 'missing'), ok.meminfo, now), 'waiting');
    });
    it('counts only files written in the last 40 minutes', () => {
        const t = setup();
        assert.equal(rawInMemoryLive(t.dir, t.meminfo, now + 30 * MIN), 'waiting');
    });
});
describe('syncRawInMemory', () => {
    const setup = (enabled, fail = false) => {
        const calls = [];
        const saved = [];
        const deps = {
            status: async () => (enabled === null ? null : { ...base, ...script, enabled, fds: 10 }),
            run: async (on) => { calls.push(on ? 'enable' : 'disable'); if (fail)
                throw new Error('sudo failed'); },
            save: async (on) => { saved.push(on); },
            hold: (async (work) => work()),
            inUse: async () => [],
        };
        return { calls, saved, deps };
    };
    it('turns the switch off when the drop-in was removed outside Nightstand', async () => {
        const t = setup(false);
        await syncRawInMemory(true, t.deps);
        assert.deepEqual(t.calls, ['disable']);
        assert.deepEqual(t.saved, [false]);
        assert.equal(readLastOff()?.reason, 'It was undone outside Nightstand.');
    });
    it('undoes a drop-in left behind with the switch off', async () => {
        const t = setup(true);
        await syncRawInMemory(false, t.deps);
        assert.deepEqual(t.calls, ['disable']);
        assert.deepEqual(t.saved, []);
    });
    it('leaves a drop-in left behind alone while a side is on, so the firmware does not restart under someone', async () => {
        const t = setup(true);
        await syncRawInMemory(false, { ...t.deps, inUse: async () => ['left-on'] });
        assert.deepEqual(t.calls, []);
    });
    it('does nothing when the switch and the Pod agree or the status is unknown', async () => {
        for (const [on, enabled] of [[true, true], [false, false], [true, null]]) {
            const t = setup(enabled);
            await syncRawInMemory(on, t.deps);
            assert.deepEqual(t.calls, []);
        }
    });
    it('never throws', async () => {
        await assert.doesNotReject(syncRawInMemory(true, setup(false, true).deps));
        await assert.doesNotReject(syncRawInMemory(false, setup(true, true).deps));
    });
});
describe('applyRawInMemory', () => {
    it('runs the script inside an operation hold', async () => {
        const runs = [];
        let holds = 0;
        await applyRawInMemory(true, async (on) => { runs.push(on); }, (async (work) => { holds += 1; return work(); }));
        assert.equal(holds, 1);
        assert.deepEqual(runs, [true]);
    });
});
describe('applyRawInMemory after a disable that exits non-zero', () => {
    const hold = (async (work) => work());
    const state = (enabled, active, pid = 100) => async () => ({ ...base, ...script, enabled, active, pid, fds: 10 });
    it('counts a turn-off done once the firmware runs from flash again, and says what stayed behind', async () => {
        const warning = await applyRawInMemory(false, async () => { throw scriptFailed(); }, hold, state(false, false));
        assert.match(String(warning), /stay in memory until the next restart/);
        assert.equal(await applyRawInMemory(false, async () => { }, hold, state(false, false)), null);
        // Another reported problem is only logged.
        const other = new PrivilegedCommandError('Unable to run raw_in_memory.sh for frank.service.', 'something else\n');
        assert.equal(await applyRawInMemory(false, async () => { throw other; }, hold, state(false, false)), null);
        // A disable cut short by its timeout may have left files behind too.
        const cut = new PrivilegedCommandError('Unable to run raw_in_memory.sh for frank.service.', 'copying (timed out)');
        assert.equal(await applyRawInMemory(false, async () => { throw cut; }, hold, state(false, false)), RAW_LEFT_IN_MEMORY);
    });
    it('says the firmware did not start again when memory mode is undone but nothing runs', async () => {
        await assert.rejects(applyRawInMemory(false, async () => { throw scriptFailed(); }, hold, state(false, false, 0)), FirmwareNotRestartedError);
    });
    it('still fails while memory mode is set up, and for a failed turn-on', async () => {
        await assert.rejects(applyRawInMemory(false, async () => { throw scriptFailed(); }, hold, state(true, false)));
        await assert.rejects(applyRawInMemory(true, async () => { throw scriptFailed(); }, hold, state(false, false)));
    });
});
describe('undoFailedEnable', () => {
    const hold = (async (work) => work());
    const status = (enabled) => async () => (enabled === null ? null : { ...base, ...script, enabled, fds: 10 });
    it('turns off a drop-in a killed enable left behind', async () => {
        const runs = [];
        assert.equal(await undoFailedEnable(status(true), async (on) => { runs.push(on); }, hold), true);
        assert.deepEqual(runs, [false]);
    });
    it('runs nothing when the firmware already runs the usual way', async () => {
        const runs = [];
        assert.equal(await undoFailedEnable(status(false), async (on) => { runs.push(on); }, hold), true);
        assert.deepEqual(runs, []);
    });
    it('says so when it cannot tell or cannot undo', async () => {
        assert.equal(await undoFailedEnable(status(null), async () => { }, hold), false);
        assert.equal(await undoFailedEnable(status(true), async () => { throw new Error('sudo failed'); }, hold), false);
    });
});
//# sourceMappingURL=rawInMemory.test.js.map