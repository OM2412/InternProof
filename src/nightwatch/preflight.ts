import { issue2 } from './issue.ts';
import { execute, failureCode } from './safety.ts';
import { resolveOmegaEntry, runTriagePreflight } from './triage.ts';

// This entry point never loads the repair workflow, Git, or the Tirion worker.
const args = process.argv.slice(2);
if (args.length !== 2 || args[0] !== '--issue' || args[1] !== String(issue2.number)) {
  console.error('Usage: npm run nightwatch:triage-preflight -- --issue 2');
  process.exitCode = 2;
} else {
  try {
    console.log(JSON.stringify(await runTriagePreflight(execute, await resolveOmegaEntry())));
  } catch (error) {
    console.error(JSON.stringify({ status: 'failed', failure: failureCode(error, 'triage-failed') }));
    process.exitCode = 1;
  }
}
