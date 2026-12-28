import { z } from 'zod';
import { Version } from '../routes/deviceStatus/deviceStatusSchema.js';
import logger from '../logger.js';
import memoryDB from '../db/memoryDB.js';
import cbor from 'cbor';
import { access, readFile } from 'fs/promises';
import { constants } from 'fs';
import _ from 'lodash';
import serverInfo from '../serverInfo.json' with { type: 'json' };
import servicesDB from '../db/services.js';
import { WIFI_SIGNAL_STRENGTH } from './wifiSignalStrength.js';
import { GestureSchema } from '../db/settingsSchema.js';
import { observeFirmwareDevice } from '../firmware/firmwareRuntime.js';
import { FirmwareAlarmDismiss } from './firmwareAlarmDismiss.js';
import { PRESENCE_STALE_MS } from './presenceStale.js';
const firmwareAlarmDismiss = new FirmwareAlarmDismiss();
const RawDeviceData = z.object({
    tgHeatLevelR: z.string().regex(/^-?\d+$/, { message: 'tgHeatLevelR must be a numeric value in a string' }),
    tgHeatLevelL: z.string().regex(/^-?\d+$/, { message: 'tgHeatLevelL must be a numeric value in a string' }),
    heatTimeL: z.string().regex(/^\d+$/, { message: 'heatTimeL must be a positive numeric value in a string' }),
    heatLevelL: z.string().regex(/^(-?\d+|null)$/, { message: 'heatLevelL must be a numeric value in a string' }),
    heatTimeR: z.string().regex(/^\d+$/, { message: 'heatTimeR must be a positive numeric value in a string' }),
    heatLevelR: z.string().regex(/^(-?\d+|null)$/, { message: 'heatLevelR must be a numeric value in a string' }),
    sensorLabel: z.string(),
    waterLevel: z.string().regex(/^(true|false)$/, { message: 'waterLevel must be "true" or "false"' }),
    priming: z.string().regex(/^(true|false)$/, { message: 'priming must be "true" or "false"' }),
    settings: z.string(),
    doubleTap: z.string().optional(),
    tripleTap: z.string().optional(),
    quadTap: z.string().optional(),
    dismissAlarm: z.string().optional(),
});
// Reads & validates the raw response data from socket and converts it to an object
export const parseRawDeviceData = (response) => {
    const rawDeviceData = Object.fromEntries(response.split('\n').map(l => l.split(' = ')));
    try {
        RawDeviceData.parse(rawDeviceData);
        return rawDeviceData;
    }
    catch (error) {
        logger.error(error instanceof z.ZodError ? `Device status rejected: ${error.issues.map(({ path: [key] }) => `${String(key)} = ${JSON.stringify(rawDeviceData[String(key)])}`).join(', ')}` : error);
        throw error;
    }
};
// Legacy display and command convention, not the firmware's target scale.
// Keep it for saved values and command compatibility. frzTherm reports the
// separate Celsius target; observed pairs and limits are in the protocol notes.
export const calculateTempInF = (value) => {
    const level = Number(value);
    if (level === 0) {
        // Technically 0 is 82.5, rounding the temperature simplifies everything though...
        return 83;
    }
    else if (level < 0) {
        return Math.round(82.5 - (-1 * level / 100) * 27.5);
    }
    else {
        return Math.round(82.5 + (level / 100) * 27.5);
    }
};
// frank can report "null" just after it starts; leave the reading out rather than guess it.
const currentLevel = (level) => level === 'null' ? {}
    : { currentTemperatureLevel: Number.parseInt(level, 10), currentTemperatureF: calculateTempInF(level) };
export const SETTINGS_KEY_MAPPING = {
    gl: 'gainLeft',
    gr: 'gainRight',
    lb: 'ledBrightness',
};
export const INVERTED_SETTINGS_KEY_MAPPING = _.invert(SETTINGS_KEY_MAPPING);
// Raw settings string is a CBOR encoded string
const decodeSettings = (rawSettings) => {
    // Convert hex string to a buffer
    const cborBuffer = Buffer.from(rawSettings.replace(/"/g, ''), 'hex');
    const decoded = cbor.decode(cborBuffer);
    // @ts-ignore
    const renamedDecoded = _.mapKeys(decoded, (value, key) => SETTINGS_KEY_MAPPING[key] || key);
    return renamedDecoded;
};
// A hardware revision is one capital letter and two digits; anything else is unknown.
const REVISION = /^[A-Z][0-9]{2}$/;
let coverOutOfRangeLogged = false;
const detectCoverVersion = (sensorLabel) => {
    try {
        if (!sensorLabel)
            return Version.NotFound;
        const hwRev = sensorLabel.split('-')[2];
        if (!REVISION.test(hwRev ?? ''))
            return Version.NotFound;
        if (hwRev >= 'K00') {
            if (!coverOutOfRangeLogged) {
                coverOutOfRangeLogged = true;
                logger.info(`Cover revision ${hwRev} is outside the range checked so far, reading the cover model as unknown`);
            }
            return Version.NotFound;
        }
        else if (hwRev >= 'J00') {
            // Guessing Pod 5 here, based off Discord
            // https://discord.com/channels/1326539919467745361/1430959872408686775/1431033889924579419
            return Version.Pod5;
        }
        else if (hwRev >= 'I00') {
            return Version.Pod4;
        }
        else if (hwRev >= 'H00') {
            return Version.Pod3;
        }
        else {
            return Version.NotFound;
        }
    }
    catch (error) {
        logger.error(error);
        return Version.NotFound;
    }
};
const loadDeviceLabel = async () => {
    const pathVersions = [
        '/deviceinfo/device-label',
        '/persistent/deviceinfo/device-label',
    ];
    for (const path of pathVersions) {
        const exists = await access(path, constants.F_OK)
            .then(() => true)
            .catch(() => false);
        if (exists) {
            return readFile(path, 'utf-8');
        }
    }
    logger.info('Device label not found');
    return undefined;
};
// Pod 5 hubs have reported G43, G45 and G55. A hub at I00 or later is a
// generation not checked yet, so it reads as unknown rather than as a Pod 5.
export const hubVersionFromRevision = (hwRev) => {
    if (!hwRev || !REVISION.test(hwRev))
        return undefined;
    if (hwRev >= 'I00')
        return Version.NotFound;
    return hwRev >= 'G43' ? Version.Pod5 : hwRev >= 'G00' ? Version.Pod4 : undefined;
};
const detectHubVersion = async () => {
    try {
        const label = await loadDeviceLabel();
        if (!label)
            return Version.NotFound;
        const revision = label.split('-')[2];
        const fromRevision = hubVersionFromRevision(revision);
        if (fromRevision === Version.NotFound) {
            logger.info(`Hub revision ${revision} is outside the range checked so far, reading the hub model as unknown`);
        }
        if (fromRevision) {
            return fromRevision;
        }
        else {
            const pod3PathExists = await access('/deviceinfo/device-label', constants.F_OK)
                .then(() => true)
                .catch(() => false);
            if (pod3PathExists)
                return Version.Pod3;
        }
        return Version.NotFound;
    }
    catch (error) {
        logger.error(error);
        return Version.NotFound;
    }
};
const HUB_VERSION = await detectHubVersion();
// The default naming convention was ugly... This remaps the keys to human-readable names
export async function loadDeviceStatus(response, getGestures, dismissalObserver = firmwareAlarmDismiss) {
    const rawDeviceData = parseRawDeviceData(response);
    await dismissalObserver.observe(rawDeviceData.dismissAlarm);
    const leftSideSecondsRemaining = Number(rawDeviceData.heatTimeL);
    const rightSideSecondsRemaining = Number(rawDeviceData.heatTimeR);
    await memoryDB.read();
    const deviceStatus = {
        left: {
            ...currentLevel(rawDeviceData.heatLevelL),
            targetTemperatureF: calculateTempInF(rawDeviceData.tgHeatLevelL),
            secondsRemaining: leftSideSecondsRemaining,
            isOn: leftSideSecondsRemaining > 0,
            isAlarmVibrating: memoryDB.data.left.isAlarmVibrating,
        },
        right: {
            ...currentLevel(rawDeviceData.heatLevelR),
            targetTemperatureF: calculateTempInF(rawDeviceData.tgHeatLevelR),
            secondsRemaining: rightSideSecondsRemaining,
            isOn: rightSideSecondsRemaining > 0,
            isAlarmVibrating: memoryDB.data.right.isAlarmVibrating,
        },
        coverVersion: detectCoverVersion(rawDeviceData.sensorLabel),
        hubVersion: HUB_VERSION,
        freeSleep: {
            version: serverInfo.version,
            branch: serverInfo.branch,
        },
        waterLevel: rawDeviceData.waterLevel,
        isPriming: rawDeviceData.priming === 'true',
        settings: decodeSettings(rawDeviceData.settings),
        wifiStrength: WIFI_SIGNAL_STRENGTH,
        sensorTemps: null,
    };
    // Load sensor temps from biometrics service if available
    try {
        await servicesDB.read();
        const rawTemps = servicesDB.data?.biometrics?.sensorTemps;
        const readAt = Date.parse(rawTemps?.lastUpdated ?? '');
        // Memory keeps the last reading after Biometrics stops, so an old one means nothing is reporting.
        const fresh = Date.now() - readAt <= PRESENCE_STALE_MS;
        if (rawTemps?.ambient !== null && rawTemps?.ambient !== undefined && fresh) {
            // Convert from raw units (centi-degrees C) to C and F
            const toC = (raw) => raw !== null ? Math.round((raw / 100) * 10) / 10 : null;
            const toF = (c) => c !== null ? Math.round(c * 9 / 5 + 32) : null;
            const ambientC = toC(rawTemps.ambient);
            deviceStatus.sensorTemps = {
                ambientC,
                ambientF: toF(ambientC),
                heatsinkC: toC(rawTemps.heatsink),
                leftC: toC(rawTemps.left),
                rightC: toC(rawTemps.right),
                lastUpdated: rawTemps.lastUpdated,
            };
        }
    }
    catch (e) {
        logger.debug('Sensor temps not available from biometrics');
    }
    if (getGestures) {
        try {
            // @ts-expect-error - fields get populated below
            deviceStatus.left.taps = {};
            // @ts-expect-error - fields get populated below
            deviceStatus.right.taps = {};
            for (const field of GestureSchema.options) {
                const data = rawDeviceData[field];
                if (!data)
                    continue;
                const taps = JSON.parse(data);
                deviceStatus.left.taps[field] = taps.l;
                deviceStatus.right.taps[field] = taps.r;
            }
        }
        catch (error) {
            logger.error(error);
        }
    }
    observeFirmwareDevice(deviceStatus);
    return deviceStatus;
}
//# sourceMappingURL=loadDeviceStatus.js.map