// WARNING! - Any changes here MUST be the same between app/src/api & server/src/db/

import { z } from 'zod';
import { StatusInfoSchema } from '../routes/serverStatus/serverStatusSchema.js';


export const SensorTempsSchema = z.object({
  ambient: z.number().nullable(),
  heatsink: z.number().nullable(),
  left: z.number().nullable(),
  right: z.number().nullable(),
  lastUpdated: z.string().nullable(),
});

export type SensorTemps = z.infer<typeof SensorTempsSchema>;

export const SensorSourceSchema = z.object({
  source: z.enum(['RAW', 'NATS']),
  stream: z.string().max(64).nullable(),
  storage: z.enum(['file', 'memory']).nullable(),
  firstMessageAt: z.string().datetime({ offset: true }).nullable(),
  bytes: z.number().int().nonnegative().nullable(),
  rawFolder: z.string().max(256).nullable(),
  rawFileSeconds: z.number().int().nonnegative().nullable(),
  natsFound: z.boolean(),
  checkedAt: z.string().datetime({ offset: true }),
}).strict();

export type SensorSource = z.infer<typeof SensorSourceSchema>;

export const ServicesSchema = z.object({
  biometrics: z.object({
    enabled: z.boolean(),
    jobs: z.object({
      analyzeSleepLeft: StatusInfoSchema,
      analyzeSleepRight: StatusInfoSchema,
      installation: StatusInfoSchema,
      stream: StatusInfoSchema,
      calibrateLeft: StatusInfoSchema,
      calibrateRight: StatusInfoSchema,
      pumpLeft: StatusInfoSchema,
      pumpRight: StatusInfoSchema,
    }),
    sensorTemps: SensorTempsSchema.optional(),
    sensorSource: SensorSourceSchema.optional(),
    // Saved once true and never cleared, so a restart or a failed NATS session cannot hide NATS.
    natsFound: z.boolean().optional(),
  }),
}).strict();

export type Services = z.infer<typeof ServicesSchema>;
