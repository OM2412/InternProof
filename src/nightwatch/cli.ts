import { realpath, stat } from 'node:fs/promises';
import { delimiter, isAbsolute, join } from 'node:path';
import { runNightwatch } from './engine.ts';
import { intake } from './issue.ts';
import { runtimeRoot } from './persistence.ts';
import { childEnv, execute, failureCode, NightwatchError } from './safety.ts';
import { omegaTriage } from './triage.ts';
import { verifyCandidate } from './verify.ts';
import { Git, prepareCheckouts } from './worktree.ts';
import type { Checkouts } from './worktree.ts';
import { superviseTirion } from './worker.ts';

async function findFile(candidates: readonly string[]): Promise<string> {
  for (const path of candidates) {
    if (isAbsolute(path) && (await stat(path).catch(() => undefined))?.isFile()) return realpath(path);
  }
  throw new NightwatchError('workspace-failed');
}

async function main(args: string[]): Promise<number> {
  const [mode, issueFlag, issueArg] = args;
  if (args.length !== 3 || (mode !== 'dry-run' && mode !== 'live') || issueFlag !== '--issue' || issueArg !== '2') {
    console.error('Usage: npm run nightwatch:dry-run -- --issue 2 | npm run nightwatch:live -- --issue 2');
    return 2;
  }
  const issue = intake(Number(issueArg));
  const workspace = await realpath(process.cwd());
  const root = await runtimeRoot(workspace);
  if (mode === 'dry-run') {
    const result = await runNightwatch(root, mode, issue.number);
    console.log(JSON.stringify(result));
    return result.status === 'simulated' ? 0 : 1;
  }

  const path = (childEnv().PATH ?? '').split(delimiter).filter(isAbsolute);
  const exe = process.platform === 'win32' ? '.exe' : '';
  const git = new Git(await findFile(path.map((entry) => join(entry, `git${exe}`))));
  const tirion = await findFile(process.env.NIGHTWATCH_TIRION_EXE ? [process.env.NIGHTWATCH_TIRION_EXE] :
    path.map((entry) => join(entry, `tirion${exe}`)));
  // Resolve the npm-installed Windows Omega shim to its real Node entry;
  // never run a .cmd shim via a shell with a model/data-derived argument.
  const omegaEntry = await findFile(process.env.NIGHTWATCH_OMEGA_ENTRY ? [process.env.NIGHTWATCH_OMEGA_ENTRY] :
    path.map((entry) => join(entry, 'node_modules', '@future-agi', 'omega', 'omega-launch.cjs')));
  const npmEntry = await findFile([process.env.npm_execpath ?? '']);
  let checkouts: Checkouts | undefined;
  const prepared = (): Checkouts => {
    if (!checkouts) throw new NightwatchError('workspace-failed');
    return checkouts;
  };
  const result = await runNightwatch(root, mode, issue.number, {
    triage: (directory) => omegaTriage(execute, omegaEntry, directory),
    prepare: async (directory) => { checkouts = await prepareCheckouts(git, workspace, directory); },
    repair: (_directory, workflowRunId) => superviseTirion(tirion, prepared().worker, workflowRunId,
      process.env.NIGHTWATCH_TIRION_PROFILE),
    verify: (directory) => verifyCandidate(execute, git, npmEntry, prepared(), directory),
  });
  console.log(JSON.stringify(result));
  return result.status === 'verified' ? 0 : 1;
}

try { process.exitCode = await main(process.argv.slice(2)); }
catch (error) {
  console.error(JSON.stringify({ status: 'failed', failure: failureCode(error, 'workflow-failed') }));
  process.exitCode = 1;
}
