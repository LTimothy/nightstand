import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import express from 'express';
const folder = mkdtempSync(path.join(tmpdir(), 'nightstand-auto-route-'));
const lowdb = path.join(folder, 'lowdb');
mkdirSync(lowdb);
process.env.DATA_FOLDER = `${folder}/`;
process.env.ENV = 'local';
writeFileSync(path.join(lowdb, 'settingsDB.json'), JSON.stringify({ timeZone: 'UTC', features: { rhythms: true, rhythmSuggestions: true } }));
const { dbOf, nightOf, rhythmOf, schedulesOf, sideOf } = await import('../../jobs/rhythms/rhythmsTestData.js');
writeFileSync(path.join(lowdb, 'schedulesDB.json'), JSON.stringify(schedulesOf()));
const { default: router } = await import('./rhythms.js');
const { default: schedulesDB } = await import('../../db/schedules.js');
const { updateSettings } = await import('../../db/settings.js');
const { createRhythms, loadRhythms, updateRhythms } = await import('../../db/rhythms.js');
const { withRows } = await import('../../db/rhythmRows.js');
const { legacyFingerprint } = await import('../../jobs/rhythms/fingerprint.js');
const { changesPath, flushHandChanges, rhythmPlanKey } = await import('../../jobs/rhythms/handChanges.js');
const { SuggestionsResponseSchema } = await import('../../db/rhythmsSchema.js');
const WEEK = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const HAND = rhythmOf('off-days', nightOf({ on: '22:00', off: '06:00', onTemperature: 82 }));
const everyDay = () => sideOf([HAND], Object.fromEntries(WEEK.map(day => [day, HAND.id])));
const ID = 'a1b2c3d4e5f6';
const evidence = { supporting: 6, firstNight: '2026-11-20', lastNight: '2026-11-28', supportingDates: ['2026-11-20'] };
const STEP = { kind: 'step', key: 'step:down', direction: 'down', ...evidence, time: '23:30', temperatureF: 79, plannedF: 82 };
const DAY = 24 * 60 * 60 * 1000;
const start = (k) => Date.now() - (k + 1) * DAY;
const nightLine = (k, planKey = rhythmPlanKey(HAND)) => ({
    v: 1, kind: 'night', at: new Date(start(k)).toISOString(), side: 'left', rhythmId: HAND.id, mode: 'manual', planKey,
    date: new Date(start(k)).toISOString().slice(0, 10),
    sleepStart: new Date(start(k)).toISOString(), sleepEnd: new Date(start(k) + 8 * 60 * 60 * 1000).toISOString(),
});
// Six nights, each with a 23:30 change from 82 to 79.
const habit = (planKey = rhythmPlanKey(HAND)) => Array.from({ length: 6 }, (_, index) => 5 - index).flatMap(k => [
    nightLine(k, planKey),
    {
        ...nightLine(k, planKey), kind: 'change', at: new Date(start(k) + 90 * 60_000).toISOString(),
        offsetMin: 90, plannedF: 82, holdF: null, fromF: 82, targetF: 79, phase: null, held: false, source: 'api',
    },
]);
const seed = (lines) => writeFileSync(changesPath(), lines.map(line => `${JSON.stringify(line)}\n`).join(''));
const putLeft = (rhythm) => updateRhythms(draft => { draft.left.rhythms[rhythm.id] = rhythm; });
const stored = async (id) => {
    const load = await loadRhythms();
    assert.ok(load.state === 'ok');
    return load.db.left.rhythms[id];
};
const autoLine = (row, before, rhythm, over = {}) => ({
    v: 1, kind: 'auto', id: ID, at: new Date().toISOString(), side: 'left', rhythmId: rhythm.id, planKey: rhythmPlanKey(rhythm),
    planKeyAfter: rhythmPlanKey(withRows(rhythm, [row])), applied: true, row, before, counted: 6, ...over,
});
// The rhythm with the row added, and the auto line that records it.
const seedAdd = async (row, before, rhythm = HAND) => {
    await putLeft(withRows(rhythm, [row]));
    seed([autoLine(row, before, rhythm)]);
};
let server;
let baseUrl;
before(async () => {
    await schedulesDB.read();
    await createRhythms(dbOf(everyDay(), everyDay(), legacyFingerprint(schedulesDB.data)));
    const app = express();
    app.use(express.json());
    app.use(router);
    server = createServer(app);
    await new Promise(resolve => server.listen(0, resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
    await new Promise(resolve => { server.closeAllConnections(); server.close(() => resolve()); });
    rmSync(folder, { recursive: true, force: true });
});
beforeEach(async () => {
    await flushHandChanges();
    rmSync(changesPath(), { force: true });
    await updateSettings(draft => { draft.left.adjustAutomatically = false; });
    await putLeft(HAND);
});
const get = async (query) => {
    const response = await fetch(`${baseUrl}/rhythms/suggestions${query}`);
    return { status: response.status, body: await response.json() };
};
const post = async (route, body) => {
    const response = await fetch(`${baseUrl}/rhythms/suggestions/${route}`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : undefined };
};
describe('GET /rhythms/suggestions with automatic adds', () => {
    it('GET lists an added change with its nights', async () => {
        await seedAdd(STEP, null);
        const { body } = await get('?side=left');
        assert.equal(SuggestionsResponseSchema.safeParse(body).success, true);
        assert.deepEqual(body.applied.map((e) => [e.id, e.before, e.counted, e.undoneAt]), [[ID, null, 6, null]]);
    });
    it('GET marks a suggestion a preview stands on, and not once the plan changed or the switch is on', async () => {
        const preview = autoLine(STEP, null, HAND, { applied: false, at: '2026-11-30T15:00:00Z' });
        seed([...habit(), preview]);
        assert.equal((await get('?side=left')).body.suggestions[0].wouldAddOn, '2026-11-30');
        assert.deepEqual((await get('?side=left')).body.applied, []);
        await updateSettings(draft => { draft.left.adjustAutomatically = true; });
        assert.equal((await get('?side=left')).body.suggestions[0].wouldAddOn, undefined);
        await updateSettings(draft => { draft.left.adjustAutomatically = false; });
        // A later set point keeps 23:30 at 82, so the same habit still suggests on the changed plan.
        const changed = withRows(HAND, [{ ...STEP, time: '04:00', temperatureF: 80 }]);
        await putLeft(changed);
        seed([...habit(rhythmPlanKey(changed)), preview]);
        const { body } = await get('?side=left');
        assert.equal(body.suggestions[0].rhythmId, HAND.id);
        assert.equal(body.suggestions[0].wouldAddOn, undefined);
    });
});
describe('POST /rhythms/suggestions/undo', () => {
    it('POST undo removes an added step and restores the plan', async () => {
        await seedAdd(STEP, null);
        assert.equal((await post('undo', { side: 'left', id: ID })).status, 204);
        assert.equal(rhythmPlanKey(await stored(HAND.id)), rhythmPlanKey(HAND));
        assert.match(String((await get('?side=left')).body.applied[0].undoneAt), /^\d{4}-/);
    });
    it('POST undo puts back the set point a step replaced', async () => {
        const HAND2 = rhythmOf('off-days', nightOf({ on: '22:00', off: '06:00', onTemperature: 82, temperatures: { '03:00': 81 } }));
        await seedAdd({ ...STEP, time: '03:00', temperatureF: 79, plannedF: 81 }, 81, HAND2);
        assert.equal((await stored(HAND.id)).night.temperatures['03:00'], 79);
        assert.equal((await post('undo', { side: 'left', id: ID })).status, 204);
        assert.equal((await stored(HAND.id)).night.temperatures['03:00'], 81);
        assert.equal(rhythmPlanKey(await stored(HAND.id)), rhythmPlanKey(HAND2));
    });
    it('POST undo restores a Smart base level', async () => {
        const smart = { ...HAND, temperatureMode: 'smart', smart: { ...HAND.smart, baseLevel: 0 } };
        const row = { kind: 'base', key: 'base:down', direction: 'down', ...evidence, baseLevel: -1, currentBaseLevel: 0 };
        await seedAdd(row, 0, smart);
        assert.equal((await stored(HAND.id)).smart.baseLevel, -1);
        assert.equal((await post('undo', { side: 'left', id: ID })).status, 204);
        assert.equal((await stored(HAND.id)).smart.baseLevel, 0);
        assert.equal(rhythmPlanKey(await stored(HAND.id)), rhythmPlanKey(smart));
    });
    it('POST undo refuses after the rhythm changed', async () => {
        await seedAdd(STEP, null);
        await updateRhythms(draft => { draft.left.rhythms[HAND.id].night.power.onTemperature = 83; });
        const res = await post('undo', { side: 'left', id: ID });
        assert.equal(res.status, 409);
        assert.deepEqual(res.body, { error: 'This rhythm changed since this was added. Edit it by hand.' });
        assert.equal((await stored(HAND.id)).night.temperatures['23:30'], 79);
        assert.equal((await get('?side=left')).body.applied[0].undoneAt, null);
    });
    it('POST undo refuses a second undo', async () => {
        await seedAdd(STEP, null);
        assert.equal((await post('undo', { side: 'left', id: ID })).status, 204);
        const res = await post('undo', { side: 'left', id: ID });
        assert.equal(res.status, 409);
        assert.deepEqual(res.body, { error: 'Already undone' });
    });
    it('POST undo answers 404 for an unknown id, or the other side\'s', async () => {
        await seedAdd(STEP, null);
        const res = await post('undo', { side: 'left', id: 'ffffffffffff' });
        assert.equal(res.status, 404);
        assert.deepEqual(res.body, { error: 'Nothing was added with that id' });
        assert.equal((await post('undo', { side: 'right', id: ID })).status, 404);
    });
    it('POST undo refuses a bad body, and while the feature is off', async () => {
        assert.equal((await post('undo', { side: 'left', id: 'nope' })).status, 400);
        assert.equal((await post('undo', { side: 'left', id: ID, extra: 1 })).status, 400);
        await seedAdd(STEP, null);
        await updateSettings(draft => { draft.features.rhythmSuggestions = false; });
        try {
            assert.equal((await post('undo', { side: 'left', id: ID })).status, 409);
        }
        finally {
            await updateSettings(draft => { draft.features.rhythmSuggestions = true; });
        }
        assert.equal((await stored(HAND.id)).night.temperatures['23:30'], 79);
    });
    it('Delete notes removes the records and keeps the added change', async () => {
        await seedAdd(STEP, null);
        await post('forget', {});
        assert.deepEqual((await get('?side=left')).body.applied, []);
        assert.equal((await stored(HAND.id)).night.temperatures['23:30'], 79);
    });
});
//# sourceMappingURL=rhythmsAuto.test.js.map