import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync, } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
// scripts/archive-raw.sh runs as root every minute and deletes files, so it
// is exercised against a scratch tree through its test-only path overrides.
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = path.join(repoRoot, 'scripts/archive-raw.sh');
const HOUR = 3600;
let root;
let persist;
let archive;
let conf;
let summaries;
let asDac;
function addArchived(name, ageHours) {
    const file = path.join(archive, name);
    writeFileSync(file, 'x');
    const t = Date.now() / 1000 - ageHours * HOUR;
    utimesSync(file, t, t);
}
function addSummaryDay(name, ageDays, folder = summaries) {
    const dir = path.join(folder, name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, '0-piezo.npz'), 'x');
    const t = Date.now() / 1000 - ageDays * 24 * HOUR;
    utimesSync(dir, t, t);
}
function addLive(name, ageHours) {
    const file = path.join(persist, name);
    writeFileSync(file, 'x');
    const t = Date.now() / 1000 - ageHours * HOUR;
    utimesSync(file, t, t);
}
// A stand-in for df on PATH, so the floor sees a partition of a given size.
function fakeDf(totalKb, availKb) {
    const bin = path.join(root, 'bin');
    mkdirSync(bin);
    writeFileSync(path.join(bin, 'df'), `#!/bin/sh
echo 'Filesystem 1024-blocks Used Available Capacity Mounted on'
echo 'fake ${totalKb} ${totalKb - availKb} ${availKb} 50% /persistent'
`, { mode: 0o755 });
    return { PATH: `${bin}:${process.env.PATH}` };
}
function scriptEnv(env) {
    return {
        ...process.env,
        NIGHTSTAND_TEST: '1',
        ARCHIVE_RAW_PERSIST: persist,
        ARCHIVE_RAW_DIR: archive,
        ARCHIVE_RAW_CONF: conf,
        ARCHIVE_SUMMARY_DIR: summaries,
        ARCHIVE_RAW_MIN_FREE_KB: '0',
        ARCHIVE_AS_DAC: asDac,
        ...env,
    };
}
// The timeout turns a floor loop that never ends into a failure.
function run(env = {}) {
    return execFileSync('bash', [SCRIPT], { encoding: 'utf8', timeout: 20_000, env: scriptEnv(env) });
}
const archived = () => readdirSync(archive).sort();
const live = () => readdirSync(persist).sort();
const isRoot = process.getuid?.() === 0;
describe('archive-raw.sh', { skip: isRoot && 'the script refuses test overrides as root' }, () => {
    beforeEach(() => {
        root = mkdtempSync(path.join(tmpdir(), 'nightstand-archive-raw-'));
        persist = path.join(root, 'persistent');
        archive = path.join(root, 'raw-archive');
        conf = path.join(root, 'raw-archive.conf');
        summaries = path.join(root, 'summaries');
        mkdirSync(persist);
        // Stands in for sudo -u dac: logs, then runs the command unless dac-dry exists.
        asDac = path.join(root, 'as-dac');
        writeFileSync(asDac, `#!/bin/sh\necho "$*" >> "${root}/as-dac.log"; [ -e "${root}/dac-dry" ] || exec "$@"\n`, { mode: 0o755 });
    });
    it('parses and carries the exec bit', () => {
        assert.doesNotThrow(() => execFileSync('bash', ['-n', SCRIPT]));
        assert.ok(statSync(SCRIPT).mode & 0o111);
    });
    it('hardlinks new RAW files and skips the sequencer file', () => {
        writeFileSync(path.join(persist, '0001.RAW'), 'a');
        writeFileSync(path.join(persist, 'SEQNO.RAW'), 'b');
        const out = run();
        assert.deepEqual(archived(), ['0001.RAW']);
        assert.equal(statSync(path.join(archive, '0001.RAW')).ino, statSync(path.join(persist, '0001.RAW')).ino);
        assert.match(out, /linked=1 link_failed=0 pruned=0 live_pruned=0 floor_pruned=0 \(retention=336h\)/);
    });
    it('counts and reports a RAW file it could not link', () => {
        writeFileSync(path.join(persist, '0001.RAW'), 'a');
        const bin = path.join(root, 'bin');
        mkdirSync(bin);
        const failingLn = '#!/bin/sh\necho "ln: failed to create hard link: Operation not permitted" >&2\nexit 1\n';
        writeFileSync(path.join(bin, 'ln'), failingLn, { mode: 0o755 });
        const result = spawnSync('bash', [SCRIPT], {
            encoding: 'utf8', timeout: 20_000, env: scriptEnv({ PATH: `${bin}:${process.env.PATH}` }),
        });
        assert.equal(result.status, 0);
        assert.deepEqual(archived(), []);
        assert.match(result.stdout, /linked=0 link_failed=1 pruned=0 live_pruned=0 floor_pruned=0 \(retention=336h\)/);
        assert.equal(result.stderr, '');
    });
    it('keeps 14 days by default', () => {
        mkdirSync(archive);
        addArchived('new.RAW', 13 * 24);
        addArchived('old.RAW', 15 * 24);
        run();
        assert.deepEqual(archived(), ['new.RAW']);
    });
    it('reads the retention from the conf file', () => {
        mkdirSync(archive);
        addArchived('a.RAW', 30);
        addArchived('b.RAW', 50);
        writeFileSync(conf, 'RETENTION_HOURS=48\n');
        const out = run();
        assert.deepEqual(archived(), ['a.RAW']);
        assert.match(out, /retention=48h/);
    });
    for (const [label, body] of [
        ['below the minimum', 'RETENTION_HOURS=1\n'],
        ['above the maximum', 'RETENTION_HOURS=99999\n'],
        ['not a bare number', 'RETENTION_HOURS=48; rm -rf /\n'],
        ['a command substitution', 'RETENTION_HOURS=$(echo 48)\n'],
    ]) {
        it(`falls back to the default when the conf value is ${label}`, () => {
            mkdirSync(archive);
            addArchived('a.RAW', 50);
            writeFileSync(path.join(persist, 'b.RAW'), 'x');
            writeFileSync(conf, body);
            const out = run();
            assert.deepEqual(archived(), ['a.RAW', 'b.RAW']);
            assert.match(out, /retention=336h/);
        });
    }
    it('never sources the conf file', () => {
        const src = readFileSync(SCRIPT, 'utf8');
        assert.doesNotMatch(src, /^\s*(source|\.)\s+"?\$CONF/m);
    });
    it('empties the archive oldest first when the disk is below the floor, then warns', () => {
        mkdirSync(archive);
        addArchived('a.RAW', 1);
        addArchived('b.RAW', 2);
        const out = run({ ARCHIVE_RAW_MIN_FREE_KB: '999999999999' });
        assert.deepEqual(archived(), []);
        assert.match(out, /floor_pruned=2/);
        assert.match(out, /WARNING free space .* archive empty/);
    });
    it('removes the firmware\'s own RAW files once they pass the retention', () => {
        addLive('old.RAW', 15 * 24);
        addLive('new.RAW', 1);
        addLive('SEQNO.RAW', 15 * 24);
        const nested = path.join(persist, 'other');
        mkdirSync(nested);
        writeFileSync(path.join(nested, 'keep.RAW'), 'x');
        const t = Date.now() / 1000 - 15 * 24 * HOUR;
        utimesSync(path.join(nested, 'keep.RAW'), t, t);
        const out = run();
        assert.deepEqual(live(), ['SEQNO.RAW', 'new.RAW', 'other']);
        assert.deepEqual(archived(), ['new.RAW']);
        assert.equal(existsSync(path.join(nested, 'keep.RAW')), true);
        assert.match(out, /live_pruned=1/);
    });
    it('frees space under the floor by removing the firmware\'s link too, but never the newest file', () => {
        addLive('a.RAW', 3);
        addLive('b.RAW', 2);
        addLive('c.RAW', 0);
        addLive('SEQNO.RAW', 0);
        const out = run({ ARCHIVE_RAW_MIN_FREE_KB: '999999999999' });
        assert.deepEqual(live(), ['SEQNO.RAW', 'c.RAW']);
        assert.deepEqual(archived(), ['c.RAW']);
        assert.match(out, /floor_pruned=2/);
        assert.match(out, /WARNING free space .* only the newest RAW file left/);
    });
    it('never removes the firmware\'s sequencer file under the floor', () => {
        mkdirSync(archive);
        addArchived('SEQNO.RAW', 5);
        addLive('SEQNO.RAW', 0);
        run({ ARCHIVE_RAW_MIN_FREE_KB: '999999999999' });
        assert.deepEqual(live(), ['SEQNO.RAW']);
    });
    it('still archives when df reports a size it cannot parse', () => {
        addLive('a.RAW', 0);
        const env = { ...fakeDf(1_000_000, 300_000), ARCHIVE_RAW_MIN_FREE_KB: '' };
        writeFileSync(path.join(root, 'bin', 'df'), `#!/bin/sh
echo 'Filesystem 1024-blocks Used Available Capacity Mounted on'
echo 'fake 1.0G 0.7G 300000 70% /persistent'
`, { mode: 0o755 });
        const result = spawnSync('bash', [SCRIPT], { encoding: 'utf8', timeout: 20_000, env: scriptEnv(env) });
        assert.equal(result.status, 0);
        assert.equal(result.stderr, '');
        assert.deepEqual(archived(), ['a.RAW']);
    });
    it('scales the default floor down on a small partition', () => {
        mkdirSync(archive);
        addArchived('a.RAW', 1);
        const env = { ...fakeDf(1_000_000, 300_000), ARCHIVE_RAW_MIN_FREE_KB: '' };
        run(env);
        assert.deepEqual(archived(), ['a.RAW']);
    });
    it('keeps the 2 GB floor on a large partition', () => {
        mkdirSync(archive);
        addArchived('a.RAW', 1);
        const env = { ...fakeDf(14_000_000, 1_500_000), ARCHIVE_RAW_MIN_FREE_KB: '' };
        const out = run(env);
        assert.deepEqual(archived(), []);
        assert.match(out, /floor_pruned=1/);
    });
    it('keeps the firmware file when the floor drops an older night of the same name', () => {
        mkdirSync(archive);
        addArchived('0001.RAW', 100);
        addLive('0001.RAW', 1);
        addLive('0002.RAW', 2);
        run({ ARCHIVE_RAW_MIN_FREE_KB: '999999999999' });
        assert.deepEqual(live(), ['0001.RAW']);
        assert.deepEqual(archived(), ['0001.RAW']);
        assert.equal(statSync(path.join(archive, '0001.RAW')).ino, statSync(path.join(persist, '0001.RAW')).ino);
    });
    it('keeps a firmware file that only shares its name with an older archived one when the move aside fails', () => {
        mkdirSync(archive);
        addArchived('0001.RAW', 100);
        addLive('0001.RAW', 1);
        addLive('0002.RAW', 0);
        const bin = path.join(root, 'bin');
        mkdirSync(bin);
        // Fails only the link to the moved-aside name.
        const ln = execFileSync('sh', ['-c', 'command -v ln'], { encoding: 'utf8' }).trim();
        writeFileSync(path.join(bin, 'ln'), `#!/bin/sh\ncase "$*" in *.1.RAW) exit 1 ;; esac\nexec ${ln} "$@"\n`, { mode: 0o755 });
        run({ PATH: `${bin}:${process.env.PATH}`, ARCHIVE_RAW_MIN_FREE_KB: '999999999999' });
        assert.deepEqual(live(), ['0001.RAW', '0002.RAW']);
        assert.deepEqual(archived(), ['0002.RAW']);
    });
    it('never removes the newest firmware file by age, even after a clock jump', () => {
        addLive('only.RAW', 15 * 24);
        const out = run();
        assert.deepEqual(live(), ['only.RAW']);
        assert.match(out, /live_pruned=0/);
    });
    it('never removes a non-RAW /persistent file named by a crafted archive entry', () => {
        mkdirSync(archive);
        writeFileSync(path.join(persist, 'victim'), 'keep');
        addLive('new.RAW', 0);
        addArchived('victim\nzzz.RAW', 50);
        run({ ARCHIVE_RAW_MIN_FREE_KB: '999999999999' });
        assert.equal(readFileSync(path.join(persist, 'victim'), 'utf8'), 'keep');
        assert.equal(existsSync(path.join(persist, 'new.RAW')), true);
    });
    it('never removes a non-RAW /persistent file through a hardlink and a newline name', () => {
        mkdirSync(archive);
        const victim = path.join(persist, 'victim');
        writeFileSync(victim, 'keep');
        linkSync(victim, path.join(archive, 'victim'));
        addLive('new.RAW', 0);
        addArchived('victim\nzzz.RAW', 50);
        run({ ARCHIVE_RAW_MIN_FREE_KB: '999999999999' });
        assert.equal(readFileSync(victim, 'utf8'), 'keep');
        assert.equal(existsSync(path.join(persist, 'new.RAW')), true);
    });
    it('removes the oldest archived file first, whether or not the firmware still holds it', () => {
        mkdirSync(archive);
        // The names run against the ages: z.RAW is the oldest, and the firmware
        // has already deleted its copy.
        addArchived('z.RAW', 10);
        addArchived('b.RAW', 5);
        addArchived('c.RAW', 5);
        addArchived('d.RAW', 1);
        for (const name of ['b.RAW', 'c.RAW', 'd.RAW']) {
            linkSync(path.join(archive, name), path.join(persist, name));
        }
        // Free space grows by 100 KB for every archived file removed.
        const bin = path.join(root, 'bin');
        mkdirSync(bin);
        writeFileSync(path.join(bin, 'df'), `#!/bin/sh
n=$(ls "$2" | wc -l)
echo 'Filesystem 1024-blocks Used Available Capacity Mounted on'
echo "fake 1000 0 $((1000 - n * 100)) 50% /persistent"
`, { mode: 0o755 });
        const env = { PATH: `${bin}:${process.env.PATH}` };
        // Four files archived: 600 KB free. One removal reaches 700.
        let out = run({ ...env, ARCHIVE_RAW_MIN_FREE_KB: '700' });
        assert.deepEqual(archived(), ['b.RAW', 'c.RAW', 'd.RAW']);
        assert.deepEqual(live(), ['b.RAW', 'c.RAW', 'd.RAW']);
        assert.match(out, /floor_pruned=1/);
        // Two more go, both of the equal-age pair and with their firmware links.
        out = run({ ...env, ARCHIVE_RAW_MIN_FREE_KB: '900' });
        assert.deepEqual(archived(), ['d.RAW']);
        assert.deepEqual(live(), ['d.RAW']);
        assert.match(out, /floor_pruned=2/);
    });
    it('refuses to delete through a symlinked archive', () => {
        const elsewhere = path.join(root, 'elsewhere');
        mkdirSync(elsewhere);
        writeFileSync(path.join(elsewhere, 'keep.RAW'), 'x');
        const t = Date.now() / 1000 - 400 * HOUR;
        utimesSync(path.join(elsewhere, 'keep.RAW'), t, t);
        symlinkSync(elsewhere, archive);
        assert.throws(() => run({ ARCHIVE_RAW_MIN_FREE_KB: '999999999999' }));
        assert.equal(existsSync(path.join(elsewhere, 'keep.RAW')), true);
    });
    it('keeps an archived night when the firmware reuses its file name', () => {
        mkdirSync(archive);
        writeFileSync(path.join(archive, '0007.RAW'), 'old night');
        writeFileSync(path.join(persist, '0007.RAW'), 'new night');
        const out = run();
        const kept = archived();
        assert.equal(kept.length, 2, kept.join(','));
        assert.ok(kept.every(name => name.endsWith('.RAW')), kept.join(','));
        assert.deepEqual(kept.map(name => readFileSync(path.join(archive, name), 'utf8')).sort(), ['new night', 'old night']);
        assert.equal(statSync(path.join(archive, '0007.RAW')).ino, statSync(path.join(persist, '0007.RAW')).ino);
        assert.match(out, /linked=1 /);
    });
    it('moves a reused name aside to the next free number without overwriting', () => {
        mkdirSync(archive);
        writeFileSync(path.join(archive, '0007.RAW'), 'second');
        writeFileSync(path.join(archive, '0007.1.RAW'), 'first');
        writeFileSync(path.join(persist, '0007.RAW'), 'third');
        run();
        const read = (name) => readFileSync(path.join(archive, name), 'utf8');
        assert.deepEqual(archived(), ['0007.1.RAW', '0007.2.RAW', '0007.RAW']);
        assert.deepEqual(['0007.1.RAW', '0007.2.RAW', '0007.RAW'].map(read), ['first', 'second', 'third']);
    });
    it('leaves a file it already linked alone', () => {
        writeFileSync(path.join(persist, '0008.RAW'), 'night');
        run();
        const out = run();
        assert.deepEqual(archived(), ['0008.RAW']);
        assert.doesNotMatch(out, /linked=/);
    });
    it('keeps 90 days of sensor summaries', () => {
        addSummaryDay('2026-01-01', 91);
        addSummaryDay('2026-03-01', 89);
        addSummaryDay('2026-03-02', 88);
        const out = run();
        assert.deepEqual(readdirSync(summaries).sort(), ['2026-03-01', '2026-03-02']);
        assert.match(out, /summary_pruned=1/);
    });
    it('drops the oldest summary day below the floor once the archive is empty, never the newest two', () => {
        mkdirSync(archive);
        for (const day of ['2026-11-01', '2026-11-02', '2026-11-03'])
            addSummaryDay(day, 0);
        let out = run({ ARCHIVE_RAW_MIN_FREE_KB: '999999999999' });
        assert.deepEqual(readdirSync(summaries).sort(), ['2026-11-02', '2026-11-03']);
        assert.match(out, /summary_pruned=1/);
        assert.match(out, /WARNING free space .* archive empty/);
        out = run({ ARCHIVE_RAW_MIN_FREE_KB: '999999999999' });
        assert.deepEqual(readdirSync(summaries).sort(), ['2026-11-02', '2026-11-03']);
        assert.doesNotMatch(out, /summary_pruned=[1-9]/);
    });
    it('the 90-day prune never removes the newest two summary days', () => {
        for (const day of ['2026-01-01', '2026-01-02', '2026-01-03'])
            addSummaryDay(day, 120);
        const out = run();
        assert.deepEqual(readdirSync(summaries).sort(), ['2026-01-02', '2026-01-03']);
        assert.match(out, /summary_pruned=1/);
    });
    it('deletes summary days only as the server user', () => {
        addSummaryDay('2026-01-01', 91);
        for (const day of ['2026-11-01', '2026-11-02', '2026-11-03'])
            addSummaryDay(day, 0);
        writeFileSync(path.join(root, 'dac-dry'), '');
        mkdirSync(archive);
        run({ ARCHIVE_RAW_MIN_FREE_KB: '999999999999' });
        assert.deepEqual(readdirSync(summaries).sort(), ['2026-01-01', '2026-11-01', '2026-11-02', '2026-11-03']);
        const log = readFileSync(path.join(root, 'as-dac.log'), 'utf8');
        assert.match(log, /^rm -rf -- 2026-01-01$/m);
        rmSync(path.join(root, 'dac-dry'));
        run({ ARCHIVE_RAW_MIN_FREE_KB: '999999999999' });
        assert.deepEqual(readdirSync(summaries).sort(), ['2026-11-02', '2026-11-03']);
    });
    it('leaves summaries alone when a folder above them is a link', () => {
        const elsewhere = path.join(root, 'elsewhere');
        addSummaryDay('2026-01-01', 91, path.join(elsewhere, 'sec'));
        for (const day of ['2026-11-02', '2026-11-03', '2026-11-04'])
            addSummaryDay(day, 0, path.join(elsewhere, 'sec'));
        symlinkSync(elsewhere, summaries);
        run({ ARCHIVE_SUMMARY_DIR: path.join(summaries, 'sec'), ARCHIVE_RAW_MIN_FREE_KB: '999999999999' });
        assert.deepEqual(readdirSync(path.join(elsewhere, 'sec')).sort(), ['2026-01-01', '2026-11-02', '2026-11-03', '2026-11-04']);
    });
    it('ignores the path overrides unless NIGHTSTAND_TEST is set', () => {
        addLive('0001.RAW', 1);
        spawnSync('bash', [SCRIPT], { encoding: 'utf8', timeout: 20_000, env: scriptEnv({ NIGHTSTAND_TEST: '' }) });
        assert.equal(existsSync(archive), false);
    });
    // The server user can swap names in the archive at any time, and mv or a plain ln moves into a linked folder.
    it('only ever links into the archive by name', () => {
        const src = readFileSync(SCRIPT, 'utf8');
        assert.doesNotMatch(src, /^\s*mv\b|[|&]\s*mv\b/m);
        for (const line of src.split('\n').filter(l => /(^|[\s|&(])ln\s/.test(l)))
            assert.match(line, /\bln -n /, line);
    });
    it('leaves a summaries directory that is a symlink alone', () => {
        const elsewhere = path.join(root, 'elsewhere');
        addSummaryDay('2026-01-01', 91, elsewhere);
        symlinkSync(elsewhere, summaries);
        run({ ARCHIVE_RAW_MIN_FREE_KB: '999999999999' });
        assert.deepEqual(readdirSync(elsewhere), ['2026-01-01']);
    });
    describe('memory pass', () => {
        let ram;
        const MINUTE = 60;
        function addRam(name, ageMinutes) {
            const file = path.join(ram, name);
            writeFileSync(file, 'x');
            const t = Date.now() / 1000 - ageMinutes * MINUTE;
            utimesSync(file, t, t);
        }
        beforeEach(() => {
            ram = path.join(root, 'ram');
            mkdirSync(ram);
            writeFileSync(path.join(persist, 'SEQNO.RAW'), 'seq');
            symlinkSync(path.join(persist, 'SEQNO.RAW'), path.join(ram, 'SEQNO.RAW'));
            addRam('old.RAW', 60);
            addRam('mid.RAW', 20);
            addRam('new.RAW', 1);
        });
        it('archives and keeps about 30 minutes of RAW in the memory folder', () => {
            writeFileSync(path.join(ram, '.active'), '');
            const out = run({ ARCHIVE_RAW_RAM: ram });
            assert.deepEqual(readdirSync(ram).sort(), ['.active', 'SEQNO.RAW', 'mid.RAW', 'new.RAW', 'ram-archive']);
            assert.deepEqual(readdirSync(path.join(ram, 'ram-archive')).sort(), ['mid.RAW', 'new.RAW']);
            assert.match(out, /retention=30m/);
            assert.ok(!archived().includes('mid.RAW'));
            assert.equal(readFileSync(path.join(persist, 'SEQNO.RAW'), 'utf8'), 'seq');
        });
        it('leaves the memory folder alone when it is not active', () => {
            const out = run({ ARCHIVE_RAW_RAM: ram });
            assert.deepEqual(readdirSync(ram).sort(), ['SEQNO.RAW', 'mid.RAW', 'new.RAW', 'old.RAW']);
            assert.doesNotMatch(out, /retention=30m/);
        });
        it('never archives a link out of the memory folder', () => {
            writeFileSync(path.join(ram, '.active'), '');
            writeFileSync(path.join(persist, 'outside.RAW'), 'x');
            symlinkSync(path.join(persist, 'outside.RAW'), path.join(ram, 'outside.RAW'));
            run({ ARCHIVE_RAW_RAM: ram });
            assert.ok(!readdirSync(path.join(ram, 'ram-archive')).includes('outside.RAW'));
            assert.equal(existsSync(path.join(persist, 'outside.RAW')), true);
        });
        it('the memory pass never prunes summaries', () => {
            // An empty memory archive, so the floor loop reaches its summary branch.
            for (const name of ['old.RAW', 'mid.RAW', 'new.RAW'])
                rmSync(path.join(ram, name));
            addSummaryDay('2026-01-01', 91);
            for (const day of ['2026-11-02', '2026-11-03'])
                addSummaryDay(day, 0);
            const result = spawnSync('bash', [SCRIPT, 'ram'], {
                encoding: 'utf8', timeout: 20_000,
                env: scriptEnv({ ARCHIVE_RAW_RAM: ram, ARCHIVE_RAW_MIN_FREE_KB: '999999999999' }),
            });
            assert.equal(result.status, 0);
            assert.deepEqual(readdirSync(summaries).sort(), ['2026-01-01', '2026-11-02', '2026-11-03']);
            assert.doesNotMatch(result.stdout, /summary_pruned=[1-9]/);
            assert.match(result.stdout, /WARNING free space .* archive empty/);
            assert.equal(readFileSync(path.join(persist, 'SEQNO.RAW'), 'utf8'), 'seq');
        });
    });
});
//# sourceMappingURL=archiveRawScript.test.js.map