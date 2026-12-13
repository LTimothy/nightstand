import schedule from 'node-schedule';
import moment from 'moment-timezone';

import { Time } from '../db/schedulesSchema.js';
import { scheduleZone, TimeZone } from '../db/timeZones.js';

type FireDate = { getTime(): number };
type Planned = schedule.RecurrenceRule & { _nextInvocationDate(base?: FireDate): FireDate | null };

// Times the spring clock change skips share the 30 s before it, in schedule order.
const GAP_STEP_MS = 500;

export function weeklyRule(dayOfWeek: number, time: Time, timeZone: TimeZone): schedule.RecurrenceRule {
  const [hour, minute] = time.split(':').map(Number);
  const rule = Object.assign(new schedule.RecurrenceRule(), { dayOfWeek, hour, minute, tz: scheduleZone(timeZone) }) as Planned;
  const regular = rule._nextInvocationDate.bind(rule);
  // node-schedule plans every run through this method.
  rule._nextInvocationDate = (base) => {
    const next = regular(base);
    if (!next) return next;
    const day = moment.tz(next.getTime(), timeZone).subtract(7, 'days').format('YYYY-MM-DD');
    const moved = moment.tz(`${day} ${time}`, 'YYYY-MM-DD HH:mm', timeZone);
    if (moved.format('HH:mm') === time) return next;
    const gapEnd = Math.max(...(moment.tz.zone(timeZone)?.untils ?? []).filter(until => until <= moved.valueOf()));
    const at = gapEnd - (60 - minute) * GAP_STEP_MS;
    return at > (base?.getTime() ?? Date.now())
      ? new (next.constructor as new (at: number, tz?: string) => FireDate)(at, rule.tz) : next;
  };
  return rule;
}
