import { realpath } from 'node:fs/promises';
import { resumeNightwatch, runNightwatch } from './engine.ts';
import { parseIssueNumber } from './issue.ts';
import { runtimeRoot, validRunId } from './persistence.ts';
import { availableGit, makeRepairServices } from './repair-services.ts';
import { failureCode } from './safety.ts';

async function main(args: string[]): Promise<number> {
  const [mode, flag, value, extra, scope] = args;
  const pause = mode === 'live' && args.length === 4 && extra === '--pause-after-repair';
  const issue = parseIssueNumber(value);
  const expectedIssue = extra === '--issue' ? parseIssueNumber(scope) : undefined;
  const issueCommand = (mode === 'dry-run' || mode === 'live') && flag === '--issue' && issue !== undefined &&
    (args.length === 3 || pause);
  const resumeCommand = mode === 'resume' && flag === '--run' && validRunId(value) &&
    (args.length === 3 || (args.length === 5 && expectedIssue !== undefined));
  if (!issueCommand && !resumeCommand) {
    console.error('Usage: npm run nightwatch:dry-run -- --issue <2–6> | npm run nightwatch:live -- --issue <2–6> [--pause-after-repair] | npm run nightwatch:resume -- --run RUN_ID [--issue <2–6>]');
    return 2;
  }
  const workspace = await realpath(process.cwd());
  const root = await runtimeRoot(workspace);
  if (mode === 'dry-run') {
    const result = await runNightwatch(root, mode, issue!);
    console.log(JSON.stringify(result));
    return result.status === 'simulated' ? 0 : 1;
  }

  const services = makeRepairServices(workspace, await availableGit(), { resuming: resumeCommand });
  const result = resumeCommand ? await resumeNightwatch(root, value, services, expectedIssue) :
    await runNightwatch(root, 'live', issue!, services, pause ? (marker) => console.log(JSON.stringify(marker)) : undefined);
  console.log(JSON.stringify(result));
  return result.status === 'verified' ? 0 : 1;
}

try { process.exitCode = await main(process.argv.slice(2)); }
catch (error) {
  console.error(JSON.stringify({ status: 'failed', failure: failureCode(error, 'workflow-failed') }));
  process.exitCode = 1;
}
