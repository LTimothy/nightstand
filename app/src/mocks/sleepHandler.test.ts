import { expect, it } from 'vitest';
import { listSleepRecords } from './mockData';

it('returns a night that began the evening before the asked day', async () => {
  const night = listSleepRecords()[0];
  const startTime = new Date(Date.parse(night.entered_bed_at) + 60_000).toISOString();
  const query = new URLSearchParams({ side: night.side, startTime, endTime: night.left_bed_at });
  const records = await (await fetch(`/api/metrics/sleep?${query}`)).json() as { id: number }[];
  expect(records.map(record => record.id)).toContain(night.id);
});
