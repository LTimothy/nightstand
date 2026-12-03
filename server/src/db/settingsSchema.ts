import { z } from 'zod';
import { TIME_ZONES } from './timeZones.js';
import { TimeSchema } from './schedulesSchema.js';

// Display formats. 'level' is the -10..+10 scale used by the official Pod app
// (where -10 = coldest, 0 = neutral, +10 = warmest). All three map to the same
// internal Fahrenheit value; the choice is display-only.
export const TEMPERATURES = ['fahrenheit', 'celsius', 'level'] as const;
const Temperatures = z.enum(TEMPERATURES);


const TemperatureTapConfig = z.object({
  type: z.literal('temperature'),
  change: z.enum(['increment', 'decrement']),
  amount: z.number().min(0).max(10),
});

const AlarmTapConfig = z.object({
  type: z.literal('alarm'),
  behavior: z.enum(['snooze', 'dismiss']),
  snoozeDuration: z.number().min(60).max(600),
  inactiveAlarmBehavior: z.enum(['power', 'none'])
});

const BaseControlTapConfig = z.object({
  type: z.literal('base_control'),
  behavior: z.literal('toggle_preset'),
});

// Sets the side to temperatureF and turns it on. Older releases skip a tap type they do not know.
const SetTemperatureTapConfig = z.object({
  type: z.literal('set_temperature'),
  temperatureF: z.number().int().min(55).max(110),
});

export const TapConfig = z.discriminatedUnion('type', [
  TemperatureTapConfig,
  AlarmTapConfig,
  BaseControlTapConfig,
  SetTemperatureTapConfig,
]);

export const GestureSchema = z.enum(['doubleTap', 'tripleTap', 'quadTap']);

// alarmScheduler arms real jobs off these strings, and moment overflows or
// no-ops on garbage instead of rejecting it ('25:00' would fire at 01:00 the
// next day), so they are validated here rather than downstream. Empty string
// is the stored "unset" value (see db/settings.ts defaults) and stays valid.
const UNSET = z.literal('');
const OptionalTimeSchema = z.union([UNSET, TimeSchema]);
const OptionalDateTimeSchema = z.union([UNSET, z.string().datetime({ offset: true })]);

// One-off alarm: fires once at fireAt then disables itself. Independent of
// the recurring per-day-of-week alarm. fireAt is an ISO 8601 datetime
// including offset, e.g. "2026-04-30T07:00:00-07:00".
const OneOffAlarmSchema = z.object({
  enabled: z.boolean(),
  fireAt: OptionalDateTimeSchema,
  vibrationIntensity: z.number().int().min(1).max(100),
  vibrationPattern: z.enum(['double', 'rise']),
  duration: z.number().int().min(0).max(180),
});

// The buttons on a Pod 5 cover, used by buttonMonitor.ts only for clicks the
// firmware logged as ignored. invertButtons swaps plus and minus; the logo
// stops an alarm or sets the side to favoriteTemperatureF.
const ButtonsSchema = z.object({
  invertButtons: z.boolean(),
  stepF: z.number().min(0).max(10),
  favoriteTemperatureF: z.number().int().min(55).max(110),
}).strict();

const SideSettingsSchema = z.object({
  name: z.string().min(1).max(20),
  awayMode: z.boolean(),
  // Adds a small qualifying suggestion on its own (jobs/rhythms/autoAdd.ts).
  adjustAutomatically: z.boolean(),
  alarmsEnabled: z.boolean(),
  scheduleOverrides: z.object({
    temperatureSchedules: z.object({
      disabled: z.boolean(),
      expiresAt: OptionalDateTimeSchema,
    }),
    alarm: z.object({
      disabled: z.boolean(),
      timeOverride: OptionalTimeSchema,
      expiresAt: OptionalDateTimeSchema,
    }),
    // An empty expiresAt pauses the schedule until it is resumed.
    pause: z.object({
      active: z.boolean(),
      expiresAt: OptionalDateTimeSchema,
    }),
  }),
  oneOffAlarm: OneOffAlarmSchema,
  taps: z.object({
    doubleTap: TapConfig,
    tripleTap: TapConfig,
    quadTap: TapConfig,
    // A Pod 5 hub's middle button double press. Not a gesture, so an older app keeps it; minutes 0 is off.
    logoDouble: z.object({
      temperatureF: z.number().int().min(55).max(110),
      minutes: z.number().int().min(0).max(10),
    }),
  }),
  buttons: ButtonsSchema,
}).strict();

// Which release channel the update alert/version picker treats as "latest".
// 'beta' sees every release; 'stable' only sees releases promoted to stable
// in releases.json.
export const UPDATE_CHANNELS = ['stable', 'beta'] as const;
const UpdateChannel = z.enum(UPDATE_CHANNELS);

// Runtime feature flags, each listed in server/src/features/featuresManifest.ts.
// Biometrics has its own toggle in ServicesSchema (install precondition,
// systemd side effect) and stays there rather than joining this list.
// nightstandTheme is read by nothing and not shown in Settings; it stays so
// stored settings keep validating.
export const defaultFeatures = {
  sleepScore: true,
  levelTemps: true,
  oneOffAlarms: true,
  presenceAutoOff: true,
  nightstandTheme: true,
  rhythms: true,
  biometricsV2: false,
  // With biometricsV2 on a Pod or capacitance format not yet checked (not a Pod 5), let
  // schedules, presence auto-off and the in-bed indicator follow capacitance presence.
  uncheckedCapPresence: false,
  firmwareTargetReadout: false,
  firmwareHealth: true,
  tapDiagnostics: false,
  coolingWarning: false,
  metricsRetention: false,
  metricsLowDiskProtection: true,
  rhythmSuggestions: true,
  // The buttons on a Pod 5 cover (buttonMonitor.ts). Off: no RAW file is read.
  coverButtons: false,
  // Restarts the cover service when one side goes silent (jobs/coverRestore.ts).
  coverAutoRestore: false,
  // A 3 s buzz that confirms a middle button press was applied (buzz.ts).
  logoClickBuzz: false,
  // The systemd journal in RAM (scripts/journal_storage.sh), from the next restart.
  journalInMemory: false,
  // /persistent commits its ext4 journal every 60 s instead of 5 (scripts/flash_commit.sh).
  longFlashCommit: false,
  // Starts the firmware in a memory folder so its RAW files stay off flash (scripts/raw_in_memory.sh).
  rawInMemory: false,
  targetTemperatureLabels: false,
  // Alarms ring on a side that is off (alarmScheduler.ts).
  alarmsWhenOff: false,
  // Prepares the other boot slot as a way back in (scripts/boot_slot.sh other-access).
  otherSlotAccess: false,
} as const;
const FeaturesSchema = z.object({
  sleepScore: z.boolean(),
  levelTemps: z.boolean(),
  oneOffAlarms: z.boolean(),
  presenceAutoOff: z.boolean(),
  nightstandTheme: z.boolean(),
  rhythms: z.boolean(),
  biometricsV2: z.boolean(),
  uncheckedCapPresence: z.boolean(),
  firmwareTargetReadout: z.boolean(),
  firmwareHealth: z.boolean(),
  tapDiagnostics: z.boolean(),
  coolingWarning: z.boolean(),
  metricsRetention: z.boolean(),
  metricsLowDiskProtection: z.boolean(),
  rhythmSuggestions: z.boolean(),
  coverButtons: z.boolean(),
  coverAutoRestore: z.boolean(),
  logoClickBuzz: z.boolean(),
  journalInMemory: z.boolean(),
  longFlashCommit: z.boolean(),
  rawInMemory: z.boolean(),
  targetTemperatureLabels: z.boolean(),
  alarmsWhenOff: z.boolean(),
  otherSlotAccess: z.boolean(),
}).strict();

export const SettingsSchema = z.object({
  id: z.string(),
  timeZone: z.enum(TIME_ZONES),
  left: SideSettingsSchema,
  right: SideSettingsSchema,
  primePodDaily: z.object({
    enabled: z.boolean(),
    time: TimeSchema,
  }),
  temperatureFormat: Temperatures,
  rebootDaily: z.boolean(),
  rawArchiveRetentionDays: z.number().int().min(1).max(60),
  updateChannel: UpdateChannel,
  features: FeaturesSchema,
}).strict();

export type Buttons = z.infer<typeof ButtonsSchema>;
export type SideSettings = z.infer<typeof SideSettingsSchema>;
export type Settings = z.infer<typeof SettingsSchema>;
export type Features = z.infer<typeof FeaturesSchema>;
export type TapAction = z.infer<typeof TapConfig>;
export type Gesture = z.infer<typeof GestureSchema>
export type UpdateChannelType = z.infer<typeof UpdateChannel>
