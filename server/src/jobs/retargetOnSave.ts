// A saved schedule otherwise reaches a running sleep only at its next scheduled change.
import type { Side } from '../db/schedulesSchema.js';
import { SCHEDULE_SIDES } from '../db/scheduleKeys.js';
import logger from '../logger.js';
import { isBoosting } from '../8sleep/boost.js';
import { getDeviceStatusCoalesced } from '../8sleep/frankenServer.js';
import { currentSleep, scheduledTemperatureNow } from './scheduleQueries.js';
import { runRhythmEvent } from './rhythms/runEvent.js';

export type ScheduledNow = { at: Date; targets: Partial<Record<Side, number>> };

// Read before a save: what each side's sleep in progress is set to now.
export function scheduledNow(at = new Date()): ScheduledNow {
  const targets: Partial<Record<Side, number>> = {};
  try {
    for (const side of SCHEDULE_SIDES) {
      const temperatureF = currentSleep(side, at) ? scheduledTemperatureNow(side, at) : null;
      if (temperatureF !== null) targets[side] = temperatureF;
    }
  } catch (error: unknown) {
    logger.warn(`Could not read the schedule before a save: ${error instanceof Error ? error.message : String(error)}`);
  }
  return { at, targets };
}

// Loaded on use so importing a router does not start the scheduler.
export async function rebuildSchedule(): Promise<void> {
  const { setupJobs } = await import('./jobScheduler.js');
  await setupJobs();
}

// After a save and the rebuild that picks the engine, an on side whose running sleep now has another value
// moves there through the scheduled gates.
export async function retargetAfterSave(before: ScheduledNow): Promise<void> {
  if (Object.keys(before.targets).length === 0) return;
  try {
    await rebuildSchedule();
    const { at } = before;
    for (const side of SCHEDULE_SIDES) {
      const sleep = currentSleep(side, at);
      const temperatureF = sleep ? scheduledTemperatureNow(side, at) : null;
      if (!sleep || temperatureF === null || before.targets[side] === undefined || before.targets[side] === temperatureF) continue;
      // The boost restores the earlier target when it ends.
      if (isBoosting(side)) {
        logger.info(`Not moving ${side} to the saved schedule: a boost is running`);
        continue;
      }
      if (!(await getDeviceStatusCoalesced())[side].isOn) continue;
      await runRhythmEvent(side, sleep, { kind: 'temperature', at, temperatureF });
    }
  } catch (error: unknown) {
    logger.warn(`Could not apply the saved schedule now: ${error instanceof Error ? error.message : String(error)}`);
  }
}
