import { useMemo, useRef } from 'react';
import moment from 'moment-timezone';

import { useAppStore } from '@state/appStore.tsx';
import { useSleepRecords } from '@api/sleep.ts';
import type { Side } from '@state/appStore';
import { useSettings } from '@api/settings.ts';
import { formatSleepDuration, recordForNight } from '../DataPage/SleepPage/sleepContext.ts';

const HOUR_MS = 60 * 60 * 1000;

export type LastNight = {
  // Such as "7h 12m in bed".
  duration: string;
};

// The selected side's last night's time in bed, or undefined while loading or
// when there is no night.
export function useLastNight(): LastNight | undefined {
  const { side } = useAppStore();
  const { data: settings } = useSettings();
  // Unset means UTC, as on the Sleep page; wait only while settings load.
  const timeZone = settings ? settings.timeZone ?? 'UTC' : undefined;

  // The last 36 hours, hour-aligned so the query key changes at most once an hour.
  const hour = Math.floor(Date.now() / HOUR_MS);
  const { startTime, endTime } = useMemo(() => ({
    startTime: new Date((hour - 36) * HOUR_MS).toISOString(),
    endTime: new Date((hour + 1) * HOUR_MS).toISOString(),
  }), [hour]);
  const { data: fresh } = useSleepRecords({ side, startTime, endTime });
  // Until the new hour's window loads, or if it fails, the last answer stands in.
  const kept = useRef<{ side: Side; records: NonNullable<typeof fresh> }>(undefined);
  if (fresh) kept.current = { side, records: fresh };
  const records = fresh ?? (kept.current?.side === side ? kept.current.records : undefined);
  // Same pick as the Sleep page: the longest record of the newest wake date.
  const last = useMemo(() => {
    if (!timeZone || !records) return undefined;
    const newest = [...records].sort((a, b) => Date.parse(b.left_bed_at) - Date.parse(a.left_bed_at))[0];
    return newest && recordForNight(records, moment.tz(newest.left_bed_at, timeZone).format('YYYY-MM-DD'), timeZone);
  }, [records, timeZone]);

  if (!last || last.sleep_period_seconds <= 0) return undefined;
  return { duration: `${formatSleepDuration(last.sleep_period_seconds)} in bed` };
}
