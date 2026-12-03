import _ from 'lodash';
import { resumeSchedule } from '../../jobs/resumeSchedule.js';
import { endPauseHold, holdForPause } from '../../jobs/pauseHold.js';
import { SCHEDULE_SIDES } from '../../db/scheduleKeys.js';
import express from 'express';
import logger from '../../logger.js';
const router = express.Router();
import settingsDB, { updateSettings } from '../../db/settings.js';
import { sideSwaps } from '../../db/sideSwaps.js';
import { GestureSchema, SettingsSchema } from '../../db/settingsSchema.js';
import { changesRhythmsFlag, pauseRejection } from './settingsGuards.js';
import { syncRawArchiveConf } from '../../jobs/rawArchiveConf.js';
import { syncJournalStorage } from '../../jobs/journalStorage.js';
import { syncFlashCommit } from '../../jobs/flashCommit.js';
import { applyOtherSlot } from '../../jobs/otherSlot.js';
import { applyRawInMemory, clearLastOff, FirmwareNotRestartedError, rawInMemorySupported, undoFailedEnable, } from '../../jobs/rawInMemory.js';
import { bedInUseReasons } from '../../jobs/bedInUse.js';
import servicesDB from '../../db/services.js';
import { natsFound } from '../../sensorSource.js';
import { errorDetail, OperationBusyError, PrivilegedCommandError, privilegedErrorStatus } from '../../jobs/privilegedCommand.js';
router.get('/settings', async (req, res) => {
    await settingsDB.read();
    res.json(settingsDB.data);
});
// Each phone keeps its own selected side; it flips it when this count moves by an odd number.
router.get('/settings/swap-count', (req, res) => {
    res.json({ count: sideSwaps().length });
});
router.post('/settings/swap-sides', async (req, res) => {
    // Loaded on use: settings route tests mock parts of the Rhythms engine that a static import would load.
    const { runSideSwap, SwapRefused } = await import('../../jobs/swapSidesRun.js');
    const { RhythmsStateError } = await import('../../db/rhythms.js');
    try {
        await runSideSwap();
    }
    catch (error) {
        if (error instanceof SwapRefused)
            return res.status(409).json({ error: error.message });
        if (error instanceof PrivilegedCommandError)
            return res.status(privilegedErrorStatus(error)).json({ error: error.message });
        if (error instanceof RhythmsStateError) {
            return res.status(409).json({ error: 'Rhythms data cannot be read, so the sides were not swapped.' });
        }
        throw error;
    }
    await settingsDB.read();
    logger.info('Swapped the two sides');
    res.json(settingsDB.data);
});
router.post('/settings', async (req, res) => {
    const { body } = req;
    const validationResult = SettingsSchema.deepPartial().safeParse(body);
    if (!validationResult.success) {
        logger.error('Invalid settings update:', validationResult.error);
        res.status(400).json({
            error: 'Invalid request data',
            details: validationResult?.error?.errors,
        });
        return;
    }
    // Merge the validated/stripped result, not the raw body: some nested
    // schemas here aren't `.strict()`, so extra attacker-supplied properties
    // on those nested objects pass validation and would otherwise be written
    // into settingsDB.data verbatim if the raw body were merged instead.
    const validatedUpdate = validationResult.data;
    delete validatedUpdate.id;
    const otherSlot = validatedUpdate.features?.otherSlotAccess;
    if (otherSlot !== undefined)
        await settingsDB.read();
    // Saved only once the script succeeds, so the switch never reads on without a way in.
    if (otherSlot !== undefined && otherSlot !== settingsDB.data.features.otherSlotAccess) {
        try {
            await applyOtherSlot(otherSlot);
        }
        catch (error) {
            logger.warn(`Could not ${otherSlot ? 'prepare' : 'put back'} the other boot slot: `
                + `${error instanceof Error ? error.message : String(error)}`);
            res.status(privilegedErrorStatus(error)).json({
                error: error instanceof OperationBusyError ? error.message : otherSlot
                    ? 'Could not prepare the other boot slot. It needs an SSH key and a rewt password on this Pod. '
                        + 'Run boot_slot.sh other-status over SSH for details.'
                    : 'Could not put the other boot slot back. Run boot_slot.sh other-undo over SSH for details.',
            });
            return;
        }
    }
    const rawInMemory = validatedUpdate.features?.rawInMemory;
    if (rawInMemory !== undefined)
        await settingsDB.read();
    // Same order as the other slot: the flag turns true only after the script succeeds.
    let rawWarning = null;
    let rawFailure = '';
    if (rawInMemory !== undefined && rawInMemory !== settingsDB.data.features.rawInMemory) {
        // The save below can still fail, which would leave the firmware in memory with the switch off.
        if (Object.keys(validatedUpdate).length > 1 || Object.keys(validatedUpdate.features ?? {}).length > 1) {
            res.status(400).json({ error: 'Change keeping raw sensor data in memory on its own.' });
            return;
        }
        const reasons = await bedInUseReasons();
        if (reasons.includes('status-unknown')) {
            res.status(409).json({ error: "Could not read the bed's state. Try again." });
            return;
        }
        if (reasons.some(reason => reason !== 'alarm-soon')) {
            res.status(409).json({ error: 'Turn both sides off first.' });
            return;
        }
        if (reasons.length) {
            res.status(409).json({ error: 'An alarm is due within 15 minutes. Try again after it.' });
            return;
        }
        if (rawInMemory) {
            await servicesDB.read();
            if (natsFound(servicesDB.data.biometrics)) {
                res.status(409).json({ error: 'Not available on this firmware yet.' });
                return;
            }
            if ((await rawInMemorySupported()) !== true) {
                res.status(409).json({ error: 'This Pod cannot keep raw sensor data in memory.' });
                return;
            }
        }
        try {
            // Save the flag right after this with no await between: the health loop undoes a drop-in it finds with the flag off.
            rawWarning = await applyRawInMemory(rawInMemory);
        }
        catch (error) {
            if (error instanceof FirmwareNotRestartedError) {
                // Memory mode is undone, so the switch is saved off; the script queues one more firmware start.
                rawFailure = error.message;
            }
            else {
                logger.warn(`Could not turn ${rawInMemory ? 'on' : 'off'} raw sensor data in memory: ${errorDetail(error)}`);
                const busy = error instanceof OperationBusyError;
                const undone = rawInMemory && !busy && await undoFailedEnable();
                res.status(privilegedErrorStatus(error)).json({
                    error: busy ? error.message : undone
                        ? 'Could not keep raw sensor data in memory. The firmware was started the usual way.'
                        : rawInMemory
                            ? 'Could not keep raw sensor data in memory. Run raw_in_memory.sh disable over SSH for details.'
                            : 'Could not move raw sensor data back to flash. Run raw_in_memory.sh disable over SSH for details.',
                });
                return;
            }
        }
        // A health tick racing the save must not leave an undone-outside note for a deliberate change.
        clearLastOff();
    }
    const resumed = [];
    const held = [];
    const resumedAt = new Date();
    let conflict = '';
    const rejected = {};
    const saved = await updateSettings(draft => {
        if (changesRhythmsFlag(draft, validatedUpdate)) {
            conflict = 'Use /rhythms/enable or /rhythms/disable to turn Rhythms on or off';
            return false;
        }
        const pauseError = pauseRejection(draft, validatedUpdate, new Date());
        if (pauseError) {
            rejected.error = pauseError;
            return false;
        }
        for (const side of SCHEDULE_SIDES) {
            if (draft[side].scheduleOverrides.pause.active && validatedUpdate[side]?.scheduleOverrides?.pause?.active === false)
                resumed.push(side);
        }
        _.merge(draft, validatedUpdate);
        for (const side of SCHEDULE_SIDES) {
            const pause = draft[side].scheduleOverrides.pause;
            if (validatedUpdate[side]?.scheduleOverrides?.pause?.active && pause.expiresAt)
                held.push([side, new Date(pause.expiresAt)]);
        }
        // A gesture is replaced whole, so no field of its previous action stays behind.
        for (const side of SCHEDULE_SIDES) {
            for (const gesture of GestureSchema.options) {
                const tap = validatedUpdate[side]?.taps?.[gesture];
                if (tap)
                    draft[side].taps[gesture] = tap;
            }
        }
    }, async (draft) => {
        if (validatedUpdate.rawArchiveRetentionDays !== undefined) {
            await syncRawArchiveConf(draft.rawArchiveRetentionDays);
        }
        if (validatedUpdate.features?.journalInMemory !== undefined) {
            await syncJournalStorage(draft.features.journalInMemory);
        }
        if (validatedUpdate.features?.longFlashCommit !== undefined) {
            await syncFlashCommit(draft.features.longFlashCommit);
        }
    });
    if (conflict) {
        res.status(409).json({ error: conflict });
        return;
    }
    if (rejected.error) {
        res.status(400).json({ error: rejected.error });
        return;
    }
    // Hub writes can wait for the Pod; the save is done, so answer now.
    for (const [side, end] of held)
        void holdForPause(side, end);
    for (const side of resumed) {
        void endPauseHold(side).then(() => resumeSchedule(side, resumedAt)).catch((error) => {
            logger.error(`Failed to resume the ${side} schedule: ${error instanceof Error ? error.message : String(error)}`);
        });
    }
    if (rawFailure) {
        res.status(500).json({ error: rawFailure });
        return;
    }
    res.status(200).json(rawWarning ? { ...saved, warning: rawWarning } : saved);
});
export default router;
//# sourceMappingURL=settings.js.map