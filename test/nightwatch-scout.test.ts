import assert from 'node:assert/strict';
import { test } from 'node:test';
import { intake, supportedIssueNumbers } from '../src/nightwatch/issue.ts';
import { scoutSources } from '../src/nightwatch/scout-api.ts';
import type { ScoutFetch } from '../src/nightwatch/scout-api.ts';
import { parseScoutArgs } from '../src/nightwatch/scout-cli.ts';
import { runScout } from '../src/nightwatch/scout.ts';

const secret = 'untrusted-remote-sentinel';
const main = { branch: 'main' } as const;
const fixedNow = () => new Date('2026-01-10T12:34:56.789Z');
const githubUrl = 'https://api.github.com/repos/OM2412/InternProof/issues/';
const gatePath = '/api/qualitygates/project_status';
const issuesPath = '/api/issues/search';
const sonarUrl = 'https://sonarcloud.io';
const finding = (key = 'issue_key-1') => ({ key, severity: 'MAJOR', rule: 'typescript:S1135',
  component: 'OM2412_InternProof:src/analyze-opportunity.ts', line: 12, message: secret });
const page = (pageIndex: number, pageSize: number, total: number, issues: unknown[]) =>
  Response.json({ paging: { pageIndex, pageSize, total }, issues });
const issueNumber = (url: URL) => Number(url.pathname.split('/').at(-1));
const githubIssue = (number: number, state = 'open') => ({ number, state, body: secret, title: secret,
  html_url: `https://example.invalid/${secret}`, user: { login: secret } });

function fakeFetch(...answers: ((url: URL) => Response | Promise<Response>)[]) {
  const calls: URL[] = [];
  const requests: RequestInit[] = [];
  const fetch: ScoutFetch = async (url, init) => {
    calls.push(new URL(url));
    requests.push(init);
    return answers.shift()?.(url) ?? new Response(null, { status: 599 });
  };
  return { fetch, calls, requests };
}

test('offline Scout runs the real Omega tool workflow with visibly simulated data and no external fetch', async () => {
  const fixture = fakeFetch();
  const report = await runScout({ offline: true, pr: 17 }, { fetch: fixture.fetch, now: fixedNow });
  assert.deepEqual(fixture.calls, []);
  assert.equal(report.mode, 'offline-simulated');
  assert.equal(report.status, 'complete');
  assert.equal(report.startedAt, '2026-01-10T12:34:56.789Z');
  assert.equal(report.finishedAt, report.startedAt);
  assert.deepEqual(report.workflow, { status: 'succeeded',
    completed: ['input', 'github-issues', 'sonar-quality-gate', 'sonar-issues', 'output'] });
  assert.deepEqual(report.sonar.scope, { pullRequest: 17 });
  assert.deepEqual(report.github.issues.map(({ number }) => number), supportedIssueNumbers);
  assert.equal(report.github.issues.at(-1)?.state, 'closed');
  assert.deepEqual(report.sonar.qualityGate, { status: 'complete', gate: 'OK', observedAt: report.finishedAt });
  assert.deepEqual(report.tasks.map(({ eligibility }) => eligibility), ['eligible', 'eligible', 'eligible', 'eligible', 'closed']);
  assert.deepEqual(report.sonar.issues.findings.map(({ disposition, key }) => [disposition, key]),
    [['needs-review', 'simulated-finding']]);
});

test('Scout uses only anonymous fixed GET endpoints and preserves a successful empty main result', async () => {
  const fixture = fakeFetch(...supportedIssueNumbers.map((n) => () => Response.json(githubIssue(n))),
    () => Response.json({ projectStatus: { status: 'OK', conditions: [{ message: secret }] } }),
    () => page(1, 50, 0, []));
  const report = await runScout({}, { fetch: fixture.fetch, now: fixedNow });
  assert.equal(report.mode, 'injected-simulated');
  assert.equal(report.status, 'complete');
  assert.deepEqual(report.sonar.scope, main);
  assert.deepEqual(fixture.calls.map((url) => `${url.origin}${url.pathname}`),
    [...supportedIssueNumbers.map((n) => `${githubUrl}${n}`), `${sonarUrl}${gatePath}`, `${sonarUrl}${issuesPath}`]);
  assert.deepEqual(fixture.calls.slice(0, 5).map(({ search }) => search), ['', '', '', '', '']);
  assert.deepEqual(Object.fromEntries(fixture.calls[5].searchParams), { branch: 'main', projectKey: 'OM2412_InternProof' });
  assert.deepEqual(Object.fromEntries(fixture.calls[6].searchParams),
    { branch: 'main', componentKeys: 'OM2412_InternProof', resolved: 'false', p: '1', ps: '50' });
  for (const request of fixture.requests) {
    assert.equal(request.method, 'GET');
    assert.equal(request.credentials, 'omit');
    assert.equal(request.redirect, 'manual');
    assert.equal(new Headers(request.headers).has('authorization'), false);
    assert.equal(request.body, undefined);
  }
  assert.deepEqual(report.github, { source: 'github', repository: 'OM2412/InternProof', observedAt: report.finishedAt,
    status: 'complete', errors: [], issues: supportedIssueNumbers.map((n) => ({ source: 'github', number: n,
      url: intake(n).url, state: 'open', disposition: 'registered' })) });
  assert.equal(report.sonar.projectKey, 'OM2412_InternProof');
  assert.deepEqual(report.sonar.issues, { status: 'complete', observedAt: report.finishedAt, findings: [], pagesRead: 1,
    totalReported: 0, errors: [] });
  assert.doesNotMatch(JSON.stringify(report), new RegExp(secret, 'u'));
});

test('both PR Sonar requests use pullRequest only and do not fall back to main when unavailable', async () => {
  const fixture = fakeFetch(...supportedIssueNumbers.map((n) => () => n === 4 ? new Response(secret, { status: 502 }) :
    Response.json(githubIssue(n))), () => new Response(secret, { status: 404 }), () => new Response(secret, { status: 404 }));
  const report = await runScout({ pr: 32 }, { fetch: fixture.fetch, now: fixedNow });
  assert.equal(report.status, 'incomplete');
  assert.equal(report.workflow.status, 'succeeded');
  assert.deepEqual(report.sonar.scope, { pullRequest: 32 });
  assert.equal(fixture.calls.length, 7);
  for (const url of fixture.calls.slice(5)) {
    assert.equal(url.searchParams.get('pullRequest'), '32');
    assert.equal(url.searchParams.has('branch'), false);
  }
  assert.deepEqual(report.tasks.find(({ issue }) => issue === 4), { issue: 4, eligibility: 'unknown' });
  assert.deepEqual(report.sonar.qualityGate, { status: 'unavailable', observedAt: report.finishedAt,
    error: { code: 'http-error', httpStatus: 404 } });
  assert.deepEqual(report.sonar.issues, { status: 'unavailable', observedAt: report.finishedAt, findings: [], pagesRead: 0,
    totalReported: null, errors: [{ code: 'http-error', httpStatus: 404, page: 1 }] });
  assert.doesNotMatch(JSON.stringify(report), new RegExp(secret, 'u'));
});

test('GitHub requires the registered numeric ID, a known state, and an issue rather than a PR', async () => {
  const fixture = fakeFetch(() => Response.json(githubIssue(99)), () => Response.json({ number: '3', state: 'open' }),
    () => Response.json({ ...githubIssue(4), pull_request: {} }), () => Response.json(githubIssue(5, secret)),
    (url) => Response.json(githubIssue(issueNumber(url), 'closed')));
  const data = await scoutSources(main, fixture.fetch).githubIssues();
  assert.equal(data.status, 'partial');
  assert.deepEqual(data.issues, [{ source: 'github', number: 6, url: intake(6).url, state: 'closed', disposition: 'registered' }]);
  assert.deepEqual(data.errors, [2, 3, 4, 5].map((issueNumber) => ({ code: 'invalid-response', issueNumber })));
});

test('Sonar strips free text, normalizes project-level line, and rejects malformed or foreign fields', async () => {
  const sample = finding();
  const rows: unknown[] = [sample, { ...sample, key: 'project-only', component: 'OM2412_InternProof', line: null },
    { ...sample, key: `${secret}\n` }, { ...sample, severity: secret }, { ...sample, rule: `typescript:S000\n${secret}` },
    { ...sample, component: `foreign:${secret}.ts` }, { ...sample, component: `OM2412_InternProof:src/../${secret}.ts` },
    { ...sample, component: 'OM2412_InternProof:C:\\fake.ts' }, { ...sample, line: '12' },
    { ...sample, line: -1 }, { ...sample, line: 2_147_483_648 }, null];
  const fixture = fakeFetch(() => page(1, 50, rows.length, rows));
  const data = await scoutSources(main, fixture.fetch).sonarIssues();
  assert.deepEqual(data, { status: 'partial', pagesRead: 1, totalReported: rows.length,
    errors: [{ code: 'invalid-finding', page: 1 }], findings: [
      { source: 'sonarcloud', key: sample.key, severity: sample.severity, rule: sample.rule,
        component: sample.component, line: sample.line, disposition: 'needs-review' },
      { source: 'sonarcloud', key: 'project-only', severity: sample.severity, rule: sample.rule,
        component: 'OM2412_InternProof', line: null, disposition: 'needs-review' },
    ] });
  assert.doesNotMatch(JSON.stringify(data), new RegExp(secret, 'u'));
});

test('Sonar follows consistent pagination, preserving order and absent line', async () => {
  const fixture = fakeFetch(() => page(1, 2, 3, [finding('first'), finding('second')]),
    () => page(2, 2, 3, [{ ...finding('third'), line: undefined }]));
  const data = await scoutSources({ pullRequest: 7 }, fixture.fetch).sonarIssues();
  assert.equal(data.status, 'complete');
  assert.equal(data.totalReported, 3);
  assert.equal(data.pagesRead, 2);
  assert.deepEqual(data.findings.map(({ key, line }) => [key, line]), [['first', 12], ['second', 12], ['third', null]]);
  assert.deepEqual(data.errors, []);
  assert.deepEqual(fixture.calls.map((url) => url.searchParams.get('p')), ['1', '2']);
  assert.ok(fixture.calls.every((url) => url.searchParams.get('ps') === '50' &&
    url.searchParams.get('pullRequest') === '7' && !url.searchParams.has('branch')));
});

test('Sonar does not present malformed, inconsistent, duplicate, or truncated pages as complete', async () => {
  const malformed = fakeFetch(() => Response.json({ paging: { pageIndex: '1', pageSize: 50, total: 0 }, issues: [] }));
  assert.deepEqual(await scoutSources(main, malformed.fetch).sonarIssues(), { status: 'unavailable', findings: [],
    totalReported: null, pagesRead: 0, errors: [{ code: 'invalid-response', page: 1 }] });
  const short = fakeFetch(() => page(1, 50, 1, []));
  assert.equal((await scoutSources(main, short.fetch).sonarIssues()).status, 'unavailable');

  const inconsistent = fakeFetch(() => page(1, 1, 3, [finding()]), () => page(2, 1, 2, [finding('other')]));
  const partial = await scoutSources(main, inconsistent.fetch).sonarIssues();
  assert.equal(partial.status, 'partial');
  assert.deepEqual(partial.findings.map(({ key }) => key), ['issue_key-1']);
  assert.equal(partial.totalReported, 3);
  assert.deepEqual(partial.errors, [{ code: 'invalid-response', page: 2 }]);

  const interrupted = fakeFetch(() => page(1, 1, 2, [finding()]), () => new Response(secret, { status: 503 }));
  const interruptedScan = await scoutSources(main, interrupted.fetch).sonarIssues();
  assert.equal(interruptedScan.status, 'partial');
  assert.equal(interruptedScan.pagesRead, 1);
  assert.equal(interruptedScan.findings.length, 1);
  assert.deepEqual(interruptedScan.errors, [{ code: 'http-error', httpStatus: 503, page: 2 }]);

  const repeated = fakeFetch(() => page(1, 1, 2, [finding()]), () => page(2, 1, 2, [finding()]));
  const duplicate = await scoutSources(main, repeated.fetch).sonarIssues();
  assert.equal(duplicate.status, 'partial');
  assert.equal(duplicate.findings.length, 1);
  assert.deepEqual(duplicate.errors, [{ code: 'duplicate-finding', page: 2 }]);

  const limited = fakeFetch(...Array.from({ length: 7 }, (_, index) =>
    () => page(index + 1, 1, 7, [finding(`key-${index}`)])));
  const capped = await scoutSources(main, limited.fetch).sonarIssues();
  assert.equal(capped.status, 'partial');
  assert.equal(capped.totalReported, 7);
  assert.equal(capped.findings.length, 5);
  assert.equal(limited.calls.length, 5);
  assert.deepEqual(capped.errors, [{ code: 'page-limit', page: 5 }]);
});

test('a red gate is a valid observation; a missing or invalid gate is unavailable', async () => {
  const fixture = fakeFetch(...['ERROR', 'WARN', 'NONE', secret].map((status) =>
    () => Response.json({ projectStatus: { status } })));
  const { qualityGate } = scoutSources(main, fixture.fetch);
  for (const gate of ['ERROR', 'WARN']) assert.deepEqual(await qualityGate(), { status: 'complete', gate });
  assert.deepEqual(await qualityGate(), { status: 'unavailable', error: { code: 'no-quality-gate' } });
  assert.deepEqual(await qualityGate(), { status: 'unavailable', error: { code: 'invalid-response' } });
});

test('JSON, transport, HTTP and redirect failures have stable errors without remote content', async () => {
  const fixture = fakeFetch(() => new Response(`not-json-${secret}`), () => new Response(Uint8Array.of(0xff)),
    () => { throw new Error(secret); }, () => new Response(secret, { status: 503 }),
    () => new Response(secret, { status: 302, headers: { location: `https://example.invalid/${secret}` } }));
  const { qualityGate } = scoutSources(main, fixture.fetch);
  for (const error of [{ code: 'invalid-json' }, { code: 'invalid-json' }, { code: 'request-failed' },
    { code: 'http-error', httpStatus: 503 }, { code: 'redirect' }]) {
    assert.deepEqual(await qualityGate(), { status: 'unavailable', error });
  }
  assert.equal(fixture.calls.length, 5);
  assert.ok(fixture.calls.every((url) => url.origin === sonarUrl && url.pathname === gatePath));
});

test('both declared and actual streamed response byte limits are enforced and cancel the body', async () => {
  let cancellations = 0;
  const oversize = { status: 'unavailable', error: { code: 'response-too-large' } };
  const fixture = fakeFetch(() => new Response(new ReadableStream({ cancel() { cancellations++; } }),
    { headers: { 'content-length': '262145' } }), () => new Response(new ReadableStream({
    start(controller) { controller.enqueue(new Uint8Array(256 * 1024)); controller.enqueue(Uint8Array.of(0)); },
    cancel() { cancellations++; },
  }), { headers: { 'content-length': '1' } }));
  const { qualityGate } = scoutSources(main, fixture.fetch);
  assert.deepEqual(await qualityGate(), oversize);
  assert.deepEqual(await qualityGate(), oversize);
  assert.equal(cancellations, 2);
});

test('the request deadline covers both fetch and a stalled response body', async () => {
  let bodyCancelled = false;
  const fixture = fakeFetch(() => new Promise<never>(() => {}), () => new Response(new ReadableStream({
    start(controller) { controller.enqueue(Uint8Array.of(123)); },
    cancel() { bodyCancelled = true; },
  })));
  const { qualityGate } = scoutSources(main, fixture.fetch, 50);
  const timeout = { status: 'unavailable', error: { code: 'timeout' } };
  assert.deepEqual(await qualityGate(), timeout);
  assert.deepEqual(await qualityGate(), timeout);
  assert.ok(fixture.requests.every(({ signal }) => signal?.aborted));
  assert.equal(bodyCancelled, true);
});

test('rate limits stop further requests to that source, without waiting, retrying or blocking another source', async () => {
  const fixture = fakeFetch(() => new Response(secret, { status: 403, headers: { 'x-ratelimit-remaining': '0' } }),
    () => new Response(secret, { status: 429, headers: { 'retry-after': '99999999' } }));
  const sources = scoutSources(main, fixture.fetch);
  const github = await sources.githubIssues();
  assert.equal(github.status, 'unavailable');
  assert.deepEqual(github.errors, [{ code: 'rate-limited', httpStatus: 403, issueNumber: 2 },
    ...[3, 4, 5, 6].map((issueNumber) => ({ code: 'rate-limited', issueNumber }))]);
  assert.deepEqual(await sources.qualityGate(), { status: 'unavailable', error: { code: 'rate-limited', httpStatus: 429 } });
  assert.deepEqual((await sources.sonarIssues()).errors, [{ code: 'rate-limited', page: 1 }]);
  assert.deepEqual(fixture.calls.map((url) => `${url.origin}${url.pathname}`), [`${githubUrl}2`, `${sonarUrl}${gatePath}`]);

  const last = fakeFetch(() => Response.json(githubIssue(2), { headers: { 'x-ratelimit-remaining': '0' } }));
  const partial = await scoutSources(main, last.fetch).githubIssues();
  assert.equal(partial.status, 'partial');
  assert.deepEqual(partial.issues.map(({ number }) => number), [2]);
  assert.equal(last.calls.length, 1);
});

test('CLI accepts only offline and an optional positive PR number, with no duplicate or extra arguments', async () => {
  assert.deepEqual(parseScoutArgs([]), {});
  assert.deepEqual(parseScoutArgs(['--offline']), { offline: true });
  assert.deepEqual(parseScoutArgs(['--pr', '13']), { pr: 13 });
  assert.deepEqual(parseScoutArgs(['--offline', '--pr', '13']), { offline: true, pr: 13 });
  assert.deepEqual(parseScoutArgs(['--pr', '13', '--offline']), { offline: true, pr: 13 });
  for (const args of [['--pr'], ['--pr', '0'], ['--pr', '-1'], ['--pr', '+1'], ['--pr', '1.0'], ['--pr', '1\n'],
    ['--pr', '1e2'], ['--pr', '9007199254740992'], ['--pr', '2', '--pr', '3'], ['--offline', '--offline'],
    ['--branch', 'other'], ['https://example.invalid']]) assert.equal(parseScoutArgs(args), undefined);
  const fixture = fakeFetch();
  await assert.rejects(runScout({ pr: Number.NaN }, { fetch: fixture.fetch }), { message: 'invalid-pull-request' });
  assert.deepEqual(fixture.calls, []);
});
