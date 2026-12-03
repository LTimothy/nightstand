import express from 'express';
import schedule from 'node-schedule';
import logger from './logger.js';
import { connectFranken, disconnectFranken, getFrankenQueueDepth } from './8sleep/frankenServer.js';
import { FrankenMonitor } from './8sleep/frankenMonitor.js';
import { initWaterLevel } from './8sleep/waterLevel.js';
import { startPresenceAutoOff, stopPresenceAutoOff } from './8sleep/presenceAutoOffMonitor.js';
import { startAutoAdd, stopAutoAdd } from './jobs/rhythms/autoAdd.js';
import { startButtonMonitor, stopButtonMonitor } from './8sleep/buttonMonitor.js';
import { startCoverHealthMonitor, stopCoverHealthMonitor } from './8sleep/coverHealth.js';
import { restoreBoosts } from './8sleep/boost.js';
import './jobs/jobScheduler.js';
import { abortAlarmWaits } from './jobs/alarmActivity.js';
import { setRebuilding } from './jobs/rebuildState.js';
import { stopScheduleResumes } from './jobs/resumeSchedule.js';
// Setup code
import setupMiddleware from './setup/middleware.js';
import setupRoutes from './setup/routes.js';
import config from './config.js';
import serverStatus from './serverStatus.js';
import { prisma } from './db/prisma.js';
import metrics from './metrics/metrics.js';
import { wsServer } from './ws/wsServer.js';
import settingsDB from './db/settings.js';
import { syncRawArchiveConf } from './jobs/rawArchiveConf.js';
import { syncBiometrics } from './jobs/biometricsSync.js';
import { startJournalTidy, syncJournalStorage } from './jobs/journalStorage.js';
import { startRawInMemoryHealth, syncRawInMemory } from './jobs/rawInMemory.js';
import { syncFlashCommit } from './jobs/flashCommit.js';
import { syncOtherSlot } from './jobs/otherSlot.js';
const port = 3000;
const app = express();
let server;
let frankenMonitor;
async function disconnectPrisma() {
    try {
        logger.debug('Flushing SQLite');
        // Flush WAL into main DB and truncate WAL file (no-op if not in WAL mode)
        await prisma.$queryRawUnsafe('PRAGMA wal_checkpoint(TRUNCATE)');
        logger.debug('Flushed SQLite');
    }
    catch (error) {
        logger.error('Error flushing SQLite');
        const message = error instanceof Error ? error.message : String(error);
        logger.error(message);
    }
    try {
        logger.debug('Disconnecting Prisma');
        await prisma.$disconnect();
        logger.debug('Disconnected Prisma');
    }
    catch (error) {
        logger.error('Error disconnecting from Prisma');
        const message = error instanceof Error ? error.message : String(error);
        logger.error(message);
    }
}
// Graceful Shutdown Function
async function gracefulShutdown(signal) {
    stopScheduleResumes();
    logger.debug(`\nReceived ${signal}. Initiating graceful shutdown...`);
    let finishedExiting = false;
    // Force shutdown after 15 seconds
    setTimeout(() => {
        if (finishedExiting)
            return;
        const error = new Error('Could not close connections in time. Forcing shutdown.');
        logger.error({ error });
        process.exit(1);
    }, 15_000);
    logger.debug('Stopping node-schedule');
    // A power-off waiting for an alarm goes out now; the shutdown waits for it.
    abortAlarmWaits();
    // Cancelling every job leaves the list empty for the rest of the process.
    setRebuilding(true);
    await schedule.gracefulShutdown();
    await disconnectPrisma();
    try {
        await wsServer.close();
    }
    catch (err) {
        // Pass the Error object itself, not a template-string interpolation:
        // `${err}` only calls Error.prototype.toString() (message only).
        // Winston is configured with format.errors({stack: true}), which only
        // extracts the stack when the Error is the logged value itself.
        logger.error('Error closing WS server:');
        logger.error(err instanceof Error ? err : new Error(String(err)));
    }
    try {
        if (server) {
            // Stop accepting new connections
            server.close(() => {
                logger.debug('Closed out remaining HTTP connections.');
            });
        }
        if (!config.remoteDevMode) {
            stopPresenceAutoOff();
            stopAutoAdd();
            stopButtonMonitor();
            stopCoverHealthMonitor();
            frankenMonitor?.stop();
            await disconnectFranken();
            logger.debug('Successfully closed Franken components.');
        }
    }
    catch (err) {
        logger.error('Error during shutdown:');
        logger.error(err instanceof Error ? err : new Error(String(err)));
    }
    finishedExiting = true;
    logger.debug('Exiting now...');
    process.exit(0);
}
// Initialize Franken on server startup
async function initFranken() {
    logger.info('Initializing Franken on startup...');
    serverStatus.status.franken.status = 'started';
    // Force creation of the Franken and FrankenServer so it’s ready before we listen
    await connectFranken();
    serverStatus.status.franken.status = 'healthy';
    logger.info('Franken has been initialized successfully.');
}
const initFrankenMonitor = async () => {
    // Loads the last recorded tank level first, so the monitor's readings
    // compare against it rather than logging it again.
    await initWaterLevel();
    logger.info('Starting franken monitor...');
    serverStatus.status.frankenMonitor.status = 'started';
    frankenMonitor = new FrankenMonitor();
    void frankenMonitor.start();
    logger.info('Frank monitor started!');
    startPresenceAutoOff();
    startAutoAdd();
    // Checks settings.features.coverButtons on every poll, so it always starts.
    startButtonMonitor();
    startCoverHealthMonitor();
    void restoreBoosts();
};
// Main startup function
async function startServer() {
    metrics.registerFrankenQueueDepth(getFrankenQueueDepth);
    // Older updaters can boot new code after a migration was blocked.
    // Check in the background without delaying startup; Recovery offers Reinstall
    // to apply missing migrations safely once the check finishes.
    void serverStatus.updateDB();
    setupMiddleware(app);
    setupRoutes(app);
    // Listen on desired port
    server = app.listen(port, () => {
        logger.debug(`Server running on http://localhost:${port}`);
    });
    wsServer.attach(server);
    serverStatus.status.express.status = 'healthy';
    serverStatus.status.logger.status = 'healthy';
    // An update or a first boot can leave the file missing or stale.
    void syncRawArchiveConf(settingsDB.data.rawArchiveRetentionDays);
    void syncBiometrics();
    // A reset or a hand edit can leave the drop-in out of step with the switch.
    void syncJournalStorage(settingsDB.data.features.journalInMemory)
        .then(() => startJournalTidy(() => settingsDB.data.features.journalInMemory));
    // The remount does not survive a restart of the Pod.
    void syncFlashCommit(settingsDB.data.features.longFlashCommit);
    // A hand-run undo can leave the switch on with nothing behind it.
    void syncRawInMemory(settingsDB.data.features.rawInMemory)
        .then(() => startRawInMemoryHealth(() => settingsDB.data.features.rawInMemory));
    // A firmware update or a hand-run undo can leave the other slot stock again.
    void syncOtherSlot(settingsDB.data.features.otherSlotAccess);
    // Initialize Franken once before listening
    if (!config.remoteDevMode) {
        void initFranken()
            .then(() => initFrankenMonitor())
            .catch(error => {
            serverStatus.status.franken.status = 'failed';
            const message = error instanceof Error ? error.message : String(error);
            serverStatus.status.franken.message = message;
            logger.error(error);
        });
    }
    // Register signal handlers for graceful shutdown
    process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
    process.on('SIGINT', () => gracefulShutdown('SIGINT'));
    // Handle uncaught exceptions and rejections
    process.on('uncaughtException', async (err) => {
        console.error('Uncaught Exception:', err);
        logger.error(err);
        await gracefulShutdown('uncaughtException');
    });
    process.on('unhandledRejection', async (reason, promise) => {
        logger.error(`Unhandled Rejection at: ${promise}, reason: ${reason}`);
        await gracefulShutdown('unhandledRejection');
    });
}
// Actually start the server
startServer().catch((err) => {
    logger.error('Failed to start server:', err);
    process.exit(1);
});
//# sourceMappingURL=server.js.map