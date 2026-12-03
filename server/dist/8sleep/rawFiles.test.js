import assert from 'node:assert/strict';
import { describe, it, afterEach } from 'node:test';
import { mkdtempSync, writeFileSync, utimesSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { rawDir, findNewestRawFile } from './rawFiles.js';
describe('rawDir', () => {
    const saved = process.env.POD_RAW_DIR;
    const dirs = [];
    const tempDir = () => {
        const dir = mkdtempSync(path.join(tmpdir(), 'ns-raw-'));
        dirs.push(dir);
        return dir;
    };
    afterEach(() => {
        if (saved === undefined)
            delete process.env.POD_RAW_DIR;
        else
            process.env.POD_RAW_DIR = saved;
        for (const dir of dirs.splice(0))
            rmSync(dir, { recursive: true, force: true });
    });
    it('uses the override when set', () => {
        process.env.POD_RAW_DIR = '/tmp/x';
        assert.equal(rawDir(), '/tmp/x');
    });
    it('uses the memory folder while it is marked active', () => {
        delete process.env.POD_RAW_DIR;
        const tmp = tempDir();
        writeFileSync(path.join(tmp, '.active'), '');
        assert.equal(rawDir(tmp), tmp);
    });
    it('falls back to /persistent', () => {
        delete process.env.POD_RAW_DIR;
        assert.equal(rawDir('/nonexistent-ns-raw'), '/persistent');
    });
    it('finds the newest capture and skips SEQNO.RAW', async () => {
        const tmp = tempDir();
        const now = Date.now() / 1000;
        for (const [name, mtime] of [['A.RAW', now - 60], ['B.RAW', now], ['SEQNO.RAW', now + 60]]) {
            writeFileSync(path.join(tmp, name), '');
            utimesSync(path.join(tmp, name), mtime, mtime);
        }
        assert.equal(await findNewestRawFile(tmp), path.join(tmp, 'B.RAW'));
    });
});
//# sourceMappingURL=rawFiles.test.js.map