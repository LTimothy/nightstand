import express, { Request, Response } from 'express';
import moment from 'moment-timezone';
import logger from '../../logger.js';
import settingsDB from '../../db/settings.js';
import schedulesDB from '../../db/schedules.js';
import { SCHEDULE_SIDES } from '../../db/scheduleKeys.js';
import { Side } from '../../db/schedulesSchema.js';
import { loadRhythms, readRhythms, RhythmsLoad, RhythmsStateError, updateRhythms } from '../../db/rhythms.js';
import {
  AppliedUndoSchema, NightExcludeSchema, RhythmsLiveQuerySchema, RhythmsResponse, RhythmsSleepsQuerySchema, RhythmsUpdateSchema,
  SuggestionDismissSchema, SuggestionRestoreSchema, SuggestionsQuerySchema, type SuggestionsResponse,
} from '../../db/rhythmsSchema.js';
import { activation } from '../../jobs/rhythms/activation.js';
import { sideRevision } from '../../jobs/rhythms/fingerprint.js';
import { applyAlarmsEnabled, findOverlaps, resolveLegacySleeps, resolveSleeps } from '../../jobs/rhythms/resolve.js';
import { pruneChanges, sideIssues } from '../../jobs/rhythms/validate.js';
import { z } from 'zod';
import { enableRhythms } from '../../jobs/rhythms/enable.js';
import { disableRhythms } from '../../jobs/rhythms/handoff.js';
import { drivingSide } from '../../jobs/scheduleQueries.js';
import { appendNoteLines, forgetHandChanges, noteId, readChanges, rhythmPlanKey } from '../../jobs/rhythms/handChanges.js';
import { learnSuggestions, type AutoLine, type DismissLine } from '../../jobs/rhythms/learn.js';
import { appliedChanges, previewDates } from '../../jobs/rhythms/autoAdd.js';
import { undoRow } from '../../db/rhythmRows.js';
import { liveCurveState, smartResolveHooks } from '../../jobs/rhythms/curveController.js';
import { retargetAfterSave, scheduledNow } from '../../jobs/retargetOnSave.js';

const router = express.Router();

export const MAX_SLEEPS_WINDOW_MS = 16 * 24 * 60 * 60 * 1000;
// Changes reach 60 days ahead. Days 61 to 68 have none, so they hold every pair of consecutive weekdays.
const OVERLAP_CHECK_DAYS = 69;
const NOT_READY: Record<Exclude<RhythmsLoad['state'], 'ok'>, string> = {
  absent: 'Rhythms are not set up on this Pod',
  unsupported: 'The saved rhythms are from a newer version',
  invalid: 'The saved rhythms could not be read',
};

async function currentRhythms() {
  await settingsDB.read();
  await schedulesDB.read();
  const load = await loadRhythms();
  const result = activation(settingsDB.data, load, schedulesDB.data);
  const enabled = settingsDB.data.features?.rhythms === true;
  const body: RhythmsResponse = {
    status: result.active ? { enabled, active: true } : { enabled, active: false, reason: result.reason },
    data: load.state === 'ok' ? load.db : null,
    ...(load.state === 'ok' && { revisions: { left: sideRevision(load.db.left), right: sideRevision(load.db.right) } }),
  };
  return { body, result };
}

router.get('/rhythms', async (_req: Request, res: Response) => {
  const { body } = await currentRhythms();
  res.json(body);
});

// Loaded on use so importing this router does not start the scheduler.
async function rebuildSchedule(): Promise<void> {
  const { setupJobs } = await import('../../jobs/jobScheduler.js');
  await setupJobs();
}

router.post('/rhythms', async (req: Request, res: Response) => {
  const parsed = RhythmsUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    logger.error('Invalid rhythms update:', parsed.error);
    res.status(400).json({ error: 'Invalid request data', details: parsed.error.errors });
    return;
  }
  await settingsDB.read();
  const { timeZone } = settingsDB.data;
  const today = moment.tz(timeZone).format('YYYY-MM-DD');
  // Old changes are dropped first, so one that names a deleted rhythm cannot block the save.
  const updates = SCHEDULE_SIDES.flatMap(side => {
    const sent = parsed.data[side];
    return sent ? [{ side, next: { ...sent, changes: pruneChanges(sent.changes, today) } }] : [];
  });
  // Sleeps that have ended are not checked, so an overlap never names a past date.
  const from = new Date();
  const to = moment.tz(today, 'YYYY-MM-DD', timeZone).add(OVERLAP_CHECK_DAYS, 'days').toDate();
  const { revisions } = parsed.data;
  let stale = false;
  let issues: string[] = [];
  let overlaps: Array<{ side: Side; first: string; second: string }> = [];
  const before = scheduledNow();
  try {
    await updateRhythms(draft => {
      if (!updates.length) return false;
      // Hashed over the stripped shape GET returns, not the raw draft, so keys from a newer release do not refuse every save.
      const stored = readRhythms(draft);
      stale = updates.some(({ side }) => revisions?.[side] !== undefined && revisions[side] !== sideRevision(stored[side]));
      if (stale) return false;
      // Checked inside the write, so a concurrent save cannot restore a larger stored set point count.
      issues = updates.flatMap(({ side, next }) => sideIssues(next, today, draft[side]).map(issue => `${side}: ${issue}`));
      if (issues.length) return false;
      for (const { side, next } of updates) draft[side] = next;
      overlaps = updates.flatMap(({ side }) => findOverlaps({ db: draft, side, timeZone, from, to }).map(pair => ({ side, ...pair })));
      if (overlaps.length) return false;
    });
  } catch (error: unknown) {
    if (!(error instanceof RhythmsStateError)) throw error;
    res.status(409).json({ error: NOT_READY[error.state as keyof typeof NOT_READY], state: error.state });
    return;
  }
  if (stale) {
    res.status(409).json({ error: 'This schedule changed on the Pod. Go back to see the change, then edit again.' });
    return;
  }
  if (issues.length) {
    res.status(400).json({ error: 'Invalid rhythms', details: issues });
    return;
  }
  if (overlaps.length) {
    res.status(400).json({ error: 'Two sleeps would overlap', overlaps });
    return;
  }
  const { body } = await currentRhythms();
  res.json(body);
  await retargetAfterSave(before, rebuildSchedule);
});

router.get('/rhythms/sleeps', async (req: Request, res: Response) => {
  const parsed = RhythmsSleepsQuerySchema.safeParse(req.query);
  const from = parsed.success ? new Date(parsed.data.from) : undefined;
  const to = parsed.success ? new Date(parsed.data.to) : undefined;
  if (!parsed.success || !from || !to || to <= from || to.getTime() - from.getTime() > MAX_SLEEPS_WINDOW_MS) {
    res.status(400).json({ error: 'Pass side, and from and to at most 16 days apart' });
    return;
  }
  const { side } = parsed.data;
  const { result } = await currentRhythms();
  // Under Rhythms an away side follows the present side, whose alarms ring only there.
  const driver = result.active ? drivingSide(settingsDB.data, side) : side;
  if (!driver) {
    res.json([]);
    return;
  }
  const window = { side: driver, timeZone: settingsDB.data.timeZone, from, to };
  const sleeps = result.active
    ? resolveSleeps({ db: result.db, ...window, ...smartResolveHooks })
    : resolveLegacySleeps({ schedules: schedulesDB.data, ...window });
  res.json(applyAlarmsEnabled(sleeps, driver === side && settingsDB.data[side].alarmsEnabled));
});

const EnableBodySchema = z.object({}).strict();
const DisableBodySchema = z.object({ powerOffNow: z.boolean().optional() }).strict();

router.post('/rhythms/enable', async (req, res) => {
  const parsed = EnableBodySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request data', details: parsed.error.errors });
    return;
  }
  const result = await enableRhythms(rebuildSchedule);
  if ('error' in result) {
    res.status(409).json(result);
    return;
  }
  res.json(result);
});

router.post('/rhythms/disable', async (req, res) => {
  const parsed = DisableBodySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request data', details: parsed.error.errors });
    return;
  }
  res.json(await disableRhythms({ powerOffNow: parsed.data.powerOffNow ?? false }, rebuildSchedule));
});

// The live Smart Schedule night for a side; an away side reads the present side's.
router.get('/rhythms/live', async (req: Request, res: Response) => {
  const parsed = RhythmsLiveQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Pass side' });
    return;
  }
  await settingsDB.read();
  const driver = drivingSide(settingsDB.data, parsed.data.side);
  res.json(driver ? liveCurveState(driver) : null);
});

const NO_SUGGESTIONS: SuggestionsResponse = { enabled: false, nights: {}, suggestions: [], dismissed: [], log: [] };
const suggestionsOn = () => settingsDB.data.features?.rhythmSuggestions === true;

// Suggestions from hand changes for one side's rhythms. An away side shows
// its own rhythms' evidence from before it went away.
router.get('/rhythms/suggestions', async (req: Request, res: Response) => {
  const parsed = SuggestionsQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: 'Pass side' });
    return;
  }
  const { result } = await currentRhythms();
  if (!suggestionsOn() || !result.active) {
    res.json(NO_SUGGESTIONS);
    return;
  }
  const { side } = parsed.data;
  const lines = (await readChanges()).filter(line => line.side === side);
  const rhythms = Object.values(result.db[side].rhythms).map(rhythm => ({ rhythm, planKey: rhythmPlanKey(rhythm) }));
  const learned = learnSuggestions(lines, rhythms, new Date());
  const adjustOn = settingsDB.data[side].adjustAutomatically;
  const dates = previewDates(lines, rhythms, settingsDB.data.timeZone);
  const body: SuggestionsResponse = {
    enabled: true, ...learned,
    suggestions: learned.suggestions.map(s => adjustOn || !dates.has(s.rhythmId) ? s : { ...s, wouldAddOn: dates.get(s.rhythmId) }),
    applied: appliedChanges(lines),
  };
  res.json(body);
});

// The saved rhythm a note route names, or null once a refusal was sent.
async function noteTarget(res: Response, side: Side, rhythmId: string) {
  const { body, result } = await currentRhythms();
  if (!suggestionsOn() || !result.active) {
    res.status(409).json({ error: 'Suggestions from your changes is off' });
    return null;
  }
  const rhythms = body.data?.[side].rhythms;
  if (!rhythms || !Object.hasOwn(rhythms, rhythmId)) {
    res.status(404).json({ error: 'This side has no such rhythm' });
    return null;
  }
  return rhythms[rhythmId];
}

router.post('/rhythms/suggestions/exclude', async (req: Request, res: Response) => {
  const parsed = NightExcludeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request data', details: parsed.error.errors });
    return;
  }
  const { side, rhythmId, date, excluded } = parsed.data;
  if (!await noteTarget(res, side, rhythmId)) return;
  const noted = (await readChanges()).some(line => (line.kind === 'night' || line.kind === 'change')
    && line.side === side && line.rhythmId === rhythmId && line.date === date);
  if (!noted) {
    res.status(400).json({ error: 'There are no notes for that night' });
    return;
  }
  await appendNoteLines([{ v: 1, kind: 'exclude', at: new Date().toISOString(), side, rhythmId, date, excluded }]);
  res.status(204).end();
});

// Works with the feature off, so notes can always be deleted.
router.post('/rhythms/suggestions/forget', async (_req: Request, res: Response) => {
  await forgetHandChanges();
  res.status(204).end();
});

// Don't suggest this (one line per checked row, for the current plan) or Hide for 14 nights (one line).
router.post('/rhythms/suggestions/dismiss', async (req: Request, res: Response) => {
  const parsed = SuggestionDismissSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request data', details: parsed.error.errors });
    return;
  }
  const body = parsed.data;
  const rhythm = await noteTarget(res, body.side, body.rhythmId);
  if (!rhythm) return;
  const base = {
    v: 1 as const, kind: 'dismiss' as const, at: new Date().toISOString(), side: body.side, rhythmId: body.rhythmId,
    planKey: rhythmPlanKey(rhythm),
  };
  const lines: DismissLine[] = body.scope === 'later'
    ? [{ ...base, id: noteId(), key: null, time: null, scope: 'later' }]
    : body.rows.map(row => ({ ...base, id: noteId(), key: row.key, time: row.time, scope: 'plan' as const }));
  await appendNoteLines(lines);
  res.json({ ids: lines.map(line => line.id) });
});

// Undo after hiding, or Show again in the notes.
router.post('/rhythms/suggestions/restore', async (req: Request, res: Response) => {
  const parsed = SuggestionRestoreSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request data', details: parsed.error.errors });
    return;
  }
  const { result } = await currentRhythms();
  if (!suggestionsOn() || !result.active) {
    res.status(409).json({ error: 'Suggestions from your changes is off' });
    return;
  }
  const { side, ids } = parsed.data;
  const hidden = (await readChanges())
    .filter((line): line is DismissLine => line.kind === 'dismiss' && line.side === side && ids.includes(line.id));
  if (!hidden.length) {
    res.status(404).json({ error: 'Nothing is hidden with those ids' });
    return;
  }
  // Only ids that matched a hide, one line per rhythm, so a restore line is pruned with its own rhythm.
  const byRhythm = new Map<string, string[]>();
  for (const line of hidden) byRhythm.set(line.rhythmId, [...(byRhythm.get(line.rhythmId) ?? []), line.id]);
  const at = new Date().toISOString();
  await appendNoteLines([...byRhythm].map(([rhythmId, matched]) => ({
    v: 1 as const, kind: 'restore' as const, at, side, rhythmId, ids: matched,
  })));
  res.status(204).end();
});

const CHANGED_SINCE_ADD = 'This rhythm changed since this was added. Edit it by hand.';

// Undo one automatic add: reverses only its row, and only while the rhythm is as the add left it.
router.post('/rhythms/suggestions/undo', async (req: Request, res: Response) => {
  const parsed = AppliedUndoSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request data', details: parsed.error.errors });
    return;
  }
  const { side, id } = parsed.data;
  const lines = (await readChanges()).filter(line => line.side === side);
  const record = lines.find((line): line is AutoLine => line.kind === 'auto' && line.applied && line.id === id);
  if (!record) {
    res.status(404).json({ error: 'Nothing was added with that id' });
    return;
  }
  if (!await noteTarget(res, side, record.rhythmId)) return;
  if (lines.some(line => line.kind === 'auto-undo' && line.id === id)) {
    res.status(409).json({ error: 'Already undone' });
    return;
  }
  let refusal: { status: number; error: string } | null = null;
  try {
    await updateRhythms(draft => {
      const rhythms = draft[side].rhythms;
      if (!Object.hasOwn(rhythms, record.rhythmId)) {
        refusal = { status: 404, error: 'This side has no such rhythm' };
        return false;
      }
      if (rhythmPlanKey(rhythms[record.rhythmId]) !== record.planKeyAfter) {
        refusal = { status: 409, error: CHANGED_SINCE_ADD };
        return false;
      }
      rhythms[record.rhythmId] = undoRow(rhythms[record.rhythmId], record.row, record.before);
    });
  } catch (error: unknown) {
    if (!(error instanceof RhythmsStateError)) throw error;
    res.status(409).json({ error: NOT_READY[error.state as keyof typeof NOT_READY], state: error.state });
    return;
  }
  if (refusal) {
    const { status, error } = refusal;
    res.status(status).json({ error });
    return;
  }
  await appendNoteLines([{ v: 1, kind: 'auto-undo', id, at: new Date().toISOString(), side, rhythmId: record.rhythmId }]);
  res.status(204).end();
});

export default router;
