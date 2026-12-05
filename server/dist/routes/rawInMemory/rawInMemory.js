import express from 'express';
import servicesDB from '../../db/services.js';
import { natsFound } from '../../sensorSource.js';
import { rawInMemoryBlocker, readLastOff } from '../../jobs/rawInMemory.js';
const router = express.Router();
router.get('/', async (_req, res) => {
    await servicesDB.read();
    const blocker = await rawInMemoryBlocker();
    res.json({
        supported: blocker === undefined ? null : blocker === null,
        reason: blocker ?? null,
        natsFound: natsFound(servicesDB.data.biometrics),
        lastOff: readLastOff(),
    });
});
export default router;
//# sourceMappingURL=rawInMemory.js.map