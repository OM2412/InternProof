import { AgentWorkflowRunner, OmegaRuntime, ToolRegistry, defineTool, defineWorkflow, inputStep,
  outputStep, toolStep, workflowEdge } from '@future-agi/omega-core';
import type { JsonObject } from '@future-agi/omega-core';
import type { AgentWorkflowCheckpoint } from '@future-agi/omega-core/workflow';
import { intake } from './issue.ts';
import type { SupportedIssue } from './issue.ts';
import { corrupt, digestJson, effects, isObject, RunPersistence, validBase, validSession } from './persistence.ts';
import type { Mode, ResultStatus } from './persistence.ts';
import { failureCode, NightwatchError } from './safety.ts';
import type { Failure } from './safety.ts';
import { dryRunTriage, parseDecision } from './triage.ts';
import { WorkerFailure } from './worker-failure.ts';
import { checkoutPaths } from './worktree.ts';
import type { Checkouts } from './worktree.ts';

export interface RepairServices {
  base(): Promise<string>;
  triage(directory: string, issue: SupportedIssue, base: string): Promise<string>;
  prepare(directory: string, base: string): Promise<Checkouts>;
  repair(checkouts: Checkouts, workflowRunId: string, issue: SupportedIssue): Promise<string>;
  verify(directory: string, checkouts: Checkouts, issue: SupportedIssue): Promise<void>;
  restore(checkouts: Checkouts, repaired: boolean, verified: boolean, issue: SupportedIssue): Promise<void>;
}

export interface RecoveryReady {
  kind: 'nightwatch.recovery-ready';
  runId: string;
  issue: SupportedIssue;
  controllerPid: number;
  workflowRunId: string;
  checkpointId: string;
  completed: readonly string[];
}

type ReportReady = (marker: RecoveryReady) => void | Promise<void>;

function definition(mode: Mode) {
  const steps = ['intake', 'triage', ...(mode === 'live' ? effects : [])];
  const edges = [workflowEdge('input', 'intake'), workflowEdge('intake', 'triage')];
  if (mode === 'live') edges.push(
    workflowEdge('triage', 'prepare', { condition: { path: 'output.content.decision', equals: 'repair' } }),
    workflowEdge('triage', 'output', { condition: { path: 'output.content.decision', equals: 'decline' } }),
    workflowEdge('prepare', 'repair'), workflowEdge('repair', 'verify'), workflowEdge('verify', 'output'),
  );
  else edges.push(workflowEdge('triage', 'output'));
  return defineWorkflow({ id: `internproof-nightwatch-${mode}`, name: 'InternProof NightWatch', version: '3',
    steps: [inputStep('input'), ...steps.map((name) => toolStep(name, name)), outputStep('output')], edges,
  }).workflow;
}

type Workflow = ReturnType<typeof definition>;
// Change the workflow version for incompatible changes to stage/receipt semantics, even if the graph is unchanged.
const identity = (workflow: Workflow, issue: SupportedIssue) => digestJson({ omega: '1.5.0', workflow, task: intake(issue) });

export async function runNightwatch(root: string, mode: Mode, number: number, services?: RepairServices,
  pauseAfterRepair?: ReportReady, assignedRunId?: string) {
  const issue = intake(number);
  if (mode === 'live' && !services) throw new NightwatchError('workflow-failed');
  const base = mode === 'live' ? await services?.base() : undefined;
  if (mode === 'live' && !validBase(base)) throw new NightwatchError('workspace-failed');
  const workflow = definition(mode);
  const store = new RunPersistence(root, { issue: issue.number, mode }, identity(workflow, issue.number), base, assignedRunId);
  await store.start();
  return executeWorkflow(store, workflow, services, undefined, pauseAfterRepair);
}

function sameList(actual: unknown, expected: readonly string[]): boolean {
  return Array.isArray(actual) && actual.length === expected.length && actual.every((value, index) => value === expected[index]);
}

function savedCheckouts(store: RunPersistence, saved: JsonObject | undefined): Checkouts {
  if (!store.base || !saved) throw corrupt();
  const expected = checkoutPaths(store.directory, store.base);
  if (saved.base !== expected.base || saved.worker !== expected.worker || saved.verifier !== expected.verifier ||
      saved.gitStore !== expected.gitStore) throw corrupt();
  return expected;
}

async function validateBoundary(store: RunPersistence, checkpoint: AgentWorkflowCheckpoint, services: RepairServices) {
  if (checkpoint.phase === 'finished') throw new NightwatchError('recovery-completed');
  if (checkpoint.phase === 'failed') throw new NightwatchError('reconciliation-required');
  if (checkpoint.phase !== 'after_superstep' || !isObject(checkpoint.state) ||
      digestJson(checkpoint.state.input) !== digestJson(store.input) || !isObject(checkpoint.state.nodes) ||
      !Array.isArray(checkpoint.state.steps) || !validSession(checkpoint.graphFingerprint)) throw corrupt();
  const nodes = checkpoint.state.nodes;
  const intakeResult = nodes.intake;
  if (checkpoint.superstep >= 1 && (!isObject(intakeResult) || !isObject(intakeResult.content) ||
      intakeResult.content.issue !== store.input.issue)) throw corrupt();
  const triage = nodes.triage;
  if (triage === undefined && (checkpoint.superstep === 0 || checkpoint.superstep === 1)) {
    throw new NightwatchError('recovery-incompatible'); // Never repeat a possibly billed triage call.
  }
  const decision = isObject(triage) && isObject(triage.content) ? triage.content.decision : undefined;
  if (decision !== 'repair' && decision !== 'decline') throw corrupt();
  const route = ['input', 'intake', 'triage', ...(decision === 'repair' ? effects : []), 'output'];
  const end = checkpoint.superstep + 1;
  const completed = route.slice(0, end);
  const next = route.slice(end, end + 1);
  if (!Number.isInteger(end) || end < 3 || end > route.length || !sameList(checkpoint.completedNodeIds, completed) ||
      !sameList(checkpoint.nextNodeIds, next) || !sameList(Object.keys(nodes), completed) ||
      checkpoint.state.steps.length !== end || !checkpoint.state.steps.every((step, index) => isObject(step) &&
        step.nodeId === completed[index] && step.superstep === index && step.status === 'succeeded')) throw corrupt();
  if (next.length === 0) throw new NightwatchError('recovery-completed');
  if (await services.base() !== store.base) throw new NightwatchError('recovery-incompatible');
  for (const effect of effects) {
    const receipt = store.receipt(effect);
    if (completed.includes(effect)) {
      const output = nodes[effect];
      if (!receipt || !isObject(output) || digestJson(output.content) !== digestJson(effectOutput(effect, receipt))) throw corrupt();
    } else if (receipt && !next.includes(effect)) throw corrupt();
  }
  const prepared = store.receipt('prepare');
  const repaired = store.receipt('repair');
  const verified = store.receipt('verify');
  if (repaired && !validSession(repaired.sessionId)) throw corrupt();
  if (verified) {
    if (verified.patchDigest !== await store.artifactDigest().catch(() => { throw corrupt(); })) throw corrupt();
  }
  if (prepared) await services.restore(savedCheckouts(store, prepared), Boolean(repaired), Boolean(verified), store.input.issue);
}

function effectOutput(effect: 'prepare' | 'repair' | 'verify', receipt: JsonObject): JsonObject {
  if (effect === 'prepare') return { prepared: true };
  if (effect === 'repair') return { sessionId: receipt.sessionId };
  return { verified: true };
}

export async function inspectNightwatchResult(root: string, runId: string, issue: SupportedIssue, base: string) {
  const store = await RunPersistence.open(root, runId, (number) => identity(definition('live'), number), issue);
  if (store.base !== base) throw new NightwatchError('recovery-incompatible');
  return store.terminal();
}

export async function resumeNightwatch(root: string, runId: string, services: RepairServices, expectedIssue?: SupportedIssue) {
  const workflow = definition('live');
  const store = await RunPersistence.open(root, runId, (issue) => identity(workflow, issue), expectedIssue);
  try {
    await store.claim();
    const { checkpoint } = await store.load();
    await validateBoundary(store, checkpoint, services);
    return await executeWorkflow(store, workflow, services, checkpoint);
  } finally {
    await store.release();
  }
}

async function executeWorkflow(store: RunPersistence, workflow: Workflow, services?: RepairServices,
  checkpoint?: AgentWorkflowCheckpoint, pauseAfterRepair?: ReportReady) {
  const { mode, issue } = store.input;
  const checkouts = () => savedCheckouts(store, store.receipt('prepare'));
  const tool = (name: string, fallback: Failure, execute: () => Promise<JsonObject> | JsonObject) => {
    return defineTool({ name, description: `NightWatch ${name} step`, inputSchema: { type: 'object' },
      async execute() {
        try { return await execute(); }
        catch (error) {
          const code = failureCode(error, fallback);
          const workerFailure = name === 'repair' && error instanceof WorkerFailure ? error.details : undefined;
          await store.recordFailure(name, code, workerFailure);
          throw new NightwatchError(code);
        }
      },
    });
  };

  const tools = [
    tool('intake', 'unsupported-issue', () => ({ issue })),
    tool('triage', 'triage-failed', async () => {
      if (!services) return { decision: parseDecision(await dryRunTriage()) };
      if (!store.base) throw new NightwatchError('workspace-failed');
      return { decision: parseDecision(await services.triage(store.directory, issue, store.base)) };
    }),
  ];
  if (mode === 'live' && services) tools.push(
    tool('prepare', 'workspace-failed', async () => effectOutput('prepare', await store.effect('prepare', async () => {
      if (!store.base) throw new NightwatchError('workspace-failed');
      const prepared = await services.prepare(store.directory, store.base);
      return { ...savedCheckouts(store, { ...prepared }) };
    }))),
    tool('repair', 'worker-failed', async () => effectOutput('repair', await store.effect('repair', async () => {
      const workflowRunId = store.workflowRunId;
      if (!workflowRunId) throw new NightwatchError('workflow-failed');
      const sessionId = await services.repair(checkouts(), workflowRunId, issue);
      if (!validSession(sessionId)) throw new NightwatchError('worker-failed');
      return { sessionId };
    }))),
    tool('verify', 'verification-failed', async () => effectOutput('verify', await store.effect('verify', async () => {
      await services.verify(store.directory, checkouts(), issue);
      return { patchDigest: await store.artifactDigest() };
    }))),
  );

  let status: ResultStatus = 'failed';
  let completed: string[] = [];
  try {
    const registry = new ToolRegistry();
    for (const definition of tools) registry.register(definition);
    const runner = new AgentWorkflowRunner({ runtime: new OmegaRuntime({ tools: registry, journal: false }),
      journal: false, durability: 'sync', maxConcurrency: 1, maxSupersteps: 8,
      onEvent: (event) => store.omegaEvent(event),
      async onCheckpoint(saved, { workflowRunId }) {
        await store.checkpoint(saved, workflowRunId);
        if (pauseAfterRepair && saved.phase === 'after_superstep' && saved.completedNodeIds.at(-1) === 'repair' &&
            sameList(saved.nextNodeIds, ['verify'])) {
          await pauseAfterRepair({ kind: 'nightwatch.recovery-ready', runId: store.runId, issue, controllerPid: process.pid,
            workflowRunId, checkpointId: saved.id, completed: saved.completedNodeIds });
          // Keep Node alive without allowing Omega to leave the synchronous checkpoint hook.
          await new Promise<never>(() => { setInterval(() => {}, 60_000); });
        }
      },
    });
    const input = { input: store.input };
    const run = checkpoint ? await runner.resume(workflow, input, { checkpoint }) : await runner.run(workflow, input);
    if (checkpoint && !store.workflowRunId) throw new NightwatchError('recovery-incompatible');
    completed = run.steps.filter((step) => step.status === 'succeeded').map((step) => step.nodeId);
    if (run.status === 'succeeded' && completed.includes('output')) {
      if (mode === 'dry-run') status = 'simulated';
      else if (completed.includes('verify')) status = 'verified';
      else if (completed.includes('triage') && !completed.includes('prepare')) status = 'declined';
    }
  } catch (error) {
    if (checkpoint && !store.workflowRunId) throw new NightwatchError('recovery-incompatible');
    await store.recordFailure('workflow', failureCode(error, 'workflow-failed'));
  }
  if (status === 'failed' && !store.failure) await store.recordFailure('workflow', 'workflow-failed');
  await store.finish(status, completed);
  return { runId: store.runId, issue, workflowRunId: store.workflowRunId, workflowAttemptIds: store.workflowAttemptIds,
    status, completed, failure: store.failure, workerFailure: store.workerFailure };
}
