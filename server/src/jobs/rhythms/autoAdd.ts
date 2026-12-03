// Which suggestion rows may be added without review, which nights count, the
// exclusions for nights nobody was in bed, and the job that adds them while a side is off.
import moment from 'moment-timezone';
import logger from '../../logger.js';
import { prisma } from '../../db/prisma.js';
import { loadRhythms, updateRhythms } from '../../db/rhythms.js';
import { applySuggestion, withRows } from '../../db/rhythmRows.js';
import type { AppliedChange, Rhythm, RhythmSuggestion, SuggestionRow } from '../../db/rhythmsSchema.js';
import type { Side } from '../../db/schedulesSchema.js';
import schedulesDB from '../../db/schedules.js';
import servicesDB from '../../db/services.js';
import settingsDB from '../../db/settings.js';
import { personWhere, physicalSide, sideSwaps } from '../../db/sideSwaps.js';
import { levelToF } from '../../db/smartCurve.js';
import { AUTO_STEP_F, AUTO_WARM_LEVEL, AUTO_WEEK_DAYS, BASE_STEP } from '../../db/suggestionRules.js';
import { lastDeviceStatus } from '../../8sleep/lastDeviceStatus.js';
import { analyzeSleepKey } from '../analyzeSleep.js';
import { isPythonJobPending } from '../executePython.js';
import { isSchedulePaused } from '../schedulePause.js';
import { currentSleep } from '../scheduleQueries.js';
import { activation } from './activation.js';
import { appendNoteLines, noteId, readChanges, rhythmPlanKey } from './handChanges.js';
import { isSleepLine, learnSuggestions, type AutoLine, type ExcludeLine, type Line, type PlannedRhythm } from './learn.js';
import { sideIssues } from './validate.js';

export type AutoBlock = 'near' | 'shape' | 'size' | 'warm';
export type BedRecord = { entered_bed_at: number; left_bed_at: number }; // epoch seconds, as in sleep_records
export type RunWindow = { window_start: number; window_end: number; status: string; side: string }; // analysis_runs, oldest first

export function autoRow(rhythm: Rhythm, suggestion: RhythmSuggestion): { row: SuggestionRow; before: number | null } | AutoBlock {
  if (suggestion.near) return 'near';
  const [row, ...rest] = suggestion.rows;
  if (rest.length || !(row.kind === 'base' || (row.kind === 'step' && !row.thenBack))) return 'shape';
  if (row.kind === 'base') {
    // At or under AUTO_WARM_LEVEL, curveBounds keeps the whole Smart curve at or under levelToF(AUTO_WARM_LEVEL).
    if (Math.abs(row.baseLevel - row.currentBaseLevel) > BASE_STEP) return 'size';
    if (row.baseLevel > AUTO_WARM_LEVEL) return 'warm';
    return { row, before: row.currentBaseLevel };
  }
  if (Math.abs(row.temperatureF - row.plannedF) > AUTO_STEP_F) return 'size';
  if (row.temperatureF > levelToF(AUTO_WARM_LEVEL)) return 'warm';
  return { row, before: rhythm.night.temperatures[row.time] ?? null };
}

export function presentDates(lines: Line[], records: BedRecord[]): Set<string> {
  const spans = new Map<string, { start: number; end: number }>();
  for (const line of lines.filter(isSleepLine)) {
    const start = Date.parse(line.sleepStart);
    const end = Date.parse(line.sleepEnd);
    const known = spans.get(line.date);
    spans.set(line.date, known ? { start: Math.min(known.start, start), end: Math.max(known.end, end) } : { start, end });
  }
  const present = new Set<string>();
  for (const [date, { start, end }] of spans) {
    if (records.some(r => r.entered_bed_at * 1000 < end && r.left_bed_at * 1000 > start)) present.add(date);
  }
  return present;
}

// Dates no ok analysis on the bed's side covered: no record there says nothing about the bed.
// An ok run that found no record proves it empty, even if a later rerun found no data.
export function unknownDates(lines: Line[], runs: RunWindow[], swaps = sideSwaps()): Set<string> {
  const unknown = new Set<string>();
  for (const line of lines.filter(isSleepLine)) {
    const end = Date.parse(line.sleepEnd) / 1000;
    const side = physicalSide(line.side, end, swaps);
    if (!runs.some(run => run.side === side && run.status === 'ok' && run.window_start <= end && run.window_end >= end)) unknown.add(line.date);
  }
  return unknown;
}

export function presenceExcludes(lines: Line[], present: Set<string>, now: Date): ExcludeLine[] {
  const excludes = new Map<string, ExcludeLine>();
  for (const line of lines.filter(isSleepLine)) {
    const key = `${line.rhythmId}|${line.date}`;
    if (present.has(line.date) || excludes.has(key)) continue;
    // The person's own count or leave-out choice for this night stands.
    if (lines.some(l => l.kind === 'exclude' && l.rhythmId === line.rhythmId && l.date === line.date)) continue;
    excludes.set(key, {
      v: 1, kind: 'exclude', at: now.toISOString(), side: line.side, rhythmId: line.rhythmId, date: line.date, excluded: true,
    });
  }
  return [...excludes.values()];
}

// One side's applied adds, newest first.
export function appliedChanges(lines: Line[]): AppliedChange[] {
  const undone = new Map(lines.flatMap(line => line.kind === 'auto-undo' ? [[line.id, line.at] as const] : []));
  return lines.filter((line): line is AutoLine => line.kind === 'auto' && line.applied).reverse().map(line => ({
    id: line.id, rhythmId: line.rhythmId, row: line.row, before: line.before, counted: line.counted,
    appliedAt: line.at, undoneAt: undone.get(line.id) ?? null,
  }));
}

// Rhythm id to the local date of a preview that stands on the rhythm's current plan.
export function previewDates(lines: Line[], rhythms: PlannedRhythm[], timeZone: string): Map<string, string> {
  const dates = new Map<string, string>();
  for (const line of lines) {
    if (line.kind !== 'auto' || line.applied) continue;
    if (rhythms.some(({ rhythm, planKey }) => rhythm.id === line.rhythmId && planKey === line.planKey)) {
      dates.set(line.rhythmId, moment.tz(line.at, timeZone).format('YYYY-MM-DD'));
    }
  }
  return dates;
}

export type AutoDeps = {
  isOn: (side: Side) => boolean | undefined;
  sleeping: (side: Side, now: Date) => boolean;
  records: (side: Side, from: number, to: number) => Promise<BedRecord[]>;
  analysed: (side: Side, sleepEnd: number) => Promise<boolean>; // sleepEnd in epoch seconds
  runs: (from: number, to: number) => Promise<RunWindow[]>; // both sides
};

export const DEFAULT_DEPS: AutoDeps = {
  isOn: side => lastDeviceStatus()?.[side]?.isOn,
  sleeping: (side, now) => currentSleep(side, now) !== null,
  records: (side, from, to) => prisma.sleep_records.findMany({
    where: { ...personWhere(side, 'entered_bed_at'), left_bed_at: { gte: from }, entered_bed_at: { lte: to } },
    select: { entered_bed_at: true, left_bed_at: true },
  }),
  analysed: async (side, sleepEnd) => {
    // A run's window ends after the sleep, so a swap in between must not move it to the other person.
    const bed = physicalSide(side, sleepEnd);
    if (isPythonJobPending(analyzeSleepKey(bed))) return false;
    const run = await prisma.analysis_runs.findFirst({
      where: { side: bed, kind: 'analyze', status: 'ok', window_start: { lte: sleepEnd }, window_end: { gte: sleepEnd } },
    });
    return run !== null;
  },
  runs: (from, to) => prisma.analysis_runs.findMany({
    where: { kind: 'analyze', window_end: { gte: from }, window_start: { lte: to } },
    select: { window_start: true, window_end: true, status: true, side: true },
    orderBy: { id: 'asc' },
  }),
};

export const AUTO_TICK_MS = 15 * 60_000;
const DAY_MS = 24 * 60 * 60 * 1000;

export async function runAutoAdd(side: Side, now = new Date(), deps: AutoDeps = DEFAULT_DEPS): Promise<'added' | 'previewed' | 'skipped'> {
  await settingsDB.read();
  await schedulesDB.read();
  await servicesDB.read();
  const settings = settingsDB.data;
  if (settings.features.rhythmSuggestions !== true || settings.features.biometricsV2 !== true) return 'skipped';
  if (servicesDB.data.biometrics.enabled !== true) return 'skipped';
  const engine = activation(settings, await loadRhythms(), schedulesDB.data);
  if (!engine.active) return 'skipped';
  if (settings[side].awayMode || isSchedulePaused(settings, side, now)) return 'skipped';
  if (deps.isOn(side) !== false || deps.sleeping(side, now)) return 'skipped';

  const apply = settings[side].adjustAutomatically;
  const sideLines = (await readChanges()).filter(line => line.side === side);
  const autos = sideLines.filter((line): line is AutoLine => line.kind === 'auto');
  // An undone add still counts: an undo signals disagreement.
  if (apply && autos.some(line => line.applied && now.getTime() - Date.parse(line.at) < AUTO_WEEK_DAYS * DAY_MS)) return 'skipped';

  const sleeps = sideLines.filter(isSleepLine);
  const ended = sleeps.filter(line => Date.parse(line.sleepEnd) <= now.getTime());
  const last = ended.reduce<number | null>((max, line) => Math.max(max ?? 0, Date.parse(line.sleepEnd)), null);
  // Last night has no in-bed record until its analysis finishes; counting before then would drop it.
  if (last === null || !(await deps.analysed(side, Math.floor(last / 1000)))) return 'skipped';

  const minStart = Math.min(...sleeps.map(line => Date.parse(line.sleepStart))) / 1000;
  const maxEnd = Math.max(...sleeps.map(line => Date.parse(line.sleepEnd))) / 1000;
  const present = presentDates(sideLines, await deps.records(side, Math.floor(minStart), Math.ceil(maxEnd)));
  for (const date of unknownDates(sideLines, await deps.runs(Math.floor(minStart), Math.ceil(maxEnd)))) present.add(date);
  const planned = Object.values(engine.db[side].rhythms).map(rhythm => ({ rhythm, planKey: rhythmPlanKey(rhythm) }));
  const learned = learnSuggestions([...sideLines, ...presenceExcludes(sideLines, present, now)], planned, now);

  const qualifying = planned.flatMap(({ rhythm, planKey }) => {
    const suggestion = learned.suggestions.find(candidate => candidate.rhythmId === rhythm.id);
    if (!suggestion || autos.some(line => line.rhythmId === rhythm.id && line.planKey === planKey && (!apply || line.applied))) return [];
    const result = autoRow(rhythm, suggestion);
    if (typeof result === 'string') return [];
    const line: AutoLine = {
      v: 1, kind: 'auto', id: noteId(), at: now.toISOString(), side, rhythmId: rhythm.id, planKey,
      planKeyAfter: rhythmPlanKey(withRows(rhythm, [result.row])), applied: false, row: result.row, before: result.before,
      counted: learned.nights[rhythm.id].counted,
    };
    return [line];
  });
  if (!qualifying.length) return 'skipped';

  if (!apply) {
    await appendNoteLines(qualifying);
    for (const line of qualifying) logger.info(`adjust automatically: would add ${line.row.key} to ${line.rhythmId} on ${side}`);
    return 'previewed';
  }

  const [line] = qualifying;
  const today = moment.tz(now, settings.timeZone).format('YYYY-MM-DD');
  let added = false;
  await updateRhythms(draft => {
    const rhythm = Object.hasOwn(draft[side].rhythms, line.rhythmId) ? draft[side].rhythms[line.rhythmId] : undefined;
    if (!rhythm || rhythmPlanKey(rhythm) !== line.planKey) return false;
    const next = applySuggestion(draft[side], line.rhythmId, [line.row]);
    if (sideIssues(next, today, draft[side]).length) return false;
    draft[side] = next;
    added = true;
  });
  if (!added) return 'skipped';
  // shortcut: a crash between the two writes leaves the add without a record (no undo, no re-add on that plan); revisit if it shows up.
  await appendNoteLines([{ ...line, applied: true }]);
  logger.info(`adjust automatically: added ${line.row.key} to ${line.rhythmId} on ${side}`);
  return 'added';
}

let timer: ReturnType<typeof setInterval> | null = null;

export function startAutoAdd(): void {
  if (timer) return;
  timer = setInterval(() => {
    for (const side of ['left', 'right'] as const) {
      runAutoAdd(side).catch((error: unknown) => logger.warn(`adjust automatically: ${side} failed: ${String(error)}`));
    }
  }, AUTO_TICK_MS);
  timer.unref();
}

export function stopAutoAdd(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
