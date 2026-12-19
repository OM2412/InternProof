import { AgentWorkflowRunner, OmegaRuntime, ToolRegistry, defineTool, defineWorkflow, inputStep,
  outputStep, toolStep, workflowEdge } from '@future-agi/omega-core';
import type { JsonObject } from '@future-agi/omega-core';
import { intake } from './issue.ts';
import { RunPersistence } from './persistence.ts';
import type { Mode, ResultStatus } from './persistence.ts';
import { failureCode, NightwatchError } from './safety.ts';
import type { Failure } from './safety.ts';
import { dryRunTriage, parseDecision } from './triage.ts';
import { WorkerFailure } from './worker-failure.ts';

export interface RepairServices {
  triage(directory: string): Promise<string>;
  prepare(directory: string): Promise<void>;
  repair(directory: string, workflowRunId: string): Promise<string>;
  verify(directory: string): Promise<void>;
}

export async function runNightwatch(root: string, mode: Mode, number: number, services?: RepairServices) {
  const issue = intake(number);
  if (mode === 'live' && !services) throw new NightwatchError('workflow-failed');
  const store = new RunPersistence(root, mode, issue.number);
  await store.start();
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
    tool('intake', 'unsupported-issue', () => ({ issue: intake(number).number })),
    tool('triage', 'triage-failed', async () => ({
      decision: parseDecision(await (services ? services.triage(store.directory) : dryRunTriage())),
    })),
  ];
  if (mode === 'live' && services) tools.push(
    tool('prepare', 'workspace-failed', () => store.effect('prepare', async () => {
      await services.prepare(store.directory);
      return { prepared: true };
    })),
    tool('repair', 'worker-failed', () => store.effect('repair', async () => {
      const workflowRunId = store.workflowRunId;
      if (!workflowRunId) throw new NightwatchError('workflow-failed');
      const sessionId = await services.repair(store.directory, workflowRunId);
      if (!/^[a-zA-Z0-9_-]{1,128}$/u.test(sessionId)) throw new NightwatchError('worker-failed');
      return { sessionId };
    })),
    tool('verify', 'verification-failed', () => store.effect('verify', async () => {
      await services.verify(store.directory);
      return { verified: true };
    })),
  );

  const edges = [workflowEdge('input', 'intake'), workflowEdge('intake', 'triage')];
  if (mode === 'live') edges.push(
    workflowEdge('triage', 'prepare', { condition: { path: 'output.content.decision', equals: 'repair' } }),
    workflowEdge('triage', 'output', { condition: { path: 'output.content.decision', equals: 'decline' } }),
    workflowEdge('prepare', 'repair'), workflowEdge('repair', 'verify'), workflowEdge('verify', 'output'),
  );
  else edges.push(workflowEdge('triage', 'output'));

  let status: ResultStatus = 'failed';
  let completed: string[] = [];
  try {
    const graph = defineWorkflow({ id: `internproof-nightwatch-${mode}`, name: 'InternProof NightWatch', version: '1',
      steps: [inputStep('input'), ...tools.map((definition) => toolStep(definition.name, definition)), outputStep('output')],
      edges,
    });
    const registry = new ToolRegistry();
    for (const definition of graph.tools) registry.register(definition);
    // The workflow is never automatically resumed. The per-issue lock and effect
    // receipts guard replay of externally mutating operations, not the graph topology.
    const runner = new AgentWorkflowRunner({ runtime: new OmegaRuntime({ tools: registry, journal: false }),
      journal: false, durability: 'sync', maxConcurrency: 1, maxSupersteps: 8,
      onEvent: (event) => store.omegaEvent(event),
      onCheckpoint: (checkpoint, { workflowRunId }) => store.checkpoint(checkpoint, workflowRunId),
    });
    const run = await runner.run(graph.workflow, { input: { issue: issue.number, mode } });
    completed = run.steps.filter((step) => step.status === 'succeeded').map((step) => step.nodeId);
    if (run.status === 'succeeded' && completed.includes('output')) {
      if (mode === 'dry-run') status = 'simulated';
      else if (completed.includes('verify')) status = 'verified';
      else if (completed.includes('triage') && !completed.includes('prepare')) status = 'declined';
    }
  } catch (error) {
    await store.recordFailure('workflow', failureCode(error, 'workflow-failed'));
  }
  if (status === 'failed' && !store.failure) await store.recordFailure('workflow', 'workflow-failed');
  await store.finish(status, completed);
  return { runId: store.runId, workflowRunId: store.workflowRunId, status, completed, failure: store.failure,
    workerFailure: store.workerFailure };
}
