import { realpath } from 'node:fs/promises';
import { delimiter, isAbsolute, join } from 'node:path';
import { resumeNightwatch, runNightwatch } from './engine.ts';
import type { RepairServices } from './engine.ts';
import { parseIssueNumber } from './issue.ts';
import { runtimeRoot, validRunId } from './persistence.ts';
import { childEnv, execute, failureCode, findFile, NightwatchError } from './safety.ts';
import { omegaTriage, resolveOmegaEntry } from './triage.ts';
import { verifyCandidate } from './verify.ts';
import { Git, prepareCheckouts, restoreCheckouts, sourceBase } from './worktree.ts';
import { resolveTirionExecutable, superviseTirion } from './worker.ts';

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

  const path = (childEnv().PATH ?? '').split(delimiter).filter(isAbsolute);
  const exe = process.platform === 'win32' ? '.exe' : '';
  const git = new Git(await findFile(path.map((entry) => join(entry, `git${exe}`))));
  // Resolve executables only for stages that actually run on this controller.
  const services: RepairServices = {
    base: () => sourceBase(git, workspace),
    triage: async (directory, task) => {
      if (resumeCommand) throw new NightwatchError('recovery-incompatible');
      return omegaTriage(execute, await resolveOmegaEntry(), directory, task);
    },
    prepare: (directory, base) => prepareCheckouts(git, workspace, directory, base),
    repair: async (checkouts, workflowRunId, task) => superviseTirion(await resolveTirionExecutable(), checkouts.worker,
      workflowRunId, process.env.NIGHTWATCH_TIRION_PROFILE, task),
    verify: async (directory, checkouts, task) => verifyCandidate(execute, git,
      await findFile([process.env.npm_execpath ?? '']), checkouts, directory, task),
    restore: (checkouts, repaired, verified, task) => restoreCheckouts(git, checkouts, repaired, verified, task),
  };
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
