import { existsSync } from 'fs';
import fsp from 'fs/promises';
import path from 'path';
export const RAW_RAM = '/run/nightstand-raw';
// Where the firmware writes its rolling RAW captures: the override, the
// memory folder while its marker exists, or /persistent. Tests point it elsewhere.
export function rawDir(ram = RAW_RAM) {
    return process.env.POD_RAW_DIR || (existsSync(path.join(ram, '.active')) ? ram : '/persistent');
}
export const RECORD_START = Buffer.from([0xa2, 0x63, 0x73, 0x65, 0x71]);
// The newest *.RAW by modification time. SEQNO.RAW is the firmware's
// sequence counter, not a capture.
export async function findNewestRawFile(dir = rawDir()) {
    let entries;
    try {
        entries = await fsp.readdir(dir);
    }
    catch {
        return null;
    }
    let newest = null;
    let newestMtime = -Infinity;
    for (const name of entries) {
        if (!name.endsWith('.RAW') || name === 'SEQNO.RAW')
            continue;
        const full = path.join(dir, name);
        try {
            const stats = await fsp.stat(full);
            if (!stats.isFile())
                continue;
            if (stats.mtimeMs > newestMtime) {
                newestMtime = stats.mtimeMs;
                newest = full;
            }
        }
        catch {
            // Rolled away between readdir and stat.
        }
    }
    return newest;
}
//# sourceMappingURL=rawFiles.js.map