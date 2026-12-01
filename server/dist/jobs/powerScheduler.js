import schedule from 'node-schedule';
import { updateDeviceStatus } from '../routes/deviceStatus/updateDeviceStatus.js';
import { getDayOfWeekIndex, getPowerOffDayIndex, logJob } from './utils.js';
import { executeAnalyzeSleep } from './analyzeSleep.js';
import moment from 'moment-timezone';
import serverStatus from '../serverStatus.js';
import logger from '../logger.js';
import servicesDB from '../db/services.js';
import memoryDB from '../db/memoryDB.js';
import settingsDB from '../db/settings.js';
import { scheduleZone } from '../db/timeZones.js';
import { isTempScheduleOverridden } from './scheduleOverride.js';
import { describePause, isSchedulePaused } from './schedulePause.js';
import { SLEEP_ANALYSIS_HOUR, SLEEP_ANALYSIS_MINUTE } from '../sleepAnalysisSchedule.js';
import { letAlarmsFinish } from './alarmActivity.js';
import { getPresenceData } from '../routes/metrics/presence.js';
import { PRESENCE_STALE_MS } from '../8sleep/presenceStale.js';
import { nextScheduledOff, noteWeeklyArmed, weeklyFirmwareEnd } from './firmwareTimer.js';
import { analysisWaiting } from './analysisWaiting.js';
// Minute of each side's latest scheduled power-on. A power-off due in that
// minute or earlier ends the night before, and must not switch off the
// session the power-on just started.
const lastPowerOn = new Map();
const minuteOf = (date) => Math.floor(date.getTime() / 60_000) * 60_000;
// Test isolation only.
export const resetPowerOnTimes = () => lastPowerOn.clear();
// The Rhythms engine shares the record, so its power-offs follow the same rule.
export const notePowerOn = (side, at) => {
    lastPowerOn.set(side, minuteOf(at));
};
export const poweredOnSince = (side, dueAt) => (lastPowerOn.get(side) ?? -Infinity) >= minuteOf(dueAt);
export const weeklyPowerOnJob = (side, day, power, timeZone) => {
    const dayOfWeekIndex = getDayOfWeekIndex(day);
    const time = power.on;
    return async (fireDate) => {
        lastPowerOn.set(side, minuteOf(fireDate ?? new Date()));
        try {
            logJob('Executing power on job', side, day, dayOfWeekIndex, time);
            await settingsDB.read();
            if (isSchedulePaused(settingsDB.data, side, fireDate ?? moment().toDate())) {
                logger.info(`Skipping ${side} ${day} power on at ${time}, schedule paused ${describePause(settingsDB.data, side)}`);
                return;
            }
            // A manual temperature change pauses the schedule's temperature control,
            // so turn the side on but leave the user's chosen temperature in place.
            // Applying onTemperature here would undo the override minutes after the
            // user set it, which is exactly what the temperature jobs already avoid.
            const overridden = isTempScheduleOverridden(side);
            if (overridden) {
                logJob('Temperature schedule overridden, powering on without setting temperature', side, day, dayOfWeekIndex, time);
            }
            // The firmware turns the side off by itself at this time if this server
            // stops, instead of 12 hours after the power-on.
            const firedAt = fireDate ?? new Date();
            const onUntil = weeklyFirmwareEnd(side, nextScheduledOff(firedAt, power.off, timeZone));
            logger.info(`Executing weekly power-on for ${side} (${day})`);
            await updateDeviceStatus({
                [side]: overridden
                    ? { isOn: true }
                    : { isOn: true, targetTemperatureF: power.onTemperature },
            }, { background: true, onUntil });
            noteWeeklyArmed(side, day, firedAt, onUntil);
            serverStatus.status.powerSchedule.status = 'healthy';
            serverStatus.status.powerSchedule.message = '';
        }
        catch (error) {
            serverStatus.status.powerSchedule.status = 'failed';
            const message = error instanceof Error ? error.message : String(error);
            serverStatus.status.powerSchedule.message = message;
            logger.error(error);
        }
    };
};
export const schedulePowerOn = (settingsData, side, day, power) => {
    if (!power.enabled)
        return;
    if (settingsData[side].awayMode)
        return;
    if (settingsData.timeZone === null)
        return;
    const timeZone = settingsData.timeZone;
    const onRule = new schedule.RecurrenceRule();
    const dayOfWeekIndex = getDayOfWeekIndex(day);
    onRule.dayOfWeek = dayOfWeekIndex;
    const [onHour, onMinute] = power.on.split(':').map(Number);
    const time = power.on;
    onRule.hour = onHour;
    onRule.minute = onMinute;
    onRule.tz = scheduleZone(settingsData.timeZone);
    logJob('Scheduling power on job', side, day, dayOfWeekIndex, time);
    schedule.scheduleJob(`${side}-${day}-${time}-power-on`, onRule, weeklyPowerOnJob(side, day, power, timeZone));
};
// Analyze a full sleep day for each side, independent of temperature schedules.
export const ANALYSIS_RETRY_MS = 30 * 60_000;
// Enough for a day sleep after a night shift; a stuck presence reading still gets analyzed.
const ANALYSIS_MAX_RETRIES = 8;
const inBedNow = (side) => {
    const presence = getPresenceData()[side];
    const updated = presence.lastUpdatedAt ? Date.parse(presence.lastUpdatedAt) : NaN;
    return presence.present && Date.now() - updated <= PRESENCE_STALE_MS;
};
// A record cut at the run is never extended by the next day's run, so someone
// still in bed is analyzed once they are up. The start stays at the noon run's,
// so a late run still joins up with yesterday's.
const analyzeWhenUp = (side, start = moment().subtract(24, 'hours').toISOString(), retries = 0) => {
    if (retries < ANALYSIS_MAX_RETRIES && inBedNow(side)) {
        logger.info(`${side} side is still in bed, analyzing sleep in 30 minutes`);
        analysisWaiting.add(side);
        setTimeout(() => analyzeWhenUp(side, start, retries + 1), ANALYSIS_RETRY_MS).unref();
        return;
    }
    analysisWaiting.delete(side);
    executeAnalyzeSleep(side, start, moment().add(1, 'hours').toISOString());
};
export const scheduleSleepAnalysis = (settingsData, side, skipAt) => {
    if (settingsData[side].awayMode)
        return;
    if (settingsData.timeZone === null)
        return;
    const dailyRule = new schedule.RecurrenceRule();
    dailyRule.hour = SLEEP_ANALYSIS_HOUR;
    dailyRule.minute = SLEEP_ANALYSIS_MINUTE;
    dailyRule.tz = scheduleZone(settingsData.timeZone);
    const time = `${String(SLEEP_ANALYSIS_HOUR).padStart(2, '0')}:${String(SLEEP_ANALYSIS_MINUTE).padStart(2, '0')}`;
    logger.debug(`Scheduling daily sleep-analyzer job for ${side} at ${time}`);
    schedule.scheduleJob(`daily-analyze-sleep-${side}`, dailyRule, async () => {
        if (skipAt?.(new Date())) {
            logger.debug(`Skipping daily sleep analyzer job for ${side}, its Rhythms sleep is analyzed already`);
            return;
        }
        // Before the first await, so a restart due in the same minute sees it.
        analysisWaiting.add(side);
        let handedOff = false;
        try {
            await servicesDB.read();
            if (!servicesDB.data.biometrics.enabled) {
                logger.debug('Not executing sleep analyzer job, biometrics is disabled');
                return;
            }
            await memoryDB.read();
            const now = performance.now();
            if (memoryDB.data[side].analyzeSleep.lastRan) {
                const diffMs = now - memoryDB.data[side].analyzeSleep.lastRan;
                const tenMinutesMs = 10 * 60 * 1000;
                if (diffMs <= tenMinutesMs) {
                    logger.debug(`Duplicate sleep-analyzer job for ${side}, skipping`);
                    return;
                }
            }
            memoryDB.data[side].analyzeSleep.lastRan = now;
            await memoryDB.write();
            logger.info(`Executing daily sleep analyzer job for ${side}`);
            handedOff = true;
            analyzeWhenUp(side);
        }
        finally {
            if (!handedOff)
                analysisWaiting.delete(side);
        }
    });
};
export const schedulePowerOff = (settingsData, side, day, power) => {
    if (!power.enabled)
        return;
    if (settingsData[side].awayMode)
        return;
    if (settingsData.timeZone === null)
        return;
    const offRule = new schedule.RecurrenceRule();
    const dayOfWeekIndex = getPowerOffDayIndex(day, power);
    offRule.dayOfWeek = dayOfWeekIndex;
    const time = power.off;
    const [offHour, offMinute] = time.split(':').map(Number);
    offRule.hour = offHour;
    offRule.minute = offMinute;
    offRule.tz = scheduleZone(settingsData.timeZone);
    logJob('Scheduling power off job', side, day, dayOfWeekIndex, time);
    schedule.scheduleJob(`${side}-${day}-${time}-power-off`, offRule, async (fireDate) => {
        try {
            logJob('Executing power off job', side, day, dayOfWeekIndex, time);
            // An alarm in this minute rings first and the side turns off after it;
            // otherwise the alarm would find the side already off and skip.
            const dueAt = fireDate ?? new Date();
            await letAlarmsFinish(side, day, dueAt);
            // Judged at the time the off was due: waiting for an alarm must not
            // carry it past the end of a pause.
            await settingsDB.read();
            if (isSchedulePaused(settingsDB.data, side, dueAt)) {
                logger.info(`Skipping ${side} ${day} power off at ${time}, schedule paused ${describePause(settingsDB.data, side)}`);
                return;
            }
            if ((lastPowerOn.get(side) ?? -Infinity) >= minuteOf(dueAt)) {
                logJob('Skipping power off, the next session already started', side, day, dayOfWeekIndex, time);
                return;
            }
            logger.info(`Executing weekly power-off for ${side} (${day})`);
            await updateDeviceStatus({
                [side]: {
                    isOn: false,
                }
            }, { background: true });
            serverStatus.status.powerSchedule.status = 'healthy';
            serverStatus.status.powerSchedule.message = '';
        }
        catch (error) {
            serverStatus.status.powerSchedule.status = 'failed';
            const message = error instanceof Error ? error.message : String(error);
            serverStatus.status.powerSchedule.message = message;
            logger.error(error);
        }
    });
};
//# sourceMappingURL=powerScheduler.js.map