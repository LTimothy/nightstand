import assert from 'node:assert/strict';
import { it } from 'node:test';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { undoRow, withRows } from '../../db/rhythmRows.js';
import type { SuggestionRow } from '../../db/rhythmsSchema.js';
import { curveBounds, levelToF } from '../../db/smartCurve.js';
import { AUTO_WARM_LEVEL } from '../../db/suggestionRules.js';
import { isSleepLine, parseLine } from './learn.js';
import { nightOf, rhythmOf } from './rhythmsTestData.js';

// autoAdd.js and handChanges.js load config, which needs a data folder.
const folder = mkdtempSync(path.join(tmpdir(), 'nightstand-auto-add-'));
mkdirSync(path.join(folder, 'lowdb'));
process.env.DATA_FOLDER = `${folder}/`;
process.env.ENV = 'local';
const { rhythmPlanKey } = await import('./handChanges.js');
const { autoRow, presenceExcludes, presentDates, unknownDates } = await import('./autoAdd.js');

const evidence = { supporting: 5, firstNight: '2026-11-20', lastNight: '2026-11-28', supportingDates: ['2026-11-20'] };
const step = (over: Partial<Extract<SuggestionRow, { kind: 'step' }>>): SuggestionRow =>
  ({ kind: 'step', key: 'step:down', direction: 'down', ...evidence, time: '23:30', temperatureF: 79, plannedF: 82, ...over });
const base = (over: Partial<Extract<SuggestionRow, { kind: 'base' }>>): SuggestionRow =>
  ({ kind: 'base', key: 'base:down', direction: 'down', ...evidence, baseLevel: -1, currentBaseLevel: 0, ...over });
const onRow: SuggestionRow = { kind: 'on', key: 'on:down', direction: 'down', ...evidence, temperatureF: 79, plannedF: 82 };

const NOW = new Date('2026-12-02T12:00:00Z');
const DAY = 24 * 60 * 60 * 1000;
// Night k started k + 1 days before NOW and ended 8 hours later.
const start = (k: number) => NOW.getTime() - (k + 1) * DAY;
const nightLine = (k: number) => ({
  v: 1, kind: 'night', at: new Date(start(k)).toISOString(), side: 'right', rhythmId: 'off-days', mode: 'manual', planKey: '0'.repeat(12),
  date: new Date(start(k)).toISOString().slice(0, 10),
  sleepStart: new Date(start(k)).toISOString(), sleepEnd: new Date(start(k) + 8 * 60 * 60 * 1000).toISOString(),
});

const HAND = rhythmOf('off-days', nightOf({ on: '22:00', off: '06:00', onTemperature: 82, temperatures: { '03:00': 81 } }));
const suggestion = (rows: SuggestionRow[], near = false) => ({ rhythmId: 'off-days', near, rows });

it('qualifies one step within 3°F, with nothing there before', () => {
  const row = step({ time: '23:30', temperatureF: 79, plannedF: 82 });
  assert.deepEqual(autoRow(HAND, suggestion([row])), { row, before: null });
});
it('records the set point a step replaces', () =>
  assert.equal((autoRow(HAND, suggestion([step({ time: '03:00', replaces: '03:00', temperatureF: 79, plannedF: 81 })])) as { before: number })
    .before, 81));
it('leaves a near miss for review', () => assert.equal(autoRow(HAND, suggestion([step({})], true)), 'near'));
it('leaves two rows for review', () => assert.equal(autoRow(HAND, suggestion([step({}), step({ time: '04:00' })])), 'shape'));
it('leaves a power-on row for review', () => assert.equal(autoRow(HAND, suggestion([onRow])), 'shape'));
it('leaves a step with a return for review', () =>
  assert.equal(autoRow(HAND, suggestion([step({ thenBack: { time: '02:00', temperatureF: 82, supporting: 5 } })])), 'shape'));
it('leaves a step more than 3°F from the plan for review', () =>
  assert.equal(autoRow(HAND, suggestion([step({ temperatureF: 78, plannedF: 82 })])), 'size'));
it('leaves a step above 96°F for review', () =>
  assert.equal(autoRow(HAND, suggestion([step({ direction: 'up', key: 'step:up', temperatureF: 97, plannedF: 95 })])), 'warm'));
it('qualifies a base step to +5 and not to +6', () => {
  const smart = { ...HAND, temperatureMode: 'smart' as const, smart: { ...HAND.smart, baseLevel: 4 } };
  const row = base({ baseLevel: 5, currentBaseLevel: 4 });
  assert.deepEqual(autoRow(smart, suggestion([row])), { row, before: 4 });
  assert.equal(autoRow(smart, suggestion([base({ baseLevel: 6, currentBaseLevel: 5 })])), 'warm');
});
it('leaves a base step of more than one level for review', () => {
  const smart = { ...HAND, temperatureMode: 'smart' as const };
  assert.equal(autoRow(smart, suggestion([base({ baseLevel: -2, currentBaseLevel: 0 })])), 'size');
});
it('keeps the whole curve at or under 96°F for any base it may add', () => {
  // The consent copy says "never above 96°F"; this fails if the curve's bounds ever change.
  for (let level = -10; level <= AUTO_WARM_LEVEL; level++) {
    assert.ok(levelToF(curveBounds(level).max) <= levelToF(AUTO_WARM_LEVEL), String(level));
  }
});
it('counts a night only when an in-bed record overlaps it', () => {
  const lines = [nightLine(0), nightLine(1)].flatMap(l => parseLine(JSON.stringify(l)) ?? []).filter(isSleepLine);
  const s0 = Date.parse(lines[0].sleepStart) / 1000;
  assert.deepEqual([...presentDates(lines, [{ entered_bed_at: s0 + 3600, left_bed_at: s0 + 7200 }])], [lines[0].date]);
  assert.deepEqual(presenceExcludes(lines, new Set<string>([lines[0].date]), NOW).map(l => [l.date, l.excluded]), [[lines[1].date, true]]);
});
it('reads a missing record as an empty bed once a run on the night\'s physical side ended ok', () => {
  const lines = [0, 1, 2, 3, 4].map(nightLine).flatMap(l => parseLine(JSON.stringify(l)) ?? []).filter(isSleepLine);
  const end = (k: number) => Date.parse(lines[k].sleepEnd) / 1000;
  const run = (k: number, status: string, side = 'right') => ({ window_start: end(k) - 60, window_end: end(k) + 60, status, side });
  const runs = [run(0, 'failed'), run(0, 'ok'), run(1, 'ok'), run(1, 'no_data'), run(2, 'running'), run(3, 'failed'), run(4, 'ok', 'left')];
  const unknown = unknownDates(lines, runs, []);
  assert.deepEqual([...unknown].sort(), [lines[2].date, lines[3].date, lines[4].date].sort());
  // Swapped after night 4 ended: that night's person slept on the left.
  assert.equal(unknownDates(lines, runs, [end(4) + 30]).has(lines[4].date), false);
});
it('leaves a night the person chose to count, even without an in-bed record', () => {
  const lines = [nightLine(0), nightLine(1)].flatMap(l => parseLine(JSON.stringify(l)) ?? []).filter(isSleepLine);
  const kept = parseLine(JSON.stringify({
    v: 1, kind: 'exclude', at: NOW.toISOString(), side: 'right', rhythmId: 'off-days', date: lines[1].date, excluded: false,
  }));
  assert.ok(kept);
  assert.deepEqual(presenceExcludes([...lines, kept], new Set<string>(), NOW).map(l => l.date), [lines[0].date]);
});
it('undoes a step or a base row back to the same plan key', () => {
  for (const row of [step({ time: '23:30' }), step({ time: '03:00', replaces: '03:00', temperatureF: 79, plannedF: 81 })]) {
    const ok = autoRow(HAND, suggestion([row])) as { row: SuggestionRow; before: number | null };
    assert.equal(rhythmPlanKey(undoRow(withRows(HAND, [row]), row, ok.before)), rhythmPlanKey(HAND));
  }
  const smart = { ...HAND, temperatureMode: 'smart' as const };
  assert.equal(rhythmPlanKey(undoRow(withRows(smart, [base({ baseLevel: -1, currentBaseLevel: 0 })]), base({}), 0)), rhythmPlanKey(smart));
});
it('undoes a base row to the level recorded at the add, not the row\'s current level', () => {
  const smart = { ...HAND, temperatureMode: 'smart' as const, smart: { ...HAND.smart, baseLevel: 2 } };
  const row = base({ baseLevel: -1, currentBaseLevel: 0 });
  assert.equal(undoRow(withRows(smart, [row]), row, 2).smart.baseLevel, 2);
});
