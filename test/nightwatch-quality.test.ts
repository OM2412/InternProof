import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { createGitHubMonitor } from '../src/nightwatch/github-monitor.ts';
import type { MonitoringCommand } from '../src/nightwatch/github-monitor.ts';
import { checkCandidateQuality, checkHistoricalPullRequest } from '../src/nightwatch/quality.ts';
import type { CandidatePublication, QualityDependencies } from '../src/nightwatch/quality.ts';
import type { ScoutFetch } from '../src/nightwatch/scout-api.ts';

const gh = 'https://api.github.com';
const sonar = 'https://sonarcloud.io';
const repo = '/repos/OM2412/InternProof';
const project = 'OM2412_InternProof';
const prPath = `${repo}/pulls/31`;
const runsPath = `${repo}/actions/workflows/ci.yml/runs`;
const workflowPath = `${repo}/contents/.github/workflows/ci.yml`;
const jobsPath = `${repo}/actions/runs/101/attempts/2/jobs`;
const gatePath = '/api/qualitygates/project_status';
const issuesPath = '/api/issues/search';
const sha = 'a'.repeat(40);
const baseSha = 'b'.repeat(40);
const newSha = 'c'.repeat(40);
const candidate: CandidatePublication = { branch: 'nightwatch/issue-2', sha, pr: 31,
  url: 'https://github.com/OM2412/InternProof/pull/31' };
const pinnedBlob = 'ddf183762466a64d214cb7bac6d2a51eab549d94';
const remote = { id: 14, full_name: 'OM2412/InternProof' };
const untrusted = 'untrusted-provider-text';
const outsideUrl = `https://example.invalid/${untrusted}`;
const stamp = (s: number) => `2026-03-01T12:00:${String(s).padStart(2, '0')}Z`;
const fixedNow = () => new Date(stamp(30));
const observedAt = '2026-03-01T12:00:30.000Z';
const head = () => ({ ref: candidate.branch, sha, repo: remote });
const base = () => ({ ref: 'main', sha: baseSha, repo: remote });
const pull = () => ({ number: 31, state: 'open', head: head(), base: base(), title: untrusted, html_url: outsideUrl });
const workflow = () => ({ type: 'file', path: '.github/workflows/ci.yml', sha: pinnedBlob,
  download_url: outsideUrl, content: untrusted });
const run = () => ({ id: 101, run_attempt: 2, event: 'pull_request', path: '.github/workflows/ci.yml', head_sha: sha,
  head_branch: candidate.branch, repository: remote, head_repository: remote,
  pull_requests: [{ number: 31, base: base(), head: head() }], status: 'completed', conclusion: 'success',
  created_at: stamp(1), updated_at: stamp(25), jobs_url: outsideUrl });
const stepNames = ['Check out source and history', 'Set up Node.js 24', 'Install locked dependencies', 'Typecheck',
  'Run tests and generate LCOV coverage', 'Build', 'Require a coverage report', 'Authenticate to SonarQube with OIDC',
  'Scan and wait for the quality gate', 'Explain fork pull request analysis'];
const steps = () => [
  { name: 'Set up job', number: 1, status: 'completed', conclusion: 'success', started_at: stamp(2), completed_at: stamp(3) },
  ...stepNames.map((name, index) => ({ name, number: index + 2, status: 'completed',
    conclusion: index === 9 ? 'skipped' : 'success', started_at: index === 9 ? null : stamp(index * 2 + 3),
    completed_at: index === 9 ? null : stamp(index * 2 + 4) })),
  { name: untrusted, number: 30, status: 'completed', conclusion: 'success', started_at: stamp(23), completed_at: stamp(24) },
];
const job = () => ({ id: 171, run_id: 101, run_attempt: 2, head_sha: sha, name: 'Typecheck, tests, build and SonarQube',
  status: 'completed', conclusion: 'success', started_at: stamp(2), completed_at: stamp(24), steps: steps(),
  check_run_url: outsideUrl, html_url: outsideUrl });
const list = (field: string, ...rows: unknown[]) => Response.json({ total_count: rows.length, [field]: rows });
const gate = (status = 'OK') => Response.json({ projectStatus: { status, conditions: [{ message: untrusted }] } });
const finding = (key = 'real-key') => ({ key, severity: 'MAJOR', rule: 'typescript:S1234',
  component: `${project}:src/index.ts`, line: 12, message: untrusted, url: outsideUrl });
const page = (issues: unknown[] = [], pageIndex = 1, pageSize = 50, total = issues.length) =>
  Response.json({ paging: { pageIndex, pageSize, total }, issues });

type Route = (url: URL, occurrence: number) => Response | Promise<Response>;
function fixture(overrides: Record<string, Route> = {}) {
  const calls: { url: URL; init: RequestInit }[] = [];
  const counts = new Map<string, number>();
  const fetch: ScoutFetch = async (url, init) => {
    calls.push({ url: new URL(url), init });
    const count = (counts.get(url.pathname) ?? 0) + 1;
    counts.set(url.pathname, count);
    if (Object.hasOwn(overrides, url.pathname)) return overrides[url.pathname](url, count);
    switch (url.pathname) {
      case prPath: return Response.json(pull());
      case runsPath: return list('workflow_runs', run());
      case workflowPath: return Response.json(workflow());
      case jobsPath: return list('jobs', job());
      case gatePath: return gate();
      case issuesPath: return page();
      default: throw new Error(`unexpected request ${url.href}`);
    }
  };
  return { calls, fetch, check: (publication = candidate, options: Omit<QualityDependencies, 'fetch' | 'now'> = {}) =>
    checkCandidateQuality(publication, { ...options, fetch, now: fixedNow }) };
}

const paths = (value: ReturnType<typeof fixture>) => value.calls.map(({ url }) => url.pathname);
const sonarCalled = (value: ReturnType<typeof fixture>) => value.calls.some(({ url }) => url.origin === sonar);

test('reviewed workflow blob is the checked-in workflow contract', async () => {
  const local = await readFile(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
  const content = local.replace(/\r\n/gu, '\n');
  const gitBlob = createHash('sha1').update(`blob ${Buffer.byteLength(content)}\0`).update(content).digest('hex');
  assert.equal(gitBlob, pinnedBlob, 'review the workflow and update the monitor pin/step contract together');
});

test('passes only after checked exact-head CI, official PR gate, empty findings, and unchanged head/run', async () => {
  const monitor = fixture();
  const result = await monitor.check();
  assert.equal(result.status, 'passed');
  assert.equal(result.reason, 'exact-head-verified');
  assert.deepEqual(result.evidence.head, { pr: 31, url: candidate.url, branch: candidate.branch, sha, base: 'main',
    baseSha, repository: 'OM2412/InternProof', observedAt });
  assert.deepEqual(result.evidence.finalHead, result.evidence.head);
  assert.equal(result.evidence.ci?.workflowVerified, true);
  assert.deepEqual(result.evidence.ci?.run, { id: 101, attempt: 2,
    url: 'https://github.com/OM2412/InternProof/actions/runs/101/attempts/2', workflow: '.github/workflows/ci.yml',
    event: 'pull_request', headSha: sha, baseSha, status: 'completed', conclusion: 'success',
    createdAt: '2026-03-01T12:00:01.000Z', updatedAt: '2026-03-01T12:00:25.000Z' });
  assert.equal(result.evidence.ci?.job?.url, 'https://github.com/OM2412/InternProof/actions/runs/101/job/171');
  assert.deepEqual(result.evidence.ci?.job?.steps.map(({ name, conclusion }) => [name, conclusion]),
    stepNames.map((name, index) => [name, index === 9 ? 'skipped' : 'success']));
  assert.deepEqual(result.evidence.sonar, { projectKey: project, pullRequest: 31,
    url: `${sonar}/project/overview?id=${project}&pullRequest=31`, gateObservedAt: observedAt,
    gate: { status: 'complete', gate: 'OK' }, correlation: 'trusted-ci-scan-and-wait',
    issues: { status: 'complete', pagesRead: 1, totalReported: 0, errors: [], observedAt } });
  assert.deepEqual(result.findings, []);
  assert.doesNotMatch(JSON.stringify(result), new RegExp(untrusted, 'u'));
  const expected = [prPath, runsPath, workflowPath, workflowPath, jobsPath, gatePath, issuesPath, runsPath, prPath];
  assert.deepEqual(paths(monitor), expected);
  assert.deepEqual(monitor.calls.map(({ url }) => url.origin), expected.map((path) => path.startsWith(repo) ? gh : sonar));
  const queries = monitor.calls.map(({ url }) => Object.fromEntries(url.searchParams));
  assert.deepEqual(queries[1], { head_sha: sha, event: 'pull_request', branch: candidate.branch, per_page: '20' });
  assert.deepEqual(queries.slice(2, 4), [{ ref: sha }, { ref: baseSha }]);
  assert.deepEqual(queries[5], { projectKey: project, pullRequest: '31' });
  assert.deepEqual(queries[6], { componentKeys: project, pullRequest: '31', resolved: 'false', p: '1', ps: '50' });
  for (const { init } of monitor.calls) {
    assert.equal(init.method, 'GET');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'manual');
    assert.equal(init.cache, 'no-store');
    assert.equal(init.body, undefined);
    assert.equal(new Headers(init.headers).has('authorization'), false);
    assert.equal(new Headers(init.headers).has('cookie'), false);
  }
});

function authenticatedFixture(routes: ReturnType<typeof fixture>) {
  const endpoints: string[] = [];
  const runGh: MonitoringCommand = async (_file, args) => {
    assert.deepEqual(args.slice(3, 6), ['--method', 'GET', '--include']);
    const endpoint = args.at(-1)!;
    endpoints.push(endpoint);
    const response = endpoint === 'user' ? Response.json({ login: 'OM2412' }) :
      await routes.fetch(new URL(`/${endpoint}`, gh), {});
    return { ok: response.ok, stdout: Buffer.from(`HTTP/2.0 ${response.status} status\n\n${await response.text()}`) };
  };
  const fetchSonar: ScoutFetch = (url, init) => {
    assert.equal(url.origin, sonar);
    assert.equal(init.credentials, 'omit');
    assert.equal(new Headers(init.headers).has('authorization'), false);
    return routes.fetch(url, init);
  };
  const github = createGitHubMonitor({ cwd: process.cwd(), command: 'fake-gh', run: runGh });
  return { endpoints, deps: { github, fetch: fetchSonar, now: fixedNow } };
}

test('authenticated Guardian passes the unchanged exact-head contract without authenticating to Sonar', async () => {
  const routes = fixture();
  const { endpoints, deps } = authenticatedFixture(routes);
  const report = await checkCandidateQuality(candidate, { ...deps, baseSha });
  assert.equal(report.status, 'passed');
  assert.equal(report.evidence.githubAuthentication, 'authenticated');
  assert.equal(report.evidence.finalHead?.sha, sha);
  assert.equal(report.evidence.ci?.run.baseSha, baseSha);
  assert.equal(endpoints.filter((path) => path === 'user').length, 1);
  assert.equal(endpoints.length, 8);
  assert.doesNotMatch(JSON.stringify(report), new RegExp(untrusted, 'u'));
});

test('historical Guardian exercise pins the run base separately and does not change candidate promotion', async () => {
  const prSeven = '/repos/OM2412/InternProof/pulls/7';
  const routes = fixture({ [prSeven]: () => Response.json({ ...pull(), number: 7, base: { ...base(), sha: newSha } }),
    [runsPath]: () => list('workflow_runs', { ...run(), pull_requests: [{ number: 7, base: base(), head: head() }] }) });
  const { deps } = authenticatedFixture(routes);
  const result = await checkHistoricalPullRequest(7, deps);
  assert.equal(result.status, 'passed');
  assert.ok('quality' in result);
  assert.equal(result.baseSha, newSha);
  assert.equal(result.historicalBaseSha, baseSha);
  assert.equal(result.quality.evidence.finalHead?.sha, sha);
  const production = await checkCandidateQuality({ ...candidate, pr: 7, url: 'https://github.com/OM2412/InternProof/pull/7' },
    { ...deps, baseSha: newSha });
  assert.equal(production.status, 'failed');
  assert.equal(production.reason, 'base-changed');
});

test('never calls a provider for invalid publication identity', async () => {
  const monitor = fixture();
  for (const update of [{ sha: `${sha}\n` }, { branch: 'main' }, { branch: 'bad/../branch' }, { branch: 'bad\n' },
    { pr: 0 }, { pr: 32 }, { url: outsideUrl }]) {
    const result = await monitor.check({ ...candidate, ...update });
    assert.equal(result.status, 'failed');
    assert.equal(result.reason, 'invalid-candidate');
  }
  assert.deepEqual(monitor.calls, []);
});

test('rejects a changed, closed, fork, or non-main PR before selecting CI', async () => {
  for (const [value, reason] of [
    [{ ...pull(), head: { ...head(), sha: newSha } }, 'head-changed'],
    [{ ...pull(), head: { ...head(), ref: 'other' } }, 'head-changed'],
    [{ ...pull(), state: 'closed' }, 'pr-closed'],
    [{ ...pull(), base: { ...base(), ref: 'release' } }, 'untrusted-pr'],
    [{ ...pull(), head: { ...head(), repo: { ...remote, full_name: 'someone/InternProof' } } }, 'untrusted-pr'],
    [{ ...pull(), head: { ...head(), repo: null } }, 'untrusted-pr'],
    [{ ...pull(), base: { ...base(), repo: { ...remote, id: 99 } } }, 'untrusted-pr'],
  ] as const) {
    const monitor = fixture({ [prPath]: () => Response.json(value) });
    const result = await monitor.check();
    assert.equal(result.status, 'failed');
    assert.equal(result.reason, reason);
    assert.deepEqual(paths(monitor), [prPath]);
  }
});

test('an explicit same-repo base branch and commit must match PR and run before observing Sonar', async () => {
  const baseBranch = 'release/test';
  const releaseBase = { ...base(), ref: baseBranch };
  const pullForRelease = { ...pull(), base: releaseBase };
  const runForRelease = (base = releaseBase) => ({ ...run(), pull_requests: [{ number: 31, base, head: head() }] });
  const routes = { [prPath]: () => Response.json(pullForRelease), [runsPath]: () => list('workflow_runs', runForRelease()) };
  const options = { baseBranch, baseSha };
  const defaultBase = fixture(routes);
  assert.equal((await defaultBase.check()).reason, 'untrusted-pr');
  const explicit = fixture(routes);
  assert.equal((await explicit.check(candidate, options)).status, 'passed');
  const wrongHeadBase = fixture(routes);
  assert.equal((await wrongHeadBase.check(candidate, { ...options, baseSha: newSha })).reason, 'base-changed');
  const wrongCiBase = fixture({ ...routes, [runsPath]: () => list('workflow_runs', runForRelease({ ...releaseBase, sha: newSha })) });
  assert.equal((await wrongCiBase.check(candidate, options)).reason, 'base-changed');
  const wrongCiBaseBranch = fixture({ ...routes, [runsPath]: () => list('workflow_runs', runForRelease(base())) });
  assert.equal((await wrongCiBaseBranch.check(candidate, options)).evidence.readError?.code, 'invalid-response');
  const moved = fixture({ ...routes, [prPath]: (_url, call) => Response.json(call === 1 ? pullForRelease :
    { ...pullForRelease, base: { ...releaseBase, sha: newSha } }) });
  assert.equal((await moved.check(candidate, options)).reason, 'base-changed');
  const badConfig = fixture();
  assert.equal((await badConfig.check(candidate, { baseBranch: 'refs/../main' })).reason, 'invalid-trust-config');
  assert.equal(badConfig.calls.length, 0);
  assert.ok([wrongHeadBase, wrongCiBase, wrongCiBaseBranch].every((monitor) => !sonarCalled(monitor)));
});

test('missing CI and a newer in-progress run stay pending without consulting stale green Sonar', async () => {
  for (const [runs, reason] of [
    [[], 'ci-not-found'],
    [[run(), { ...run(), id: 102, created_at: stamp(2), status: 'queued', conclusion: null }], 'ci-in-progress'],
  ] as const) {
    const monitor = fixture({ [runsPath]: () => list('workflow_runs', ...runs) });
    const result = await monitor.check();
    assert.equal(result.status, 'pending');
    assert.equal(result.reason, reason);
    assert.deepEqual(paths(monitor), [prPath, runsPath]);
  }
});

test('requires matching workflow path, event, sha, branch, trusted repositories and PR association', async () => {
  const forWrongBase = { number: 31, base: { ...base(), repo: { id: 99 } }, head: head() };
  for (const update of [{ event: 'push' }, { path: '.github/workflows/other.yml' }, { head_sha: newSha },
    { head_branch: 'other' }, { pull_requests: [] }, { pull_requests: [forWrongBase] },
    { pull_requests: [{ number: 32, base: base(), head: head() }] }, { head_repository: { ...remote, id: 99 } }]) {
    const monitor = fixture({ [runsPath]: () => list('workflow_runs', { ...run(), ...update }) });
    const result = await monitor.check();
    assert.equal(result.status, 'needs-review');
    assert.deepEqual(result.evidence.readError, { source: 'github', stage: 'run', code: 'invalid-response' });
    assert.equal(sonarCalled(monitor), false);
  }
});

test('requires the pinned workflow content at both historical refs, not just spoofable step names', async () => {
  for (const wrongRef of [sha, baseSha]) {
    const monitor = fixture({ [workflowPath]: (url) => Response.json({ ...workflow(),
      sha: url.searchParams.get('ref') === wrongRef ? newSha : pinnedBlob }) });
    const result = await monitor.check();
    assert.equal(result.status, 'failed');
    assert.equal(result.reason, 'untrusted-workflow');
    assert.equal(sonarCalled(monitor), false);
  }
});

test('a failed latest workflow stays failed despite an older success and green Sonar snapshot', async () => {
  const failed = { ...run(), conclusion: 'failure' };
  const older = { ...run(), id: 99, created_at: stamp(0) };
  const failingSteps = steps().map((step) => step.name === stepNames[8] ? { ...step, conclusion: 'failure' } : step);
  const monitor = fixture({ [runsPath]: () => list('workflow_runs', older, failed),
    [jobsPath]: () => list('jobs', { ...job(), conclusion: 'failure', steps: failingSteps }),
    [issuesPath]: () => page([finding()]) });
  const result = await monitor.check();
  assert.equal(result.status, 'failed');
  assert.equal(result.reason, 'ci-failed');
  assert.equal(result.evidence.ci?.run.id, failed.id);
  assert.equal(result.evidence.ci?.job?.steps.find(({ name }) => name === stepNames[8])?.conclusion, 'failure');
  assert.equal(result.evidence.sonar?.correlation, 'pr-snapshot-only');
  assert.equal(result.findings[0]?.disposition, 'needs-review');
  assert.equal(paths(monitor).at(-1), prPath);
});

test('rejects a successful-looking run with incomplete, stale or mismatched job/step evidence', async () => {
  const alterStep = (index: number, update: object) => steps().map((step) =>
    step.name === stepNames[index] ? { ...step, ...update } : step);
  for (const response of [() => list('jobs'), () => list('jobs', job(), { ...job(), id: 172 }),
    () => list('jobs', { ...job(), run_id: 100 }), () => list('jobs', { ...job(), run_attempt: 1 }),
    () => list('jobs', { ...job(), head_sha: newSha }), () => list('jobs', { ...job(), name: 'Other workflow job' }),
    () => list('jobs', { ...job(), completed_at: stamp(1) }),
    () => list('jobs', { ...job(), steps: steps().filter(({ name }) => name !== stepNames[8]) }),
    () => list('jobs', { ...job(), steps: alterStep(8, { conclusion: 'skipped' }) }),
    () => list('jobs', { ...job(), steps: alterStep(8, { started_at: null, completed_at: null }) }),
    () => list('jobs', { ...job(), steps: alterStep(8, { started_at: stamp(2), completed_at: stamp(4) }) }),
    () => list('jobs', { ...job(), steps: alterStep(8, { number: 100 }) }),
    () => list('jobs', { ...job(), steps: alterStep(9, { conclusion: 'success' }) }),
  ]) {
    const monitor = fixture({ [jobsPath]: response });
    const result = await monitor.check();
    assert.equal(result.status, 'needs-review');
    assert.equal(sonarCalled(monitor), false);
  }
});

test('requires the official PR gate to be independently available and green', async () => {
  for (const [response, status, reason] of [
    [() => gate('ERROR'), 'failed', 'sonar-gate-failed'],
    [() => gate('WARN'), 'failed', 'sonar-gate-failed'],
    [() => gate('NONE'), 'needs-review', 'sonar-gate-unavailable'],
    [() => gate(untrusted), 'needs-review', 'sonar-gate-unavailable'],
    [() => new Response(untrusted, { status: 404 }), 'needs-review', 'sonar-gate-unavailable'],
  ] as const) {
    const monitor = fixture({ [gatePath]: response, [issuesPath]: () => page([finding()]) });
    const result = await monitor.check();
    assert.equal(result.status, status);
    assert.equal(result.reason, reason);
    assert.equal(paths(monitor).includes(issuesPath), true);
    assert.equal(paths(monitor).at(-1), prPath);
    assert.deepEqual(result.findings.map(({ disposition, key }) => [disposition, key]), [['needs-review', 'real-key']]);
    assert.doesNotMatch(JSON.stringify(result), new RegExp(untrusted, 'u'));
  }
});

test('Sonar throttling is sanitized, stops requests to that host, and does not erase established CI failure', async () => {
  const monitor = fixture({ [runsPath]: () => list('workflow_runs', { ...run(), conclusion: 'failure' }),
    [jobsPath]: () => list('jobs', { ...job(), conclusion: 'failure' }),
    [gatePath]: () => new Response(untrusted, { status: 429, headers: { 'retry-after': untrusted } }) });
  const result = await monitor.check();
  assert.equal(result.status, 'failed');
  assert.equal(result.reason, 'ci-failed');
  assert.deepEqual(result.evidence.sonar?.gate, { status: 'unavailable', error: { code: 'rate-limited', httpStatus: 429 } });
  assert.deepEqual(result.evidence.sonar?.issues?.errors, [{ code: 'rate-limited', page: 1 }]);
  assert.equal(paths(monitor).includes(issuesPath), false);
  assert.doesNotMatch(JSON.stringify(result), new RegExp(untrusted, 'u'));
});

test('normalizes actual PR Sonar findings to needs-review and does not advance on incomplete pages', async () => {
  const monitor = fixture({ [issuesPath]: (url) => page([finding(`issue-${url.searchParams.get('p')}`)],
    Number(url.searchParams.get('p')), 1, 2) });
  const report = await monitor.check();
  assert.equal(report.status, 'needs-review');
  assert.equal(report.reason, 'sonar-findings');
  assert.deepEqual(report.findings, [1, 2].map((number) => ({ source: 'sonarcloud', key: `issue-${number}`, severity: 'MAJOR',
    rule: 'typescript:S1234', component: `${project}:src/index.ts`, line: 12, disposition: 'needs-review' })));
  assert.deepEqual(report.evidence.sonar?.issues, { status: 'complete', pagesRead: 2, totalReported: 2, errors: [], observedAt });
  assert.doesNotMatch(JSON.stringify(report), new RegExp(untrusted, 'u'));
  const partial = fixture({ [issuesPath]: (_url, call) => page([finding(`issue-${call}`)], call, 1, 10) });
  const partialResult = await partial.check();
  assert.equal(partialResult.status, 'needs-review');
  assert.equal(partialResult.reason, 'sonar-findings-incomplete');
  assert.deepEqual(partialResult.evidence.sonar?.issues?.errors, [{ code: 'page-limit', page: 5 }]);
  assert.equal(partialResult.findings.length, 5);
  const invalid = fixture({ [issuesPath]: () => page([{ ...finding(), component: 'other:src/index.ts' }]) });
  const invalidResult = await invalid.check();
  assert.equal(invalidResult.reason, 'sonar-findings-incomplete');
  assert.deepEqual(invalidResult.findings, []);
});

test('suppresses findings if the PR head or selected CI attempt changes during the observation', async () => {
  const issues = { [issuesPath]: () => page([finding()]) };
  const changed = fixture({ ...issues, [prPath]: (_url, call) => Response.json(call === 1 ? pull() :
    { ...pull(), head: { ...head(), sha: newSha } }) });
  const changedResult = await changed.check();
  assert.equal(changedResult.status, 'failed');
  assert.equal(changedResult.reason, 'head-changed');
  assert.equal(changedResult.evidence.finalHead, undefined);
  assert.deepEqual(changedResult.findings, []);
  const retry = fixture({ ...issues, [runsPath]: (_url, call) => list('workflow_runs',
    call === 1 ? run() : { ...run(), run_attempt: 3, status: 'queued', conclusion: null }) });
  const retryResult = await retry.check();
  assert.equal(retryResult.status, 'pending');
  assert.equal(retryResult.reason, 'ci-changed');
  assert.deepEqual(retryResult.findings, []);
  assert.equal(paths(retry).at(-1), prPath);
  const unreadable = fixture({ ...issues, [prPath]: (_url, call) => call === 1 ? Response.json(pull()) :
    new Response(null, { status: 503 }) });
  const unknown = await unreadable.check();
  assert.equal(unknown.status, 'needs-review');
  assert.deepEqual(unknown.evidence.readError, { source: 'github', stage: 'final-head', code: 'http-error', httpStatus: 503 });
  assert.deepEqual(unknown.findings, []);
});

test('GitHub reads reject redirects, malformed identity/JSON, rate limits, and truncated pages', async () => {
  for (const [stage, path, response, error] of [
    ['head', prPath, () => new Response(null, { status: 301, headers: { location: outsideUrl } }), { code: 'redirect' }],
    ['head', prPath, () => new Response(untrusted), { code: 'invalid-json' }],
    ['head', prPath, () => Response.json({ ...pull(), number: 99 }), { code: 'invalid-response' }],
    ['head', prPath, () => new Response(null, { status: 429 }), { code: 'rate-limited', httpStatus: 429 }],
    ['run', runsPath, () => Response.json({ total_count: 21, workflow_runs: [run()] }, { headers: { link: outsideUrl } }),
      { code: 'page-limit' }],
    ['run', runsPath, () => Response.json({ total_count: 0, workflow_runs: [run()] }), { code: 'invalid-response' }],
  ] as const) {
    const monitor = fixture({ [path]: response });
    const result = await monitor.check();
    assert.equal(result.status, 'needs-review');
    assert.deepEqual(result.evidence.readError, { source: 'github', stage, ...error });
    assert.equal(monitor.calls.length, stage === 'head' ? 1 : 2);
    assert.doesNotMatch(JSON.stringify(result), new RegExp(untrusted, 'u'));
  }
});

test('GitHub deadlines and declared/streamed response bounds fail closed with cancellation', async () => {
  let cancelled = 0;
  const stalled = fixture({ [prPath]: () => new Response(new ReadableStream({ cancel() { cancelled++; } })) });
  assert.equal((await stalled.check(candidate, { timeoutMs: 30 })).evidence.readError?.code, 'timeout');
  assert.equal(stalled.calls[0].init.signal?.aborted, true);
  for (const size of ['262145', '1']) {
    const oversize = fixture({ [prPath]: () => new Response(new ReadableStream({
      start(controller) { controller.enqueue(new Uint8Array(262_145)); }, cancel() { cancelled++; },
    }), { headers: { 'content-length': size } }) });
    assert.equal((await oversize.check()).evidence.readError?.code, 'response-too-large');
  }
  assert.equal(cancelled, 3);
});