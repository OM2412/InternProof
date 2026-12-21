import { delimiter, isAbsolute, join } from 'node:path';
import { committedAnalyzerProbe } from './analyzer-probe.ts';
import type { RepairServices } from './engine.ts';
import { childEnv, execute, findFile, NightwatchError } from './safety.ts';
import type { Execute } from './safety.ts';
import { omegaTriage, resolveOmegaEntry } from './triage.ts';
import { verifyCandidate } from './verify.ts';
import { resolveTirionExecutable, superviseTirion } from './worker.ts';
import { Git, prepareCheckouts, restoreCheckouts, sourceBase } from './worktree.ts';

export function availableGit() {
  const dirs = (childEnv().PATH ?? '').split(delimiter).filter(isAbsolute);
  const name = process.platform === 'win32' ? 'git.exe' : 'git';
  return findFile(dirs.map((entry) => join(entry, name)));
}

export function timeRemaining(deadline: number): number {
  const left = deadline - Date.now();
  if (left <= 0) throw new NightwatchError('shift-deadline');
  return left;
}

export function makeRepairServices(workspace: string, gitPath: string, options: {
  deadline?: number; resuming?: boolean; pinned?: string; action?: (role: string, kind: string) => Promise<void>;
} = {}): RepairServices {
  const { deadline } = options;
  const run: Execute = deadline === undefined ? execute : (file, args, command) =>
    execute(file, args, { ...command, timeout: Math.min(timeRemaining(deadline), command.timeout ?? 60_000) });
  const git = new Git(gitPath, run);
  return {
    base: async () => {
      const current = await sourceBase(git, workspace);
      if (options.pinned && current !== options.pinned) throw new NightwatchError('recovery-incompatible');
      return current;
    },
    triage: async (directory, issue, base) => {
      if (options.resuming) throw new NightwatchError('recovery-incompatible');
      const entry = await resolveOmegaEntry();
      return omegaTriage(run, entry, directory, committedAnalyzerProbe(run, git, workspace, base), issue,
        () => options.action?.('strategist', 'strategist.call-started') ?? Promise.resolve());
    },
    prepare: async (directory, base) => {
      await options.action?.('commander', 'worktrees.prepare-started');
      return prepareCheckouts(git, workspace, directory, base);
    },
    repair: async (checkouts, workflowRunId, issue) => {
      const executable = await resolveTirionExecutable();
      if (deadline !== undefined) timeRemaining(deadline);
      await options.action?.('repair-engineer', 'worker.call-started');
      return superviseTirion(executable, checkouts.worker, workflowRunId, process.env.NIGHTWATCH_TIRION_PROFILE,
        issue, deadline === undefined ? undefined : timeRemaining(deadline));
    },
    verify: async (directory, checkouts, issue) => {
      const npm = await findFile([process.env.npm_execpath ?? '']);
      await options.action?.('quality-guardian', 'verification.started');
      return verifyCandidate(run, git, npm, checkouts, directory, issue);
    },
    restore: (checkouts, repaired, verified, issue) => restoreCheckouts(git, checkouts, repaired, verified, issue),
  };
}
