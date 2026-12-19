import { randomUUID } from 'node:crypto';
import { mkdir, open, realpath, rename, rm, rmdir } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import type { AgentWorkflowCheckpoint, AgentWorkflowStreamEvent } from '@future-agi/omega-core/workflow';
import { NightwatchError } from './safety.ts';
import type { Failure } from './safety.ts';
import type { WorkerFailureDetails } from './worker-failure.ts';

export function atomicJson(path: string, data: unknown): Promise<void> {
  return atomicWrite(path, `${JSON.stringify(data, null, 2)}\n`);
}

export async function atomicWrite(path: string, data: string): Promise<void> {
  const temporary = join(dirname(path), `.${basename(path)}.${randomUUID()}.tmp`);
  try {
    const handle = await open(temporary, 'wx', 0o600);
    try {
      await handle.writeFile(data, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temporary, path);
  } catch {
    await rm(temporary, { force: true }).catch(() => undefined);
    throw new NightwatchError('persistence-failed');
  }
}

export type Effect = 'prepare' | 'repair' | 'verify';
export type Mode = 'dry-run' | 'live';
export type ResultStatus = 'simulated' | 'declined' | 'verified' | 'failed';

export async function runtimeRoot(workspace: string): Promise<string> {
  const parent = join(workspace, '.runtime');
  await mkdir(parent).catch(ignoreExists);
  if (await realpath(parent) !== resolve(parent)) throw new NightwatchError('persistence-failed');
  const root = join(parent, 'nightwatch');
  await mkdir(root).catch(ignoreExists);
  if (await realpath(root) !== resolve(root)) throw new NightwatchError('persistence-failed');
  return root;
}

function ignoreExists(error: NodeJS.ErrnoException): void {
  if (error.code !== 'EEXIST') throw error;
}

export class RunPersistence {
  readonly runId = randomUUID();
  readonly directory: string;
  readonly mode: Mode;
  readonly issue: number;
  #workflowRunId?: string;
  #event = 0;
  #checkpoint = 0;
  #lock: string;
  #effects = new Set<Effect>();
  #workerFailure?: WorkerFailureDetails;
  failure?: Failure;

  constructor(root: string, mode: Mode, issue: number) {
    this.directory = join(root, this.runId);
    this.#lock = join(root, `issue-${issue}.live.lock`);
    this.mode = mode;
    this.issue = issue;
  }

  async start(): Promise<void> {
    if (this.mode === 'live') {
      try { await mkdir(this.#lock); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new NightwatchError('runtime-locked');
        throw error;
      }
      // If we cannot persist ownership, leave the lock closed for inspection.
      await atomicJson(join(this.#lock, 'owner.json'), { runId: this.runId, at: new Date().toISOString() });
    }
    await mkdir(this.directory);
    await mkdir(join(this.directory, 'events'));
    await mkdir(join(this.directory, 'checkpoints'));
    await this.event('run.started');
  }

  get workflowRunId(): string | undefined { return this.#workflowRunId; }
  get workerFailure(): WorkerFailureDetails | undefined { return this.#workerFailure; }

  private async event(kind: string, detail: object = {}): Promise<void> {
    const name = `${String(++this.#event).padStart(4, '0')}.json`;
    await atomicJson(join(this.directory, 'events', name), {
      kind, at: new Date().toISOString(), runId: this.runId, workflowRunId: this.#workflowRunId,
      mode: this.mode, issue: this.issue, ...detail,
    });
  }

  async omegaEvent(event: AgentWorkflowStreamEvent): Promise<void> {
    if (event.kind === 'workflow.started') this.#workflowRunId = event.workflowRunId;
    // Never log model text, tool inputs/outputs, traces, subprocess output or error text.
    await this.event(event.kind, { node: event.nodeId, superstep: event.superstep });
  }

  async checkpoint(checkpoint: AgentWorkflowCheckpoint, workflowRunId: string): Promise<void> {
    const name = `${String(++this.#checkpoint).padStart(4, '0')}.json`;
    await atomicJson(join(this.directory, 'checkpoints', name), { runId: this.runId, workflowRunId, checkpoint });
  }

  async effect<T>(step: Effect, operation: () => Promise<T>): Promise<T> {
    if (this.#effects.has(step)) throw new NightwatchError('runtime-locked');
    this.#effects.add(step);
    await this.event('effect.started', { step });
    const result = await operation();
    await this.event('effect.completed', { step });
    return result;
  }

  async recordFailure(node: string, code: Failure, workerFailure?: WorkerFailureDetails): Promise<void> {
    this.failure = code;
    if (workerFailure) {
      const { status, exitCode, category } = workerFailure;
      this.#workerFailure = { status, exitCode, category };
    }
    await this.event('step.rejected', { node, code, workerFailure: workerFailure && this.#workerFailure });
  }

  async finish(status: ResultStatus, completed: readonly string[]): Promise<void> {
    const reconciliationRequired = this.mode === 'live' && status === 'failed' && this.#effects.size > 0;
    const result = { status, completed, failure: this.failure, workerFailure: this.#workerFailure, reconciliationRequired };
    await this.event('run.finished', result);
    await atomicJson(join(this.directory, 'result.json'), {
      runId: this.runId, workflowRunId: this.#workflowRunId, mode: this.mode, issue: this.issue, ...result,
    });
    if (this.mode === 'live' && !reconciliationRequired) {
      await rm(join(this.#lock, 'owner.json'));
      // rmdir rather than recursive removal: an unexpected entry must keep the lock closed.
      await rmdir(this.#lock);
    }
  }
}
