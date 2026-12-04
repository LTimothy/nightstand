import logger from '../logger.js';
import { execFile } from 'child_process';
import fs from 'fs';
import { updateServices } from '../db/services.js';
import type { Services } from '../db/servicesSchema.js';
const { promises: fsPromises } = fs;

type ExecutePythonScriptArgs = {
  script: string;
  cwd?: string;
  args?: string[];
  // Identifies a job that must not be queued twice, such as one side's analysis.
  key?: string;
  // The job status the script reports; a timeout marks it failed if it still reads 'started'.
  healthJob?: keyof Services['biometrics']['jobs'];
};

// Far above any real run; it only frees the queue from a job that hangs.
const PYTHON_TIMEOUT_MS = 7_200_000;
const TIMEOUT_MESSAGE = 'Stopped after running for 2 hours';

async function runPythonScript({ script, args = [], healthJob }: ExecutePythonScriptArgs): Promise<void> {
  const pythonExecutable = '/home/dac/venv/bin/python';

  try {
    await fsPromises.access(pythonExecutable, fs.constants.X_OK);
  } catch {
    logger.debug(`Not executing python script, ${pythonExecutable} does not exist!`);
    return;
  }

  const command = `${pythonExecutable} -B ${script} ${args.join(' ')}`;
  logger.info(`Executing: ${command}`);

  await new Promise<void>((resolve, reject) => {
    // No shell, so the timeout kills python itself.
    const options = { env: { ...process.env }, timeout: PYTHON_TIMEOUT_MS, killSignal: 'SIGKILL' as const };
    execFile(pythonExecutable, ['-B', script, ...args], options, (error, stdout, stderr) => {
      // Node also kills the child past maxBuffer; only the timeout is handled here.
      if (error?.killed && error.code !== 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
        if (healthJob) {
          void updateServices(draft => {
            const job = draft.biometrics.jobs[healthJob];
            if (job.status !== 'started') return false;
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

let executionQueue: Promise<void> = Promise.resolve();
const pendingKeys = new Set<string>();

export const isPythonJobPending = (key: string) => pendingKeys.has(key);
export const pythonJobsPending = () => pendingKeys.size > 0;

// Analysis and calibration share the server's memory budget. A keyed job that
// is already queued or running is skipped rather than queued again.
export const executePythonScript = (options: ExecutePythonScriptArgs): Promise<void> => {
  const { key } = options;
  if (key !== undefined) {
    if (pendingKeys.has(key)) {
      logger.info(`Skipping ${key}: already queued or running`);
      return executionQueue;
    }
    pendingKeys.add(key);
  }
  executionQueue = executionQueue.then(() => runPythonScript(options)).catch((error: unknown) => {
    logger.error(`Execution error: ${error instanceof Error ? error.message : String(error)}`);
  }).finally(() => {
    if (key !== undefined) pendingKeys.delete(key);
  });
  return executionQueue;
};
