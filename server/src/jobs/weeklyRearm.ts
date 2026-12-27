import schedule from 'node-schedule';
import type { Settings } from '../db/settingsSchema.js';
import type { Schedules, Side } from '../db/schedulesSchema.js';
import settingsDB from '../db/settings.js';
import schedulesDB from '../db/schedules.js';
import { connectFrankenWithin } from '../8sleep/frankenServer.js';
import { updateDeviceStatus } from '../routes/deviceStatus/updateDeviceStatus.js';
import logger from '../logger.js';
import serverStatus from '../serverStatus.js';
import { MAX_ON_DURATION_SECONDS } from '../routes/deviceStatus/deviceStatusSchema.js';
import { armedNight, forgetWeeklyArmed, nextScheduledOff, noteWeeklyArmed, weeklyFirmwareEnd, type Night } from './firmwareTimer.js';
import { isRebuilding } from './rebuildState.js';
import { engineActivation } from './scheduleQueries.js';
import { runningNight } from './nightBounds.js';
import { isSchedulePaused } from './schedulePause.js';
import { lastManualPowerChange } from './manualPowerChange.js';

const MANUAL_ON_MS = MAX_ON_DURATION_SECONDS * 1000;

// until is the new firmware end; a write that would land after notAfter is
// not sent, so it cannot turn back on a side the schedule turned off.
type Rearm = { night: Night; until: Date; notAfter: Date };

// The firmware holds at most 12 hours, so a longer night is given its end again an hour before it would run out.
export function noteWeeklyEnd(side: Side, night: Night, until: Date): void {
  const longest = Date.now() + MANUAL_ON_MS;
  noteWeeklyArmed(side, night.day, night.start, new Date(Math.min(until.getTime(), longest)));
  if (until.getTime() <= longest) return;
  schedule.cancelJob(`${side}-weekly-rearm`);
  // eslint-disable-next-line no-use-before-define -- The job calls a hoisted function.
  schedule.scheduleJob(`${side}-weekly-rearm`, new Date(longest - 60 * 60_000), () => rearmWeeklyNight(side));
}

// The firmware end a side on in tonight's weekly night should now have, or
// null when what it was given still holds.
export function planWeeklyRearm(settings: Settings, schedules: Schedules, side: Side, now: Date): Rearm | null {
  const timeZone = settings.timeZone;
  if (!timeZone || settings[side].awayMode || isSchedulePaused(settings, side, now)) return null;
  let armed = armedNight(side);
  if (armed && armed.until <= now.getTime()) {
    forgetWeeklyArmed(side);
    armed = undefined;
  }
  const night = armed ?? runningNight(schedules, side, now, timeZone);
  if (!night) return null;
  const power = schedules[side]?.[night.day]?.power;
  let until: Date;
  let notAfter: Date;
  if (power?.enabled) {
    const offAt = nextScheduledOff(night.start, power.off, timeZone);
    until = weeklyFirmwareEnd(side, offAt);
    notAfter = offAt;
  } else {
    // Tonight's power schedule was turned off: the side runs out the 12
    // hours a manual power-on at the night's start would have had.
    if (!armed) return null;
    until = new Date(night.start.getTime() + MANUAL_ON_MS);
    notAfter = until;
  }
  if (!Number.isFinite(until.getTime()) || !Number.isFinite(notAfter.getTime())) return null;
  if (now.getTime() >= notAfter.getTime() || until.getTime() === armed?.until) return null;
  return { night, until, notAfter };
}

// Rhythms took over, or a rebuild is replacing this job.
const weeklyLost = (rhythmsAtStart: boolean) =>
  isRebuilding() || engineActivation().active || settingsDB.data.features.rhythms !== rhythmsAtStart;

// plannedAt: when the re-arm was planned, so a hand change in the wait before it ran also counts.
export async function rearmWeeklyNight(side: Side, plannedAt = Date.now()): Promise<void> {
  const startedAt = Date.now();
  const label = `weekly off time for ${side}`;
  const rhythmsAtStart = settingsDB.data.features.rhythms;
  await settingsDB.read();
  await schedulesDB.read();
  if (weeklyLost(rhythmsAtStart)) return;
  const plan = planWeeklyRearm(settingsDB.data, schedulesDB.data, side, new Date(startedAt));
  if (!plan) return;
  let isOn: boolean;
  try {
    const franken = await connectFrankenWithin({ background: true });
    if (weeklyLost(rhythmsAtStart)) return;
    isOn = (await franken.getDeviceStatus())[side].isOn;
  } catch (error: unknown) {
    logger.warn(`Skipping ${label}: could not read the Pod: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  if (weeklyLost(rhythmsAtStart)) {
    logger.info(`Skipping ${label}: the weekly schedule no longer runs this side`);
    return;
  }
  if (!isOn) {
    logger.info(`Skipping ${label}: the side is off`);
    return;
  }
  if ((lastManualPowerChange(side) ?? -Infinity) >= plannedAt) {
    logger.info(`Skipping ${label}: changed by hand while it waited`);
    return;
  }
  logger.info(`Executing ${label}`);
  try {
    await updateDeviceStatus({ [side]: { isOn: true } }, {
      background: true, onUntil: plan.until, notAfter: plan.notAfter.getTime(),
    });
    noteWeeklyEnd(side, plan.night, plan.until);
  } catch (error: unknown) {
    if (Date.now() > plan.notAfter.getTime()) {
      logger.info(`Skipping ${label}: the Pod answered only after the off time`);
      return;
    }
    serverStatus.status.powerSchedule.status = 'failed';
    serverStatus.status.powerSchedule.message = error instanceof Error ? error.message : String(error);
    logger.error(error);
  }
}

const REARM_DELAY_MS = 1000;

// After a rebuild, a side on in tonight's weekly night gets the end the
// edited schedule now gives it. Runs as a job so the next rebuild cancels it.
export function scheduleWeeklyRearm(settings: Settings, schedules: Schedules, side: Side, now = new Date()): boolean {
  if (!planWeeklyRearm(settings, schedules, side, now)) return false;
  schedule.scheduleJob(`${side}-weekly-rearm`, new Date(now.getTime() + REARM_DELAY_MS), () => rearmWeeklyNight(side, now.getTime()));
  return true;
}
