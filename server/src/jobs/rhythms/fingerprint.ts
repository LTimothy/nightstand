import { createHash } from 'node:crypto';
import { AlarmSchedule, Schedules } from '../../db/schedulesSchema.js';
import type { SideRhythms } from '../../db/rhythmsSchema.js';
import { SCHEDULE_DAYS, SCHEDULE_SIDES } from '../../db/scheduleKeys.js';
import { canonicalJson, normalizeNight } from './night.js';

// Earliest first; alarms at the same minute keep their stored order.
const byTime = (alarms: AlarmSchedule[]) =>
  alarms.map((alarm, index) => ({ alarm, index }))
    .sort((a, b) => (a.alarm.time < b.alarm.time ? -1 : a.alarm.time > b.alarm.time ? 1 : a.index - b.index))
    .map(({ alarm }) => alarm);

// Hash of what the weekly schedule does: power, temperatures and alarms per
// side and day. Key order, alarm order, unknown keys and the loader's alarm
// normalization do not change it.
export function legacyFingerprint(schedules: Schedules): string {
  const shape = Object.fromEntries(SCHEDULE_SIDES.map(side => [side, Object.fromEntries(SCHEDULE_DAYS.map(day => {
    const { power, temperatures, alarms } = normalizeNight(schedules[side][day]);
    return [day, { power, temperatures, alarms: byTime(alarms) }];
  }))]));
  return createHash('sha256').update(canonicalJson(shape)).digest('hex');
}

// Short hash of one side as GET /rhythms returns it, so a save from an older copy is refused.
export function sideRevision(side: SideRhythms): string {
  return createHash('sha256').update(canonicalJson(side)).digest('hex').slice(0, 12);
}
