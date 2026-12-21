import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, readdir, realpath } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { SupportedIssue } from './issue.ts';
import { digestJson, inspectDirectory, isObject, newJson, validBase, validRunId } from './persistence.ts';

export type TaskState = 'discovered' | 'queued' | 'running' | 'locally-verified' | 'awaiting-gate' |
  'gate-passed' | 'gate-failed' | 'declined' | 'blocked' | 'needs-review';
export type Publication = { branch: string; sha: string; pr: number; url: string };
export type Task = { issue: SupportedIssue; attempt: 1; state: TaskState; runId?: string; patchSha256?: string;
  publication?: Publication; reason?: string; publicationChecks?: number; recoveryAttempts?: number;
  evidence?: object; strategyStarts?: number; workerStarts?: number };
export type ShiftConfig = { offline: boolean; durationMs: number; pollMs: number; maxRepairs: number;
  maxTasks: number; publish: boolean; baseBranch: string };
export type Shift = { id: string; base: string; config: ShiftConfig; started: number; deadline: number };
export type ShiftEvent = { at: number; kind: string; role: string; detail?: object; task?: Task };

type Owner = { pid: number; token: string };
const seq = (index: number) => `${String(index).padStart(8, '0')}.json`;
export const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT';
const exists = (error: unknown) => (error as NodeJS.ErrnoException).code === 'EEXIST';

async function directory(path: string) {
  await mkdir(path).catch((error: unknown) => { if (!exists(error)) throw error; });
  await inspectDirectory(path);
  return path;
}

async function records(path: string) {
  const names = (await readdir(path)).filter((name) => /^\d+\.json$/u.test(name)).sort((a, b) => a.localeCompare(b, 'en-US'));
  if (names.some((name, index) => name !== seq(index + 1))) throw new Error('shift-history-corrupt');
  return names;
}

export async function saveRecord(path: string, value: object) {
  await newJson(path, { value, digest: digestJson(value) });
}

export async function loadRecord<T>(path: string): Promise<T> {
  const stat = await lstat(path);
  if (!stat.isFile() || stat.size > 4 * 1024 * 1024 || await realpath(path) !== resolve(path)) throw new Error('shift-record-invalid');
  const parsed: unknown = JSON.parse(await readFile(path, 'utf8'));
  if (!isObject(parsed) || !isObject(parsed.value) || parsed.digest !== digestJson(parsed.value)) throw new Error('shift-record-invalid');
  return parsed.value as T;
}

// No removal or lease stealing by time: a live or unqueryable PID holds ownership.
export async function claimCommander(root: string) {
  const locks = await directory(join(root, 'commanders'));
  const names = await records(locks);
  const previous = names.at(-1);
  if (previous) {
    const owner = await loadRecord<Owner>(join(locks, previous));
    if (!Number.isSafeInteger(owner.pid) || owner.pid <= 0 || owner.pid > 0x7fffffff || !validRunId(owner.token)) throw new Error('shift-owner-invalid');
    const released = await loadRecord<Owner>(join(locks, `released-${previous}`)).catch((error: unknown) => {
      if (!missing(error)) throw error;
    });
    if (released) {
      if (released.token !== owner.token || released.pid !== owner.pid) throw new Error('shift-owner-invalid');
    } else {
      try { process.kill(owner.pid, 0); throw new Error('commander-active'); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error; }
    }
  }
  const owner = { pid: process.pid, token: randomUUID() };
  const next = seq(names.length + 1);
  await saveRecord(join(locks, next), owner);
  return () => saveRecord(join(locks, `released-${next}`), owner);
}

export async function shiftRoot(runtime: string, offline: boolean) {
  return directory(join(runtime, offline ? 'commander-simulated' : 'commander'));
}

const transitions: Record<TaskState, readonly TaskState[]> = {
  discovered: ['queued', 'blocked'], queued: ['running', 'declined', 'blocked'], running: ['running', 'locally-verified', 'declined', 'blocked'],
  'locally-verified': ['locally-verified', 'awaiting-gate', 'needs-review'], 'awaiting-gate': ['awaiting-gate', 'gate-passed', 'gate-failed', 'needs-review'],
  'gate-passed': ['gate-passed', 'needs-review'], 'gate-failed': [], declined: [], blocked: [], 'needs-review': [],
};

export class ShiftStore {
  readonly events: ShiftEvent[] = [];
  readonly tasks = new Map<SupportedIssue, Task>();
  readonly directory: string;
  readonly root: string;
  readonly shift: Shift;

  constructor(root: string, shift: Shift) {
    this.root = root;
    this.shift = shift;
    this.directory = join(root, shift.id);
  }

  static async start(root: string, base: string, config: ShiftConfig, now: number, id = randomUUID() as string) {
    if (!validBase(base) || !validRunId(id)) throw new Error('invalid-shift');
    const store = new ShiftStore(root, { id, base, config, started: now, deadline: now + config.durationMs });
    await mkdir(store.directory);
    await mkdir(join(store.directory, 'events'));
    await saveRecord(join(store.directory, 'shift.json'), store.shift);
    return store;
  }

  static async open(root: string, id: string) {
    if (!validRunId(id)) throw new Error('invalid-shift');
    const path = join(root, id);
    await inspectDirectory(path);
    const shift = await loadRecord<Shift>(join(path, 'shift.json'));
    if (shift.id !== id || !validBase(shift.base)) throw new Error('invalid-shift');
    const store = new ShiftStore(root, shift);
    const events = join(path, 'events');
    await inspectDirectory(events);
    for (const name of await records(events)) store.apply(await loadRecord<ShiftEvent>(join(events, name)));
    return store;
  }

  private validate(task: Task) {
    const prior = this.tasks.get(task.issue);
    if ((!prior && task.state !== 'discovered') || (prior && !transitions[prior.state].includes(task.state)) ||
        (prior?.runId && prior.runId !== task.runId) || task.attempt !== 1) throw new Error('invalid-task-transition');
  }

  private apply(event: ShiftEvent) {
    if (event.task) { this.validate(event.task); this.tasks.set(event.task.issue, event.task); }
    this.events.push(event);
  }

  async record(event: ShiftEvent) {
    if (event.task) this.validate(event.task);
    await saveRecord(join(this.directory, 'events', seq(this.events.length + 1)), event);
    this.apply(event);
  }

  private async fences() {
    const path = await directory(join(this.root, 'worker-fences'));
    return { path, entries: await records(path) };
  }

  async fence(task: Task): Promise<boolean> {
    const { path, entries } = await this.fences();
    const latest = entries.at(-1);
    if (latest) {
      const previous = await loadRecord<{ shiftId: string; runId: string }>(join(path, latest));
      const released = await loadRecord<typeof previous>(join(path, `released-${latest}`)).catch((error: unknown) => {
        if (!missing(error)) throw error;
      });
      if (released && digestJson(released) !== digestJson(previous)) throw new Error('invalid-worker-fence');
      if (!released) return previous.shiftId === this.shift.id && previous.runId === task.runId;
    }
    await saveRecord(join(path, seq(entries.length + 1)), { shiftId: this.shift.id, runId: task.runId });
    return true;
  }

  async unfence(task: Task) {
    const { path, entries } = await this.fences();
    const latest = entries.at(-1);
    if (!latest) return;
    const owner = await loadRecord<{ shiftId: string; runId: string }>(join(path, latest));
    if (owner.shiftId === this.shift.id && owner.runId === task.runId) {
      await saveRecord(join(path, `released-${latest}`), owner).catch((error: unknown) => { if (!exists(error)) throw error; });
    }
  }

  async reserve(task: Task, create: boolean): Promise<boolean> {
    const reservations = await directory(join(this.root, 'reservations'));
    const path = join(reservations, `${this.shift.base}-${task.issue}-${task.attempt}.json`);
    const owner = { shiftId: this.shift.id, runId: task.runId };
    if (create) {
      try { await saveRecord(path, owner); return true; }
      catch (error) { if (!exists(error)) throw error; }
    }
    const prior = await loadRecord<typeof owner>(path).catch((error: unknown) => { if (!missing(error)) throw error; });
    return prior?.shiftId === owner.shiftId && prior.runId === owner.runId;
  }
}
