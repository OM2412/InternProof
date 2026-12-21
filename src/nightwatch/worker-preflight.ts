import { failureCode } from './safety.ts';
import { WorkerFailure } from './worker-failure.ts';
import { resolveTirionExecutable, runWorkerPreflight } from './worker.ts';

// This entry point never loads the repair workflow or reads its runtime state.
if (process.argv.length !== 2) {
  console.error('Usage: npm run nightwatch:worker-preflight');
  process.exitCode = 2;
} else {
  try {
    console.log(JSON.stringify(await runWorkerPreflight(await resolveTirionExecutable())));
  } catch (error) {
    console.error(JSON.stringify({ mode: 'worker-preflight', status: 'failed', failure: failureCode(error, 'worker-failed'),
      workerFailure: error instanceof WorkerFailure ? error.details : undefined }));
    process.exitCode = 1;
  }
}
