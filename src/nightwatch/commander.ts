import { randomUUID } from 'node:crypto';
import { githubQuotaReserve } from './github-monitor.ts';
import { setTimeout as wait } from 'node:timers/promises';
import { AgentWorkflowRunner, OmegaRuntime, ProviderRegistry, ToolRegistry, defineTool, defineWorkflow,
  inputStep, outputStep, toolStep, workflowEdge } from '@future-agi/omega-core';
import { githubRepository, supportedIssueNumbers } from './issue.ts';
import type { SupportedIssue } from './issue.ts';
import { isSha } from './quality-api.ts';
import { failureCode, NightwatchError } from './safety.ts';
import { projectKey } from './scout-api.ts';
import type { ScoutError } from './scout-api.ts';
import type { ScoutReport } from './scout.ts';
import { atomicJson, atomicWrite } from './persistence.ts';
import { join } from 'node:path';
import { claimCommander, ShiftStore } from './commander-store.ts';
import type { Publication, ShiftConfig, Task } from './commander-store.ts';

type RepairResult = { status: 'verified'; patchSha256: string } | { status: 'declined' } |
  { status: 'failed'; workerSettled?: boolean };
type PublishResult = { status: 'published'; receipt: Publication } | { status: 'blocked' | 'unavailable'; reason: string };
type QualityResult = { status: 'pending' | 'passed' | 'failed' | 'needs-review'; evidence: object; reason?: string;
  findings?: readonly object[]; monitoringError?: ScoutError };
export type RecordAction = (role: string, kind: string) => Promise<void>;
export interface CommanderServices {
  base(): Promise<string>;
  preflightBase?: string;
  scout(deadline: number): Promise<ScoutReport>;
  repair(task: Task, base: string, deadline: number, action: RecordAction): Promise<RepairResult>;
  inspect(task: Task, base: string): Promise<RepairResult | undefined>;
  recover(task: Task, base: string, deadline: number, action: RecordAction): Promise<RepairResult>;
  publish?(task: Task, store: ShiftStore): Promise<PublishResult>;
  quality?(publication: Publication, deadline: number, store: ShiftStore): Promise<QualityResult>;
  now?(): number;
  sleep?(ms: number): Promise<void>;
  minRepairWindowMs?: number;
  minRemoteWindowMs?: number;
  onShift?(store: ShiftStore): void;
}

// Standards: false positives (including a misleading fee waiver) outrank a missed demand.
// Within that class, multiple independent reproductions outrank single-example tasks.
const priority: Record<SupportedIssue, number> = { 3: 50, 6: 49, 4: 40, 5: 39, 2: 30 };
const roles = ['input', 'scout', 'commander', 'repair-handoff', 'publisher', 'quality-guardian', 'output'] as const;
const maxPublicationAttempts = 3;
const maxRecoveryAttempts = 2;
const when = (time: number) => new Date(time).toISOString();

function validateConfig(config: ShiftConfig) {
  const count = (value: number, min: number, max: number) => Number.isSafeInteger(value) && value >= min && value <= max;
  if (!count(config.durationMs, 1, 86_400_000) || !count(config.pollMs, 1, 3_600_000) ||
      !count(config.maxRepairs, 0, 5) || !count(config.maxTasks, 1, 5) || (config.offline && config.publish) ||
      !/^[a-zA-Z0-9][\w/-]{0,127}$/u.test(config.baseBranch) || config.baseBranch.includes('..') ||
      config.baseBranch.includes('//') || config.baseBranch.endsWith('/') || config.baseBranch.endsWith('.lock') ||
      config.baseBranch.startsWith('nightwatch/')) throw new Error('invalid-shift-config');
}

async function cycle(operations: (() => Promise<void>)[], handoff: RecordAction) {
  const tools = new ToolRegistry();
  for (const [index, execute] of operations.entries()) {
    const name = roles[index + 1];
    tools.register(defineTool({ name, description: `Commander ${name} handoff`, inputSchema: { type: 'object' },
      async execute() { await handoff(name, 'omega.handoff'); await execute(); return { ok: true }; },
    }));
  }
  const workflow = defineWorkflow({ id: 'internproof-nightwatch-commander', name: 'NightWatch Commander cycle', version: '1',
    steps: roles.map((role, index) => index === 0 ? inputStep(role) : role === 'output' ? outputStep(role) : toolStep(role, role)),
    edges: roles.slice(1).map((role, index) => workflowEdge(roles[index], role)),
  }).workflow;
  const runner = new AgentWorkflowRunner({ runtime: new OmegaRuntime({ tools, providers: new ProviderRegistry(), journal: false }),
    journal: false, maxConcurrency: 1, maxSupersteps: roles.length + 1 });
  const result = await runner.run(workflow, { input: {} });
  if (result.status !== 'succeeded' || result.steps.filter((step) => step.status === 'succeeded').length !== roles.length) {
    throw new Error('commander-cycle-failed');
  }
}

function scoutSummary(report: ScoutReport) {
  const errors = [...report.github.errors.map((error) => ({ source: 'github', ...error })),
    ...('error' in report.sonar.qualityGate ? [{ source: 'sonarcloud-gate', ...report.sonar.qualityGate.error }] : []),
    ...report.sonar.issues.errors.map((error) => ({ source: 'sonarcloud-issues', ...error }))];
  return { status: report.status, mode: report.mode, observedAt: report.finishedAt, errors,
    githubAuthentication: report.githubAuthentication, githubRateLimit: report.githubRateLimit,
    rateLimited: errors.some(({ code }) => code === 'rate-limited'), findings: report.sonar.issues.findings };
}

export async function inspectShift(root: string, id: string) {
  return report(await ShiftStore.open(root, id));
}

export async function commandShift(root: string, requested: ShiftConfig | string, services: CommanderServices) {
  const publicationStart = typeof requested !== 'string' && requested.publish;
  const preflightBase = services.preflightBase;
  if (typeof requested !== 'string') validateConfig(requested);
  if (publicationStart && !isSha(preflightBase)) throw new NightwatchError('preflight-blocked');
  const now = services.now ?? Date.now;
  const clock = services.sleep ?? wait;
  const startedWall = Date.now();
  const release = await claimCommander(root);
  try {
    const start = async (config: ShiftConfig) => {
      const base = await services.base();
      if (publicationStart && base !== preflightBase) throw new NightwatchError('preflight-blocked');
      return ShiftStore.start(root, base, config, now());
    };
    const store = typeof requested === 'string' ? await ShiftStore.open(root, requested) : await start(requested);
    const { config, base, deadline } = store.shift;
    validateConfig(config);
    services.onShift?.(store);
    if (store.events.some(({ kind }) => kind === 'shift.finished')) return saveReports(store);
    const record = (role: string, kind: string, detail?: object, task?: Task) => store.record({ at: now(), role, kind, detail, task });
    await record('commander', typeof requested === 'string' ? 'shift.resumed' : 'shift.started', { pid: process.pid });
    const canRepair = () => now() + (services.minRepairWindowMs ?? 0) < deadline;
    const canRemote = () => now() + (services.minRemoteWindowMs ?? 0) < deadline;
    const action = (task: Task): RecordAction => (role, kind) => record(role, kind, { issue: task.issue, runId: task.runId });
    let nextPoll = now();
    let errors = 0;
    const lastWait = store.events.findLast(({ kind }) => kind === 'commander.wait');
    if (lastWait?.detail && 'failures' in lastWait.detail && 'until' in lastWait.detail &&
        typeof lastWait.detail.failures === 'number' && typeof lastWait.detail.until === 'number') {
      errors = lastWait.detail.failures;
      nextPoll = Math.max(now(), lastWait.detail.until);
    }
    let stop = 'deadline';
    if (now() < deadline && await services.base().catch(() => undefined) !== base) {
      await record('commander', 'source.changed');
      stop = 'source-changed';
    } else {
      await schedule();
    }
    for (const task of store.tasks.values()) {
      if (task.state !== 'gate-passed') continue;
      const lastEvidence = store.events.findLast((event) => event.kind === 'quality.observed' && event.task?.issue === task.issue);
      if (!lastEvidence || now() - lastEvidence.at > Math.max(2 * config.pollMs, services.minRemoteWindowMs ?? 0)) {
        await record('quality-guardian', 'quality.stale', undefined, { ...task, state: 'needs-review', reason: 'gate-evidence-stale' });
      }
    }
    await record('commander', 'shift.finished', { stop, wallMs: Date.now() - startedWall });
    return await saveReports(store);

    async function complete(task: Task, result: RepairResult, recovered: boolean) {
      const state = result.status === 'verified' ? 'locally-verified' : result.status === 'declined' ? 'declined' : 'blocked';
      const patchSha256 = result.status === 'verified' ? result.patchSha256 : undefined;
      if (result.status !== 'failed' || result.workerSettled) await store.unfence(task);
      await record('quality-guardian', recovered ? 'repair.recovered' : 'repair.result', { status: result.status },
        { ...task, state, patchSha256, reason: result.status === 'failed' ? 'repair-failed' : undefined });
    }

    async function resumeTask(task: Task) {
      if (!(await store.reserve(task, false))) {
        await record('commander', 'repair.not-replayed', undefined, { ...task, state: 'blocked', reason: 'missing-repair-reservation' });
        return;
      }
      let recovering = task;
      try {
        const receipt = await services.inspect(task, base);
        if (receipt) { await complete(task, receipt, true); return; }
        if (!canRepair()) return;
        const count = (task.recoveryAttempts ?? 0) + 1;
        if (count > maxRecoveryAttempts) throw new Error('recovery-exhausted');
        if (!(await store.fence(task))) throw new Error('worker-fenced');
        recovering = { ...task, recoveryAttempts: count };
        await record('commander', 'repair.resume', undefined, recovering);
        await complete(recovering, await services.recover(recovering, base, deadline, action(recovering)), true);
      } catch (error) {
        await record('commander', 'repair.not-replayed', undefined,
          { ...recovering, state: 'blocked', reason: failureCode(error, 'reconciliation-required') });
      }
    }

    async function dispatch(report: ScoutReport | undefined) {
      if (!canRepair() || !report || report.status !== 'complete' ||
          (config.publish && report.githubAuthentication !== 'authenticated')) return;
      if (await services.base().catch(() => undefined) !== base) { stop = 'source-changed'; return; }
      if (!canRepair()) return;
      const tasks = [...store.tasks.values()];
      if (tasks.some(({ state }) => state === 'running')) return;
      if (store.events.filter(({ kind }) => kind === 'repair.dispatched').length >= config.maxRepairs) {
        if (!store.events.some(({ kind }) => kind === 'budget.exhausted')) await record('commander', 'budget.exhausted');
        return;
      }
      const task = tasks.filter(({ state, issue }) => state === 'queued' &&
        report.tasks.some((observation) => observation.issue === issue && observation.eligibility === 'eligible'))
        .sort((left, right) => priority[right.issue] - priority[left.issue])[0];
      if (!task) return;
      const running: Task = { ...task, runId: randomUUID(), state: 'running' };
      await record('commander', 'repair.claimed', undefined, running);
      if (!(await store.reserve(running, true))) {
        await record('commander', 'repair.duplicate-avoided', undefined, { ...running, state: 'blocked', reason: 'revision-task-already-reserved' });
        return;
      }
      if (!(await store.fence(running))) {
        await record('commander', 'repair.fenced', undefined, { ...running, state: 'blocked', reason: 'another-worker-requires-reconciliation' });
        return;
      }
      await record('commander', 'repair.dispatched', { issue: running.issue, runId: running.runId });
      let result: RepairResult;
      try { result = await services.repair(running, base, deadline, action(running)); }
      catch (error) {
        await record('commander', 'repair.blocked', undefined, { ...running, state: 'blocked', reason: failureCode(error, 'reconciliation-required') });
        return;
      }
      await complete(running, result, false);
    }

    async function admit(observation: ScoutReport | undefined) {
      if (now() >= deadline || !observation || observation.github.status !== 'complete' ||
          (config.publish && observation.githubAuthentication !== 'authenticated')) return;
      const open = new Set(observation.github.issues.filter(({ state }) => state === 'open').map(({ number }) => number));
      const eligible = supportedIssueNumbers.filter((issue) => open.has(issue) &&
        observation.tasks.some((entry) => entry.issue === issue && entry.eligibility === 'eligible'))
        .sort((left, right) => priority[right] - priority[left]);
      for (const task of store.tasks.values()) {
        if (task.state === 'discovered' || task.state === 'queued') {
          if (open.has(task.issue) && task.state === 'discovered') await record('commander', 'task.queued', undefined, { ...task, state: 'queued' });
          else if (!open.has(task.issue)) await record('commander', 'task.closed', undefined,
            { ...task, state: task.state === 'discovered' ? 'blocked' : 'declined', reason: 'issue-no-longer-open' });
        }
      }
      for (const issue of eligible) {
        if (store.tasks.has(issue) || store.tasks.size >= config.maxTasks) continue;
        const task = { issue, attempt: 1 } as const;
        await record('scout', 'task.discovered', { priority: priority[issue] }, { ...task, state: 'discovered' });
        await record('commander', 'task.queued', undefined, { ...task, state: 'queued' });
      }
    }

    async function publish(observation: ScoutReport | undefined) {
      if (!config.publish || !services.publish || !canRemote() || errors > 0 || observation?.status !== 'complete' ||
          observation.githubAuthentication !== 'authenticated' ||
          (observation.githubRateLimit?.remaining ?? Infinity) <= githubQuotaReserve ||
          await services.base().catch(() => undefined) !== base || !canRemote()) return;
      const task = [...store.tasks.values()].find((entry) => entry.state === 'locally-verified' &&
        (entry.publicationChecks ?? 0) < maxPublicationAttempts);
      if (!task) return;
      const pending = { ...task, publicationChecks: (task.publicationChecks ?? 0) + 1 };
      await record('publisher', 'publication.check', undefined, pending);
      const outcome = await services.publish(pending, store).catch(() => ({ status: 'unavailable', reason: 'publication-unavailable' }) as const);
      if (outcome.status === 'published') {
        await record('publisher', 'publication.published', undefined, { ...pending, state: 'awaiting-gate', publication: outcome.receipt });
      } else {
        await record('publisher', `publication.${outcome.status}`, undefined, { ...pending,
          state: outcome.status === 'blocked' ? 'needs-review' : 'locally-verified', reason: outcome.reason });
      }
    }

    async function quality() {
      if (!services.quality || !canRemote()) return;
      for (const task of store.tasks.values()) {
        if (!canRemote()) break;
        if (!task.publication || (task.state !== 'awaiting-gate' && task.state !== 'gate-passed')) continue;
        const observed: QualityResult = await services.quality(task.publication, deadline, store).catch(() =>
          ({ status: 'pending', reason: 'quality-unavailable', evidence: { status: 'unavailable' } }) as const);
        const monitoringError = observed.monitoringError;
        const transient = monitoringError && (['rate-limited', 'timeout', 'request-failed', 'authentication-unavailable',
          'github-cli-unavailable'].includes(monitoringError.code) || (monitoringError.httpStatus ?? 0) >= 500);
        const state = observed.status === 'passed' ? 'gate-passed' : observed.status === 'failed' ? 'gate-failed' :
          observed.status === 'needs-review' && !transient ? 'needs-review' : 'awaiting-gate';
        // Revoke a past pass when its evidence can no longer be confirmed.
        await record('quality-guardian', 'quality.observed', undefined, { ...task,
          evidence: { ...observed.evidence, findings: 'findings' in observed ? observed.findings : [] },
          reason: observed.reason, state: task.state === 'gate-passed' && state !== 'gate-passed' ? 'needs-review' : state });
        if (monitoringError) {
          await record('quality-guardian', 'quality.monitoring-failed', { code: monitoringError.code,
            httpStatus: monitoringError.httpStatus });
          if (monitoringError.code === 'rate-limited') { errors++; break; }
        }
      }
    }

    async function schedule() {
      for (const task of store.tasks.values()) if (task.state === 'running') await resumeTask(task);
      while (now() < deadline && stop === 'deadline') {
        if (now() < nextPoll) {
          await clock(Math.min(nextPoll, deadline) - now());
          continue;
        }
        let observation: ScoutReport | undefined;
        await cycle([
          async () => {
            if (now() >= deadline) return;
            const scan = await services.scout(deadline).catch(() => undefined);
            if (!scan) { errors++; await record('scout', 'poll.incomplete', { reason: 'scout-unavailable' }); return; }
            const summary = scoutSummary(scan);
            const mode = config.offline ? 'offline-simulated' : 'online';
            const trusted = scan.mode === mode && scan.github.repository === githubRepository &&
              scan.sonar.projectKey === projectKey && 'branch' in scan.sonar.scope && scan.sonar.scope.branch === 'main';
            if (trusted) observation = scan;
            errors = trusted && scan.status === 'complete' && (!config.publish || scan.githubAuthentication === 'authenticated') ?
              0 : errors + 1;
            await record('scout', errors === 0 ? 'poll.succeeded' : 'poll.incomplete', { ...summary, trusted });
          },
          () => admit(observation), () => dispatch(observation), () => publish(observation), quality,
        ], (role, kind) => record(role, kind));
        const interval = errors === 0 ? config.pollMs : Math.max(config.pollMs,
          Math.min(900_000, Math.max(config.pollMs, 30_000) * 2 ** Math.min(errors, 5)));
        nextPoll = Math.min(deadline, now() + interval);
        if (now() < deadline && stop === 'deadline') await record('commander', 'commander.wait',
          { until: nextPoll, failures: errors, reason: errors >= 3 ? 'circuit-open' : errors ? 'backoff' : 'idle' });
      }
    }
  } finally { await release(); }
}

async function saveReports(store: ShiftStore) {
  const output = report(store);
  await atomicJson(join(store.directory, 'morning-report.json'), output);
  await atomicWrite(join(store.directory, 'morning-report.md'), markdown(output));
  return output;
}

function report(store: ShiftStore) {
  const { shift, events } = store;
  const end = events.findLast(({ kind }) => kind === 'shift.finished');
  const count = (...kinds: string[]) => events.filter(({ kind }) => kinds.includes(kind)).length;
  const countActual = (kind: string) => shift.config.offline ? 0 : count(kind);
  return {
    shiftId: shift.id, sourceRevision: shift.base, mode: shift.config.offline ? 'offline-simulated' : 'live',
    startedAt: when(shift.started), deadline: when(shift.deadline), finishedAt: end ? when(end.at) : null,
    elapsedMs: end && !shift.config.offline ? end.at - shift.started : null,
    simulatedElapsedMs: end && shift.config.offline ? end.at - shift.started : null,
    stop: end?.detail ?? null, configuration: shift.config,
    taskCounts: Object.fromEntries([...new Set([...store.tasks.values()].map(({ state }) => state))]
      .map((state) => [state, [...store.tasks.values()].filter((task) => task.state === state).length])),
    statistics: { successfulPolls: count('poll.succeeded'), incompletePolls: count('poll.incomplete'),
      authenticatedPolls: events.filter(({ detail }) => detail && 'githubAuthentication' in detail &&
        detail.githubAuthentication === 'authenticated').length,
      anonymousPolls: events.filter(({ detail }) => detail && 'githubAuthentication' in detail &&
        detail.githubAuthentication === 'anonymous').length,
      monitoringRequestsReserved: count('monitoring.request-reserved'),
      repairClaims: count('repair.claimed'), repairAttempts: count('repair.dispatched'),
      repairBudgetExhausted: count('budget.exhausted') > 0,
      strategistCallStarts: countActual('strategist.call-started'),
      codingWorkerStarts: countActual('worker.call-started'), simulatedWorkerStarts: shift.config.offline ? count('worker.call-started') : 0,
      modelCalls: 'unavailable', cost: 'unavailable', recoveryAttempts: count('repair.resume'),
      duplicatesAvoided: count('repair.duplicate-avoided'), completedReceiptsRecovered: count('repair.recovered') },
    tasks: [...store.tasks.values()], timeline: events.map(({ at, ...event }) => ({ ...event, at: when(at) })),
    limitations: ['Human review is required; no automatic merges.', 'No automatic Sonar remediation.',
      'Uncertain effects require reconciliation. No repeat repair of the same issue and source revision.'],
  };
}

function markdown(output: ReturnType<typeof report>) {
  const duration = output.elapsedMs === null ? `Simulated: ${output.simulatedElapsedMs} ms (not live elapsed time)` : `${output.elapsedMs} ms`;
  const tasks = output.tasks.map((task) => `- #${task.issue}: **${task.state}**${task.reason ? ` (${task.reason})` : ''}` +
    `${task.runId ? `; run ${task.runId}` : ''}${task.patchSha256 ? `; patch SHA-256 ${task.patchSha256}` : ''}` +
    `${task.publication ? `; [PR #${task.publication.pr}](${task.publication.url}) HEAD ${task.publication.sha}` : ''}`);
  const evidence = (value: object) => JSON.stringify(value, null, 2);
  return [`# NightWatch shift ${output.shiftId}`, '', `- Mode: ${output.mode}`, `- Source: ${output.sourceRevision}`,
    `- Start: ${output.startedAt}`, `- Finish: ${output.finishedAt}`, `- Elapsed: ${duration}`, '', '## Statistics', '',
    ...Object.entries(output.statistics).map(([name, value]) => `- ${name}: ${value}`), '', '## Tasks', '', ...tasks,
    '', '## Evidence, API failures and handoffs', '', ...output.timeline.map((item) =>
      `- ${item.at} — ${item.role}: ${item.kind}${item.detail ? ` ${evidence(item.detail)}` : ''}`), '',
    ...output.tasks.filter(({ evidence: value }) => value).map((task) => `### #${task.issue}\n\n${evidence(task.evidence!)}`), '',
    '## Limitations', '', ...output.limitations.map((item) => `- ${item}`), ''].join('\n');
}
