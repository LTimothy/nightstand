import { Side } from '../db/schedulesSchema.js';

// Sides whose sleep analysis waits in memory for them to get up; a restart would drop it.
export const analysisWaiting = new Set<Side>();

// When the daily restart last gave way to an analysis; it gives way one day in a row at most,
// so a presence reading stuck on in bed cannot stop it for good.
export const restartSkip = { forAnalysisAt: 0 };
export const RESTART_SKIP_LIMIT_MS = 36 * 60 * 60_000;
