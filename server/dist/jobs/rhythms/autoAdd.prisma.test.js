import { after, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'auto-add-prisma-'));
const server = path.resolve(import.meta.dirname, '../../..');
fs.mkdirSync(path.join(folder, 'lowdb'));
process.env.DATA_FOLDER = `${folder}/`;
process.env.ENV = 'local';
process.env.DATABASE_URL = `file:${folder}/runs.db`;
execFileSync(process.execPath, [
    path.join(server, 'node_modules/prisma/build/index.js'),
    'migrate', 'deploy', '--schema', path.join(server, 'prisma/schema.prisma'),
], { env: process.env, stdio: 'pipe', timeout: 60_000 });
const { prisma } = await import('../../db/prisma.js');
const { DEFAULT_DEPS } = await import('./autoAdd.js');
const { setSideSwaps } = await import('../../db/sideSwaps.js');
after(async () => {
    await prisma.$disconnect();
    fs.rmSync(folder, { recursive: true, force: true });
});
const run = (status, finished) => prisma.$executeRaw `INSERT INTO analysis_runs
  (side, kind, started_at, finished_at, window_start, window_end, status)
  VALUES ('left', 'analyze', 1790600000, ${finished}, 1790550000, 1790640000, ${status})`;
it('does not take a failed run as last night\'s analysis, and lists runs oldest first', async () => {
    await run('failed', 1790600100);
    assert.equal(await DEFAULT_DEPS.analysed('left', 1790620000), false);
    await run('ok', 1790600200);
    assert.equal(await DEFAULT_DEPS.analysed('left', 1790620000), true);
    assert.deepEqual((await DEFAULT_DEPS.runs(1790620000, 1790630000)).map(entry => [entry.side, entry.status]), [['left', 'failed'], ['left', 'ok']]);
    assert.deepEqual(await DEFAULT_DEPS.runs(1790650000, 1790660000), []);
});
it('checks the side the person slept on when the swap came after the sleep ended', async () => {
    await prisma.$executeRaw `DELETE FROM analysis_runs`;
    // The night ended at 1790620000 on the right; the swap at 1790630000 falls inside the run's window.
    await prisma.$executeRaw `INSERT INTO analysis_runs (side, kind, started_at, finished_at, window_start, window_end, status)
    VALUES ('right', 'analyze', 1790600000, 1790600100, 1790550000, 1790640000, 'ok')`;
    setSideSwaps([1790630000]);
    try {
        assert.equal(await DEFAULT_DEPS.analysed('left', 1790620000), true);
        assert.equal(await DEFAULT_DEPS.analysed('right', 1790620000), false);
    }
    finally {
        setSideSwaps([]);
    }
});
//# sourceMappingURL=autoAdd.prisma.test.js.map