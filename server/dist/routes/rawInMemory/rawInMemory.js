import express from 'express';
import servicesDB from '../../db/services.js';
import { natsFound } from '../../sensorSource.js';
import { rawInMemorySupported, readLastOff } from '../../jobs/rawInMemory.js';
const router = express.Router();
router.get('/', async (_req, res) => {
    await servicesDB.read();
    res.json({
        supported: await rawInMemorySupported(),
        natsFound: natsFound(servicesDB.data.biometrics),
        lastOff: readLastOff(),
    });
});
export default router;
//# sourceMappingURL=rawInMemory.js.map