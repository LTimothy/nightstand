import assert from 'node:assert/strict';
import { it, mock } from 'node:test';
import { EventEmitter } from 'node:events';
import { mkdtempSync, mkdirSync } from 'node:fs';
import * as fsp from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
const folder = mkdtempSync(path.join(tmpdir(), 'nightstand-base-control-'));
mkdirSync(path.join(folder, 'lowdb'));
process.env.DATA_FOLDER = `${folder}/`;
process.env.ENV = 'local';
// A bluetoothctl stand-in that records what it is told.
const sent = [];
const bluetoothctl = Object.assign(new EventEmitter(), {
    stdout: new EventEmitter(),
    stderr: new EventEmitter(),
    stdin: { write: (line) => { sent.push(line.trim()); } },
});
mock.module('child_process', { namedExports: { spawn: () => bluetoothctl, ChildProcess: class {
        } } });
const readFile = fsp.readFile;
mock.module('fs/promises', {
    namedExports: {
        ...fsp,
        readFile: async (file, ...rest) => (file.startsWith('/persistent/AdjustableBase')
            ? JSON.stringify({ Address: 'AA:BB:CC:DD:EE:FF', SplitBase: false })
            : readFile(file, ...rest)),
    },
});
const { trimixBase } = await import('./trimixBaseControl.js');
await new Promise(resolve => setTimeout(resolve, 50));
bluetoothctl.stdout.emit('data', Buffer.from('Connection successful\n'));
it('sends nothing more of a move after Stop', async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
        sent.length = 0;
        const move = trimixBase.setPosition({ head: 30, feet: 20, feedRate: 50 });
        await Promise.resolve();
        await trimixBase.stop();
        mock.timers.tick(500);
        await move;
        const writes = sent.filter(line => line.startsWith('write '));
        assert.equal(writes.length, 2);
        assert.match(writes[1], /0x05 0x00 0x00 0x00 0x00 0xd7/);
    }
    finally {
        mock.timers.reset();
    }
});
//# sourceMappingURL=trimixBaseControl.test.js.map