import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { closeSync, openSync } from 'node:fs';
import { appendFile, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { resumeNightwatch, runNightwatch } from '../src/nightwatch/engine.ts';
import type { RepairServices } from '../src/nightwatch/engine.ts';
import { digestJson, RunPersistence } from '../src/nightwatch/persistence.ts';
import { childEnv, failureCode } from '../src/nightwatch/safety.ts';
import { checkoutPaths } from '../src/nightwatch/worktree.ts';

const base = 'a'.repeat(40);
const stages = ['input', 'intake', 'triage', 'prepare', 'repair', 'verify', 'output'];
const print = (message: object) => console.log(JSON.stringify(message));
const hold = () => new Promise<never>(() => { setInterval(() => {}, 60_000); });

// Both controllers use real Omega and durable file records. These are service
// doubles, not Tirion, model, npm install or Git executions.
function services(root: string, scenario: string): RepairServices {
  const call = (name: string) => appendFile(join(root, 'calls.txt'), `${name}\n`);
  return {
    base: async () => scenario === 'changed-base' ? 'b'.repeat(40) : base,
    triage: async () => { await call('triage'); return '{"decision":"repair"}'; },
    prepare: async (directory, commit) => {
      await call('prepare');
      const paths = checkoutPaths(directory, commit);
      for (const path of [paths.worker, paths.verifier, paths.gitStore]) await mkdir(path);
      return paths;
    },
    repair: async (paths) => {
      await call('repair');
      await writeFile(join(paths.worker, 'edit.txt'), 'repaired');
      if (scenario === 'interrupt-repair') {
        print({ kind: 'repair.in-flight' });
        return hold();
      }
      return 'tirion_double';
    },
    verify: async (directory, paths) => {
      await call('verify');
      assert.equal(await readFile(join(paths.worker, 'edit.txt'), 'utf8'), 'repaired');
      if (scenario === 'hold-verifier') {
        print({ kind: 'verify.in-flight' });
        return hold();
      }
      await writeFile(join(directory, 'candidate.patch'), 'fake patch');
    },
    restore: async (paths, repaired, verified) => {
      await call('restore');
      assert.equal(paths.base, base);
      assert.equal(repaired, true);
      assert.equal(verified, false);
      for (const path of [paths.worker, paths.verifier, paths.gitStore]) assert.equal(await realpath(path), path);
    },
  };
}

async function childMain(root: string, scenario: string, id?: string) {
  try {
    const issue = scenario === 'pause-task-4' ? 4 : 2;
    const result = id ? await resumeNightwatch(root, id, services(root, scenario)) :
      await runNightwatch(root, 'live', issue, services(root, scenario), scenario.startsWith('pause') ? print : undefined);
    print(result);
    process.exitCode = result.status === 'verified' ? 0 : 1;
  } catch (error) {
    print({ failure: failureCode(error, 'workflow-failed') });
    process.exitCode = 1;
  }
}

async function temporary(t: TestContext): Promise<string> {
  const root = await realpath(await mkdtemp(join(process.env.NIGHTWATCH_TEST_SCRATCH ?? tmpdir(), 'nightwatch-recovery-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

function controller(t: TestContext, root: string, scenario: string, id?: string) {
  // Use file descriptors, not anonymous stdio pipes, which the Windows workspace sandbox can refuse.
  const stdout = join(root, `${randomUUID()}.stdout`);
  const stderr = `${stdout}.err`;
  const out = openSync(stdout, 'wx');
  let err: number | undefined;
  let child: ReturnType<typeof spawn>;
  try {
    err = openSync(stderr, 'wx');
    child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--nightwatch-recovery-child', root, scenario,
      ...(id ? [id] : [])], { stdio: ['ignore', out, err], env: childEnv(), windowsHide: true });
  } finally {
    closeSync(out);
    if (err !== undefined) closeSync(err);
  }
  const timeout = setTimeout(() => child.kill('SIGKILL'), 60_000);
  const exit = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve, reject) => {
    child.once('error', (error) => { clearTimeout(timeout); reject(error); });
    child.once('close', (code, signal) => { clearTimeout(timeout); resolve({ code, signal }); });
  });
  // Register cleanup even if a marker assertion fails before the intentional kill.
  t.after(async () => { child.kill('SIGKILL'); await exit.catch(() => undefined); });
  const lines = async () => (await readFile(stdout, 'utf8')).split(/\r?\n/u).slice(0, -1)
    .filter(Boolean).map((line) => JSON.parse(line));
  const diagnostic = async () => (await readFile(stdout, 'utf8')) + (await readFile(stderr, 'utf8'));
  return {
    pid: child.pid,
    async marker(kind: string) {
      let closed = false;
      void exit.then(() => { closed = true; }, () => { closed = true; });
      while (!closed) {
        const marker = (await lines()).find((line) => line.kind === kind);
        if (marker) return marker;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      const result = await exit;
      assert.fail(`Controller exited before ${kind}: ${JSON.stringify(result)} ${await diagnostic()}`);
    },
    async stop() {
      assert.ok(child.kill('SIGKILL'));
      assert.equal((await exit).signal, 'SIGKILL');
    },
    async result(code: number) {
      assert.equal((await exit).code, code, await diagnostic());
      return (await lines()).at(-1);
    },
  };
}

async function readJson(path: string) { return JSON.parse(await readFile(path, 'utf8')); }

async function records(directory: string): Promise<Map<string, string>> {
  const files = (await readdir(directory)).filter((file) => /^\d+\.json$/u.test(file)).sort();
  return new Map(await Promise.all(files.map(async (file) => [file, await readFile(join(directory, file), 'utf8')] as const)));
}

async function paused(t: TestContext, root: string, issue: 2 | 4 = 2) {
  const child = controller(t, root, issue === 4 ? 'pause-task-4' : 'pause');
  const ready = await child.marker('nightwatch.recovery-ready');
  assert.equal(ready.controllerPid, child.pid);
  assert.equal(ready.issue, issue);
  assert.deepEqual(ready.completed, stages.slice(0, 5));
  return { child, ready, directory: join(root, ready.runId) };
}

const childTests = { skip: process.permission && !process.permission.has('child') ? 'Verifier forbids child processes' : false };

if (process.argv[2] === '--nightwatch-recovery-child') {
  await childMain(process.argv[3], process.argv[4], process.argv[5]);
} else {
  test('loading persisted history orders zero-padded attempts even when attempt numbers have gaps', async (t) => {
    const root = await temporary(t);
    const { runId, workflowRunId } = await runNightwatch(root, 'dry-run', 2);
    const directory = join(root, runId);
    const { workflow, input } = await readJson(join(directory, 'manifest.json'));
    for (const [name, id] of [['00000010.json', 'attempt_ten'], ['00000003.json', 'attempt_three']]) {
      const attempt = { runId, workflowRunId: id };
      await writeFile(join(directory, 'attempts', name), JSON.stringify({ ...attempt, digest: digestJson(attempt) }));
    }
    const store = new RunPersistence(root, input, workflow, undefined, runId);
    const { checkpoint } = await store.load();
    assert.equal(checkpoint.phase, 'finished');
    assert.deepEqual(store.workflowAttemptIds, [workflowRunId, 'attempt_three', 'attempt_ten']);
  });

  test('a hard-killed paused controller resumes natively, with unchanged historical records', childTests, async (t) => {
    const root = await temporary(t);
    const { child, ready, directory } = await paused(t, root);
    const events = await records(join(directory, 'events'));
    const checkpoints = await records(join(directory, 'checkpoints'));
    const last = JSON.parse([...checkpoints.values()].at(-1)!);
    assert.equal(last.checkpoint.id, ready.checkpointId);
    assert.deepEqual(last.checkpoint.nextNodeIds, ['verify']);
    assert.equal(await readFile(join(root, 'calls.txt'), 'utf8'), 'triage\nprepare\nrepair\n');
    await assert.rejects(resumeNightwatch(root, ready.runId, services(root, 'resume')), { code: 'recovery-active' });
    await child.stop();

    const resumed = await controller(t, root, 'resume', ready.runId).result(0);
    assert.equal(resumed.runId, ready.runId);
    assert.notEqual(resumed.workflowRunId, ready.workflowRunId);
    assert.deepEqual(resumed.workflowAttemptIds, [ready.workflowRunId, resumed.workflowRunId]);
    assert.deepEqual(resumed.completed, stages);
    assert.equal(resumed.status, 'verified');
    assert.equal(await readFile(join(root, 'calls.txt'), 'utf8'), 'triage\nprepare\nrepair\nrestore\nverify\n');
    assert.equal(await readFile(join(directory, 'candidate.patch'), 'utf8'), 'fake patch');
    const postEvents = await records(join(directory, 'events'));
    const postCheckpoints = await records(join(directory, 'checkpoints'));
    for (const [file, record] of events) assert.equal(postEvents.get(file), record);
    for (const [file, record] of checkpoints) assert.equal(postCheckpoints.get(file), record);
    assert.equal(postCheckpoints.size, checkpoints.size + 3);
    const newEvents = [...postEvents.values()].slice(events.size).map((record) => JSON.parse(record));
    assert.equal(newEvents.find((event) => event.kind === 'workflow.started')?.resumedFromCheckpointId, ready.checkpointId);
    assert.deepEqual(newEvents.filter((event) => event.kind === 'workflow.step.started').map((event) => event.node), ['verify', 'output']);
    await assert.rejects(resumeNightwatch(root, ready.runId, services(root, 'resume')), { code: 'recovery-completed' });
  });

  test('recovery rejects a changed base, an incompatible workflow, and a corrupt latest checkpoint', childTests, async (t) => {
    const root = await temporary(t);
    const { child, ready, directory } = await paused(t, root);
    await child.stop();
    await assert.rejects(resumeNightwatch(root, ready.runId, services(root, 'changed-base')), { code: 'recovery-incompatible' });
    const manifestPath = join(directory, 'manifest.json');
    const original = await readFile(manifestPath, 'utf8');
    const { digest: _, ...manifest } = JSON.parse(original);
    manifest.workflow = 'different-graph';
    await writeFile(manifestPath, JSON.stringify({ ...manifest, digest: digestJson(manifest) }));
    await assert.rejects(resumeNightwatch(root, ready.runId, services(root, 'resume')), { code: 'recovery-incompatible' });
    await writeFile(manifestPath, original);
    const latestPath = join(directory, 'checkpoints', [...(await records(join(directory, 'checkpoints'))).keys()].at(-1)!);
    const saved = await readJson(latestPath);
    saved.checkpoint.nextNodeIds = ['repair']; // valid JSON, invalid checksum; no fallback to an older boundary
    await writeFile(latestPath, JSON.stringify(saved));
    await assert.rejects(resumeNightwatch(root, ready.runId, services(root, 'resume')), { code: 'recovery-corrupt' });
    assert.equal(await readFile(join(root, 'calls.txt'), 'utf8'), 'triage\nprepare\nrepair\n');
  });

  test('a concurrent recovery is rejected and a killed verifier requires reconciliation', childTests, async (t) => {
    const root = await temporary(t);
    const { child, ready } = await paused(t, root);
    await child.stop();
    const recovering = controller(t, root, 'hold-verifier', ready.runId);
    await recovering.marker('verify.in-flight');
    await assert.rejects(resumeNightwatch(root, ready.runId, services(root, 'resume')), { code: 'recovery-busy' });
    await recovering.stop();
    await assert.rejects(resumeNightwatch(root, ready.runId, services(root, 'resume')), { code: 'reconciliation-required' });
    assert.equal(await readFile(join(root, 'calls.txt'), 'utf8'), 'triage\nprepare\nrepair\nrestore\nverify\n');
  });

  test('hard termination during the worker never replays its uncertain edits', childTests, async (t) => {
    const root = await temporary(t);
    const child = controller(t, root, 'interrupt-repair');
    await child.marker('repair.in-flight');
    const owner = await readJson(join(root, 'issue-2.live.lock', 'owner.json'));
    assert.equal(owner.pid, child.pid);
    await child.stop();
    await assert.rejects(resumeNightwatch(root, owner.runId, services(root, 'resume')), { code: 'reconciliation-required' });
    assert.equal(await readFile(join(root, 'calls.txt'), 'utf8'), 'triage\nprepare\nrepair\n');
  });

  test('a completed effect receipt bridges a missing Omega checkpoint without re-running the repair', childTests, async (t) => {
    const root = await temporary(t);
    const { child, ready, directory } = await paused(t, root, 4);
    await child.stop();
    await assert.rejects(resumeNightwatch(root, ready.runId, services(root, 'resume'), 2), { code: 'recovery-incompatible' });
    assert.deepEqual(await readdir(join(directory, 'controllers')), []);
    const manifestPath = join(directory, 'manifest.json');
    const original = await readJson(manifestPath);
    const { digest: _, ...otherTask } = original;
    otherTask.input = { ...otherTask.input, issue: 2 };
    await writeFile(manifestPath, JSON.stringify({ ...otherTask, digest: digestJson(otherTask) }));
    await assert.rejects(resumeNightwatch(root, ready.runId, services(root, 'resume')), { code: 'recovery-incompatible' });
    await writeFile(manifestPath, JSON.stringify(original));
    // Simulate a kill after the receipt was published but before the checkpoint was published.
    const checkpoints = join(directory, 'checkpoints');
    const latest = [...(await records(checkpoints)).keys()].at(-1)!;
    await rename(join(checkpoints, latest), join(directory, 'unpublished-checkpoint.fixture'));
    const service = services(root, 'resume');
    const { restore, verify } = service;
    service.restore = (...args) => { assert.equal(args[3], 4); return restore(...args); };
    service.verify = (...args) => { assert.equal(args[2], 4); return verify(...args); };
    const resumed = await resumeNightwatch(root, ready.runId, service, 4);
    assert.equal(resumed.issue, 4);
    assert.equal(resumed.status, 'verified');
    assert.equal(await readFile(join(root, 'calls.txt'), 'utf8'), 'triage\nprepare\nrepair\nrestore\nverify\n');
  });
}
