// WARNING! - Any changes here MUST be the same between app/src/api & server/src/db/
import { z } from 'zod';


const StatusSchema = z.enum([
  'failed',
  'healthy',
  'not_started',
  'restarting',
  'retrying',
  'started',
  // Data-dependent jobs (calibration, sleep analysis) report this when there
  // is not yet enough archived RAW/sleep data to run, e.g. on a fresh install
  // or shortly after biometrics is enabled. It is a calm "collecting data"
  // state, deliberately NOT counted as unhealthy on the Status page.
  'waiting_for_data',
]);

export type Status = z.infer<typeof StatusSchema>;

export const StatusInfoSchema = z.object({
  name: z.string(),
  status: StatusSchema,
  description: z.string(),
  message: z.string(),
  timestamp: z.string().optional(),
  // Set on the database entry only: migrations this version ships that the
  // database never applied, which the Versions page offers to finish.
  unappliedMigrations: z.array(z.string()).optional(),
  // Set on the Cover sensors entry only: whether its restart can run now, and why not.
  coverRestore: z.object({ available: z.boolean(), note: z.string() }).optional(),
});

export type StatusInfo = z.infer<typeof StatusInfoSchema>;

export type ServerStatus = {
  alarmSchedule: StatusInfo;
  bootRescue: StatusInfo;
  hardwareWatchdog: StatusInfo;
  database: StatusInfo;
  express: StatusInfo;
  franken: StatusInfo;
  frankenMonitor: StatusInfo;
  buttonMonitor: StatusInfo;
  jobs: StatusInfo;
  logger: StatusInfo;
  powerSchedule: StatusInfo;
  primeSchedule: StatusInfo;
  rebootSchedule: StatusInfo;
  systemDate: StatusInfo;
  temperatureSchedule: StatusInfo;
  waterTank: StatusInfo;
  analyzeSleepLeft?: StatusInfo;
  analyzeSleepRight?: StatusInfo;
  biometricsInstallation?: StatusInfo;
  biometricsStream?: StatusInfo;
  biometricsCalibrationLeft?: StatusInfo;
  biometricsCalibrationRight?: StatusInfo;
  pumpHealthLeft?: StatusInfo;
  pumpHealthRight?: StatusInfo;
  rhythmsSchedule?: StatusInfo;
  firmwareHealth?: StatusInfo;
  sensorSource?: StatusInfo;
  coverHealth?: StatusInfo;
};

// eslint-disable-next-line @typescript-eslint/no-type-alias
export type ServerStatusKey = keyof ServerStatus;
