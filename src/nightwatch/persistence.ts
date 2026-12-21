import { createHash, randomUUID } from 'node:crypto';
import { link, lstat, mkdir, open, readFile, readdir, realpath, rename, rm, rmdir } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import type { AgentWorkflowCheckpoint, AgentWorkflowStreamEvent } from '@future-agi/omega-core/workflow';
import type { JsonObject } from '@future-agi/omega-core';
import { isSupportedIssue } from './issue.ts';
import type { SupportedIssue } from './issue.ts';
import { NightwatchError } from './safety.ts';
import type { Failure } from './safety.ts';
import type { WorkerFailureDetails } from './worker-failure.ts';

export function atomicJson(path: string, data: unknown): Promise<void> {
  return atomicWrite(path, `${JSON.stringify(data, null, 2)}\n`);
}

export async function atomicWrite(path: string, data: string): Promise<void> {
  try { await publish(path, data, false); }
  catch { throw new NightwatchError('persistence-failed'); }
}

// Publish a synced file as a single namespace operation. A hard link gives new
// records no-replace semantics, including between competing recovery processes.
async function publish(path: string, data: string, exclusive: boolean): Promise<void> {
  const temporary = join(dirname(path), `.${basename(path)}.${randomUUID()}.tmp`);
  try {
    const handle = await open(temporary, 'wx', 0o600);
    try {
      await handle.writeFile(data, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    if (exclusive) await link(temporary, path);
    else await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true }).catch(() => undefined);
  }
}

export type Effect = (typeof effects)[number];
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

export const effects = ['prepare', 'repair', 'verify'] as const;
export const validRunId = (id: string) => /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u.test(id);
export const validBase = (base: unknown): base is string => typeof base === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u.test(base);
export const validSession = (id: unknown): id is string => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/u.test(id);
export const digest = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
export const digestJson = (data: unknown) => digest(JSON.stringify(data) ?? 'undefined');
const filename = (n: number) => `${String(n).padStart(8, '0')}.json`;
const exists = (error: unknown) => (error as NodeJS.ErrnoException).code === 'EEXIST';
const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT';
export const corrupt = () => new NightwatchError('recovery-corrupt');

export type WorkflowInput = { issue: SupportedIssue; mode: Mode };
type Manifest = { schema: 1; runId: string; workflow: string; input: WorkflowInput; base?: string };
type Snapshot = { runId: string; workflowRunId: string; manifest: string; sequence: number; checkpoint: AgentWorkflowCheckpoint };
type Owner = { runId: string; pid: number };
type Receipt = { runId: string; step: Effect; workflowRunId: string; value?: JsonObject };

export async function newJson(path: string, data: unknown): Promise<void> {
  await publish(path, `${JSON.stringify(data, null, 2)}\n`, true);
}

const withDigest = (data: object) => ({ ...data, digest: digestJson(data) });

async function sealed(path: string, data: object): Promise<void> {
  try { await newJson(path, withDigest(data)); }
  catch { throw new NightwatchError('persistence-failed'); }
}

export async function inspectDirectory(path: string): Promise<void> {
  if (!(await lstat(path)).isDirectory() || await realpath(path) !== resolve(path)) throw corrupt();
}

async function inspectFile(path: string): Promise<Buffer> {
  const stat = await lstat(path);
  if (!stat.isFile() || stat.size > 4 * 1024 * 1024 || await realpath(path) !== resolve(path)) throw corrupt();
  return readFile(path);
}

async function readJson(path: string, optional = false): Promise<Record<string, unknown> | undefined> {
  try {
    const data: unknown = JSON.parse((await inspectFile(path)).toString('utf8'));
    if (!isObject(data)) throw corrupt();
    return data;
  } catch (error) {
    if (optional && missing(error)) return undefined;
    throw corrupt();
  }
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function readSealed<T>(path: string, optional = false): Promise<T | undefined> {
  const record = await readJson(path, optional);
  if (!record) return undefined;
  const { digest: checksum, ...data } = record;
  if (checksum !== digestJson(data)) throw corrupt();
  return data as T;
}

async function numbered(directory: string): Promise<string[]> {
  const names = (await readdir(directory)).filter((name) => /^\d+\.json$/u.test(name)).sort((a, b) => a.localeCompare(b, 'en-US'));
  if (names.some((name, index) => name !== filename(index + 1))) throw corrupt();
  return names;
}

function alive(pid: number): boolean {
  try { process.kill(pid, 0); return true; }
  catch (error) { return (error as NodeJS.ErrnoException).code !== 'ESRCH'; }
}

async function readOwner(path: string, runId: string): Promise<Owner> {
  const owner = await readSealed<Owner>(path);
  const pid = owner?.pid;
  if (owner?.runId !== runId || typeof pid !== 'number' || !Number.isSafeInteger(pid) || pid <= 0 || pid > 0x7fffffff) {
    throw new NightwatchError('reconciliation-required');
  }
  return { runId, pid };
}

export class RunPersistence {
  readonly directory: string;
  readonly #lock: string;
  readonly #manifest: Manifest;
  #event = 0;
  #checkpoint = 0;
  #controller = 0;
  #from?: string;
  #workflowRunId?: string;
  #attemptIds: string[] = [];
  #effects = new Map<Effect, Receipt>();
  #workerFailure?: WorkerFailureDetails;
  failure?: Failure;

  constructor(root: string, input: WorkflowInput, workflow: string, base?: string, runId = randomUUID() as string) {
    if (!validRunId(runId) || !isSupportedIssue(input.issue)) throw corrupt();
    this.#manifest = { schema: 1, runId, workflow, input, ...(base === undefined ? {} : { base }) };
    this.directory = join(root, runId);
    this.#lock = join(root, `issue-${input.issue}.live.lock`);
  }

  get runId() { return this.#manifest.runId; }
  get input() { return this.#manifest.input; }
  get base() { return this.#manifest.base; }
  get workflowRunId() { return this.#workflowRunId; }
  get workflowAttemptIds(): readonly string[] { return this.#attemptIds; }
  get workerFailure() { return this.#workerFailure; }

  private path(...parts: string[]): string { return join(this.directory, ...parts); }

  async start(): Promise<void> {
    if (this.input.mode === 'live') {
      try { await mkdir(this.#lock); }
      catch (error) {
        if (exists(error)) throw new NightwatchError('runtime-locked');
        throw error;
      }
      await sealed(join(this.#lock, 'owner.json'), { runId: this.runId, pid: process.pid, at: new Date().toISOString() });
    }
    await mkdir(this.directory);
    for (const name of ['events', 'checkpoints', 'controllers', 'attempts', 'effects']) await mkdir(this.path(name));
    await sealed(this.path('manifest.json'), this.#manifest);
    await this.event('run.started');
  }

  static async open(root: string, runId: string, workflowFor: (issue: SupportedIssue) => string,
    expectedIssue?: SupportedIssue): Promise<RunPersistence> {
    if (!validRunId(runId)) throw corrupt();
    const directory = join(root, runId);
    try { await inspectDirectory(directory); }
    catch { throw corrupt(); }
    const manifest = await readSealed<Manifest>(join(directory, 'manifest.json'));
    if (manifest?.runId !== runId || !isObject(manifest.input)) throw corrupt();
    const issue = manifest.input.issue;
    if (manifest.schema !== 1 || manifest.input.mode !== 'live' || !isSupportedIssue(issue) ||
        (expectedIssue !== undefined && issue !== expectedIssue) || manifest.workflow !== workflowFor(issue)) {
      throw new NightwatchError('recovery-incompatible');
    }
    if (!validBase(manifest.base)) throw corrupt();
    return new RunPersistence(root, manifest.input, manifest.workflow, manifest.base, runId);
  }

  async claim(): Promise<void> {
    const result = await readJson(this.path('result.json'), true);
    if (result) {
      if (result.runId !== this.runId) throw corrupt();
      if (result.reconciliationRequired === true) throw new NightwatchError('reconciliation-required');
      throw new NightwatchError('recovery-completed');
    }
    try { await inspectDirectory(this.#lock); }
    catch { throw new NightwatchError('reconciliation-required'); }
    const original = await readOwner(join(this.#lock, 'owner.json'), this.runId);
    if (alive(original.pid)) throw new NightwatchError('recovery-active');
    for (const name of ['events', 'checkpoints', 'controllers', 'attempts', 'effects']) await inspectDirectory(this.path(name));
    const claims = await numbered(this.path('controllers'));
    const previous = claims.at(-1);
    if (previous) {
      const owner = await readOwner(this.path('controllers', previous), this.runId);
      const release = await readSealed<Owner>(this.path('controllers', `released-${previous}`), true);
      if (release && (release.runId !== this.runId || release.pid !== owner.pid)) throw corrupt();
      if (!release && alive(owner.pid)) throw new NightwatchError('recovery-busy');
    }
    const index = claims.length + 1;
    try { await newJson(this.path('controllers', filename(index)), withDigest({ runId: this.runId, pid: process.pid })); }
    catch (error) {
      if (exists(error)) throw new NightwatchError('recovery-busy');
      throw new NightwatchError('persistence-failed');
    }
    this.#controller = index;
    // A contender may have finished after our initial terminal check and before we listed claims.
    if (await readJson(this.path('result.json'), true)) throw new NightwatchError('recovery-completed');
  }

  async release(): Promise<void> {
    if (this.#controller) await sealed(this.path('controllers', `released-${filename(this.#controller)}`), {
      runId: this.runId, pid: process.pid,
    });
  }

  async load(): Promise<Snapshot> {
    this.#event = (await numbered(this.path('events'))).length;
    const attempts = await readdir(this.path('attempts'));
    for (const name of attempts.filter((name) => /^\d+\.json$/u.test(name)).sort((a, b) => a.localeCompare(b, 'en-US'))) {
      const attempt = await readSealed<{ runId: string; workflowRunId: string }>(this.path('attempts', name));
      if (attempt?.runId !== this.runId || !validSession(attempt.workflowRunId) || this.#attemptIds.includes(attempt.workflowRunId)) throw corrupt();
      this.#attemptIds.push(attempt.workflowRunId);
    }
    const names = await numbered(this.path('checkpoints'));
    let last: Snapshot | undefined;
    for (const [index, name] of names.entries()) {
      const saved = await readSealed<Snapshot>(this.path('checkpoints', name));
      if (saved?.runId !== this.runId || saved.manifest !== digestJson(this.#manifest) || saved.sequence !== index + 1 ||
          !this.#attemptIds.includes(saved.workflowRunId) || !isObject(saved.checkpoint) ||
          !validSession(saved.checkpoint.id)) throw corrupt();
      last = saved;
    }
    if (!last) throw new NightwatchError('recovery-incompatible');
    this.#checkpoint = names.length;
    this.#from = last.checkpoint.id;
    for (const step of effects) {
      const started = await readSealed<Receipt>(this.path('effects', `${step}.started.json`), true);
      const done = await readSealed<Receipt>(this.path('effects', `${step}.completed.json`), true);
      if (started && (started.runId !== this.runId || started.step !== step ||
          !this.#attemptIds.includes(started.workflowRunId) || started.value !== undefined)) throw corrupt();
      if (done && (!started || done.runId !== this.runId || done.step !== step ||
          done.workflowRunId !== started.workflowRunId || !isObject(done.value))) throw corrupt();
      if (started && !done) throw new NightwatchError('reconciliation-required');
      if (done) this.#effects.set(step, done);
    }
    return last;
  }

  private async event(kind: string, detail: object = {}): Promise<void> {
    try {
      await newJson(this.path('events', filename(++this.#event)), {
        kind, at: new Date().toISOString(), runId: this.runId, workflowRunId: this.#workflowRunId,
        ...this.input, ...detail,
      });
    } catch { throw new NightwatchError('persistence-failed'); }
  }

  async omegaEvent(event: AgentWorkflowStreamEvent): Promise<void> {
    const resumedFromCheckpointId = event.kind === 'workflow.started' ? event.metadata?.resumedFromCheckpointId : undefined;
    if (event.kind === 'workflow.started') {
      if (resumedFromCheckpointId !== this.#from) throw new NightwatchError('recovery-incompatible');
      await sealed(this.path('attempts', filename(this.#controller + 1)), {
        runId: this.runId, workflowRunId: event.workflowRunId, resumedFromCheckpointId,
      });
      this.#workflowRunId = event.workflowRunId;
      this.#attemptIds.push(event.workflowRunId);
    }
    // Never log model text, tool inputs/outputs, traces, subprocess output or error text.
    await this.event(event.kind, { node: event.nodeId, superstep: event.superstep, resumedFromCheckpointId });
  }

  async checkpoint(checkpoint: AgentWorkflowCheckpoint, workflowRunId: string): Promise<void> {
    if (this.workflowRunId !== workflowRunId) throw new NightwatchError('persistence-failed');
    const sequence = ++this.#checkpoint;
    await sealed(this.path('checkpoints', filename(sequence)), {
      runId: this.runId, workflowRunId, manifest: digestJson(this.#manifest), sequence, checkpoint,
    });
  }

  async terminal() {
    const result = await readJson(this.path('result.json'), true);
    if (!result) return undefined;
    if (result.runId !== this.runId || result.issue !== this.input.issue || result.mode !== 'live') throw corrupt();
    if (result.status === 'failed') {
      await inspectDirectory(this.path('effects'));
      const started = await readSealed<Receipt>(this.path('effects', 'repair.started.json'), true);
      const done = await readSealed<Receipt>(this.path('effects', 'repair.completed.json'), true);
      if (started && (started.runId !== this.runId || started.step !== 'repair' || !validSession(started.workflowRunId) ||
          started.value !== undefined)) throw corrupt();
      if (done && (!started || done.runId !== this.runId || done.step !== 'repair' || done.workflowRunId !== started.workflowRunId ||
          !isObject(done.value) || !validSession(done.value.sessionId))) throw corrupt();
      return { status: 'failed' as const, workerSettled: !started || !!done };
    }
    const { checkpoint, workflowRunId } = await this.load();
    if (checkpoint.phase !== 'finished' || workflowRunId !== result.workflowRunId ||
        digestJson(checkpoint.completedNodeIds) !== digestJson(result.completed) || !checkpoint.completedNodeIds.includes('output')) throw corrupt();
    if (result.status === 'declined' && !checkpoint.completedNodeIds.includes('prepare')) return { status: 'declined' as const };
    if (result.status !== 'verified' || !checkpoint.completedNodeIds.includes('verify')) throw corrupt();
    const patchSha256 = await this.artifactDigest();
    if (patchSha256 !== this.receipt('verify')?.patchDigest) throw corrupt();
    return { status: 'verified' as const, patchSha256 };
  }

  receipt(step: Effect): JsonObject | undefined { return this.#effects.get(step)?.value; }

  async artifactDigest(): Promise<string> { return digest(await inspectFile(this.path('candidate.patch'))); }

  async effect(step: Effect, operation: () => Promise<JsonObject>): Promise<JsonObject> {
    const prior = this.#effects.get(step);
    if (prior) {
      if (!prior.value) throw new NightwatchError('reconciliation-required');
      return prior.value;
    }
    if (!this.workflowRunId) throw new NightwatchError('persistence-failed');
    const receipt: Receipt = { runId: this.runId, step, workflowRunId: this.workflowRunId };
    this.#effects.set(step, receipt);
    await sealed(this.path('effects', `${step}.started.json`), receipt);
    await this.event('effect.started', { step });
    const value = await operation();
    await sealed(this.path('effects', `${step}.completed.json`), { ...receipt, value });
    this.#effects.set(step, { ...receipt, value });
    await this.event('effect.completed', { step });
    return value;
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
    const reconciliationRequired = this.input.mode === 'live' && status === 'failed' && this.#effects.size > 0;
    const result = { status, completed, failure: this.failure, workerFailure: this.#workerFailure, reconciliationRequired };
    await this.event('run.finished', result);
    await newJson(this.path('result.json'), {
      runId: this.runId, workflowRunId: this.workflowRunId, workflowAttemptIds: this.workflowAttemptIds, ...this.input, ...result,
    });
    if (this.input.mode === 'live' && !reconciliationRequired) {
      await rm(join(this.#lock, 'owner.json'));
      await rmdir(this.#lock); // Unexpected entries keep the lock closed.
    }
  }
}
