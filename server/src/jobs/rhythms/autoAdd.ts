// Which suggestion rows may be added without review, which nights count, and the
// exclusions for nights nobody was in bed. Pure: no clock, no disk.
import type { Rhythm, RhythmSuggestion, SuggestionRow } from '../../db/rhythmsSchema.js';
import { levelToF } from '../../db/smartCurve.js';
import { AUTO_STEP_F, AUTO_WARM_LEVEL } from '../../db/suggestionRules.js';
import { isSleepLine, type ExcludeLine, type Line } from './learn.js';

export type AutoBlock = 'near' | 'shape' | 'size' | 'warm';
export type BedRecord = { entered_bed_at: number; left_bed_at: number }; // epoch seconds, as in sleep_records

export function autoRow(rhythm: Rhythm, suggestion: RhythmSuggestion): { row: SuggestionRow; before: number | null } | AutoBlock {
  if (suggestion.near) return 'near';
  const [row, ...rest] = suggestion.rows;
  if (rest.length || !(row.kind === 'base' || (row.kind === 'step' && !row.thenBack))) return 'shape';
  if (row.kind === 'base') {
    // At or under AUTO_WARM_LEVEL, curveBounds keeps the whole Smart curve at or under levelToF(AUTO_WARM_LEVEL).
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

export function presenceExcludes(lines: Line[], present: Set<string>, now: Date): ExcludeLine[] {
  const excludes = new Map<string, ExcludeLine>();
  for (const line of lines.filter(isSleepLine)) {
    const key = `${line.rhythmId}|${line.date}`;
    if (present.has(line.date) || excludes.has(key)) continue;
    excludes.set(key, {
      v: 1, kind: 'exclude', at: now.toISOString(), side: line.side, rhythmId: line.rhythmId, date: line.date, excluded: true,
    });
  }
  return [...excludes.values()];
}
