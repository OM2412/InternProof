import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { closeSync, openSync } from 'node:fs';
import { appendFile, mkdir, mkdtemp, readFile, readdir, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { commandShift, inspectShift } from '../src/nightwatch/commander.ts';
import { createGitHubMonitor } from '../src/nightwatch/github-monitor.ts';
import type { CommanderServices } from '../src/nightwatch/commander.ts';
import { ShiftStore } from '../src/nightwatch/commander-store.ts';
import type { ShiftConfig, Task } from '../src/nightwatch/commander-store.ts';
import { inspectNightwatchResult, resumeNightwatch, runNightwatch } from '../src/nightwatch/engine.ts';
import type { RepairServices } from '../src/nightwatch/engine.ts';
import { atomicWrite, validRunId } from '../src/nightwatch/persistence.ts';
import { childEnv } from '../src/nightwatch/safety.ts';
import { runScout } from '../src/nightwatch/scout.ts';
import { checkoutPaths } from '../src/nightwatch/worktree.ts';

const start = Date.parse('2026-01-01T00:00:00Z');
const base = 'b'.repeat(40);
const config: ShiftConfig = { offline: true, durationMs: 30, pollMs: 10, maxRepairs: 1, maxTasks: 3,
  publish: false, baseBranch: 'main' };
const patchSha256 = 'c'.repeat(64);
const never = () => new Promise<never>(() => { setInterval(() => {}, 1000); });

async function temporary(t: TestContext) {
  const root = await realpath(await mkdtemp(join(process.env.NIGHTWATCH_TEST_SCRATCH ?? tmpdir(), 'nightwatch-commander-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

function fixture(options: Partial<CommanderServices> = {}) {
  let time = start;
  const clock: CommanderServices = {
    now: () => time,
    sleep: async (ms) => { time += ms; },
    base: async () => base,
    scout: async () => runScout({ offline: true }, { now: () => new Date(time) }),
    repair: async (_task, _base, _deadline, action) => {
      await action('strategist', 'strategist.call-started');
      await action('repair-engineer', 'worker.call-started');
      return { status: 'verified', patchSha256 };
    },
    inspect: async () => undefined,
    recover: async () => assert.fail('Unexpected repair replay'),
    ...options,
  };
  return clock;
}

function nativeServices(runRoot: string, scenario: string): CommanderServices {
  const append = (kind: string) => appendFile(join(runRoot, 'service-calls'), `${kind}\n`);
  const service: RepairServices = {
    base: async () => base,
    triage: async () => { await append('triage'); return '{"decision":"repair"}'; },
    prepare: async (directory, revision) => {
      await append('prepare');
      return checkoutPaths(directory, revision);
    },
    repair: async () => {
      await append('worker');
      if (scenario === 'uncertain') { await append('ready'); return never(); }
      return 'simulated_shift_worker';
    },
    verify: async (directory) => { await append('verify'); await atomicWrite(join(directory, 'candidate.patch'), 'test patch'); },
    restore: async () => { await append('restore'); },
  };
  const inspect = (task: Task) => inspectNightwatchResult(runRoot, task.runId!, task.issue, base);
  return fixture({
    repair: async (task) => {
      await runNightwatch(runRoot, 'live', task.issue, service, scenario === 'checkpoint' ? async () => append('ready') : undefined, task.runId);
      if (scenario === 'receipt') { await append('ready'); return never(); }
      return (await inspect(task))!;
    },
    recover: async (task) => {
      await resumeNightwatch(runRoot, task.runId!, service, task.issue);
      return (await inspect(task))!;
    },
    inspect,
  });
}

async function hardKill(t: TestContext, root: string, scenario: string) {
  const shiftRoot = join(root, 'shifts');
  const runRoot = join(root, 'runs');
  await mkdir(shiftRoot); await mkdir(runRoot);
  const log = openSync(join(root, 'controller.log'), 'wx');
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--commander-test-child', shiftRoot, runRoot, scenario],
    { stdio: ['ignore', log, log], env: childEnv(), windowsHide: true });
  closeSync(log);
  let done = false;
  const exit = new Promise<NodeJS.Signals | null>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (_code, signal) => { done = true; resolve(signal); });
  });
  void exit.catch(() => undefined);
  t.after(async () => { if (!done) child.kill('SIGKILL'); await exit.catch(() => undefined); });
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline && !done) {
    const calls = await readFile(join(runRoot, 'service-calls'), 'utf8').catch(() => '');
    if (calls.endsWith('ready\n')) {
      const [id] = (await readdir(shiftRoot)).filter(validRunId);
      assert.ok(id);
      await assert.rejects(commandShift(shiftRoot, id, nativeServices(runRoot, 'resume')), { message: 'commander-active' });
      assert.ok(child.kill('SIGKILL'));
      assert.equal(await exit, 'SIGKILL');
      return { shiftRoot, runRoot, id };
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(`Child did not reach crash point: ${await readFile(join(root, 'controller.log'), 'utf8')}`);
}

const childOnly = { skip: process.permission && !process.permission.has('child') ? 'Verifier disallows subprocesses' : false };
if (process.argv[2] === '--commander-test-child') {
  await commandShift(process.argv[3], config, nativeServices(process.argv[4], process.argv[5]));
} else {
  test('Omega executes Commander handoffs, enforces priority and budget, and reports actual simulated progress', async (t) => {
    const root = await temporary(t);
    const output = await commandShift(root, config, fixture({ publish: async () => assert.fail('Default must never publish') }));
    assert.deepEqual(output.timeline.filter(({ kind }) => kind === 'omega.handoff').slice(0, 5).map(({ role }) => role),
      ['scout', 'commander', 'repair-handoff', 'publisher', 'quality-guardian']);
    assert.deepEqual(output.tasks.map(({ issue, state }) => [issue, state]), [[3, 'locally-verified'], [4, 'queued'], [5, 'queued']]);
    assert.equal(output.statistics.repairClaims, 1);
    assert.equal(output.statistics.repairAttempts, 1);
    assert.equal(output.statistics.repairBudgetExhausted, true);
    assert.equal(output.statistics.successfulPolls, 3);
    assert.equal(output.statistics.codingWorkerStarts, 0);
    assert.equal(output.statistics.simulatedWorkerStarts, 1);
    assert.equal(output.statistics.cost, 'unavailable');
    assert.equal(output.elapsedMs, null);
    assert.equal(output.simulatedElapsedMs, 30);
    assert.deepEqual(JSON.parse(JSON.stringify(await inspectShift(root, output.shiftId))), JSON.parse(JSON.stringify(output)));
    assert.match(await readFile(join(root, output.shiftId, 'morning-report.md'), 'utf8'), /offline-simulated/u);
  });

  test('Commander persists publication handoff and revokes an earlier gate pass on missing or stale evidence', async (t) => {
    const root = await temporary(t);
    const observation = await runScout({ offline: true });
    const published = { branch: 'nightwatch/candidate/issue-3/test', sha: 'e'.repeat(40), pr: 11,
      url: 'https://github.com/OM2412/InternProof/pull/11' };
    let checks = 0;
    const output = await commandShift(root, { ...config, offline: false, publish: true, maxTasks: 1 }, fixture({
      preflightBase: base,
      scout: async () => ({ ...observation, mode: 'online', githubAuthentication: 'authenticated' }),
      publish: async (task) => {
        assert.equal(task.patchSha256, patchSha256);
        return { status: 'published', receipt: published };
      },
      quality: async (candidate) => {
        assert.deepEqual(candidate, published);
        return checks++ === 0 ? { status: 'passed', evidence: { sha: candidate.sha } } :
          { status: 'pending', reason: 'sonar-unavailable', evidence: { gate: 'unavailable' } };
      },
    }));
    assert.ok(output.timeline.some(({ task }) => task?.state === 'gate-passed'));
    assert.equal(output.tasks[0].state, 'needs-review');
    assert.equal(output.tasks[0].reason, 'sonar-unavailable');
    assert.deepEqual(output.tasks[0].publication, published);
  });

  test('revision/task reservation deduplicates later shifts without blocking a new source revision', async (t) => {
    const root = await temporary(t);
    const minimal = { ...config, maxTasks: 1 };
    const first = await commandShift(root, minimal, fixture());
    assert.equal(first.tasks[0].state, 'locally-verified');
    const repeated = await commandShift(root, minimal, fixture({ repair: async () => assert.fail('Unexpected duplicate') }));
    assert.equal(repeated.tasks[0].state, 'blocked');
    assert.equal(repeated.statistics.duplicatesAvoided, 1);
    const newBase = 'e'.repeat(40);
    const next = await commandShift(root, minimal, fixture({ base: async () => newBase }));
    assert.equal(next.sourceRevision, newBase);
    assert.equal(next.tasks[0].state, 'locally-verified');
  });

  test('incomplete scans trigger bounded backoff and a circuit breaker, with no dispatch', async (t) => {
    const root = await temporary(t);
    const simulated = await runScout({ offline: true });
    const minute = 60_000;
    const output = await commandShift(root, { ...config, durationMs: 10 * minute, pollMs: 30_000 }, fixture({
      scout: async () => ({ ...simulated, status: 'incomplete', github: { ...simulated.github, status: 'unavailable',
        issues: [], errors: [{ code: 'rate-limited', issueNumber: 2 }] } }),
      repair: async () => assert.fail('An incomplete scan must not dispatch'),
    }));
    assert.deepEqual(output.tasks, []);
    assert.equal(output.statistics.incompletePolls, 4);
    assert.equal(output.statistics.successfulPolls, 0);
    assert.equal(output.simulatedElapsedMs, 10 * minute);
    assert.match(JSON.stringify(output.timeline), /circuit-open/u);
    assert.match(JSON.stringify(output.timeline), /rate-limited/u);
  });

  test('publication-enabled monitoring fails closed on expired credentials and records no raw process output', async (t) => {
    const root = await temporary(t);
    const secret = 'secret-from-an-exception-must-not-reach-reports';
    let sonarCalls = 0;
    const github = createGitHubMonitor({ cwd: root, command: 'fake-gh', run: async () => ({ ok: false,
      stdout: Buffer.from(`HTTP/2.0 401 Unauthorized\n\n${JSON.stringify({ message: secret })}`) }) });
    const services = fixture({
      preflightBase: base,
      scout: async () => {
        github.beginPoll();
        const scan = await runScout({}, { github, fetch: async (url) => {
          assert.equal(url.hostname, 'sonarcloud.io');
          sonarCalls++;
          return url.pathname.includes('qualitygates') ? Response.json({ projectStatus: { status: 'OK' } }) :
            Response.json({ paging: { pageIndex: 1, pageSize: 50, total: 0 }, issues: [] });
        } });
        return { ...scan, mode: 'online' };
      },
      repair: async () => assert.fail('Authentication failure must not dispatch new repair work for a publishing shift'),
      publish: async () => assert.fail('Authentication failure must not permit publication'),
    });
    const output = await commandShift(root, { ...config, offline: false, publish: true }, services);
    assert.equal(sonarCalls, 2);
    assert.equal(output.statistics.repairAttempts, 0);
    assert.equal(output.statistics.successfulPolls, 0);
    assert.equal(output.deadline, new Date(start + config.durationMs).toISOString());
    const stored = await readFile(join(root, output.shiftId, 'morning-report.json'), 'utf8');
    assert.match(stored, /authentication-unavailable/u);
    assert.match(stored, /"httpStatus":\s*401/u);
    assert.equal(stored.includes(secret), false);
  });

  test('scheduler refuses publication starts without a preflight revision or when HEAD has moved', async (t) => {
    const root = await temporary(t);
    const live = { ...config, offline: false, publish: true };
    for (const preflightBase of [undefined, 'd'.repeat(40)]) {
      const services = fixture({ preflightBase,
        scout: async () => assert.fail('Missing or stale preflight must not poll'),
        repair: async () => assert.fail('Missing or stale preflight must not repair'),
        publish: async () => assert.fail('Missing or stale preflight must not publish'),
      });
      await assert.rejects(commandShift(root, live, services), { code: 'preflight-blocked' });
      assert.deepEqual((await readdir(root)).filter(validRunId), []);
    }
  });

  test('already-expired publication recovery never starts a probe, worker, or publisher', async (t) => {
    const root = await temporary(t);
    const store = await ShiftStore.start(root, base, { ...config, offline: false, publish: true }, start - config.durationMs);
    const resumed = await commandShift(root, store.shift.id, fixture({
      scout: async () => assert.fail('No probe after the original deadline'),
      repair: async () => assert.fail('No repair after the original deadline'),
      publish: async () => assert.fail('No publication after the original deadline'),
    }));
    assert.equal(resumed.deadline, new Date(start).toISOString());
    assert.equal(resumed.statistics.successfulPolls, 0);
    assert.equal(resumed.statistics.repairAttempts, 0);
  });

  test('an incompatible pinned revision stops a resumed shift before polling or dispatch', async (t) => {
    const root = await temporary(t);
    const store = await ShiftStore.start(root, base, config, start);
    const result = await commandShift(root, store.shift.id, fixture({ base: async () => 'd'.repeat(40),
      scout: async () => assert.fail('No scan on an incompatible shift') }));
    assert.match(JSON.stringify(result.stop), /source-changed/u);
  });

  for (const scenario of ['checkpoint', 'receipt', 'uncertain']) {
    test(`hard-killed Commander restarts without duplicate coding calls: ${scenario}`, childOnly, async (t) => {
      const root = await temporary(t);
      const { shiftRoot, runRoot, id } = await hardKill(t, root, scenario);
      const original = await inspectShift(shiftRoot, id);
      const resumed = await commandShift(shiftRoot, id, nativeServices(runRoot, 'resume'));
      assert.equal(resumed.shiftId, id);
      assert.equal(resumed.tasks[0].runId, original.tasks[0].runId);
      assert.equal(resumed.tasks[0].state, scenario === 'uncertain' ? 'blocked' : 'locally-verified');
      const calls = (await readFile(join(runRoot, 'service-calls'), 'utf8')).trim().split('\n');
      assert.equal(calls.filter((entry) => entry === 'worker').length, 1);
      assert.equal(calls.filter((entry) => entry === 'prepare').length, 1);
      assert.equal(calls.filter((entry) => entry === 'verify').length, scenario === 'uncertain' ? 0 : 1);
      assert.equal(calls.includes('restore'), scenario === 'checkpoint');
      if (scenario === 'receipt') assert.equal(resumed.statistics.completedReceiptsRecovered, 1);
      if (scenario === 'uncertain') {
        const later = await commandShift(shiftRoot, { ...config, maxRepairs: 2 }, fixture({
          repair: async () => assert.fail('An uncertain worker must fence subsequent work'),
        }));
        assert.ok(later.tasks.some((task) => task.reason === 'another-worker-requires-reconciliation'));
      }
    });
  }
}
