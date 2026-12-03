import assert from 'node:assert/strict';
import { after, before, beforeEach, it } from 'node:test';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { RhythmsDB } from '../../db/rhythmsSchema.js';
import type { Settings } from '../../db/settingsSchema.js';

const folder = mkdtempSync(path.join(tmpdir(), 'nightstand-auto-add-run-'));
const lowdb = path.join(folder, 'lowdb');
mkdirSync(lowdb);
process.env.DATA_FOLDER = `${folder}/`;
process.env.ENV = 'local';
writeFileSync(path.join(lowdb, 'settingsDB.json'),
  JSON.stringify({ timeZone: 'UTC', features: { rhythms: true, rhythmSuggestions: true, biometricsV2: true } }));

const { dbOf, nightOf, rhythmOf, schedulesOf, sideOf } = await import('./rhythmsTestData.js');
writeFileSync(path.join(lowdb, 'schedulesDB.json'), JSON.stringify(schedulesOf()));
const { runAutoAdd } = await import('./autoAdd.js');
const { default: schedulesDB } = await import('../../db/schedules.js');
const { default: settingsDB, updateSettings } = await import('../../db/settings.js');
const { updateServices } = await import('../../db/services.js');
const { createRhythms, loadRhythms, updateRhythms } = await import('../../db/rhythms.js');
const { legacyFingerprint } = await import('./fingerprint.js');
const { changesPath, flushHandChanges, readChanges, rhythmPlanKey } = await import('./handChanges.js');

const WEEK = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;
const HAND = rhythmOf('off-days', nightOf({ on: '22:00', off: '06:00', onTemperature: 82 }));
const everyDay = () => sideOf([HAND], Object.fromEntries(WEEK.map(day => [day, HAND.id])));
const DAY = 24 * 60 * 60 * 1000;
// Night k started k + 1 days ago at the same clock time and ended 8 hours later.
const start = (k: number) => Date.now() - (k + 1) * DAY;
const nightLine = (side: 'left' | 'right', k: number) => {
  const date = new Date(start(k)).toISOString().slice(0, 10);
  return {
    v: 1, kind: 'night', at: new Date(start(k)).toISOString(), side, rhythmId: HAND.id, mode: 'manual', planKey: rhythmPlanKey(HAND),
    date, sleepStart: new Date(start(k)).toISOString(), sleepEnd: new Date(start(k) + 8 * 60 * 60 * 1000).toISOString(),
  };
};
// Night k as above, with a hand change `offsetMin` after power-on from `fromF` to `targetF`.
const changeLine = (side: 'left' | 'right', k: number, offsetMin: number, fromF: number, targetF: number) => ({
  ...nightLine(side, k), kind: 'change', at: new Date(start(k) + offsetMin * 60_000).toISOString(),
  offsetMin, plannedF: 82, holdF: null, fromF, targetF, phase: null, held: false, source: 'api',
});
// `count` nights, oldest first, with a 23:30 change to 79 on the listed nights (0 is the oldest).
const habit = (side: 'left' | 'right', count: number, on: number[]) =>
  Array.from({ length: count }, (_, index) => count - 1 - index).flatMap(k => [
    nightLine(side, k),
    ...(on.includes(count - 1 - k) ? [changeLine(side, k, 90, 82, 79)] : []),
  ]);
const seed = (lines: object[]) => writeFileSync(changesPath(), lines.map(line => `${JSON.stringify(line)}\n`).join(''));
const autoLine = (rhythmId: string, at: Date) => ({
  v: 1, kind: 'auto', id: 'a1b2c3d4e5f6', at: at.toISOString(), side: 'left', rhythmId, planKey: '0'.repeat(12),
  planKeyAfter: '1'.repeat(12), applied: true, before: null, counted: 5,
  row: { kind: 'step', key: 'step:down', direction: 'down', supporting: 5, firstNight: '2026-11-20', lastNight: '2026-11-28',
    supportingDates: ['2026-11-20'], time: '23:30', temperatureF: 79, plannedF: 82 },
});
const autoLines = async () => (await readChanges()).filter(line => line.kind === 'auto');
const handRhythm = async () => (await loadRhythms() as { db: RhythmsDB }).db.left.rhythms[HAND.id];

const ALL = {
  isOn: () => false, sleeping: () => false,
  records: async () => [{ entered_bed_at: 0, left_bed_at: 2_147_483_647 }], analysed: async () => true, runs: async () => [],
};
const on = (side: 'left' | 'right') => updateSettings(draft => { draft[side].adjustAutomatically = true; });

let initial: Settings;
before(async () => {
  initial = structuredClone(settingsDB.data);
  await schedulesDB.read();
  await createRhythms(dbOf(everyDay(), everyDay(), legacyFingerprint(schedulesDB.data)));
});
after(() => rmSync(folder, { recursive: true, force: true }));
beforeEach(async () => {
  await updateSettings(draft => { Object.assign(draft, structuredClone(initial)); });
  await updateServices(draft => { draft.biometrics.enabled = true; });
  await updateRhythms(draft => { draft.left = everyDay(); draft.right = everyDay(); });
  await flushHandChanges();
  rmSync(changesPath(), { force: true });
  seed(habit('left', 6, [0, 1, 2, 3, 4, 5]));
});

it('adds a qualifying step and records it with its nights', async () => {
  await on('left');
  assert.equal(await runAutoAdd('left', new Date(), ALL), 'added');
  const rhythm = await handRhythm();
  assert.equal(rhythm.night.temperatures['23:30'], 79);
  const [line] = await autoLines();
  assert.ok(line?.kind === 'auto');
  assert.deepEqual([line.applied, line.before, line.counted, line.planKey, line.planKeyAfter, line.row.supportingDates.length],
    [true, null, 6, rhythmPlanKey(HAND), rhythmPlanKey(rhythm), 6]);
});

it('does not add again on a plan it already added to, after an undo', async () => {
  await on('left');
  assert.equal(await runAutoAdd('left', new Date(), ALL), 'added');
  await updateRhythms(draft => { draft.left.rhythms[HAND.id] = HAND; });
  // Moves the add 8 days back, so the 7-day limit cannot be what skips.
  await flushHandChanges();
  const text = readFileSync(changesPath(), 'utf8').split('\n').map(text => {
    if (!text.includes('"kind":"auto"')) return text;
    return JSON.stringify({ ...JSON.parse(text), at: new Date(Date.now() - 8 * DAY).toISOString() });
  }).join('\n');
  writeFileSync(changesPath(), text);
  assert.equal(await runAutoAdd('left', new Date(), ALL), 'skipped');
  assert.equal((await autoLines()).length, 1);
});

it('adds at most once per side in 7 days, undone or not', async () => {
  await on('left');
  const undone = { v: 1, kind: 'auto-undo', id: 'f6e5d4c3b2a1', side: 'left', rhythmId: 'other' };
  seed([...habit('left', 6, [0, 1, 2, 3, 4, 5]), autoLine('other', new Date(Date.now() - 6 * DAY)),
    { ...undone, at: new Date(Date.now() - 5 * DAY).toISOString() }]);
  assert.equal(await runAutoAdd('left', new Date(), ALL), 'skipped');
  seed([...habit('left', 6, [0, 1, 2, 3, 4, 5]), autoLine('other', new Date(Date.now() - 8 * DAY)),
    { ...undone, at: new Date(Date.now() - 7 * DAY).toISOString() }]);
  assert.equal(await runAutoAdd('left', new Date(), ALL), 'added');
});

it('previews once with the switch off and changes no rhythm', async () => {
  assert.equal(await runAutoAdd('left', new Date(), ALL), 'previewed');
  assert.equal(await runAutoAdd('left', new Date(), ALL), 'skipped');
  assert.deepEqual((await autoLines()).map(line => line.kind === 'auto' && line.applied), [false]);
  assert.equal((await handRhythm()).night.temperatures['23:30'], undefined);
});

it('does not count nights without an in-bed record', async () => {
  await on('left');
  const ok = { window_start: 0, window_end: 2_147_483_647, status: 'ok', side: 'left' };
  assert.equal(await runAutoAdd('left', new Date(), { ...ALL, records: async () => [], runs: async () => [ok] }), 'skipped');
});

it('keeps a night whose analysis failed, since its missing record says nothing', async () => {
  await on('left');
  const failed = { window_start: 0, window_end: 2_147_483_647, status: 'failed', side: 'left' };
  assert.equal(await runAutoAdd('left', new Date(), { ...ALL, records: async () => [], runs: async () => [failed] }), 'added');
});

it('keeps nights with no analysis run or one that found no data', async () => {
  await on('left');
  assert.equal(await runAutoAdd('left', new Date(), { ...ALL, records: async () => [] }), 'added');
  await updateRhythms(draft => { draft.left = everyDay(); });
  await flushHandChanges();
  rmSync(changesPath(), { force: true });
  seed(habit('left', 6, [0, 1, 2, 3, 4, 5]));
  const empty = { window_start: 0, window_end: 2_147_483_647, status: 'no_data', side: 'left' };
  assert.equal(await runAutoAdd('left', new Date(), { ...ALL, records: async () => [], runs: async () => [empty] }), 'added');
});

it('waits for last night\'s analysis before counting', async () => {
  await on('left');
  assert.equal(await runAutoAdd('left', new Date(), { ...ALL, analysed: async () => false }), 'skipped');
  assert.equal((await readChanges()).some(line => line.kind === 'auto'), false);
  assert.equal(await runAutoAdd('left', new Date(), ALL), 'added');
});

it('does not apply when the plan changed after the suggestion was learned', async () => {
  await on('left');
  const records = async () => {
    await updateRhythms(draft => { draft.left.rhythms[HAND.id].night.power.onTemperature = 81; });
    return ALL.records();
  };
  assert.equal(await runAutoAdd('left', new Date(), { ...ALL, records }), 'skipped');
  assert.equal((await handRhythm()).night.temperatures['23:30'], undefined);
  assert.equal((await readChanges()).some(line => line.kind === 'auto'), false);
});

for (const [name, change, deps] of [
  ['skips an away side', (s: Settings) => { s.left.awayMode = true; }, ALL],
  ['skips a paused side', (s: Settings) => { s.left.scheduleOverrides.pause = { active: true, expiresAt: '' }; }, ALL],
  ['skips with Suggestions off', (s: Settings) => { s.features.rhythmSuggestions = false; }, ALL],
  ['skips with New sleep tracking off', (s: Settings) => { s.features.biometricsV2 = false; }, ALL],
  ['skips a side that is on', () => {}, { ...ALL, isOn: () => true }],
  ['skips when the on state is unknown', () => {}, { ...ALL, isOn: () => undefined }],
  ['skips while a sleep is running', () => {}, { ...ALL, sleeping: () => true }],
] as const) it(name, async () => {
  await on('left');
  await updateSettings(change);
  assert.equal(await runAutoAdd('left', new Date(), deps), 'skipped');
  assert.equal((await readChanges()).some(line => line.kind === 'auto'), false);
});

it('skips with Biometrics off', async () => {
  await on('left');
  await updateServices(draft => { draft.biometrics.enabled = false; });
  assert.equal(await runAutoAdd('left', new Date(), ALL), 'skipped');
});
