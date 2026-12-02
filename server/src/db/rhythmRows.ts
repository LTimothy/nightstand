// Shared by server and app: type-only imports.
import type { Rhythm, SideRhythms, SuggestionRow } from './rhythmsSchema.js';

// The app's TypeScript lib predates Object.hasOwn.
const hasOwn = (object: object, key: string) => Object.prototype.hasOwnProperty.call(object, key);

// Each row is an absolute write, so any subset of a suggestion is itself a valid change.
export function withRows(rhythm: Rhythm, rows: SuggestionRow[]): Rhythm {
  const next = structuredClone(rhythm);
  for (const row of rows) {
    if (row.kind === 'base') {
      next.smart.baseLevel = row.baseLevel;
      continue;
    }
    if (row.kind === 'on') next.night.power.onTemperature = row.temperatureF;
    else next.night.temperatures[row.time] = row.temperatureF;
    if (row.thenBack) next.night.temperatures[row.thenBack.time] = row.thenBack.temperatureF;
  }
  return next;
}

export function applySuggestion(side: SideRhythms, rhythmId: string, rows: SuggestionRow[]): SideRhythms {
  if (!hasOwn(side.rhythms, rhythmId)) return side;
  return { ...side, rhythms: { ...side.rhythms, [rhythmId]: withRows(side.rhythms[rhythmId], rows) } };
}

// Puts back what one automatic row replaced: before is the earlier base level, or the set point at row.time (null when none).
export function undoRow(rhythm: Rhythm, row: SuggestionRow, before: number | null): Rhythm {
  const next = structuredClone(rhythm);
  if (row.kind === 'base') {
    if (before !== null) next.smart.baseLevel = before;
  } else if (row.kind === 'step') {
    if (before === null) delete next.night.temperatures[row.time];
    else next.night.temperatures[row.time] = before;
  }
  return next;
}
