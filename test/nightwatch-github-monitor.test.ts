import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGitHubMonitor, githubRepoUrl } from '../src/nightwatch/github-monitor.ts';
import type { GitHubRead, MonitoringCommand } from '../src/nightwatch/github-monitor.ts';
import { checkCandidateQuality } from '../src/nightwatch/quality.ts';
import { projectKey, scoutSources } from '../src/nightwatch/scout-api.ts';
import { runScout } from '../src/nightwatch/scout.ts';
import { workerLaunchOptions, workerSandboxEnv } from '../src/nightwatch/worker.ts';

const secret = 'not-a-real-credential-should-not-escape';
const rate = { 'X-RateLimit-Limit': '5000', 'X-RateLimit-Remaining': '4500', 'X-RateLimit-Reset': '1800003600' };
const start = 1_800_000_000_000;
const reply = (value: unknown, status = 200, headers: Record<string, string> = rate) => ({
  stdout: Buffer.from(`HTTP/2.0 ${status} status\n${Object.entries(headers).map(([name, val]) => `${name}: ${val}\n`).join('')}\n${JSON.stringify(value)}`),
  ok: status === 200,
});
const user = () => reply({ login: 'om2412', private_data: secret });
const issue = githubRepoUrl('/issues/2');

function mock(run: MonitoringCommand, overrides: Partial<Parameters<typeof createGitHubMonitor>[0]> = {}) {
  return createGitHubMonitor({ cwd: process.cwd(), command: 'fake-gh', run, ...overrides });
}

test('live Scout uses fixed authenticated commands and a separate anonymous Sonar transport', async () => {
  const calls: string[] = [];
  const source = { GH_TOKEN: secret, GITHUB_TOKEN: secret, GH_DEBUG: 'api', HTTPS_PROXY: 'https://not-allowed.test', APPDATA: 'gh-profile' };
  const monitor = mock(async (_file, args, { env }) => {
    assert.deepEqual(args.slice(0, 6), ['api', '--hostname', 'github.com', '--method', 'GET', '--include']);
    assert.equal(env.APPDATA, source.APPDATA);
    assert.equal(env.GH_TELEMETRY, 'false');
    for (const key of ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_DEBUG', 'HTTPS_PROXY']) assert.equal(Object.hasOwn(env, key), false);
    assert.doesNotMatch(JSON.stringify(args), new RegExp(secret, 'u'));
    const endpoint = args.at(-1)!;
    calls.push(endpoint);
    return endpoint === 'user' ? user() : reply({ number: Number(endpoint.split('/').at(-1)), state: 'open', body: secret,
      repository_url: githubRepoUrl().href });
  }, { env: source });
  const sonar: string[] = [];
  const report = await runScout({}, { github: monitor, fetch: async (url, init) => {
    assert.equal(url.hostname, 'sonarcloud.io');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'manual');
    assert.equal(new Headers(init.headers).has('authorization'), false);
    assert.equal(new Headers(init.headers).has('cookie'), false);
    assert.ok([...url.searchParams.values()].includes(projectKey));
    sonar.push(url.pathname);
    return url.pathname.includes('qualitygates') ? Response.json({ projectStatus: { status: 'OK' } }) :
      Response.json({ paging: { pageIndex: 1, pageSize: 50, total: 0 }, issues: [] });
  } });
  assert.equal(report.status, 'complete');
  assert.equal(report.githubAuthentication, 'authenticated');
  assert.deepEqual(report.githubRateLimit, { limit: 5000, remaining: 4500, resetAt: 1_800_003_600_000 });
  assert.deepEqual(calls, ['user', ...[2, 3, 4, 5, 6].map((n) => `repos/OM2412/InternProof/issues/${n}`)]);
  assert.deepEqual(sonar, ['/api/qualitygates/project_status', '/api/issues/search']);
  assert.doesNotMatch(JSON.stringify(report), new RegExp(secret, 'u'));
  const worker = workerLaunchOptions('fake-tirion', process.cwd(), { operation: 'repair', workflowRunId: 'test' });
  assert.deepEqual(Object.keys(worker.sandbox.env).filter((key) => /^(?:gh|github|sonar)/iu.test(key)), []);
  assert.equal(worker.sandbox.inheritEnv, false);
  assert.doesNotMatch(JSON.stringify(workerSandboxEnv(source)), new RegExp(secret, 'u'));
});

test('authenticated Scout does not trust issue responses identifying a different repository', async () => {
  const monitor = mock(async (_file, args) => args.at(-1) === 'user' ? user() :
    reply({ number: Number(args.at(-1)?.split('/').at(-1)), state: 'open', repository_url: 'https://api.github.com/repos/foreign/Repo' }));
  const report = await runScout({}, { github: monitor, fetch: async () => new Response(null, { status: 503 }) });
  assert.equal(report.github.status, 'unavailable');
  assert.deepEqual(report.github.errors, [2, 3, 4, 5, 6].map((issueNumber) => ({ code: 'invalid-response', issueNumber })));
});

test('missing, wrong, and expired GitHub credentials fail closed without falling back', async () => {
  const missing = mock(async () => assert.fail('Absent CLI cannot start a process'), { command: undefined });
  assert.deepEqual(await missing.get(issue), { error: { code: 'github-cli-unavailable' } });
  const noCredential = mock(async () => ({ ok: false, stdout: Buffer.alloc(0) }));
  assert.deepEqual(await noCredential.get(issue), { error: { code: 'authentication-unavailable' } });
  const wrong = mock(async (_file, args) => {
    assert.equal(args.at(-1), 'user');
    return reply({ login: secret });
  });
  assert.deepEqual(await wrong.get(issue), { error: { code: 'unexpected-github-account' } });
  let calls = 0;
  const expired = mock(async (_file, args) => {
    calls++;
    return args.at(-1) === 'user' ? user() : reply({ message: secret }, 401);
  });
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(await expired.get(issue), { error: { code: 'authentication-unavailable', httpStatus: 401 } });
    assert.equal(expired.snapshot().authentication, 'unavailable');
  }
  assert.equal(calls, 2);
  expired.beginPoll();
  assert.deepEqual(await expired.authenticate(), { value: 'OM2412' });
  assert.equal(calls, 3);
});

test('unapproved GitHub hosts, repositories, paths, identifiers, and query fields do not reach gh', async () => {
  const monitor = mock(async () => assert.fail('Must reject before the CLI checks authentication'));
  for (const url of [new URL('https://api.github.com/repos/other/InternProof/issues/2'),
    new URL('https://github.com/repos/OM2412/InternProof/issues/2'), new URL('https://u:p@api.github.com/repos/OM2412/InternProof'),
    githubRepoUrl('/issues/7'), githubRepoUrl('/pulls/-1'), githubRepoUrl('/pulls/9007199254740992'),
    githubRepoUrl('/branches/feat%2F..%2Finvalid'), githubRepoUrl('/branches/feat/bad'), githubRepoUrl('/actions/runs/0/attempts/1/jobs', { per_page: '20' }),
    githubRepoUrl('/issues/2', { page: '2' }), githubRepoUrl('/contents/.github/workflows/ci.yml', { ref: 'main' }),
    githubRepoUrl('/actions/workflows/ci.yml/runs', { head_sha: 'a'.repeat(40), event: 'push', branch: 'good', per_page: '20' })]) {
    assert.deepEqual(await monitor.get(url), { error: { code: 'unapproved-github-endpoint' } });
  }
});

test('HTTP failures retain only structured status and reject bad, oversized, and redirect output', async () => {
  for (const [output, expected] of [
    [reply({ message: secret }, 503), { code: 'http-error', httpStatus: 503 }],
    [reply({ message: secret }, 302, { Location: `https://unsupported.invalid/${secret}` }), { code: 'redirect', httpStatus: 302 }],
    [reply('x'.repeat(256 * 1024)), { code: 'response-too-large' }],
    [reply({}, 200, { 'Content-Length': '9999999999999999' }), { code: 'response-too-large' }],
    [{ ok: true, stdout: Buffer.from('HTTP/2.0 200 OK\n\n{"bad":}') }, { code: 'invalid-json' }],
    [{ ok: true, stdout: Buffer.from('HTTP/2.0 200 OK\n\n\xff', 'latin1') }, { code: 'invalid-json' }],
    [{ ok: true, stdout: Buffer.from('not a valid HTTP response') }, { code: 'invalid-response' }],
  ] as const) {
    const monitor = mock(async (_file, args) => args.at(-1) === 'user' ? user() : output);
    assert.deepEqual(await monitor.get(issue), { error: expected });
  }
});

test('bounded HTTP header parsing preserves valid fields, optional whitespace, and line endings', async () => {
  for (const eol of ['\n', '\r\n']) {
    const stdout = Buffer.from(['HTTP/2.0 200 OK', 'X-Header_1: a:b', 'X-Empty:' + ' \t'.repeat(3000),
      'X-RateLimit-Remaining:' + ' \t'.repeat(3000) + '123\t ', 'X-RateLimit-Limit:5000', '', '{"number":2}'].join(eol));
    const monitor = mock(async (_file, args) => args.at(-1) === 'user' ? user() : { ok: true, stdout });
    assert.deepEqual(await monitor.get(issue), { value: { number: 2 } });
    assert.deepEqual(monitor.snapshot().rateLimit, { remaining: 123, limit: 5000 });
  }
});

test('HTTP header syntax and header-block bounds reject malformed fields without parsing their bodies', async () => {
  for (const header of [':empty-name', 'no-colon', ' X-Folded: value', 'X-Space : value', 'X.Invalid: value',
    'X-Invalid:\0', 'X-Bad:' + ' \t'.repeat(7000) + '\rnot-a-line-break', 'X-Too-Long:' + ' '.repeat(16 * 1024)]) {
    const stdout = Buffer.from(`HTTP/2.0 200 OK\n${header}\n\n{"number":2}`);
    const monitor = mock(async (_file, args) => args.at(-1) === 'user' ? user() : { ok: true, stdout });
    assert.deepEqual(await monitor.get(issue), { error: { code: 'invalid-response' } });
  }
});

test('quota cooldown and spent commands carry across polls and a reconstructed monitor', async () => {
  let time = start;
  let until = 0;
  let used = 0;
  let calls = 0;
  const run: MonitoringCommand = async (_file, args) => {
    calls++;
    return args.at(-1) === 'user' ? user() : reply({ message: secret }, 429, { 'Retry-After': '90' });
  };
  const options = { now: () => time, limit: 3,
    reserve: async () => { used++; assert.equal(used, calls + 1); },
    onCooldown: async (value: number) => { until = value; } };
  const monitor = mock(run, options);
  assert.deepEqual(await monitor.get(issue), { error: { code: 'rate-limited', httpStatus: 429 } });
  assert.deepEqual(monitor.snapshot().rateLimit, { retryAt: start + 90_000 });
  assert.equal(until, start + 90_000);
  monitor.beginPoll();
  assert.deepEqual(await monitor.get(issue), { error: { code: 'rate-limited' } });
  const resumed = mock(run, { ...options, used, cooldownUntil: until });
  assert.deepEqual(await resumed.get(issue), { error: { code: 'rate-limited' } });
  assert.equal(calls, 2);
  time = until;
  resumed.beginPoll();
  assert.deepEqual(await resumed.get(issue), { error: { code: 'monitoring-budget-exhausted' } });
  assert.equal(calls, 3);
});

test('an otherwise successful response with low primary quota opens the circuit through the reset', async () => {
  const monitor = mock(async (_file, args) => {
    assert.equal(args.at(-1), 'user');
    return reply({ login: 'OM2412' }, 200, { ...rate, 'X-RateLimit-Remaining': '50' });
  }, { now: () => start });
  assert.deepEqual(await monitor.get(issue), { error: { code: 'rate-limited' } });
  assert.equal(monitor.snapshot().rateLimit?.remaining, 50);
});

test('GitHub CLI, Scout, and Quality Guardian use the same default, maximum, and shorter timeout', async (t) => {
  t.mock.method(Date, 'now', () => start);
  const candidate = { branch: 'nightwatch/test', sha: 'a'.repeat(40), pr: 7,
    url: 'https://github.com/OM2412/InternProof/pull/7' };
  const noFetch = async () => assert.fail('These reads must use the injected GitHub transport');
  for (const [timeoutMs, deadlineMs, expected] of [[undefined, undefined, 20_000], [30_000, undefined, 20_000],
    [50, undefined, 50], [undefined, start + 8_000, 8_000], [undefined, start, undefined]] as const) {
    const cliWindows: number[] = [];
    const monitor = mock(async (_file, args, { timeout }) => {
      cliWindows.push(timeout);
      return args.at(-1) === 'user' ? user() : reply({ number: 2 });
    }, { now: () => Date.now(), deadline: deadlineMs });
    await monitor.get(issue, timeoutMs);
    assert.deepEqual(cliWindows, expected === undefined ? [] : [expected, expected]);

    const windows: (number | undefined)[] = [];
    const github: GitHubRead = {
      get: async (_url, timeout) => { windows.push(timeout); return { error: { code: 'request-failed' } }; },
      snapshot: () => ({ authentication: 'unavailable' }),
    };
    const scan = await scoutSources({ branch: 'main' }, noFetch, timeoutMs, github, deadlineMs).githubIssues();
    assert.deepEqual(windows.splice(0), expected === undefined ? [] : Array(5).fill(expected));
    assert.ok(scan.errors.every(({ code }) => code === (expected === undefined ? 'timeout' : 'request-failed')));
    const quality = await checkCandidateQuality(candidate, { fetch: noFetch, github, timeoutMs, deadlineMs });
    assert.deepEqual(windows, expected === undefined ? [] : [expected]);
    assert.equal(quality.evidence.readError?.code, expected === undefined ? 'timeout' : 'request-failed');
  }
});

test('request deadlines cover the launch window and results after the original deadline', async () => {
  let now = start;
  let starts = 0;
  const monitor = mock(async (_file, _args, { timeout }) => {
    starts++;
    assert.equal(timeout, 20);
    now += timeout;
    return user();
  }, { now: () => now, deadline: start + 20 });
  assert.deepEqual(await monitor.get(issue), { error: { code: 'timeout' } });
  assert.deepEqual(await monitor.get(issue), { error: { code: 'timeout' } });
  assert.equal(starts, 1);
  const overReserve = mock(async () => assert.fail('No request may start when the reservation used the window'), {
    now: () => now, deadline: now + 20, reserve: async () => { now += 20; },
  });
  assert.deepEqual(await overReserve.get(issue), { error: { code: 'timeout' } });
});

test('offline Scout ignores authentication, network dependencies, and wall-clock deadlines', async () => {
  const report = await runScout({ offline: true }, { github: {
    get: async () => assert.fail('Offline GitHub call'), snapshot: () => assert.fail('Offline credential lookup'),
  }, fetch: async () => assert.fail('Offline fetch'), deadlineMs: 0 });
  assert.equal(report.status, 'complete');
  assert.equal(report.githubAuthentication, 'simulated');
});
