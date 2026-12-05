import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import config from '../config.js';
import logger from '../logger.js';
import { RAW_RAM, rawDir } from '../8sleep/rawFiles.js';
import settingsDB, { updateSettings } from '../db/settings.js';
import servicesDB from '../db/services.js';
import { natsFound } from '../sensorSource.js';
import { bedInUseReasons } from './bedInUse.js';
import { pythonJobsPending } from './executePython.js';
import {
  assertOperationsIdle, errorDetail, holdOperations, OperationBusyError, PrivilegedCommandError, rebootPending, runPrivilegedCommand,
} from './privilegedCommand.js';

// Parsed `raw_in_memory.sh status` output: used for `supported`, the startup sync and the open-file count.
export type RawMemoryStatus = {
  supported: boolean; startScript: boolean;
  enabled: boolean; active: boolean; sizeKb: number; usedKb: number; pid: number; fds: number; stray: number;
};
// What the health loop reads itself, without sudo; `fds` only on the ticks that ran `status`.
export type RawHealth = {
  enabled: boolean; active: boolean; sizeKb: number; usedKb: number; pid: number; stray: number; fellBack: boolean;
  summariesFresh: boolean; fds?: number; memAvailableKb?: number;
};
export type Watch = {
  pid: number; pidChanges: number[]; inactiveChecks: number; lowMemoryChecks: number; activeSince: number | null; ticks: number;
  fds: { pid: number; baseline: number | null } | null;
};
export type Problem = { reason: string; urgent: boolean };

export const PID_CHANGES = 3, PID_WINDOW_MS = 15 * 60_000, CHECK_MS = 60_000;
export const FDS_EVERY = 15, FDS_GROWTH = 5, SUMMARIES_MS = 30 * 60_000;
export const DROPIN = '/etc/systemd/system/frank.service.d/20-nightstand-raw-in-memory.conf';
export const FALLBACK_MARK = '/usr/local/lib/nightstand/raw-in-memory/raw-in-memory-fallback';
const SUMMARIES = `${config.dbFolder}summaries/sec`;
const LAST_OFF = `${config.dbFolder}raw-in-memory-off.json`;
const RESTARTS = 'The firmware restarted 3 times in 15 minutes.';
// Turning on needs 512 MB more than the folder; under 256 MB the Pod is short of memory with the folder in use.
const LOW_MEMORY_KB = 256 * 1024;

// MemAvailable from /proc/meminfo in kB, or undefined when it cannot be read.
function memAvailableKb(meminfo = '/proc/meminfo'): number | undefined {
  try {
    const found = /^MemAvailable:\s+(\d+)/m.exec(readFileSync(meminfo, 'utf8'))?.[1];
    return found === undefined ? undefined : Number(found);
  } catch {
    return undefined;
  }
}

export const newWatch = (): Watch => ({ pid: 0, pidChanges: [], inactiveChecks: 0, lowMemoryChecks: 0, activeSince: null, ticks: 0, fds: null });

export function parseStatus(text: string): RawMemoryStatus | null {
  const values = new Map(text.split('\n').map(line => line.split('=', 2) as [string, string]));
  const keys = ['supported', 'start_script', 'enabled', 'active', 'size_kb', 'used_kb', 'pid', 'fds', 'stray'];
  if (keys.some(key => values.get(key) === undefined)) return null;
  const yes = (key: string) => values.get(key) === 'yes';
  const number = (key: string) => Number(values.get(key)) || 0;
  return {
    supported: yes('supported'), startScript: yes('start_script'),
    enabled: yes('enabled'), active: yes('active'), sizeKb: number('size_kb'),
    usedKb: number('used_kb'), pid: number('pid'), fds: number('fds'), stray: number('stray'),
  };
}

// Only the two newest day folders: a summary saved in the last 30 minutes is in today's or, just after midnight, yesterday's.
export function summariesFresh(dir = SUMMARIES, now = Date.now()): boolean {
  try {
    const days = readdirSync(dir).filter(name => /^\d{4}-\d{2}-\d{2}$/.test(name)).sort().reverse().slice(0, 2);
    return days.some(day => {
      const folder = path.join(dir, day);
      return statSync(folder).isDirectory() && readdirSync(folder)
        .some(name => name.endsWith('.npz') && now - statSync(path.join(folder, name)).mtimeMs <= SUMMARIES_MS);
    });
  } catch {
    return false;
  }
}

const frankPid = async () => {
  try {
    const { stdout } = await promisify(execFile)('/bin/systemctl', ['show', 'frank.service', '--property=MainPID', '--value']);
    return Number(stdout.trim()) || 0;
  } catch {
    return 0;
  }
};

export async function readHealth(
  paths: { ram: string; dropin: string; mark: string; summaries: string; meminfo?: string } =
  { ram: RAW_RAM, dropin: DROPIN, mark: FALLBACK_MARK, summaries: SUMMARIES },
  mainPid: () => Promise<number> = frankPid,
  biometricsOn = () => servicesDB.data.biometrics.enabled,
  jobsPending = pythonJobsPending,
): Promise<RawHealth> {
  const active = existsSync(path.join(paths.ram, '.active'));
  let sizeKb = 0, usedKb = 0, stray = 0;
  if (active) {
    const fs = await fsp.statfs(paths.ram);
    sizeKb = Math.round(fs.blocks * fs.bsize / 1024);
    usedKb = Math.round((fs.blocks - fs.bfree) * fs.bsize / 1024);
    stray = (await fsp.readdir(paths.ram, { withFileTypes: true }))
      .filter(entry => !entry.isSymbolicLink() && (entry.name === 'SEQNO.RAW' || !entry.name.endsWith('.RAW'))
        && !['.active', 'ram-archive'].includes(entry.name))
      .length;
  }
  // The Pod's own analysis and calibration use memory for a while; a reading taken during one is skipped.
  const memKb = active && !jobsPending() ? memAvailableKb(paths.meminfo) : undefined;
  return {
    enabled: existsSync(paths.dropin), active, sizeKb, usedKb, pid: await mainPid(), stray,
    fellBack: existsSync(paths.mark), ...(memKb === undefined ? {} : { memAvailableKb: memKb }),
    // With biometrics off nothing writes summaries, and nothing reads the RAW they would replace.
    summariesFresh: active && (!biometricsOn() || summariesFresh(paths.summaries)),
  };
}

export function healthProblem(health: RawHealth, watch: Watch, now: number): Problem | null {
  const startedWithout = health.enabled && !health.active;
  watch.inactiveChecks = startedWithout ? watch.inactiveChecks + 1 : 0;
  const lowMemory = health.active && health.memAvailableKb !== undefined && health.memAvailableKb < LOW_MEMORY_KB;
  watch.lowMemoryChecks = lowMemory ? watch.lowMemoryChecks + 1 : 0;
  if (health.active) watch.activeSince ??= now;
  else { watch.activeSince = null; watch.fds = null; watch.ticks = 0; }
  if (health.pid > 0 && health.pid !== watch.pid) {
    if (watch.pid > 0) watch.pidChanges.push(now);
    watch.pid = health.pid;
  }
  watch.pidChanges = watch.pidChanges.filter(at => now - at < PID_WINDOW_MS);
  let fdsGrew = false;
  if (health.active && health.fds !== undefined && health.fds > 0) {
    // The first count of a process can be from before it opened everything, so the second is the baseline.
    if (watch.fds?.pid !== health.pid) watch.fds = { pid: health.pid, baseline: null };
    else if (watch.fds.baseline === null) watch.fds.baseline = health.fds;
    else fdsGrew = health.fds > watch.fds.baseline + FDS_GROWTH;
  }

  if (health.fellBack) return { reason: RESTARTS, urgent: true };
  if (startedWithout && watch.inactiveChecks >= 2) return { reason: 'The firmware started without it.', urgent: true };
  if (health.active && health.sizeKb > 0 && health.usedKb * 2 >= health.sizeKb) {
    return { reason: 'Its memory folder was half full.', urgent: true };
  }
  if (watch.pidChanges.length >= PID_CHANGES) return { reason: RESTARTS, urgent: true };
  // Summaries are saved every 15 minutes; past the 30 minutes of RAW kept in memory, an outage loses the stretch.
  if (health.active && !health.summariesFresh && watch.activeSince !== null && now - watch.activeSince >= SUMMARIES_MS) {
    return { reason: 'Sensor summaries stopped being saved.', urgent: true };
  }
  // The loop runs only while the switch is on, so a missing drop-in means it was undone, or a disable failed partway.
  if (!health.enabled) return { reason: 'It was undone outside Nightstand.', urgent: false };
  if (fdsGrew) return { reason: 'The firmware kept more and more files open.', urgent: false };
  // A firmware file kept in memory instead of on flash can break thermal control, so this does not wait for an empty bed.
  if (health.stray > 0) return { reason: 'The firmware saved a new file in memory.', urgent: true };
  if (watch.lowMemoryChecks >= 2) return { reason: 'The Pod was low on memory.', urgent: false };
  return null;
}

// disable stops the firmware and copies the memory folder back to flash, the same as the switch to upstream allows.
export const RAW_SCRIPT_TIMEOUT_MS = 300_000;
const SCRIPT = { timeout: RAW_SCRIPT_TIMEOUT_MS, action: 'run raw_in_memory.sh for' };
// Literal commands, so setupServicesScript.test.ts can match them to the sudo rules.
const runScript = async (on: boolean) => {
  if (config.remoteDevMode) return;
  await (on
    ? runPrivilegedCommand(['/bin/bash', '/usr/local/lib/nightstand/live/scripts/raw_in_memory.sh', 'enable'], 'frank.service', SCRIPT)
    : runPrivilegedCommand(['/bin/bash', '/usr/local/lib/nightstand/live/scripts/raw_in_memory.sh', 'disable'], 'frank.service', SCRIPT));
};
const runStatus = async () => {
  if (config.remoteDevMode) return '';
  return runPrivilegedCommand(['/bin/bash', '/usr/local/lib/nightstand/live/scripts/raw_in_memory.sh', 'status'], 'frank.service');
};
const saveFlag = async (on: boolean) => {
  await updateSettings(draft => { draft.features.rawInMemory = on; });
};

const savedFlag = async () => {
  await settingsDB.read();
  return settingsDB.data.features.rawInMemory;
};

export async function rawInMemoryStatus(run: () => Promise<string> = runStatus): Promise<RawMemoryStatus | null> {
  try {
    return parseStatus(await run());
  } catch {
    return null;
  }
}

// The same RAW cadence, size and free memory that enable checks, read without sudo.
// Why the memory folder would not work now, or null when it would: 'waiting' until the firmware has written
// two RAW files in the last 40 minutes, which takes a while after every firmware restart.
export function rawInMemoryLive(dir = rawDir(), meminfo = '/proc/meminfo', now = Date.now()): 'waiting' | 'tooBig' | 'lowMemory' | null {
  try {
    const raws = readdirSync(dir).filter(name => name.endsWith('.RAW') && name !== 'SEQNO.RAW').flatMap(name => {
      try {
        const stats = statSync(path.join(dir, name));
        return stats.isFile() ? [stats] : [];
      } catch {
        return [];
      }
    }).sort((a, b) => b.mtimeMs - a.mtimeMs);
    if (raws.filter(stats => now - stats.mtimeMs < 40 * 60_000).length < 2) return 'waiting';
    // The newest file is still being written, so the largest finished one sizes the folder.
    const big = Math.max(0, ...raws.filter(stats => now - stats.mtimeMs < 120 * 60_000).slice(1).map(stats => stats.size));
    const sizeMb = Math.max(64, Math.ceil(big * 12 / 1_048_576));
    if (sizeMb > 160) return 'tooBig';
    return (memAvailableKb(meminfo) ?? 0) >= (sizeMb + 512) * 1024 ? null : 'lowMemory';
  } catch {
    return 'waiting';
  }
}

// The start script and unit check needs root: a yes is kept for the server process, a no for an hour
// (systemd can answer badly during a reload), and a status it could not read is asked again.
const RECHECK_MS = 60 * 60_000;
let startScriptCheck: { at: number; status: Promise<RawMemoryStatus | null> } | undefined;
export type RawBlocker = 'startScript' | 'nats' | 'biometrics' | NonNullable<ReturnType<typeof rawInMemoryLive>>;

// Why the switch is not offered, null when it is, undefined when the status could not be read.
export async function rawInMemoryBlocker(
  status = rawInMemoryStatus, fresh = () => summariesFresh(), nats = () => natsFound(servicesDB.data.biometrics),
  live = () => rawInMemoryLive(), now = Date.now,
): Promise<RawBlocker | null | undefined> {
  if (startScriptCheck) {
    const previous = await startScriptCheck.status;
    if (previous?.startScript === false && now() - startScriptCheck.at >= RECHECK_MS) startScriptCheck = undefined;
  }
  startScriptCheck ??= { at: now(), status: status() };
  const check = startScriptCheck;
  const current = await check.status;
  if (!current) {
    if (startScriptCheck === check) startScriptCheck = undefined;
    return undefined;
  }
  if (!current.startScript) return 'startScript';
  if (nats()) return 'nats';
  if (!fresh()) return 'biometrics';
  return live();
}

export async function rawInMemorySupported(...args: Parameters<typeof rawInMemoryBlocker>): Promise<boolean | null> {
  const blocker = await rawInMemoryBlocker(...args);
  return blocker === undefined ? null : blocker === null;
}

export const RAW_LEFT_IN_MEMORY = 'Raw sensor data is back on flash, but some RAW files could not be copied out of memory. '
  + 'They stay in memory until the next restart.';
export const FIRMWARE_NOT_RESTARTED = 'Keep raw sensor data in memory is off, but the firmware did not start again.';
// Memory mode is undone, but no firmware process runs; the script queues one more start and the stock unit restarts it.
export class FirmwareNotRestartedError extends Error {}

// disable can exit non-zero once memory mode is undone, when a later step failed. Returns whether it is undone,
// throws FirmwareNotRestartedError when the firmware is not running, and logs what the script reported.
async function undoneAnyway(error: unknown, status: () => Promise<RawMemoryStatus | null>): Promise<boolean> {
  if (error instanceof OperationBusyError) return false;
  const after = await status().catch(() => null);
  if (!after || after.enabled || after.active) return false;
  logger.warn(`Keep raw sensor data in memory is off, but disable reported: ${errorDetail(error)}`);
  if (after.pid <= 0) throw new FirmwareNotRestartedError(FIRMWARE_NOT_RESTARTED);
  return true;
}

// A disable cut short by its timeout may also have stopped before the RAW copy finished.
const leftInMemory = (error: unknown) => error instanceof PrivilegedCommandError
  && (error.output.includes('the memory folder stays') || error.output.endsWith('(timed out)'));

// Returns a warning for the person who turned it off when RAW files stayed behind in memory.
export async function applyRawInMemory(
  on: boolean, run: (on: boolean) => Promise<unknown> = runScript, hold = holdOperations, status = rawInMemoryStatus,
): Promise<string | null> {
  try {
    await hold(() => run(on));
    return null;
  } catch (error) {
    if (on || !await undoneAnyway(error, status)) throw error;
    return leftInMemory(error) ? RAW_LEFT_IN_MEMORY : null;
  }
}

export function readLastOff(file = LAST_OFF): { at: string; reason: string } | null {
  try {
    const value = JSON.parse(readFileSync(file, 'utf8'));
    return typeof value?.at === 'string' && typeof value?.reason === 'string' ? { at: value.at, reason: value.reason } : null;
  } catch {
    return null;
  }
}

export function clearLastOff(file = LAST_OFF) {
  rmSync(file, { force: true });
}

// A killed enable can leave the firmware in memory with the switch off, which nothing watches. True once it runs the usual way.
export async function undoFailedEnable(status = rawInMemoryStatus, run = runScript, hold = holdOperations): Promise<boolean> {
  try {
    const current = await status();
    if (!current) return false;
    if (current.enabled) await applyRawInMemory(false, run, hold);
    return true;
  } catch {
    return false;
  }
}

// The switch stays on when the script fails; the next check tries again, or reads a removed drop-in as undone.
// scriptDone: the drop-in and marker are already gone, and disable restarts the stream even when cut short, so it is not run again.
export async function turnOffRawInMemory(
  reason: string, run: (on: boolean) => Promise<unknown> = runScript, save = saveFlag, scriptDone = false, status = rawInMemoryStatus,
) {
  if (!scriptDone) {
    try {
      await run(false);
    } catch (error) {
      try {
        if (!await undoneAnyway(error, status)) throw error;
      } catch (stopped) {
        if (!(stopped instanceof FirmwareNotRestartedError)) throw stopped;
        logger.warn('Keep raw sensor data in memory turned off, but the firmware did not start again.');
      }
    }
  }
  await save(false);
  writeFileSync(LAST_OFF, JSON.stringify({ at: new Date().toISOString(), reason }));
  logger.warn(`Keep raw sensor data in memory turned itself off: ${reason}`);
}

const operationBusy = async () => {
  if (rebootPending()) return true;
  try {
    await assertOperationsIdle();
    return false;
  } catch {
    return true;
  }
};

export async function checkRawInMemory(watch: Watch, deps: {
  read?: typeof readHealth; inUse?: typeof bedInUseReasons; turnOff?: (reason: string, scriptDone: boolean) => Promise<void>;
  status?: () => Promise<RawMemoryStatus | null>; busy?: () => Promise<boolean>; now?: () => number;
  isOn?: () => Promise<boolean>; disable?: () => Promise<unknown>;
} = {}) {
  const {
    read = readHealth, inUse = bedInUseReasons,
    turnOff = (reason, done) => turnOffRawInMemory(reason, runScript, saveFlag, done), status = rawInMemoryStatus, busy = operationBusy,
    now = Date.now, isOn = savedFlag, disable = () => applyRawInMemory(false),
  } = deps;
  const health = await read();
  // Switch off but still set up, as when the startup sync could not wait for an empty bed: undo it like a stray file.
  if (!await isOn()) {
    if (!health.enabled || await busy() || (await inUse()).length > 0) return;
    if (!await isOn()) await disable();
    return;
  }
  // The open-file count needs root, so it is read through sudo only now and then.
  if (health.active && watch.ticks++ % FDS_EVERY === 0) {
    const current = await status();
    if (current && current.pid === health.pid) health.fds = current.fds;
  }
  const problem = healthProblem(health, watch, now());
  if (!problem) return;
  // Turning off restarts the firmware, so a problem that is not urgent waits for an empty bed.
  if (!problem.urgent && (await busy() || (await inUse()).length > 0)) return;
  // A turn-off from Settings may have finished while this tick ran.
  if (!await isOn()) return;
  await turnOff(problem.reason, !health.enabled && !health.active);
}

export async function syncRawInMemory(on: boolean, deps: {
  status?: () => Promise<RawMemoryStatus | null>; run?: (on: boolean) => Promise<unknown>;
  save?: (on: boolean) => Promise<void>; hold?: typeof holdOperations; inUse?: typeof bedInUseReasons;
} = {}) {
  const { status = rawInMemoryStatus, run = runScript, save = saveFlag, hold = holdOperations, inUse = bedInUseReasons } = deps;
  try {
    const current = await status();
    if (!current) return;
    if (on && !current.enabled) await turnOffRawInMemory('It was undone outside Nightstand.', run, save);
    else if (!on && current.enabled) {
      // Disable restarts the firmware; with a side on, the health check undoes it once the bed is empty.
      if ((await inUse()).length > 0) {
        logger.warn('Keep raw sensor data in memory is off but still set up; it is undone once both sides are off.');
        return;
      }
      await applyRawInMemory(false, run, hold);
    }
  } catch (error) {
    logger.warn(`Could not sync Keep raw sensor data in memory: ${errorDetail(error)}`);
  }
}

// With the switch off, a tick only matters while a drop-in is left over; one stat keeps an unused Pod from spawning systemctl.
export const healthTickWanted = (on: boolean, dropin = DROPIN) => on || existsSync(dropin);

let timer: NodeJS.Timeout | undefined;
export function startRawInMemoryHealth(isOn: () => boolean) {
  if (timer) return;
  let watch = newWatch();
  let running = false;
  timer = setInterval(() => {
    const on = isOn();
    if (!on) watch = newWatch();
    if (!healthTickWanted(on) || running) return;
    running = true;
    checkRawInMemory(watch)
      .catch(error => logger.warn(`Keep raw sensor data in memory check failed: ${errorDetail(error)}`))
      .finally(() => { running = false; });
  }, CHECK_MS);
  timer.unref();
}
