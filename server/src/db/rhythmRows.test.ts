import assert from 'node:assert/strict';
import { it } from 'node:test';
import { applySuggestion, withRows } from './rhythmRows.js';
import type { SuggestionRow } from './rhythmsSchema.js';
import { nightOf, rhythmOf, sideOf } from '../jobs/rhythms/rhythmsTestData.js';

const evidence = { supporting: 5, firstNight: '2026-11-20', lastNight: '2026-11-28', supportingDates: ['2026-11-20'] };
const HAND = rhythmOf('off-days', nightOf({ on: '22:00', off: '06:00', temperatures: { '03:00': 79 } }));

it('writes a step, a replaced step and a base row as absolute values', () => {
  const step: SuggestionRow = { kind: 'step', key: 'step:down', direction: 'down', ...evidence, time: '23:30', temperatureF: 79, plannedF: 82 };
  const replace: SuggestionRow = {
    kind: 'step', key: 'step:down', direction: 'down', ...evidence, time: '03:00', replaces: '03:00', temperatureF: 77, plannedF: 79,
  };
  const base: SuggestionRow = { kind: 'base', key: 'base:down', direction: 'down', ...evidence, baseLevel: -1, currentBaseLevel: 0 };
  assert.deepEqual(withRows(HAND, [step]).night.temperatures, { '03:00': 79, '23:30': 79 });
  assert.deepEqual(withRows(HAND, [replace]).night.temperatures, { '03:00': 77 });
  assert.equal(withRows(HAND, [base]).smart.baseLevel, -1);
  assert.deepEqual(HAND.night.temperatures, { '03:00': 79 });
});

it('leaves a side alone for a rhythm it does not have', () => {
  const side = sideOf([HAND]);
  assert.equal(applySuggestion(side, 'gone', []), side);
});
