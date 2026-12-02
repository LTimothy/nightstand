import moment from 'moment-timezone';
import type { SensorSource, Services } from './db/servicesSchema.js';
import type { StatusInfo } from './routes/serverStatus/serverStatusSchema.js';

// A NATS stream or its files were found, whether or not records come from it right now. Later switches read this.
export const natsFound = (biometrics?: Partial<Pick<Services['biometrics'], 'natsFound' | 'sensorSource'>> | null): boolean =>
  biometrics?.natsFound === true || (biometrics?.sensorSource?.stream ?? null) !== null || biometrics?.sensorSource?.natsFound === true;

const rawFileLine = (seconds: number | null) => {
  if (seconds === null) return 'Too few RAW files to tell how often a new one starts.';
  const minutes = Math.round(seconds / 60);
  return minutes <= 1 ? 'A new RAW file about every minute.' : `A new RAW file about every ${minutes} minutes.`;
};

const streamLine = ({ stream, storage, firstMessageAt, bytes }: SensorSource, now: number) => {
  if (storage === null) return `NATS stream: ${stream}. Its details could not be read.`;
  if (firstMessageAt === null) return `NATS stream: ${stream}. Storage: ${storage}. Holds no messages.`;
  return `NATS stream: ${stream}. Storage: ${storage}. Holds ${((bytes ?? 0) / 1024 ** 2).toFixed(1)} MB, `
    + `oldest message ${moment.duration(now - Date.parse(firstMessageAt)).humanize()} old.`;
};

export function sensorSourceStatus(source: SensorSource, now: number): StatusInfo {
  const lines = [source.source === 'NATS' ? 'Reads sensor data from NATS.' : `Reads sensor data from RAW files in ${source.rawFolder}.`];
  if (source.stream !== null) lines.push(streamLine(source, now));
  if (source.rawFolder !== null) lines.push(rawFileLine(source.rawFileSeconds));
  return {
    name: 'Sensor source',
    status: 'healthy',
    description: 'Where sleep tracking reads sensor data from',
    message: lines.join('\n'),
    timestamp: source.checkedAt,
  };
}
