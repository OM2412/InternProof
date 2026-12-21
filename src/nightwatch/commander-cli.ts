import { mkdir, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { commandShift, inspectShift } from './commander.ts';
import type { CommanderServices, RecordAction } from './commander.ts';
import { shiftRoot, ShiftStore } from './commander-store.ts';
import type { ShiftConfig, Task } from './commander-store.ts';
import { inspectNightwatchResult, resumeNightwatch, runNightwatch } from './engine.ts';
import { availableGh, createGitHubMonitor } from './github-monitor.ts';
import type { RepairServices } from './engine.ts';
import { atomicWrite, inspectDirectory, runtimeRoot, validRunId } from './persistence.ts';
import { publishCandidate } from './publisher.ts';
import { isSha } from './quality-api.ts';
import { checkCandidateQuality } from './quality.ts';
import { availableGit, makeRepairServices, timeRemaining } from './repair-services.ts';
import { execute, failureCode, NightwatchError } from './safety.ts';
import { runScout } from './scout.ts';
import { runShiftPreflight } from './shift-preflight.ts';
import { checkoutPaths, Git, sourceBase } from './worktree.ts';

const offlineBase = 'a'.repeat(40);
const epoch = Date.parse('2026-01-01T00:00:00Z');
const duration = 6 * 60 * 60 * 1000;

export function parseCommanderArgs(args: readonly string[]) {
  const config: ShiftConfig = { offline: false, durationMs: duration, pollMs: 300_000, maxRepairs: 4,
    maxTasks: 5, publish: false, baseBranch: 'main' };
  const seen = new Set<string>();
  let readMode: '--status' | '--resume' | undefined;
  let id: string | undefined;
  for (let index = 0; index < args.length; index++) {
    const flag = args[index];
    if (seen.has(flag)) return;
    seen.add(flag);
    if (flag === '--offline' || flag === '--publish') {
      if (flag === '--offline') config.offline = true;
      else config.publish = true;
      continue;
    }
    const raw = args[++index];
    if (!raw) return;
    if (flag === '--resume' || flag === '--status') {
      if (readMode || !validRunId(raw)) return;
      readMode = flag; id = raw;
    } else if (flag === '--base-branch') config.baseBranch = raw;
    else {
      if (!/^(?:0|[1-9]\d*)$/u.test(raw) || !Number.isSafeInteger(Number(raw))) return;
      const number = Number(raw);
      if (flag === '--hours' && number >= 1 && number <= 24) config.durationMs = number * 3_600_000;
      else if (flag === '--poll-seconds' && number >= 10 && number <= 3600) config.pollMs = number * 1000;
      else if (flag === '--max-repairs' && number <= 5) config.maxRepairs = number;
      else if (flag === '--max-tasks' && number >= 1 && number <= 5) config.maxTasks = number;
      else if (flag !== '--max-workers' || number !== 1) return;
    }
  }
  if (readMode && [...seen].some((flag) => flag !== readMode && flag !== '--offline' &&
      !(readMode === '--resume' && flag === '--publish'))) return;
  if (config.offline && (config.publish || (!readMode && (seen.has('--hours') || seen.has('--poll-seconds') || seen.has('--base-branch'))))) return;
  if (config.offline) {
    config.durationMs = 3_000;
    config.pollMs = 1_000;
    if (!seen.has('--max-repairs')) config.maxRepairs = 2;
  }
  return { config, readMode, id };
}

function offlineRepair(action: RecordAction): RepairServices {
  return {
    base: async () => offlineBase,
    triage: async () => { await action('strategist', 'strategist.call-started'); return '{"decision":"repair"}'; },
    prepare: async (directory, base) => {
      const paths = checkoutPaths(directory, base);
      for (const path of [paths.worker, paths.verifier, paths.gitStore]) await mkdir(path);
      return paths;
    },
    repair: async () => { await action('repair-engineer', 'worker.call-started'); return 'simulated_commander_worker'; },
    verify: async (directory) => { await action('quality-guardian', 'verification.started');
      await atomicWrite(join(directory, 'candidate.patch'), 'SIMULATED — NOT A GIT PATCH; NO CODE WAS CHANGED\n'); },
    restore: async (paths) => { for (const path of [paths.worker, paths.verifier, paths.gitStore]) await inspectDirectory(path); },
  };
}

function requireRun(task: Task) {
  if (!task.runId) throw new Error('missing-run');
  return task.runId;
}

async function commanderServices(workspace: string, runtime: string, offline: boolean, remoteOptIn: boolean, offlineNow: number) {
  const gitPath = offline ? undefined : await availableGit();
  const gh = offline ? undefined : await availableGh().catch(() => undefined);
  let github: ReturnType<typeof createGitHubMonitor> | undefined;
  const runRoot = offline ? join(runtime, 'simulated-repairs') : runtime;
  if (offline) {
    await mkdir(runRoot).catch((error: NodeJS.ErrnoException) => { if (error.code !== 'EEXIST') throw error; });
    await inspectDirectory(runRoot);
  }
  let simulatedTime = offlineNow;
  const adapt = (base: string, deadline: number, resuming: boolean, action: RecordAction) => gitPath ?
    makeRepairServices(workspace, gitPath, { deadline, pinned: base, resuming, action }) : offlineRepair(action);
  const inspect = (task: Task, base: string) => inspectNightwatchResult(runRoot, requireRun(task), task.issue, base);
  const readFinished = async (task: Task, base: string) => {
    const result = await inspect(task, base);
    if (!result) throw new NightwatchError('reconciliation-required');
    return result;
  };
  const services: CommanderServices = {
    base: () => gitPath ? sourceBase(new Git(gitPath), workspace) : Promise.resolve(offlineBase),
    scout: (deadline) => {
      if (offline) return runScout({ offline: true }, { now: () => new Date(simulatedTime) });
      if (!github) throw new Error('monitoring-not-initialized');
      github.beginPoll();
      return runScout({}, { github, deadlineMs: deadline });
    },
    repair: async (task, base, deadline, action) => {
      await runNightwatch(runRoot, 'live', task.issue, adapt(base, deadline, false, action), undefined, requireRun(task));
      return readFinished(task, base);
    },
    inspect,
    recover: async (task, base, deadline, action) => {
      await resumeNightwatch(runRoot, requireRun(task), adapt(base, deadline, true, action), task.issue);
      return readFinished(task, base);
    },
    minRepairWindowMs: offline ? 0 : 90_000,
    minRemoteWindowMs: offline ? 0 : 120_000,
    now: offline ? () => simulatedTime : undefined,
    sleep: offline ? async (ms) => { simulatedTime += ms; } : undefined,
    onShift: (store) => {
      if (!offline) {
        const events = store.events;
        const cooldown = events.findLast(({ kind }) => kind === 'monitoring.cooldown')?.detail;
        const cooldownUntil = cooldown && 'until' in cooldown && typeof cooldown.until === 'number' &&
          Number.isSafeInteger(cooldown.until) ? cooldown.until : 0;
        github = createGitHubMonitor({ command: gh, cwd: workspace, deadline: store.shift.deadline, cooldownUntil,
          used: events.filter(({ kind }) => kind === 'monitoring.request-reserved').length,
          reserve: () => store.record({ at: Date.now(), role: 'commander', kind: 'monitoring.request-reserved' }),
          onCooldown: (until) => store.record({ at: Date.now(), role: 'commander', kind: 'monitoring.cooldown', detail: { until } }),
        });
      }
      console.error(JSON.stringify({ kind: 'commander.shift', shiftId: store.shift.id,
        mode: offline ? 'offline-simulated' : 'live', directory: store.directory }));
    },
  };
  if (gitPath && remoteOptIn) services.publish = (task, store) => {
    const git = new Git(gitPath, (file, args, options) => execute(file, args,
      { ...options, timeout: Math.min(timeRemaining(store.shift.deadline), options.timeout ?? 60_000) }));
    return publishCandidate({ runRoot, runId: requireRun(task), issue: task.issue, base: store.shift.base,
      patchSha256: task.patchSha256 ?? '', shiftDirectory: store.directory, workspace },
    { enabled: true, git, baseBranch: store.shift.config.baseBranch, deadlineMs: store.shift.deadline });
  };
  if (!offline) services.quality = async (candidate, deadline, store) => {
    if (!github) throw new Error('monitoring-not-initialized');
    const result = await checkCandidateQuality(candidate, { github, deadlineMs: deadline,
      baseBranch: store.shift.config.baseBranch, baseSha: store.shift.base });
    return { ...result, monitoringError: result.evidence.readError };
  };
  return services;
}

async function launchCommander(workspace: string, parsed: NonNullable<ReturnType<typeof parseCommanderArgs>>, preflightBase?: string) {
  const { config, id, readMode } = parsed;
  if (readMode === '--status' && id) {
    const parent = join(workspace, '.runtime');
    const runtime = join(parent, 'nightwatch');
    const root = join(runtime, config.offline ? 'commander-simulated' : 'commander');
    for (const path of [parent, runtime, root]) await inspectDirectory(path);
    console.log(JSON.stringify(await inspectShift(root, id)));
    return 0;
  }
  const runtime = await runtimeRoot(workspace);
  const root = await shiftRoot(runtime, config.offline);
  const old = id ? await ShiftStore.open(root, id) : undefined;
  const offlineNow = old?.events.at(-1)?.at ?? epoch;
  const services = await commanderServices(workspace, runtime, config.offline, config.publish, offlineNow);
  const report = await commandShift(root, id ?? config, { ...services, preflightBase });
  console.log(JSON.stringify({ shiftId: report.shiftId, mode: report.mode, stop: report.stop, statistics: report.statistics,
    reportDirectory: join(root, report.shiftId) }));
  return report.statistics.successfulPolls === 0 || (report.stop && 'stop' in report.stop && report.stop.stop !== 'deadline') ? 1 : 0;
}

type PreflightRefusal = { status: 'blocked'; reason: 'preflight-blocked' | 'preflight-unavailable' | 'preflight-revision-changed';
  blockedChecks?: string[] };

type CommanderCliDependencies = { workspace?: () => Promise<string>; preflight?: typeof runShiftPreflight;
  launch?: typeof launchCommander; onRefusal?: (summary: PreflightRefusal) => void };

export async function runCommanderCli(args: readonly string[], deps: CommanderCliDependencies = {}) {
  const parsed = parseCommanderArgs(args);
  if (!parsed) {
    console.error('Usage: npm run nightwatch:commander -- [--offline | --hours 6 --poll-seconds 300] [--max-repairs 4] [--max-tasks 5] [--publish --base-branch main] | [--offline] --status SHIFT_ID | [--offline] --resume SHIFT_ID [--publish]');
    return 2;
  }
  const workspace = await (deps.workspace ?? (() => realpath(process.cwd())))();
  const refuse = (reason: PreflightRefusal['reason'], blockedChecks?: string[]) => {
    (deps.onRefusal ?? ((value) => console.error(JSON.stringify(value))))({ status: 'blocked', reason,
      ...(blockedChecks ? { blockedChecks } : {}) });
    return 1;
  };
  let preflightBase: string | undefined;
  if (!parsed.readMode && !parsed.config.offline && parsed.config.publish) {
    // No runtime directory, shift reservation, or repair/publication services exist yet.
    const result = await Promise.resolve().then(() => (deps.preflight ?? runShiftPreflight)(workspace, parsed.config.baseBranch))
      .catch(() => undefined);
    if (!result) return refuse('preflight-unavailable');
    if (result.status !== 'ready') return refuse('preflight-blocked', Object.entries(result.checks ?? {})
      .filter(([, check]) => check.status === 'blocked').map(([name]) => name));
    const { localSha, remoteSha } = result.checks.baseRevision;
    if (!isSha(localSha) || localSha !== remoteSha) return refuse('preflight-blocked', ['baseRevision']);
    preflightBase = localSha;
  }
  try { return await (deps.launch ?? launchCommander)(workspace, parsed, preflightBase); }
  catch (error) {
    if (preflightBase && failureCode(error, 'workflow-failed') === 'preflight-blocked') return refuse('preflight-revision-changed');
    throw error;
  }
}

if (import.meta.main) {
  try { process.exitCode = await runCommanderCli(process.argv.slice(2)); }
  catch (error) {
    console.error(JSON.stringify({ status: 'failed', reason: failureCode(error,
      error instanceof Error && error.message === 'commander-active' ? 'runtime-locked' : 'workflow-failed') }));
    process.exitCode = 1;
  }
}
