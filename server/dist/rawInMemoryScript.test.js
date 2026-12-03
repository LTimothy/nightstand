import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, chmodSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync, } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = path.join(repoRoot, 'scripts/raw_in_memory.sh');
const DROPIN_NAME = '20-nightstand-raw-in-memory.conf';
function box({ rawBytes = 4_382_000, memAvailable = 1_400_000 } = {}) {
    const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'nightstand-ram-')));
    const at = (name) => path.join(dir, name);
    const [persist, ram, home, dropins, stock, archive, data, runDir, bin] = ['persist', 'ram', 'home', 'dropins', 'stock', 'archive', 'data', 'run', 'bin'].map(at);
    for (const d of [ram, dropins, data, runDir, bin, at('root')])
        mkdirSync(d, { recursive: true });
    mkdirSync(path.join(persist, 'deviceinfo'), { recursive: true });
    mkdirSync(path.join(persist, 'heat'));
    writeFileSync(path.join(persist, 'heat/state1.dat'), 'x');
    writeFileSync(path.join(persist, 'machine.json'), '{}');
    writeFileSync(path.join(persist, 'SEQNO.RAW'), '1');
    const older = path.join(persist, '0000000A.RAW');
    writeFileSync(older, Buffer.alloc(rawBytes));
    const twenty = new Date(Date.now() - 20 * 60_000);
    utimesSync(older, twenty, twenty);
    writeFileSync(path.join(persist, '0000000B.RAW'), Buffer.alloc(100));
    for (const fd of ['0', '1', '2']) {
        mkdirSync(path.join(dir, 'proc/100/fd'), { recursive: true });
        writeFileSync(path.join(dir, 'proc/100/fd', fd), '');
    }
    writeFileSync(at('meminfo'), `MemTotal: 2000000 kB\nMemAvailable: ${memAvailable} kB\n`);
    const frank = at('frank.sh');
    writeFileSync(frank, `#!/usr/bin/env bash\ncd ${persist} && DAC_SOCKET=${persist}/deviceinfo/dac.sock exec /bin/pwd\n`);
    chmodSync(frank, 0o755);
    const unit = at('frank.service');
    writeFileSync(unit, `[Service]\nType=notify\nExecStart=${frank}\n`);
    const dropin = path.join(dropins, DROPIN_NAME);
    const logs = { systemctl: at('systemctl.log'), mount: at('mount.log'), umount: at('umount.log') };
    const stub = (name, body) => {
        writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`);
        chmodSync(path.join(bin, name), 0o755);
    };
    stub('systemctl', [
        `echo "$*" >> "${logs.systemctl}"`,
        'case "$*" in',
        '  *MainPID*) echo 100 ;;',
        `  *FragmentPath*) echo "${unit}" ;;`,
        `  *DropInPaths*) cat "${at('dropin-paths')}" 2>/dev/null || { [ -f "${dropin}" ] && echo "${dropin}"; } ;;`,
        `  "stop frank.service") [ -e "${at('slow-stop')}" ] && sleep 3 ;;`,
        `  "start frank.service") [ -e "${at('start-fails')}" ] && exit 1; cat "${path.join(persist, 'machine.json')}" >> "${at('started.log')}" ;;`,
        `  "restart frank.service") if [ -f "${dropin}" ]; then line=$(grep '^ExecStart=' "${dropin}" | tail -n 1);`,
        '    sh -c "${line#ExecStart=}" >/dev/null; fi ;;',
        'esac',
        'exit 0',
    ].join('\n'));
    stub('mount', `echo "$*" >> "${logs.mount}"`);
    stub('umount', `echo "$*" >> "${logs.umount}"`);
    stub('mountpoint', `[ "$2" = "${ram}" ] && exit 1; exit 0`);
    // Stands in for sudo -u dac: logs, then runs the command; with dac-dry it only reads (cmp), as with a folder it cannot write.
    // Like sudo, it may read stdin, so a caller in a read loop must give it none.
    stub('as-dac', `echo "$*" >> "${at('as-dac.log')}"; [ "$1" = cmp ] && cat > /dev/null; `
        + `[ "$1" = cp ] && [ -e "${at('slow-copy')}" ] && sleep 2; `
        + `{ [ -e "${at('dac-dry')}" ] && [ "$1" != cmp ]; } || exec "$@"`);
    const stamp = path.join(data, 'raw-in-memory.stamp');
    const mark = path.join(home, 'raw-in-memory-fallback');
    const starts = path.join(runDir, 'starts');
    const copy = path.join(runDir, 'frank-copy.sh');
    const sha = () => createHash('sha256').update(readFileSync(frank)).digest('hex');
    const env = {
        ...process.env,
        NIGHTSTAND_TEST: '1',
        NIGHTSTAND_PERSISTENT: persist,
        NIGHTSTAND_RAW_RAM: ram,
        NIGHTSTAND_RAW_HOME: home,
        NIGHTSTAND_FRANK_DROPIN_DIR: dropins,
        NIGHTSTAND_FRANK_SH: frank,
        NIGHTSTAND_FRANK_EXEC: frank,
        NIGHTSTAND_FRANK_OWNER: String(process.getuid?.() ?? 0),
        NIGHTSTAND_FRANK_KNOWN: sha(),
        NIGHTSTAND_FRANK_COPY: copy,
        NIGHTSTAND_RAW_ARCHIVE: archive,
        NIGHTSTAND_RAW_STAMP: stamp,
        NIGHTSTAND_RAW_STARTS: starts,
        NIGHTSTAND_RAW_FALLBACK: mark,
        NIGHTSTAND_AS_DAC: path.join(bin, 'as-dac'),
        NIGHTSTAND_SYSTEMCTL: path.join(bin, 'systemctl'),
        NIGHTSTAND_MOUNT_BIN: path.join(bin, 'mount'),
        NIGHTSTAND_UMOUNT_BIN: path.join(bin, 'umount'),
        NIGHTSTAND_MOUNTPOINT_BIN: path.join(bin, 'mountpoint'),
        NIGHTSTAND_PROC: path.join(dir, 'proc'),
        NIGHTSTAND_MEMINFO: at('meminfo'),
        NIGHTSTAND_STOCK_DIR: stock,
        NIGHTSTAND_ROOT: at('root'),
    };
    const run = (...args) => spawnSync('bash', [SCRIPT, ...args], { env, encoding: 'utf8' });
    const execStart = () => {
        const lines = readFileSync(dropin, 'utf8').split('\n').filter(l => l.startsWith('ExecStart='));
        return spawnSync('/bin/sh', ['-c', lines[lines.length - 1].slice('ExecStart='.length)], { env, encoding: 'utf8' });
    };
    const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '');
    // Rewrites the cd line, keeping the rest of frank.sh.
    const setFile = (text) => writeFileSync(frank, text.replaceAll('@', persist));
    const setLine = (line) => setFile(`#!/usr/bin/env bash\n${line}\n`);
    return {
        dir, persist, ram, home, dropins, dropin, stock, archive, stamp, mark, starts, copy, frank, unit, env, logs, run, execStart, read,
        sha, setLine, setFile, at,
    };
}
const isRoot = process.getuid?.() === 0;
describe('raw_in_memory.sh', { skip: isRoot && 'the script refuses test overrides as root' }, () => {
    it('parses and carries the exec bit', () => {
        assert.equal(spawnSync('bash', ['-n', SCRIPT]).status, 0);
        assert.ok(statSync(SCRIPT).mode & 0o111);
    });
    it('pins the values the Pod experiment recorded', () => {
        const src = readFileSync(SCRIPT, 'utf8');
        assert.match(src, /^KNOWN="f2da55476a6da2f4e12e74821f8ad3db792a39a3a2e72c83e27ab362b7074f55"$/m);
        assert.match(src, /^STOCK_EXEC=\/opt\/eight\/bin\/frank\.sh$/m);
        assert.match(src, /^FRANK_SHELL=\/bin\/bash$/m);
        assert.match(src, /^FRANK_OWNER=0$/m);
        assert.match(src, /^FALLBACK_MARK=\/usr\/local\/lib\/nightstand\/raw-in-memory\/raw-in-memory-fallback$/m);
        assert.match(src, /^AS_DAC="sudo -n -u dac"$/m);
    });
    it('ignores the test overrides unless NIGHTSTAND_TEST is set', () => {
        const t = box();
        const env = { ...t.env };
        delete env.NIGHTSTAND_TEST;
        const out = spawnSync('bash', [SCRIPT, 'status'], { env, encoding: 'utf8' });
        assert.equal(out.status, 0);
        assert.match(out.stdout, /^supported=no$/m);
    });
    it('reports a stock Pod as supported and nothing else', () => {
        const t = box();
        const out = t.run('status');
        assert.equal(out.status, 0);
        assert.equal(out.stdout, 'supported=yes\nstart_script=yes\ntested=yes\n'
            + 'enabled=no\nactive=no\nsize_kb=0\nused_kb=0\npid=100\nfds=3\nstray=0\nfell_back=no\n');
    });
    it('supports a start script of the recorded shape with an unknown hash, and reports it as not tested', () => {
        const t = box();
        t.env.NIGHTSTAND_FRANK_KNOWN = '0'.repeat(64);
        t.setLine('cd @ && DAC_SOCKET=@/deviceinfo/dac.sock OTHER=1 exec /bin/pwd');
        const out = t.run('status').stdout;
        assert.match(out, /^supported=yes$/m);
        assert.match(out, /^start_script=yes$/m);
        assert.match(out, /^tested=no$/m);
        assert.equal(t.run('enable').status, 0);
        assert.equal(t.execStart().stdout, `${t.ram}\n`);
    });
    it('supports comments and blank lines before the start line, or a tested script with other lines, and unit lines systemd reads', () => {
        const cases = [
            ['comments', t => t.setFile('#!/usr/bin/env bash\n# start\n\n  # the firmware\ncd @ && DAC_SOCKET=x exec /bin/pwd'), 'no'],
            ['tested with other lines', t => {
                    t.setFile('#!/usr/bin/env bash\nexport X=1\ncd @ && DAC_SOCKET=x exec /bin/pwd\n');
                    t.env.NIGHTSTAND_FRANK_KNOWN = t.sha();
                }, 'yes'],
            ['indented unit start', t => writeFileSync(t.unit, `[Service]\n  ExecStart = ${t.frank}  \n`), 'yes'],
            ['a drop-in with only ExecStartPre', t => {
                    writeFileSync(path.join(t.dropins, '10-pre.conf'), '[Service]\nExecStartPre=/bin/true\nExecStartPost=/bin/true\n');
                    writeFileSync(t.at('dropin-paths'), `${t.dropins}/10-pre.conf\n`);
                }, 'yes'],
        ];
        for (const [name, change, tested] of cases) {
            const t = box();
            change(t);
            const out = t.run('status').stdout;
            assert.match(out, /^start_script=yes$/m, name);
            assert.match(out, new RegExp(`^tested=${tested}$`, 'm'), name);
            assert.equal(t.run('enable').status, 0, name);
            assert.equal(t.execStart().stdout, `${t.ram}\n`, name);
        }
    });
    it('is not supported when the start script or the unit has any other shape', () => {
        const lines = [
            'cd @ && DAC_SOCKET=x exec /bin/pwd | tee /tmp/x',
            'cd @ && DAC_SOCKET=x exec /bin/pwd; touch /tmp/x',
            'cd @ && DAC_SOCKET=x exec /bin/pwd && touch /tmp/x',
            'cd @ && DAC_SOCKET=$(id) exec /bin/pwd',
            'cd @ && DAC_SOCKET=`id` exec /bin/pwd',
            'cd @ && DAC_SOCKET="x y" exec /bin/pwd',
            'cd @ && DAC_SOCKET=x /bin/pwd',
            'cd @ && DAC_SOCKET=x exec bin/pwd',
            'cd @ && exec /bin/pwd\ncd @ && exec /bin/pwd',
            'cd /elsewhere && exec /bin/pwd',
        ];
        const cases = [
            ...lines.map(line => [line, (t) => t.setLine(line)]),
            ['a continued line before', t => t.setFile('#!/usr/bin/env bash\necho hi \\\ncd @ && exec /bin/pwd\n')],
            ['inside if false', t => t.setFile('#!/usr/bin/env bash\nif false; then\ncd @ && exec /bin/pwd\nfi\nexec /bin/pwd\n')],
            ['another command before', t => t.setFile('#!/usr/bin/env bash\nexport X=1\ncd @ && exec /bin/pwd\n')],
            ['a line after', t => t.setFile('#!/usr/bin/env bash\ncd @ && exec /bin/pwd\n# end\n')],
            ['another shell', t => t.setFile('#!/bin/sh\ncd @ && exec /bin/pwd\n')],
            ['missing', t => rmSync(t.frank)],
            ['a link', t => {
                    const real = `${t.frank}.real`;
                    writeFileSync(real, readFileSync(t.frank));
                    rmSync(t.frank);
                    symlinkSync(real, t.frank);
                }],
            ['group writable', t => chmodSync(t.frank, 0o775)],
            ['others writable', t => chmodSync(t.frank, 0o757)],
            ['another owner', t => { t.env.NIGHTSTAND_FRANK_OWNER = String((process.getuid?.() ?? 0) + 1); }],
            ['another unit start', t => writeFileSync(t.unit, '[Service]\nExecStart=/opt/other.sh\n')],
            ['two unit starts', t => writeFileSync(t.unit, `[Service]\nExecStart=\nExecStart=${t.frank}\n`)],
            ['an indented drop-in start', t => {
                    writeFileSync(path.join(t.dropins, '10-other.conf'), '[Service]\n  ExecStart =\n  ExecStart = /opt/other.sh\n');
                    writeFileSync(t.at('dropin-paths'), `${t.dropins}/10-other.conf\n`);
                }],
            ['another drop-in start', t => {
                    writeFileSync(path.join(t.dropins, '10-other.conf'), '[Service]\nExecStart=\nExecStart=/opt/other.sh\n');
                    writeFileSync(t.at('dropin-paths'), `/usr/lib/systemd/system/service.d/10-timeout.conf ${t.dropins}/10-other.conf\n`);
                }],
        ];
        for (const [name, change] of cases) {
            const t = box();
            change(t);
            const out = t.run('status').stdout;
            assert.match(out, /^supported=no$/m, name);
            assert.match(out, /^start_script=no$/m, name);
            assert.equal(t.run('enable').status, 3, name);
            assert.ok(!existsSync(t.dropin), name);
        }
    });
    it('is not supported without the RAW cadence', () => {
        const u = box();
        rmSync(path.join(u.persist, '0000000A.RAW'));
        rmSync(path.join(u.persist, '0000000B.RAW'));
        assert.match(u.run('status').stdout, /^supported=no$/m);
    });
    it('enable writes the drop-in and starts the firmware in the memory folder', () => {
        const t = box();
        const out = t.run('enable');
        assert.equal(out.status, 0, out.stdout + out.stderr);
        assert.equal(t.read(t.dropin), [
            '# Written by Nightstand. "raw_in_memory.sh disable" removes it.',
            '[Service]',
            'ExecStart=',
            `ExecStart=/bin/sh -c '/bin/bash ${t.home}/raw_in_memory.sh prepare && exec /bin/bash ${t.copy}; exec ${t.frank}'`,
            '',
        ].join('\n'));
        assert.equal(t.read(path.join(t.home, 'raw-in-memory.conf')), 'SIZE_MB=64\n');
        assert.ok(existsSync(path.join(t.ram, '.active')));
        for (const name of ['machine.json', 'heat', 'SEQNO.RAW', 'deviceinfo']) {
            assert.equal(readlinkSync(path.join(t.ram, name)), path.join(t.persist, name));
        }
        assert.ok(!existsSync(path.join(t.ram, '0000000A.RAW')));
        assert.ok(existsSync(path.join(t.stock, `frank-${DROPIN_NAME}.absent`)));
        const log = t.read(t.logs.systemctl);
        const reload = log.indexOf('daemon-reload');
        const restart = log.indexOf('restart frank.service', reload);
        assert.ok(reload !== -1 && restart > reload, log);
        assert.ok(log.indexOf('try-restart free-sleep-stream.service', restart) > restart, log);
        assert.equal(t.read(t.logs.mount), `-t tmpfs -o size=64M,mode=0755,nosuid,nodev tmpfs ${t.ram}\n`);
        assert.equal(t.execStart().stdout, `${t.ram}\n`);
    });
    it('sizes the memory folder from the largest finished RAW file and refuses when it cannot fit', () => {
        const t = box({ rawBytes: 10_485_760 });
        assert.equal(t.run('enable').status, 0);
        assert.equal(t.read(path.join(t.home, 'raw-in-memory.conf')), 'SIZE_MB=120\n');
        const big = box({ rawBytes: 14_680_064 });
        assert.equal(big.run('enable').status, 3);
        assert.ok(!existsSync(big.dropin));
        const low = box({ memAvailable: 500_000 });
        assert.equal(low.run('enable').status, 3);
        assert.ok(!existsSync(low.dropin));
    });
    it('the firmware starts the stock way when the script cannot run', () => {
        const t = box();
        assert.equal(t.run('enable').status, 0);
        const installed = path.join(t.home, 'raw_in_memory.sh');
        for (const broken of ['exit 1\n', 'if then fi (\n', null]) {
            if (broken === null)
                rmSync(installed);
            else
                writeFileSync(installed, broken);
            const out = t.execStart();
            assert.equal(out.status, 0, String(broken));
            assert.equal(out.stdout, `${t.persist}\n`, String(broken));
        }
    });
    it('prepare gives up at each start when the start script changed shape', () => {
        const changes = [
            ['a pipe', t => t.setLine('cd @ && DAC_SOCKET=x exec /bin/pwd | cat')],
            ['another command before', t => t.setFile('#!/usr/bin/env bash\nexport X=1\ncd @ && exec /bin/pwd\n')],
            ['a second cd line', t => appendFileSync(t.frank, `cd ${t.persist} && exec /bin/pwd\n`)],
            ['group writable', t => chmodSync(t.frank, 0o775)],
            ['another owner', t => { t.env.NIGHTSTAND_FRANK_OWNER = String((process.getuid?.() ?? 0) + 1); }],
        ];
        for (const [name, change] of changes) {
            const t = box();
            assert.equal(t.run('enable').status, 0, name);
            rmSync(t.stamp, { force: true });
            change(t);
            assert.equal(t.run('prepare').status, 1, name);
            assert.ok(!existsSync(path.join(t.ram, '.active')), name);
            assert.ok(existsSync(t.stamp), name);
        }
    });
    it('prepare keeps going when only the hash changed', () => {
        const t = box();
        assert.equal(t.run('enable').status, 0);
        t.setFile(readFileSync(t.frank, 'utf8').replace('\n', '\n# changed\n'));
        assert.equal(t.run('prepare').status, 0);
        assert.ok(existsSync(path.join(t.ram, '.active')));
    });
    it('prepare queues a stream restart so a reboot does not leave the stream on the flash folder', () => {
        const t = box();
        mkdirSync(t.home);
        writeFileSync(path.join(t.home, 'raw-in-memory.conf'), 'SIZE_MB=64\n');
        assert.equal(t.run('prepare').status, 0);
        assert.match(t.read(t.logs.systemctl), /^--no-block try-restart free-sleep-stream\.service$/m);
        assert.ok(existsSync(path.join(t.ram, '.active')));
    });
    it('falls back to stock after four starts in 15 minutes and says so', () => {
        const t = box();
        assert.equal(t.run('enable').status, 0);
        assert.equal(t.run('prepare').status, 0);
        assert.equal(t.run('prepare').status, 0);
        assert.equal(t.run('prepare').status, 1);
        assert.ok(!existsSync(path.join(t.ram, '.active')));
        assert.equal(t.read(t.mark).trim(), 'restart-loop');
        assert.equal(t.execStart().stdout, `${t.persist}\n`);
        assert.equal(t.run('prepare').status, 1);
        assert.match(t.run('status').stdout, /fell_back=yes\n$/);
        const old = Math.floor(Date.now() / 1000) - 1000;
        const lines = t.read(t.starts).trim().split('\n');
        writeFileSync(t.starts, [old, old, old, ...lines.slice(3)].join('\n') + '\n');
        rmSync(t.mark);
        assert.equal(t.run('prepare').status, 0);
    });
    it('an early give up saves a file the firmware changed in memory to flash first', () => {
        const t = box();
        assert.equal(t.run('enable').status, 0);
        assert.equal(t.run('prepare').status, 0);
        assert.equal(t.run('prepare').status, 0);
        rmSync(path.join(t.ram, 'machine.json'));
        writeFileSync(path.join(t.ram, 'machine.json'), '{"new":1}');
        // The fourth start in 15 minutes gives up before the stray check.
        assert.equal(t.run('prepare').status, 1);
        assert.equal(t.read(t.mark).trim(), 'restart-loop');
        assert.equal(t.read(path.join(t.persist, 'machine.json')), '{"new":1}');
        assert.ok(!existsSync(path.join(t.ram, 'machine.json')));
    });
    it('disable puts everything back and keeps the RAW files', () => {
        const t = box();
        assert.equal(t.run('enable').status, 0);
        writeFileSync(path.join(t.ram, '0000000C.RAW'), 'raw');
        writeFileSync(path.join(t.ram, 'new.json'), 'stray');
        writeFileSync(t.mark, 'restart-loop\n');
        rmSync(t.stamp, { force: true });
        const out = t.run('disable');
        assert.equal(out.status, 0, out.stdout + out.stderr);
        assert.ok(!existsSync(t.dropin));
        assert.ok(!existsSync(t.home));
        assert.ok(!existsSync(t.copy));
        assert.equal(t.read(path.join(t.archive, '0000000C.RAW')), 'raw');
        assert.equal(t.read(path.join(t.persist, 'new.json')), 'stray');
        assert.ok(existsSync(t.stamp));
        assert.ok(!existsSync(path.join(t.ram, '.active')));
        assert.equal(t.read(t.logs.umount), `${t.ram}\n`);
        assert.ok(!existsSync(t.starts));
        assert.ok(!existsSync(t.mark));
        const log = t.read(t.logs.systemctl);
        const stop = log.indexOf('stop frank.service', log.lastIndexOf('daemon-reload'));
        assert.ok(stop !== -1 && log.indexOf('start frank.service', stop) > stop, log);
        assert.ok(lstatSync(path.join(t.persist, 'machine.json')).isFile());
        assert.equal(t.run('disable').status, 0);
    });
    it('disable does not restart the firmware when it already fell back', () => {
        const t = box();
        assert.equal(t.run('enable').status, 0);
        rmSync(path.join(t.ram, '.active'));
        writeFileSync(t.logs.systemctl, '');
        assert.equal(t.run('disable').status, 0);
        const log = t.read(t.logs.systemctl);
        assert.match(log, /daemon-reload/);
        assert.doesNotMatch(log, /^(re)?start frank\.service$|^stop frank\.service$/m);
    });
    it('never follows a link the server user planted at the stamp', () => {
        const t = box();
        const outside = path.join(t.dir, 'outside');
        mkdirSync(outside);
        assert.equal(t.run('enable').status, 0);
        for (const target of [path.join(outside, 'nologin'), outside]) {
            rmSync(t.stamp, { force: true });
            symlinkSync(target, t.stamp);
            t.setLine('cd @ && exec /bin/pwd | cat');
            assert.equal(t.run('prepare').status, 1);
            assert.ok(lstatSync(t.stamp).isFile(), target);
            assert.deepEqual(readdirSync(outside), [], target);
        }
        rmSync(t.stamp);
        symlinkSync(path.join(outside, 'nologin'), t.stamp);
        writeFileSync(path.join(t.ram, '.active'), '');
        assert.equal(t.run('disable').status, 0);
        assert.ok(lstatSync(t.stamp).isFile());
        assert.deepEqual(readdirSync(outside), []);
        assert.deepEqual(readdirSync(t.dir).filter(n => n.startsWith('raw-in-memory.stamp')), []);
        assert.deepEqual(readdirSync(path.dirname(t.stamp)).filter(n => n !== 'raw-in-memory.stamp'), []);
    });
    it('copies to the archive only as the server user', () => {
        const t = box();
        const outside = path.join(t.dir, 'outside');
        mkdirSync(outside);
        symlinkSync(outside, t.archive);
        assert.equal(t.run('enable').status, 0);
        writeFileSync(path.join(t.ram, '0000000C.RAW'), 'raw');
        writeFileSync(path.join(t.dir, 'dac-dry'), '');
        // The dry runner copies nothing, so disable keeps the memory folder.
        const out = t.run('disable');
        assert.equal(out.status, 1);
        assert.match(out.stdout, /^the memory folder stays until the next restart$/m);
        assert.deepEqual(readdirSync(outside), []);
        const log = t.read(path.join(t.dir, 'as-dac.log'));
        assert.match(log, new RegExp(`^mkdir -p ${t.archive}$`, 'm'));
        assert.match(log, new RegExp(`^cp -pn ${path.join(t.ram, '0000000C.RAW')} ${t.archive}/$`, 'm'));
    });
    it('copies the RAW files to the flash folder as root when it cannot act as the server user', () => {
        const t = box();
        assert.equal(t.run('enable').status, 0);
        writeFileSync(path.join(t.ram, '0000000C.RAW'), 'raw');
        t.env.NIGHTSTAND_AS_DAC = '/usr/bin/false';
        const out = t.run('disable');
        assert.equal(out.status, 0, out.stdout + out.stderr);
        assert.equal(t.read(path.join(t.persist, '0000000C.RAW')), 'raw');
        assert.equal(t.read(t.logs.umount), `${t.ram}\n`);
        assert.match(out.stdout, /^could not copy as the server user/m);
    });
    it('keeps the memory folder when the RAW files could not be copied anywhere', () => {
        const t = box();
        assert.equal(t.run('enable').status, 0);
        writeFileSync(path.join(t.ram, '0000000C.RAW'), 'raw');
        t.env.NIGHTSTAND_AS_DAC = '/usr/bin/false';
        chmodSync(t.persist, 0o555);
        try {
            const out = t.run('disable');
            assert.notEqual(out.status, 0);
            assert.match(out.stdout, /^the memory folder stays until the next restart$/m);
            assert.equal(t.read(t.logs.umount), '');
            assert.ok(existsSync(path.join(t.ram, '0000000C.RAW')));
        }
        finally {
            chmodSync(t.persist, 0o755);
        }
    });
    it('is not supported without the mountpoint binary', () => {
        const t = box();
        t.env.NIGHTSTAND_MOUNTPOINT_BIN = path.join(t.dir, 'missing');
        assert.match(t.run('status').stdout, /^supported=no$/m);
        assert.equal(t.run('enable').status, 3);
    });
    it('prepare logs nothing about a missing start count', () => {
        const t = box();
        mkdirSync(t.home);
        writeFileSync(path.join(t.home, 'raw-in-memory.conf'), 'SIZE_MB=64\n');
        t.env.NIGHTSTAND_RAW_STARTS = path.join(t.dir, 'missing', 'starts');
        const out = t.run('prepare');
        assert.equal(out.status, 0);
        assert.equal(out.stderr, '');
    });
    it('enable refreshes the root copy even when it is already on', () => {
        const t = box();
        assert.equal(t.run('enable').status, 0);
        const installed = path.join(t.home, 'raw_in_memory.sh');
        writeFileSync(installed, '# an older release\n');
        for (const name of ['0000000C.RAW', '0000000D.RAW'])
            writeFileSync(path.join(t.ram, name), 'raw');
        assert.equal(t.run('enable').status, 0);
        assert.equal(t.read(installed), readFileSync(SCRIPT, 'utf8'));
    });
    it('prepare does not count starts stamped in the future after the clock steps back', () => {
        const t = box();
        mkdirSync(t.home);
        writeFileSync(path.join(t.home, 'raw-in-memory.conf'), 'SIZE_MB=64\n');
        const ahead = Math.floor(Date.now() / 1000) + 3600;
        writeFileSync(t.starts, `${ahead}\n${ahead}\n${ahead}\n${ahead}\n`);
        assert.equal(t.run('prepare').status, 0);
        assert.equal(t.read(t.starts).trim().split('\n').length, 1);
        assert.ok(!existsSync(t.mark));
    });
    it('counts a SEQNO.RAW that is no longer a link as a stray file, and disable puts it back on flash', () => {
        const t = box();
        assert.equal(t.run('enable').status, 0);
        assert.match(t.run('status').stdout, /^stray=0$/m);
        rmSync(path.join(t.ram, 'SEQNO.RAW'));
        writeFileSync(path.join(t.ram, 'SEQNO.RAW'), '9');
        assert.match(t.run('status').stdout, /^stray=1$/m);
        assert.equal(t.run('disable').status, 0);
        assert.equal(t.read(path.join(t.persist, 'SEQNO.RAW')), '9');
        assert.ok(!existsSync(path.join(t.archive, 'SEQNO.RAW')));
    });
    it('prepare gives up when the memory folder holds a stray file', () => {
        const t = box();
        assert.equal(t.run('enable').status, 0);
        writeFileSync(path.join(t.ram, 'new.json'), 'stray');
        assert.equal(t.run('prepare').status, 1);
        assert.ok(!existsSync(path.join(t.ram, '.active')));
        const u = box();
        assert.equal(u.run('enable').status, 0);
        rmSync(path.join(u.ram, 'SEQNO.RAW'));
        writeFileSync(path.join(u.ram, 'SEQNO.RAW'), '9');
        assert.equal(u.run('prepare').status, 1);
    });
    it('disable saves a state file the firmware replaced in memory over the flash copy before the firmware starts again', () => {
        const t = box();
        assert.equal(t.run('enable').status, 0);
        rmSync(path.join(t.ram, 'machine.json'));
        writeFileSync(path.join(t.ram, 'machine.json'), '{"new":1}');
        writeFileSync(path.join(t.ram, '0000000C.RAW'), 'raw');
        assert.equal(t.run('disable').status, 0);
        assert.equal(t.read(path.join(t.persist, 'machine.json')), '{"new":1}');
        assert.equal(t.read(t.at('started.log')), '{"new":1}');
        assert.equal(t.read(path.join(t.archive, '0000000C.RAW')), 'raw');
    });
    it('disable copies RAW into an archive the root archiver made, which the server user cannot write', () => {
        const t = box();
        assert.equal(t.run('enable').status, 0);
        writeFileSync(path.join(t.ram, '0000000C.RAW'), 'raw');
        mkdirSync(t.archive);
        // The test user stands in for root, and the server user's copies go nowhere, as on a Pod.
        t.env.NIGHTSTAND_ROOT_UID = String(process.getuid?.() ?? 0);
        t.env.NIGHTSTAND_RAW_ARCHIVE = realpathSync(t.archive);
        writeFileSync(t.at('dac-dry'), '');
        const out = t.run('disable');
        assert.equal(out.status, 0, out.stdout);
        assert.equal(t.read(path.join(t.archive, '0000000C.RAW')), 'raw');
        assert.doesNotMatch(t.read(t.at('as-dac.log')), /^cp /m);
    });
    it('disable keeps the memory folder when the root archive already holds a different file of that name', () => {
        const t = box();
        assert.equal(t.run('enable').status, 0);
        writeFileSync(path.join(t.ram, '0000000C.RAW'), 'raw');
        mkdirSync(t.archive);
        writeFileSync(path.join(t.archive, '0000000C.RAW'), 'old');
        t.env.NIGHTSTAND_ROOT_UID = String(process.getuid?.() ?? 0);
        t.env.NIGHTSTAND_RAW_ARCHIVE = realpathSync(t.archive);
        writeFileSync(t.at('dac-dry'), '');
        const out = t.run('disable');
        assert.notEqual(out.status, 0);
        assert.match(out.stdout, /the memory folder stays until the next restart/);
        assert.equal(t.read(path.join(t.archive, '0000000C.RAW')), 'old');
    });
    it('disable will not copy as root into an archive reached through a linked folder', () => {
        const t = box();
        assert.equal(t.run('enable').status, 0);
        writeFileSync(path.join(t.ram, '0000000C.RAW'), 'raw');
        const real = realpathSync(t.dir);
        mkdirSync(path.join(real, 'elsewhere/archive'), { recursive: true });
        symlinkSync(path.join(real, 'elsewhere'), path.join(real, 'linked'));
        t.env.NIGHTSTAND_ROOT_UID = String(process.getuid?.() ?? 0);
        t.env.NIGHTSTAND_RAW_ARCHIVE = path.join(real, 'linked/archive');
        writeFileSync(t.at('dac-dry'), '');
        assert.notEqual(t.run('disable').status, 0);
        assert.deepEqual(readdirSync(path.join(real, 'elsewhere/archive')), []);
    });
    it('disable checks the server user\'s archive as that user, so root opens nothing there', () => {
        const t = box();
        assert.equal(t.run('enable').status, 0);
        writeFileSync(path.join(t.ram, '0000000C.RAW'), 'raw');
        mkdirSync(t.archive);
        writeFileSync(t.at('big'), 'much more than raw');
        symlinkSync(t.at('big'), path.join(t.archive, '0000000C.RAW'));
        const out = t.run('disable');
        assert.notEqual(out.status, 0);
        assert.match(out.stdout, /the memory folder stays until the next restart/);
        assert.match(t.read(t.at('as-dac.log')), /^cmp -s -- \S+0000000C\.RAW \S+0000000C\.RAW$/m);
    });
    it('disable keeps the memory folder when the server user\'s archive already holds a different file of that name', () => {
        const t = box();
        assert.equal(t.run('enable').status, 0);
        writeFileSync(path.join(t.ram, '0000000C.RAW'), 'raw');
        writeFileSync(path.join(t.ram, '0000000D.RAW'), 'more');
        mkdirSync(t.archive);
        writeFileSync(path.join(t.archive, '0000000C.RAW'), 'old');
        const out = t.run('disable');
        assert.notEqual(out.status, 0);
        assert.match(out.stdout, /the memory folder stays until the next restart/);
        assert.equal(t.read(path.join(t.archive, '0000000C.RAW')), 'old');
        // Each file is compared; a command that read the loop's input would skip the second.
        assert.equal(t.read(t.at('as-dac.log')).split('\n').filter(line => line.startsWith('cmp ')).length, 2);
    });
    it('disable replaces a partial copy a killed disable left in the root archive', () => {
        const t = box();
        assert.equal(t.run('enable').status, 0);
        writeFileSync(path.join(t.ram, '0000000C.RAW'), 'raw');
        mkdirSync(t.archive);
        writeFileSync(path.join(t.archive, '.0000000C.RAW.part'), 'r');
        t.env.NIGHTSTAND_ROOT_UID = String(process.getuid?.() ?? 0);
        t.env.NIGHTSTAND_RAW_ARCHIVE = realpathSync(t.archive);
        writeFileSync(t.at('dac-dry'), '');
        assert.equal(t.run('disable').status, 0);
        assert.deepEqual(readdirSync(t.archive), ['0000000C.RAW']);
        assert.equal(t.read(path.join(t.archive, '0000000C.RAW')), 'raw');
    });
    it('disable will not copy as root into an archive that is a link', () => {
        const t = box();
        assert.equal(t.run('enable').status, 0);
        writeFileSync(path.join(t.ram, '0000000C.RAW'), 'raw');
        const elsewhere = t.at('elsewhere');
        mkdirSync(elsewhere);
        symlinkSync(elsewhere, t.archive);
        t.env.NIGHTSTAND_ROOT_UID = String(process.getuid?.() ?? 0);
        writeFileSync(t.at('dac-dry'), '');
        assert.notEqual(t.run('disable').status, 0);
        assert.deepEqual(readdirSync(elsewhere), []);
    });
    it('disable starts the firmware again when it is stopped partway', async () => {
        const t = box();
        assert.equal(t.run('enable').status, 0);
        writeFileSync(t.at('slow-stop'), '');
        const child = spawn('bash', [SCRIPT, 'disable'], { env: t.env, stdio: 'ignore' });
        const exited = new Promise(resolve => child.on('exit', code => resolve(code)));
        for (let i = 0; i < 100 && !/^stop frank\.service$/m.test(t.read(t.logs.systemctl)); i++) {
            await new Promise(resolve => setTimeout(resolve, 50));
        }
        child.kill('SIGTERM');
        assert.notEqual(await exited, 0);
        const log = t.read(t.logs.systemctl);
        const start = log.lastIndexOf('--no-block start frank.service');
        assert.ok(start !== -1, log);
        // The stream must stop watching the memory folder too.
        assert.ok(log.indexOf('--no-block try-restart free-sleep-stream.service', start) > start, log);
        assert.ok(!existsSync(path.join(t.ram, '.active')));
    });
    it('disable restarts the stream when it is stopped while copying RAW to the archive', async () => {
        const t = box();
        assert.equal(t.run('enable').status, 0);
        writeFileSync(path.join(t.ram, '0000000C.RAW'), 'raw');
        writeFileSync(t.at('slow-copy'), '');
        const child = spawn('bash', [SCRIPT, 'disable'], { env: t.env, stdio: 'ignore' });
        const exited = new Promise(resolve => child.on('exit', code => resolve(code)));
        const copying = () => existsSync(t.at('as-dac.log')) && /^cp -pn /m.test(t.read(t.at('as-dac.log')));
        for (let i = 0; i < 100 && !copying(); i++)
            await new Promise(resolve => setTimeout(resolve, 50));
        assert.ok(copying());
        child.kill('SIGTERM');
        assert.notEqual(await exited, 0);
        const log = t.read(t.logs.systemctl);
        const start = log.lastIndexOf('start frank.service');
        assert.ok(log.indexOf('--no-block try-restart free-sleep-stream.service', start) > start, log);
    });
    it('disable fails when the firmware does not start again', () => {
        const t = box();
        assert.equal(t.run('enable').status, 0);
        writeFileSync(t.at('start-fails'), '');
        assert.notEqual(t.run('disable').status, 0);
        const log = t.read(t.logs.systemctl);
        const failed = log.lastIndexOf('\nstart frank.service');
        assert.ok(failed !== -1 && log.indexOf('--no-block start frank.service', failed) > failed, log);
    });
    it('keeps the flash copy when a stray file cannot be copied', () => {
        const t = box();
        assert.equal(t.run('enable').status, 0);
        rmSync(path.join(t.ram, 'machine.json'));
        writeFileSync(path.join(t.ram, 'machine.json'), '{"new":1}');
        chmodSync(path.join(t.ram, 'machine.json'), 0o000);
        t.run('disable');
        assert.equal(t.read(path.join(t.persist, 'machine.json')), '{}');
        assert.deepEqual(readdirSync(t.persist).filter(n => n.startsWith('machine.json.')), []);
    });
    it('enable after disable drops a leftover memory copy that is older than the flash copy', () => {
        const t = box();
        assert.equal(t.run('enable').status, 0);
        rmSync(path.join(t.ram, 'machine.json'));
        writeFileSync(path.join(t.ram, 'machine.json'), '{"old":1}');
        assert.equal(t.run('disable').status, 0);
        writeFileSync(path.join(t.persist, 'machine.json'), '{"newer":1}');
        const before = t.read(t.logs.systemctl).length;
        assert.equal(t.run('enable').status, 0);
        // The second enable restarts the firmware through the drop-in, which runs prepare.
        assert.match(t.read(t.logs.systemctl).slice(before), /^restart frank\.service$/m);
        assert.ok(existsSync(path.join(t.ram, '.active')));
        assert.equal(t.read(path.join(t.persist, 'machine.json')), '{"newer":1}');
        assert.ok(lstatSync(path.join(t.ram, 'machine.json')).isSymbolicLink());
    });
    it('prepare saves stray files over their flash copies before giving up', () => {
        const t = box();
        assert.equal(t.run('enable').status, 0);
        for (const [name, text] of [['machine.json', '{"new":1}'], ['SEQNO.RAW', '9']]) {
            rmSync(path.join(t.ram, name));
            writeFileSync(path.join(t.ram, name), text);
        }
        assert.equal(t.run('prepare').status, 1);
        assert.equal(t.read(path.join(t.persist, 'machine.json')), '{"new":1}');
        assert.equal(t.read(path.join(t.persist, 'SEQNO.RAW')), '9');
        assert.ok(!existsSync(path.join(t.ram, 'machine.json')));
        assert.ok(!existsSync(path.join(t.ram, 'SEQNO.RAW')));
    });
    it('copies a stray file back only over a plain file, never into a directory or through a hard link', () => {
        for (const active of [true, false]) {
            const t = box();
            const outside = t.at('outside.dat');
            writeFileSync(outside, 'old');
            linkSync(outside, path.join(t.persist, 'state.dat'));
            assert.equal(t.run('enable').status, 0);
            if (!active)
                rmSync(path.join(t.ram, '.active'));
            for (const name of ['state.dat', 'deviceinfo']) {
                rmSync(path.join(t.ram, name));
                writeFileSync(path.join(t.ram, name), 'new');
            }
            assert.equal(t.run('disable').status, 0, String(active));
            assert.equal(t.read(outside), 'old', String(active));
            assert.ok(lstatSync(path.join(t.persist, 'deviceinfo')).isDirectory(), String(active));
            assert.deepEqual(readdirSync(path.join(t.persist, 'deviceinfo')), [], String(active));
            assert.equal(t.read(path.join(t.persist, 'state.dat')), active ? 'new' : 'old', String(active));
        }
    });
    it('disable keeps the flash copy when the firmware already fell back to it', () => {
        const t = box();
        assert.equal(t.run('enable').status, 0);
        rmSync(path.join(t.ram, '.active'));
        rmSync(path.join(t.ram, 'machine.json'));
        writeFileSync(path.join(t.ram, 'machine.json'), '{"old":1}');
        assert.equal(t.run('disable').status, 0);
        assert.equal(t.read(path.join(t.persist, 'machine.json')), '{}');
    });
    it('refuses anything else', () => {
        const t = box();
        for (const args of [[], ['on'], ['start'], ['enable', 'x']])
            assert.equal(t.run(...args).status, 2, args.join(' '));
        assert.ok(!existsSync(t.dropin));
    });
});
//# sourceMappingURL=rawInMemoryScript.test.js.map