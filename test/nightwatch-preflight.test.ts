import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { analyzeOpportunity } from '../src/analyze-opportunity.ts';
import { runCommanderCli } from '../src/nightwatch/commander-cli.ts';
import type { Fixture } from '../src/nightwatch/issue.ts';
import type { MonitoringCommand } from '../src/nightwatch/github-monitor.ts';
import { NightwatchError } from '../src/nightwatch/safety.ts';
import { parseShiftPreflightArgs, runShiftPreflight } from '../src/nightwatch/shift-preflight.ts';
import { runTriagePreflight } from '../src/nightwatch/triage.ts';

const root = () => mkdtemp(join(process.env.NIGHTWATCH_TEST_SCRATCH ?? tmpdir(), 'nightwatch-preflight-test-'));
const probe = async (_directory: string, cases: readonly Fixture[]) => JSON.stringify(cases.map(({ input }) => analyzeOpportunity(input)));

test('triage preflight only calls Omega with the Google route and cleans up its scratch directory', async (t) => {
  const scratch = await root();
  t.after(() => rm(scratch, { recursive: true, force: true }));
  let calls = 0;
  for (const decision of ['repair', 'decline'] as const) {
    const result = await runTriagePreflight(async (file, args, { cwd }) => {
      calls++;
      assert.equal(file, process.execPath);
      assert.deepEqual(args.slice(0, 3), ['fake-omega.cjs', 'run', '--spec']);
      assert.deepEqual(args.slice(6, 10), ['--backend', 'google', '--model', 'gemini-2.5-flash']);
      assert.equal(dirname(cwd), scratch);
      assert.deepEqual(await readdir(cwd), ['triage.agent.json']);
      return JSON.stringify({ decision });
    }, 'fake-omega.cjs', probe, scratch);
    assert.deepEqual(result, { mode: 'live-triage-preflight', issue: 2, backend: 'google', model: 'gemini-2.5-flash', decision });
    assert.deepEqual(await readdir(scratch), []);
  }
  assert.equal(calls, 2);
});

test('triage preflight fails closed on an Omega error or echo output with no fallback', async (t) => {
  const scratch = await root();
  t.after(() => rm(scratch, { recursive: true, force: true }));
  for (const fail of [true, false]) {
    let calls = 0;
    await assert.rejects(runTriagePreflight(async () => {
      calls++;
      if (fail) throw new NightwatchError('triage-failed');
      return 'Echo: {"decision":"repair"}';
    }, 'fake-omega.cjs', probe, scratch), { code: fail ? 'triage-failed' : 'malformed-triage' });
    assert.equal(calls, 1);
    assert.deepEqual(await readdir(scratch), []);
  }
});

const branch = 'feat/omega-repair-engine';
const remoteSha = 'a'.repeat(40);

function shiftFixture(localSha: string) {
  const requests: string[] = [];
  const repo = 'repos/OM2412/InternProof';
  const runGh: MonitoringCommand = async (_file, args) => {
    assert.deepEqual(args.slice(0, 6), ['api', '--hostname', 'github.com', '--method', 'GET', '--include']);
    assert.equal(args.length, 11);
    const endpoint = args.at(-1)!;
    requests.push(endpoint);
    let value: unknown;
    if (endpoint === 'user') value = { login: 'OM2412' };
    else if (endpoint === repo) value = { id: 1, full_name: 'OM2412/InternProof' };
    else if (endpoint === `${repo}/branches/feat%2Fomega-repair-engine`) value = { name: branch,
      commit: { sha: remoteSha, url: `https://api.github.com/${repo}/commits/${remoteSha}` } };
    else if (endpoint === `${repo}/pulls/7`) value = { number: 7, state: 'closed', base: { repo: { id: 1, full_name: 'OM2412/InternProof' } } };
    else if (endpoint.startsWith(`${repo}/issues/`)) value = { number: Number(endpoint.split('/').at(-1)), state: 'open',
      repository_url: `https://api.github.com/${repo}` };
    else assert.fail(`Unexpected GitHub request: ${endpoint}`);
    return { ok: true, stdout: Buffer.from('HTTP/2.0 200 OK\nX-RateLimit-Limit: 5000\nX-RateLimit-Remaining: 4900\n' +
      `X-RateLimit-Reset: 1800003600\n\n${JSON.stringify(value)}`) };
  };
  return { requests, deps: { locateGh: async () => 'fake-gh', runGh, checkout: async () => ({ clean: true, sha: localSha }),
    omega: async () => ({ cli: '1.5.0', sdk: '1.5.0' }), worker: async () => ({ version: '0.5.0.983' }),
    fetch: async (url: URL, init: RequestInit) => {
      assert.equal(url.hostname, 'sonarcloud.io');
      assert.equal(init.method, 'GET');
      assert.equal(url.searchParams.get('branch'), 'main');
      assert.equal(init.credentials, 'omit');
      return url.pathname === '/api/qualitygates/project_status' ? Response.json({ projectStatus: { status: 'OK' } }) :
        Response.json({ paging: { pageIndex: 1, pageSize: 50, total: 0 }, issues: [] });
    },
  } };
}

test('shift preflight is read-only, reports readiness, and skips only a confirmed closed PR #7', async () => {
  const { requests, deps } = shiftFixture(remoteSha);
  assert.equal(parseShiftPreflightArgs(['--base-branch', branch]), branch);
  assert.equal(parseShiftPreflightArgs(['--base-branch', '../other']), undefined);
  assert.equal(parseShiftPreflightArgs(['--base-branch', branch, '--publish']), undefined);
  const result = await runShiftPreflight(process.cwd(), branch, deps);
  assert.equal(result.status, 'ready');
  assert.ok(result.checks);
  assert.equal(result.checks.githubDiscovery.authentication, 'authenticated');
  assert.deepEqual(result.checks.historicalGuardian,
    { pr: 7, status: 'skipped', reason: 'pr-closed', scope: 'this-pr-and-exact-head-only' });
  assert.deepEqual(requests, ['user', 'repos/OM2412/InternProof', 'repos/OM2412/InternProof/branches/feat%2Fomega-repair-engine',
    ...[2, 3, 4, 5, 6].map((n) => `repos/OM2412/InternProof/issues/${n}`), 'repos/OM2412/InternProof/pulls/7']);
});

test('shift preflight clips network requests to its five-minute deadline', async (t) => {
  const start = Date.now();
  let now = start;
  t.mock.method(Date, 'now', () => now);
  const { deps, requests } = shiftFixture(remoteSha);
  const windows: number[] = [];
  const result = await runShiftPreflight(process.cwd(), branch, {
    ...deps,
    checkout: async () => { now = start + 285_000; return { clean: true, sha: remoteSha }; },
    runGh: async (file, args, options) => {
      windows.push(options.timeout);
      const response = await deps.runGh(file, args, options);
      if (args.at(-1) === 'repos/OM2412/InternProof') now = start + 300_000;
      return response;
    },
    fetch: async () => assert.fail('Preflight must not start Sonar requests after its deadline'),
  });
  assert.deepEqual(requests, ['user', 'repos/OM2412/InternProof']);
  assert.deepEqual(windows, [15_000, 15_000]);
  assert.equal(result.status, 'blocked');
  const gate = result.checks?.sonarDiscovery.qualityGate;
  assert.equal(gate?.status, 'unavailable');
  assert.deepEqual(gate && 'error' in gate ? gate.error : undefined, { code: 'timeout' });
});

test('shift preflight blocks mismatched revisions even when both sources are reachable', async () => {
  const local = 'c'.repeat(40);
  const { deps } = shiftFixture(local);
  const result = await runShiftPreflight(process.cwd(), branch, deps);
  assert.equal(result.status, 'blocked');
  assert.ok(result.checks);
  assert.deepEqual(result.checks.baseRevision, { status: 'blocked', reason: 'revision-mismatch', localSha: local, remoteSha });
  assert.equal(result.checks.githubDiscovery.status, 'passed');
  assert.equal(result.checks.sonarDiscovery.status, 'passed');
});

test('new publishing Commander refuses blocked or thrown readiness before opening runtime state', async (t) => {
  const workspace = await root();
  t.after(() => rm(workspace, { recursive: true, force: true }));
  const { deps } = shiftFixture('c'.repeat(40));
  const reports: unknown[] = [];
  const options = { workspace: async () => workspace, onRefusal: (report: unknown) => { reports.push(report); } };
  const args = ['--publish', '--base-branch', branch];
  assert.equal(await runCommanderCli(args, { ...options, preflight: (cwd, selected) => runShiftPreflight(cwd, selected, deps) }), 1);
  assert.equal(await runCommanderCli(args, { ...options, preflight: async () => { throw new Error('private error'); } }), 1);
  assert.deepEqual(reports, [
    { status: 'blocked', reason: 'preflight-blocked', blockedChecks: ['baseRevision'] },
    { status: 'blocked', reason: 'preflight-unavailable' },
  ]);
  assert.deepEqual(await readdir(workspace), []);
});

test('Commander gates every new publication-enabled shift on readiness and passes the verified revision to launch', async () => {
  const { deps } = shiftFixture(remoteSha);
  const order: string[] = [];
  assert.equal(await runCommanderCli(['--publish', '--base-branch', branch], {
    workspace: async () => process.cwd(),
    preflight: async (cwd, selected) => { order.push('preflight'); return runShiftPreflight(cwd, selected, deps); },
    launch: async (_cwd, parsed, approved) => {
      order.push('launch');
      assert.equal(parsed.config.baseBranch, branch);
      assert.equal(approved, remoteSha);
      return 0;
    },
  }), 0);
  assert.deepEqual(order, ['preflight', 'launch']);
});

test('offline, local-only, status, and resume do not rerun the new-shift publication preflight', async (t) => {
  const id = '00000000-0000-0000-0000-000000000000';
  const workspace = await root();
  t.after(() => rm(workspace, { recursive: true, force: true }));
  const options = { workspace: async () => workspace, preflight: async () => assert.fail('No preflight') };
  for (const args of [['--offline'], [], ['--resume', id, '--publish']]) {
    assert.equal(await runCommanderCli(args, { ...options, launch: async (_cwd, _parsed, approved) => {
      assert.equal(approved, undefined);
      return 0;
    } }), 0);
  }
  // A status request for unknown history must not create a runtime directory.
  await assert.rejects(runCommanderCli(['--status', id], options), { code: 'ENOENT' });
  assert.deepEqual(await readdir(workspace), []);
});
