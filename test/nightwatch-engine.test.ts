import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { runNightwatch } from '../src/nightwatch/engine.ts';
import type { RepairServices } from '../src/nightwatch/engine.ts';
import { NightwatchError } from '../src/nightwatch/safety.ts';
import { WorkerFailure } from '../src/nightwatch/worker-failure.ts';
import { assertChangedFiles, checkoutPaths } from '../src/nightwatch/worktree.ts';

async function temporary(t: TestContext): Promise<string> {
  const root = await mkdtemp(join(process.env.NIGHTWATCH_TEST_SCRATCH ?? tmpdir(), 'nightwatch-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

function doubles(calls: string[], options: Partial<RepairServices> = {}): RepairServices {
  return {
    triage: async () => { calls.push('triage'); return '{"decision":"repair"}'; },
    base: async () => 'a'.repeat(40),
    prepare: async (directory, base) => { calls.push('prepare'); return checkoutPaths(directory, base); },
    repair: async () => { calls.push('repair'); return 'subagent_simulated'; },
    verify: async (directory) => { calls.push('verify'); await writeFile(join(directory, 'candidate.patch'), 'synthetic'); },
    restore: async () => { assert.fail('restore is only for a recovery controller'); },
    ...options,
  };
}

async function readJson(directory: string, name: string) {
  return JSON.parse(await readFile(join(directory, name), 'utf8'));
}

async function records(directory: string) {
  return Promise.all((await readdir(directory)).sort().map((name) => readJson(directory, name)));
}

test('dry-run uses real Omega with a simulated decision and no repair side effects', async (t) => {
  const root = await temporary(t);
  const result = await runNightwatch(root, 'dry-run', 2);
  assert.equal(result.status, 'simulated');
  assert.deepEqual(result.completed, ['input', 'intake', 'triage', 'output']);
  assert.deepEqual(await readdir(root), [result.runId]);
  const directory = join(root, result.runId);
  const checkpoints = await records(join(directory, 'checkpoints'));
  assert.ok(checkpoints.length > 2);
  assert.ok(checkpoints.every((record) => record.workflowRunId === result.workflowRunId && record.runId === result.runId));
  assert.equal(checkpoints.at(-1).checkpoint.phase, 'finished');
  assert.deepEqual(checkpoints.at(-1).checkpoint.completedNodeIds, result.completed);
  assert.ok(checkpoints.at(-1).checkpoint.state);
  const events = await records(join(directory, 'events'));
  assert.ok(events.every((event) => new Date(event.at).toISOString() === event.at));
  assert.ok(events.some((event) => event.kind === 'workflow.checkpointed'));
  assert.ok(!events.some((event) => event.kind === 'effect.started'));
});

test('the live graph with deterministic doubles runs the worker and verifier in order', async (t) => {
  const root = await temporary(t);
  const calls: string[] = [];
  const result = await runNightwatch(root, 'live', 2, doubles(calls));
  assert.equal(result.status, 'verified');
  assert.deepEqual(calls, ['triage', 'prepare', 'repair', 'verify']);
  const directory = join(root, result.runId);
  const events = await records(join(directory, 'events'));
  assert.deepEqual(events.filter(({ kind }) => kind === 'effect.started').map(({ step }) => step), calls.slice(1));
  assert.equal((await readJson(directory, 'result.json')).reconciliationRequired, false);
  assert.deepEqual(await readdir(root), [result.runId]);
});

test('task-specific ownership blocks duplicates while another task can proceed at the repair boundary', async (t) => {
  const root = await temporary(t);
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const calls: string[] = [];
  const active = runNightwatch(root, 'live', 3, doubles(calls, {
    repair: async (_checkouts, _run, issue) => {
      assert.equal(issue, 3);
      calls.push('repair');
      entered.resolve();
      await release.promise;
      return 'subagent_simulated';
    },
  }));
  try {
    await Promise.race([entered.promise, active.then(() => assert.fail('Did not enter repair'))]);
    await assert.rejects(runNightwatch(root, 'live', 3, doubles(calls)), { code: 'runtime-locked' });
    assert.deepEqual(calls, ['triage', 'prepare', 'repair']);
    const other = await runNightwatch(root, 'live', 4, doubles([]));
    assert.equal(other.status, 'verified');
    assert.equal(other.issue, 4);
  } finally {
    release.resolve();
    assert.equal((await active).status, 'verified');
  }
  assert.deepEqual(calls, ['triage', 'prepare', 'repair', 'verify']);
});

test('declined or malformed triage never starts a write step and never saves raw model text', async (t) => {
  const root = await temporary(t);
  for (const [answer, status] of [['{"decision":"decline"}', 'declined'], ['private-model-output', 'failed']]) {
    const calls: string[] = [];
    const result = await runNightwatch(root, 'live', 2, doubles(calls, { triage: async () => answer }));
    assert.equal(result.status, status);
    assert.deepEqual(calls, []);
    const directory = join(root, result.runId);
    for (const folder of ['events', 'checkpoints']) {
      assert.ok(!JSON.stringify(await records(join(directory, folder))).includes('private-model-output'));
    }
    if (status === 'failed') assert.equal(result.failure, 'malformed-triage');
  }
  assert.ok(!(await readdir(root)).some((name) => name.endsWith('.lock')));
});

test('an interrupted worker leaves durable state and a second invocation cannot replay the job', async (t) => {
  const root = await temporary(t);
  const calls: string[] = [];
  const services = doubles(calls, {
    repair: async () => { throw new NightwatchError('worker-interrupted'); },
  });
  const result = await runNightwatch(root, 'live', 2, services);
  assert.equal(result.status, 'failed');
  assert.equal(result.failure, 'worker-interrupted');
  assert.deepEqual(calls, ['triage', 'prepare']);
  const directory = join(root, result.runId);
  const saved = await readJson(directory, 'result.json');
  assert.equal(saved.reconciliationRequired, true);
  assert.deepEqual(saved.completed, ['input', 'intake', 'triage', 'prepare']);
  const checkpoints = await records(join(directory, 'checkpoints'));
  assert.equal(checkpoints.at(-1).checkpoint.phase, 'failed');
  assert.equal((await readJson(root, 'issue-2.live.lock/owner.json')).runId, result.runId);
  await assert.rejects(runNightwatch(root, 'live', 2, services), { code: 'runtime-locked' });
  assert.deepEqual(calls, ['triage', 'prepare']);
});

test('a real-shaped worker refusal records only sanitized failure metadata', async (t) => {
  const root = await temporary(t);
  const calls: string[] = [];
  const diagnostic = "Sandbox command is not in commandAllowlist: the policy's env.PATH names a relative or non-canonical " +
    '("C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\") directory. Private value: secret-sentinel';
  const result = await runNightwatch(root, 'live', 2, doubles(calls, {
    repair: async () => { throw new WorkerFailure('failed', 1, diagnostic); },
  }));
  const summary = { status: 'failed', exitCode: 1, category: 'sandbox-path' };
  assert.equal(result.status, 'failed');
  assert.equal(result.failure, 'worker-failed');
  assert.deepEqual(result.workerFailure, summary);
  assert.deepEqual(calls, ['triage', 'prepare']);
  const directory = join(root, result.runId);
  const terminal = await readJson(directory, 'result.json');
  const events = await records(join(directory, 'events'));
  const checkpoints = await records(join(directory, 'checkpoints'));
  assert.deepEqual(terminal.workerFailure, summary);
  assert.equal(terminal.reconciliationRequired, true);
  assert.deepEqual(events.find(({ kind }) => kind === 'step.rejected')?.workerFailure, summary);
  assert.doesNotMatch(JSON.stringify({ terminal, events, checkpoints }), /secret-sentinel|WindowsPowerShell|commandAllowlist/u);
});

test('a verifier rejecting a forbidden file fails the workflow closed', async (t) => {
  const root = await temporary(t);
  const calls: string[] = [];
  const result = await runNightwatch(root, 'live', 2, doubles(calls, {
    verify: async () => assertChangedFiles(' M src/analyze-opportunity.ts\0 M package.json\0'),
  }));
  assert.equal(result.status, 'failed');
  assert.equal(result.failure, 'forbidden-change');
  assert.ok(!result.completed.includes('verify'));
  assert.ok(!(await readdir(join(root, result.runId))).includes('candidate.patch'));
});
