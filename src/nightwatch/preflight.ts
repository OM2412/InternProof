import { realpath } from 'node:fs/promises';
import { committedAnalyzerProbe } from './analyzer-probe.ts';
import { parseIssueNumber } from './issue.ts';
import { availableGit } from './repair-services.ts';
import { execute, failureCode } from './safety.ts';
import { resolveOmegaEntry, runTriagePreflight } from './triage.ts';

import { Git, sourceBase } from './worktree.ts';

// Read the committed analyzer with Git; do not open a repair worktree or launch Tirion.
const args = process.argv.slice(2);
const issue = parseIssueNumber(args[1]);
if (args.length !== 2 || args[0] !== '--issue' || issue === undefined) {
  console.error('Usage: npm run nightwatch:triage-preflight -- --issue <2–6>');
  process.exitCode = 2;
} else {
  try {
    const workspace = await realpath(process.cwd());
    const git = new Git(await availableGit(), (file, args, options) => execute(file, args, { ...options, timeout: 5_000 }));
    const base = await sourceBase(git, workspace);
    const probe = committedAnalyzerProbe(execute, git, workspace, base);
    console.log(JSON.stringify(await runTriagePreflight(execute, await resolveOmegaEntry(), probe, undefined, issue)));
  } catch (error) {
    console.error(JSON.stringify({ status: 'failed', failure: failureCode(error, 'triage-failed') }));
    process.exitCode = 1;
  }
}
