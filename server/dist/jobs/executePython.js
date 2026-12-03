import logger from '../logger.js';
import { execFile } from 'child_process';
import fs from 'fs';
import { updateServices } from '../db/services.js';
const { promises: fsPromises } = fs;
// Far above any real run; it only frees the queue from a job that hangs.
const PYTHON_TIMEOUT_MS = 7_200_000;
const TIMEOUT_MESSAGE = 'Stopped after running for 2 hours';
async function runPythonScript({ script, args = [], healthJob }) {
    const pythonExecutable = '/home/dac/venv/bin/python';
    try {
        await fsPromises.access(pythonExecutable, fs.constants.X_OK);
    }
    catch {
        logger.debug(`Not executing python script, ${pythonExecutable} does not exist!`);
        return;
    }
    const command = `${pythonExecutable} -B ${script} ${args.join(' ')}`;
    logger.info(`Executing: ${command}`);
    await new Promise((resolve, reject) => {
        // No shell, so the timeout kills python itself.
        const options = { env: { ...process.env }, timeout: PYTHON_TIMEOUT_MS, killSignal: 'SIGKILL' };
        execFile(pythonExecutable, ['-B', script, ...args], options, (error, stdout, stderr) => {
            // Node also kills the child past maxBuffer; only the timeout is handled here.
            if (error?.killed && error.code !== 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
                if (healthJob) {
                    void updateServices(draft => {
                        const job = draft.biometrics.jobs[healthJob];
                        if (job.status !== 'started')
                            return false;
                        Object.assign(job, { status: 'failed', message: TIMEOUT_MESSAGE, timestamp: new Date().toISOString() });
                    }).catch(() => undefined);
                }
                reject(new Error(`${TIMEOUT_MESSAGE}: ${command}${stderr ? `\n${stderr.slice(-2000)}` : ''}`));
                return;
            }
            if (error) {
                // stderr usually carries the actual traceback, error.message alone is
                // often just "Command failed with exit code 1".
                reject(new Error(`${error.message}${stderr ? `\n${stderr}` : ''}`));
                return;
            }
            // Python's logging module writes every level (DEBUG included) to stderr,
            // so a non-empty stderr here is routine, not evidence of failure, only
            // a non-zero exit (handled above) means the script actually failed.
            // Logging this at 'error' regardless of content used to bury real
            // problems under giant benign DEBUG dumps on every scheduled run.
            if (stderr) {
                logger.debug(`Python stderr: ${stderr}`);
            }
            if (stdout) {
                logger.debug(`Python stdout: ${stdout}`);
            }
            resolve();
        });
    });
}
let executionQueue = Promise.resolve();
const pendingKeys = new Set();
export const isPythonJobPending = (key) => pendingKeys.has(key);
export const pythonJobsPending = () => pendingKeys.size > 0;
// Analysis and calibration share the server's memory budget. A keyed job that
// is already queued or running is skipped rather than queued again.
export const executePythonScript = (options) => {
    const { key } = options;
    if (key !== undefined) {
        if (pendingKeys.has(key)) {
            logger.info(`Skipping ${key}: already queued or running`);
            return executionQueue;
        }
        pendingKeys.add(key);
    }
    executionQueue = executionQueue.then(() => runPythonScript(options)).catch((error) => {
        logger.error(`Execution error: ${error instanceof Error ? error.message : String(error)}`);
    }).finally(() => {
        if (key !== undefined)
            pendingKeys.delete(key);
    });
    return executionQueue;
};
//# sourceMappingURL=executePython.js.map