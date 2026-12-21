import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { analyzeOpportunity } from '../src/analyze-opportunity.ts';
import { committedAnalyzerProbe } from '../src/nightwatch/analyzer-probe.ts';
import type { Fixture } from '../src/nightwatch/issue.ts';
import { issue2NegativeCases } from '../src/nightwatch/issue-2-feedback.ts';
import { analyzerPath, intake, issue2, issue2Cases, regressionPath, supportedIssueNumbers, taskRegistry } from '../src/nightwatch/issue.ts';
import { childEnv } from '../src/nightwatch/safety.ts';
import { omegaTriage, parseDecision } from '../src/nightwatch/triage.ts';
import { assertIssueResults, assertNoUnrelatedRegressions, otherTaskFixtures, verifyCandidate } from '../src/nightwatch/verify.ts';
import { tirionArgs } from '../src/nightwatch/worker.ts';
import { assertChangedFiles, checkoutPaths, Git, restoreCheckouts, stageCandidate } from '../src/nightwatch/worktree.ts';
import type { Checkouts } from '../src/nightwatch/worktree.ts';

const baselineProbe = async (_directory: string, cases: readonly Fixture[]) => JSON.stringify(cases.map(({ input }) => analyzeOpportunity(input)));

const allowed = ` M ${analyzerPath}\0?? ${regressionPath}\0`;
const originals = [
  'Congratulations! You have been shortlisted for the internship. Please pay ₹499 to confirm your seat.',
  'You are selected for our internship. After orientation, you must pay ₹899 to receive the offer letter.',
];
const expectedInputs = [...originals, ...['\n', '\r\n'].flatMap((eol) => originals.map((input) =>
  input.replace(/internship\. /u, `internship.${eol}`)))];
const probeResults = [[63, 78], [56, 73], [63, 78], [56, 73], [64, 79], [57, 74]].map(([start, end], i) => ({
  kind: 'payment demand', explanation: 'synthetic explanation',
  evidence: { text: i % 2 === 0 ? 'Please pay ₹499' : 'you must pay ₹899', start, end },
}));

const negativeInputs = issue2NegativeCases.map(({ input }) => input);
function simulatedEvidence(input: string, text: string | null) {
  if (text === null) return null;
  const start = input.indexOf(text);
  return { start, end: start + text.length, text };
}
const negativeResults = issue2NegativeCases.map(({ input, evidence, expectedKind }) => ({
  kind: String(expectedKind), evidence: simulatedEvidence(input, evidence), explanation: 'synthetic explanation',
}));
const unrelated = otherTaskFixtures(2);
const unrelatedResults = unrelated.map(({ input, expectedKind, evidence }) => ({
  kind: expectedKind, evidence: simulatedEvidence(input, evidence), explanation: 'synthetic explanation',
}));
const unrelatedInputs = JSON.stringify(unrelated.map(({ input }) => input));

test('the feedback suite retains the shuttle-bus reproduction outside positive intake', () => {
  assert.ok(negativeInputs.includes('You are selected for our internship. Please pay ₹499 to confirm your seat on the shuttle bus.'));
  assert.ok(negativeInputs.length >= 3);
  assert.ok(negativeInputs.every((input) => !expectedInputs.some((positive) => positive === input)));
});

async function temporary(t: TestContext): Promise<string> {
  const root = await mkdtemp(join(process.env.NIGHTWATCH_TEST_SCRATCH ?? tmpdir(), 'nightwatch-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

test('intake and the triage envelope reject unsupported issues and untrusted fields', () => {
  for (const number of [1, 7, -1, 2.5, NaN]) assert.throws(() => intake(number), { code: 'unsupported-issue' });
  assert.equal(parseDecision(' { "decision": "repair" }\n'), 'repair');
  assert.equal(parseDecision('{"decision":"decline"}'), 'decline');
  for (const raw of ['', 'null', '[]', '```json\n{"decision":"repair"}\n```',
    '{"decision":"repair","command":"git push"}', '{"decision":"repair","decision":"decline"}',
    '{"decision":false}', '{"decision":"refactor"}', '\u00a0{"decision":"repair"}', ' '.repeat(129)]) {
    assert.throws(() => parseDecision(raw), { code: 'malformed-triage' });
  }
});

test('all five trusted tasks expose immutable fixtures and distinct test paths', () => {
  assert.deepEqual(supportedIssueNumbers, [2, 3, 4, 5, 6]);
  assert.ok(Object.isFrozen(taskRegistry) && Object.isFrozen(supportedIssueNumbers));
  for (const number of supportedIssueNumbers) {
    const task = intake(number);
    assert.deepEqual(task.paths, [analyzerPath, `test/nightwatch-issue-${number}.test.ts`]);
    assert.equal(task.number, number);
    assert.equal(taskRegistry[number], task);
    assert.ok(Object.isFrozen(task) && Object.isFrozen(task.paths));
    for (const fixtures of [task.reproductions, task.acceptance, task.controls]) {
      assert.ok(fixtures.length > 0 && Object.isFrozen(fixtures));
      assert.ok(fixtures.every((fixture) => Object.isFrozen(fixture) &&
        (fixture.evidence === null || fixture.input.includes(fixture.evidence))));
    }
  }
  assert.ok(negativeInputs.some((input) => input.startsWith('Our event features a talk about internships.')));
  assert.ok(negativeInputs.some((input) => input.includes('movie')));
});

test('the agent-spec and worker commands expose only the fixed controls', async (t) => {
  const directory = await temporary(t);
  const result = await omegaTriage(async (_file, args, options) => {
    assert.deepEqual(args.slice(0, 3), ['omega-launch.cjs', 'run', '--spec']);
    assert.deepEqual(args.slice(6), ['--backend', 'google', '--model', 'gemini-2.5-flash',
      '--no-mcp', '--no-route-policy', '--no-context-repair-policy', '--no-learned-skills']);
    assert.equal(options.cwd, directory);
    assert.equal(options.timeout, 90_000);
    const spec = JSON.parse(await readFile(args[3], 'utf8'));
    assert.equal(spec.model, 'google:gemini-2.5-flash');
    assert.deepEqual(spec.tools, []);
    assert.deepEqual(spec.sandbox, { mode: 'none' });
    const evidence = JSON.parse(args[5]);
    assert.equal(evidence.issue, 2);
    assert.equal(evidence.objective, issue2.objective);
    assert.deepEqual(evidence.reproductions.map(({ input }: { input: string }) => input), expectedInputs);
    assert.deepEqual(evidence.controls.map(({ input }: { input: string }) => input), negativeInputs);
    return '{"decision":"repair"}';
  }, 'omega-launch.cjs', directory, baselineProbe);
  assert.equal(parseDecision(result), 'repair');
  const args = tirionArgs();
  const option = (name: string) => args[args.indexOf(name) + 1];
  assert.equal(option('--access'), 'workspace');
  assert.equal(option('--prompt-permission-mode'), 'fail-on-ask');
  assert.equal(option('--shell-sandbox'), 'required');
  assert.ok(!args.includes('--allow-network') && !args.includes('shell'));
  const prompt = option('--prompt');
  assert.match(prompt, /inclusive start\/exclusive end UTF-16 offsets/u);
  assert.deepEqual(JSON.parse(prompt.split('\n').at(-1)!), {
    positiveCases: issue2Cases.map((example) => ({ ...example, expectedKind: 'payment demand' })),
    negativeCases: issue2NegativeCases,
  });
  assert.deepEqual(childEnv({ PATH: 'bin', HOME: 'home', NODE_OPTIONS: '--unsafe', API_KEY: 'secret' }), { PATH: 'bin' });
});

test('a non-#2 Strategist and worker receive only their selected trusted task', async (t) => {
  const directory = await temporary(t);
  const task = intake(4);
  await omegaTriage(async (_file, args) => {
    const evidence = JSON.parse(args[5]);
    assert.equal(evidence.issue, 4);
    assert.equal(evidence.objective, task.objective);
    assert.deepEqual(evidence.reproductions.map(({ input }: { input: string }) => input), task.acceptance.map(({ input }) => input));
    assert.deepEqual(evidence.reproductions[0].expected, { kind: 'insufficient evidence', evidence: null });
    assert.deepEqual(evidence.controls.map(({ input }: { input: string }) => input), task.controls.map(({ input }) => input));
    return '{"decision":"repair"}';
  }, 'omega-launch.cjs', directory, baselineProbe, 4);
  const args = tirionArgs(undefined, 4);
  const prompt = args[args.indexOf('--prompt') + 1];
  assert.match(prompt, /test\/nightwatch-issue-4\.test\.ts/u);
  assert.doesNotMatch(prompt, /nightwatch-issue-2|sports competition/u);
  assert.deepEqual(JSON.parse(prompt.split('\n').at(-1)!), { reproductions: task.acceptance, controls: task.controls });
});

test('Strategist receives the pinned baseline false positive, exact evidence, and controls and can decline it', async (t) => {
  const directory = await temporary(t);
  const task = intake(3);
  const base = 'a'.repeat(40);
  const order: string[] = [];
  const source = 'export const analyzeOpportunity = () => { throw new Error("probe is simulated"); };';
  const git = new Git('fake-git', async (_file, args) => {
    assert.deepEqual(args.slice(-4), ['--no-replace-objects', 'cat-file', 'blob', `${base}:${analyzerPath}`]);
    order.push('committed-blob');
    return source;
  });
  const cases = [...task.acceptance, ...task.controls];
  const falsePositive = 'mandatory joining fee';
  const positiveResults = cases.map(({ input, expectedKind, evidence }, i) => ({
    kind: i === 0 ? 'payment demand' : expectedKind,
    evidence: simulatedEvidence(input, i === 0 ? falsePositive : evidence),
    explanation: 'internal baseline explanation, never part of the prompt',
  }));
  const probe = committedAnalyzerProbe(async (_file, args, opts) => {
    order.push('local-probe');
    assert.ok(args.includes('--permission') && args.includes(`--allow-fs-read=${opts.cwd}`));
    assert.equal(await readFile(join(opts.cwd, 'analyze-opportunity.ts'), 'utf8'), source);
    assert.ok(args.at(-1)?.includes(JSON.stringify(cases.map(({ input }) => input))));
    assert.ok(!Object.hasOwn(opts.env ?? {}, 'GH_TOKEN'));
    return JSON.stringify(positiveResults);
  }, git, directory, base);
  const decision = await omegaTriage(async (_file, args) => {
    order.push('gemini-double');
    const input = JSON.parse(args[5]);
    assert.equal(input.reproducibleMismatch, true);
    assert.equal(input.objective, task.objective);
    assert.deepEqual(input.reproductions[0], { input: task.acceptance[0].input,
      expected: { kind: 'insufficient evidence', evidence: null },
      actual: { kind: 'payment demand', evidence: positiveResults[0].evidence }, mismatch: true });
    assert.equal(input.controls[1].mismatch, false);
    assert.deepEqual(input.controls[1].actual.evidence, positiveResults.at(-1)?.evidence);
    assert.doesNotMatch(args[5], /internal baseline explanation|probe is simulated/u);
    const spec = JSON.parse(await readFile(args[3], 'utf8'));
    assert.match(spec.instructions, /false positive.*no applicant payment obligation.*employer-paid fee/u);
    assert.match(spec.instructions, /Decline unsafe, ambiguous, or already-correct tasks/u);
    return '{"decision":"decline"}';
  }, 'omega-launch.cjs', directory, probe, 3, async () => { order.push('call-started'); });
  assert.equal(parseDecision(decision), 'decline');
  assert.deepEqual(order, ['committed-blob', 'local-probe', 'call-started', 'gemini-double']);
  assert.deepEqual(await readdir(directory), ['triage.agent.json']);
});

test('the issue #3 Strategist spec explicitly lists both accepted JSON response envelopes', async (t) => {
  const directory = await temporary(t);
  const result = await omegaTriage(async (_file, args) => {
    const { instructions } = JSON.parse(await readFile(args[3], 'utf8'));
    assert.ok(instructions.includes([
      'Return exactly one of these two JSON objects:',
      '{"decision":"repair"}',
      '{"decision":"decline"}',
      'Do not emit Markdown, code fences, explanations, additional fields, arrays or alternate key names.',
    ].join('\n')));
    return '{"decision":"decline"}';
  }, 'fake-omega.cjs', directory, baselineProbe, 3);
  assert.equal(parseDecision(result), 'decline');
});

test('baseline probe failure or invalid UTF-16 evidence stops triage before the model and its call-start event', async (t) => {
  const directory = await temporary(t);
  for (const probe of [async () => { throw new Error('private diagnostic'); }, async (_dir: string, cases: readonly Fixture[]) =>
    JSON.stringify(cases.map(() => ({ kind: 'payment demand', evidence: { start: 0, end: 1, text: 'bogus' }, explanation: 'raw' })))]) {
    await assert.rejects(omegaTriage(async () => assert.fail('Do not call Gemini'), 'fake-omega.cjs', directory, probe, 3,
      async () => assert.fail('Do not record a paid model call')), { code: 'triage-failed', message: 'triage-failed' });
  }
  assert.deepEqual(await readdir(directory), []);
});

test('Strategist sees no reproducible mismatch when all registered acceptance probes agree', async (t) => {
  const directory = await temporary(t);
  const matching = async (_dir: string, cases: readonly Fixture[]) => JSON.stringify(cases.map((fixture) => ({
    kind: fixture.expectedKind, evidence: simulatedEvidence(fixture.input, fixture.evidence), explanation: 'fixture double',
  })));
  const decision = await omegaTriage(async (_file, args) => {
    const input = JSON.parse(args[5]);
    assert.equal(input.reproducibleMismatch, false);
    assert.ok(input.reproductions.every(({ mismatch }: { mismatch: boolean }) => !mismatch));
    return '{"decision":"decline"}';
  }, 'fake-omega.cjs', directory, matching, 6);
  assert.equal(parseDecision(decision), 'decline');
});

test('the Git file allowlist rejects staged, ignored, deleted, and lookalike paths', () => {
  assert.doesNotThrow(() => assertChangedFiles(allowed));
  for (const extra of [' M test/analyze-opportunity.test.ts', 'A  .github/workflows/other.yml',
    ' M sonar-project.properties', ' M package-lock.json', ' M src/nightwatch/cli.ts', '!! node_modules/',
    '?? src/ANALYZE-opportunity.ts']) {
    assert.throws(() => assertChangedFiles(`${allowed}${extra}\0`), { code: 'forbidden-change' });
  }
  assert.throws(() => assertChangedFiles(allowed.replace(' M ', ' D ')), { code: 'forbidden-change' });
  assert.throws(() => assertChangedFiles(` M ${analyzerPath}\0`), { code: 'missing-change' });
});

test('each task permits only its analyzer and dedicated regression file, including tracked test edits', () => {
  for (const issue of supportedIssueNumbers) {
    const [, path] = intake(issue).paths;
    const changed = ` M ${analyzerPath}\0 M ${path}\0`;
    assert.doesNotThrow(() => assertChangedFiles(changed, issue));
    for (const other of supportedIssueNumbers.filter((number) => number !== issue)) {
      assert.throws(() => assertChangedFiles(` M ${analyzerPath}\0 M ${intake(other).paths[1]}\0`, issue),
        { code: 'forbidden-change' });
    }
    assert.throws(() => assertChangedFiles(`${changed} M test/analyze-opportunity.test.ts\0`, issue),
      { code: 'forbidden-change' });
  }
});

test('recovery validates existing worktree links, detached heads, base and verifier cleanliness', async (t) => {
  const directory = await realpath(await temporary(t));
  const checkouts = checkoutPaths(directory, 'a'.repeat(40));
  const common = join(checkouts.gitStore, '.git');
  const admin = (cwd: string) => join(common, 'worktrees', basename(cwd));
  for (const cwd of [checkouts.worker, checkouts.verifier]) {
    await mkdir(cwd);
    await mkdir(admin(cwd), { recursive: true });
    await writeFile(join(cwd, '.git'), `gitdir: ${admin(cwd)}\n`);
    await writeFile(join(admin(cwd), 'gitdir'), `${join(cwd, '.git')}\n`);
  }
  let head = checkouts.base;
  let symbolic = 'HEAD';
  let verifierStatus = '';
  const git = new Git('fake-git', async (_file, args, { cwd }) => {
    if (args.includes('--show-toplevel')) return cwd;
    if (args.includes('--absolute-git-dir')) return admin(cwd);
    if (args.includes('--git-common-dir')) return common;
    if (args.includes('--symbolic-full-name')) return symbolic;
    if (args.includes('--verify')) return head;
    if (args.includes('status')) return cwd === checkouts.worker ? allowed : verifierStatus;
    assert.fail('Unexpected Git operation during recovery');
  });
  await restoreCheckouts(git, checkouts, true, false);
  head = 'b'.repeat(40);
  await assert.rejects(restoreCheckouts(git, checkouts, true, false), { code: 'reconciliation-required' });
  head = checkouts.base;
  symbolic = 'refs/heads/alien';
  await assert.rejects(restoreCheckouts(git, checkouts, true, false), { code: 'reconciliation-required' });
  symbolic = 'HEAD';
  verifierStatus = allowed;
  await assert.rejects(restoreCheckouts(git, checkouts, true, false), { code: 'reconciliation-required' });
  await restoreCheckouts(git, checkouts, true, true);
  await writeFile(join(admin(checkouts.verifier), 'gitdir'), `${join(checkouts.worker, '.git')}\n`);
  await assert.rejects(restoreCheckouts(git, checkouts, true, true), { code: 'reconciliation-required' });
});

test('verification requires both original issue messages, LF and CRLF variants, and exact UTF-16 spans', () => {
  assert.deepEqual(issue2.reproductions.map(({ input }) => input), originals);
  assert.deepEqual(issue2Cases.map(({ input }) => input), expectedInputs);
  assert.doesNotThrow(() => assertIssueResults(JSON.stringify(probeResults)));
  assert.throws(() => assertIssueResults(JSON.stringify(probeResults.slice(0, -1))), { code: 'issue-evidence-failed' });
  for (const [index, result] of probeResults.entries()) {
    for (const invalid of [
      { ...result, kind: 'insufficient evidence' },
      { ...result, evidence: { ...result.evidence, start: result.evidence.start - 1 } },
      { ...result, evidence: { ...result.evidence, end: result.evidence.end + 1 } },
      { ...result, evidence: { ...result.evidence, text: '₹499' } },
    ]) {
      assert.throws(() => assertIssueResults(JSON.stringify(probeResults.with(index, invalid))), { code: 'issue-evidence-failed' });
    }
  }
});

test('a non-#2 target requires its own semantic result and well-formed evidence', () => {
  for (const issue of [3, 4, 5, 6] as const) {
    const results = intake(issue).acceptance.map(() => ({
      kind: 'insufficient evidence', evidence: null, explanation: 'synthetic explanation',
    }));
    assert.doesNotThrow(() => assertIssueResults(JSON.stringify(results), issue));
    assert.throws(() => assertIssueResults(JSON.stringify(results.with(0, { ...results[0], kind: 'payment demand' })), issue),
      { code: 'issue-evidence-failed' });
  }
});

test('staging a tracked non-#2 regression copies only that task’s files and returns the pristine analyzer', async (t) => {
  const directory = await temporary(t);
  const checkouts = checkoutPaths(directory, 'base');
  const [, regression] = intake(4).paths;
  for (const path of [checkouts.worker, checkouts.verifier]) {
    await mkdir(join(path, 'src'), { recursive: true });
    await mkdir(join(path, 'test'));
    const marker = path === checkouts.worker ? 'candidate' : 'pristine';
    for (const name of [analyzerPath, regression]) await writeFile(join(path, name), marker);
  }
  const git = new Git('fake-git', async (_file, args, { cwd }) => {
    if (args.includes('rev-parse')) return checkouts.base;
    assert.ok(args.includes('status'));
    return (await readFile(join(cwd, analyzerPath), 'utf8')) === 'candidate' ? ` M ${analyzerPath}\0 M ${regression}\0` : '';
  });
  assert.equal(await stageCandidate(git, checkouts, 4), 'pristine');
  assert.equal(await readFile(join(checkouts.verifier, regression), 'utf8'), 'candidate');
  assert.deepEqual(await readdir(join(checkouts.verifier, 'test')), ['nightwatch-issue-4.test.ts']);
});

async function verifierFixture(t: TestContext) {
  const directory = await temporary(t);
  const checkouts: Checkouts = { base: 'base', worker: join(directory, 'worker'),
    verifier: join(directory, 'verifier'), gitStore: join(directory, 'git-store') };
  for (const cwd of [checkouts.worker, checkouts.verifier]) {
    await mkdir(join(cwd, 'src'), { recursive: true });
    await mkdir(join(cwd, 'test'));
    await writeFile(join(cwd, analyzerPath), '// synthetic fixture');
  }
  await writeFile(join(checkouts.worker, regressionPath), '// synthetic regression fixture');
  const git = new Git('fake-git', async (_file, args, { cwd }) => {
    if (args.includes('rev-parse')) return 'base\n';
    if (args.includes('status')) {
      if (cwd === checkouts.worker) return allowed;
      return (await readdir(join(cwd, 'test'))).length ? allowed : '';
    }
    if (args.includes('diff')) return 'synthetic patch\n';
    assert.ok(args.includes('add'));
    return '';
  });
  return { directory, checkouts, git };
}

const passingTap = (tests: number) => `# tests ${tests}\n# pass ${tests}\n# fail 0\n# skipped 0\n# todo 0\n`;

test('verifier accepts a simulated candidate that passes both probes and only then publishes a patch', async (t) => {
  const { directory, checkouts, git } = await verifierFixture(t);
  const order: string[] = [];
  await verifyCandidate(async (_file, args, { cwd }) => {
    if (args.includes('--eval') && args.at(-1)?.includes(unrelatedInputs)) {
      order.push(cwd === checkouts.verifier ? 'candidate-unrelated' : 'baseline-unrelated');
      assert.ok(cwd === checkouts.verifier || cwd === join(directory, 'baseline-probe'));
      return JSON.stringify(unrelatedResults);
    }
    assert.equal(cwd, checkouts.verifier);
    if (args.includes('test/analyze-opportunity.test.ts')) { order.push('original'); return passingTap(11); }
    if (args.includes(regressionPath)) { order.push('regressions'); return passingTap(2); }
    if (args.includes('--eval')) {
      const probe = args.at(-1);
      if (probe?.includes(JSON.stringify(expectedInputs))) {
        order.push('positive-probe');
        return JSON.stringify(probeResults);
      }
      assert.ok(probe?.includes(JSON.stringify(negativeInputs)));
      order.push('negative-probe');
      return JSON.stringify(negativeResults);
    }
    order.push(args.slice(1).join(' '));
    return '';
  }, git, 'fake-npm', checkouts, directory);
  assert.deepEqual(order, ['ci --ignore-scripts --no-audit --no-fund', 'original', 'positive-probe', 'negative-probe',
    'baseline-unrelated', 'candidate-unrelated', 'regressions', 'run typecheck', 'test', 'run build']);
  assert.equal(await readFile(join(directory, 'candidate.patch'), 'utf8'), 'synthetic patch\n');
});

test('verifier rejects any negative false positive, or missing or malformed results, even when all six positives pass', async (t) => {
  const invalidOutputs = [
    ...negativeResults.map((result, index) => JSON.stringify(negativeResults.with(index, { ...result, kind: 'payment demand' }))),
    JSON.stringify(negativeResults.slice(0, -1)),
    'malformed',
  ];
  for (const output of invalidOutputs) {
    const { directory, checkouts, git } = await verifierFixture(t);
    const order: string[] = [];
    await assert.rejects(verifyCandidate(async (_file, args) => {
      if (args.includes('ci')) { order.push('install'); return ''; }
      if (args.includes('test/analyze-opportunity.test.ts')) { order.push('original'); return passingTap(11); }
      if (args.includes('--eval') && args.at(-1)?.includes(JSON.stringify(expectedInputs))) {
        order.push('positive-probe');
        return JSON.stringify(probeResults);
      }
      if (args.includes('--eval') && args.at(-1)?.includes(JSON.stringify(negativeInputs))) {
        order.push('negative-probe');
        return output;
      }
      assert.fail('verification continued after rejecting the negative probe');
    }, git, 'fake-npm', checkouts, directory), { code: 'issue-negative-cases-failed' });
    assert.deepEqual(order, ['install', 'original', 'positive-probe', 'negative-probe']);
    await assert.rejects(readFile(join(directory, 'candidate.patch')), { code: 'ENOENT' });
  }
});

test('unrelated pre-existing failures may remain or improve, but new or changed failures block the candidate', () => {
  const cases = [intake(3).reproductions[0], intake(4).controls[0]];
  const baseline = [
    { kind: 'payment demand', evidence: simulatedEvidence(cases[0].input, 'mandatory joining fee'), explanation: 'synthetic existing defect' },
    { kind: 'no-fee statement', evidence: simulatedEvidence(cases[1].input, cases[1].evidence), explanation: 'synthetic correct result' },
  ];
  const repaired = { kind: 'insufficient evidence', evidence: null, explanation: 'synthetic explanation' };
  assert.doesNotThrow(() => assertNoUnrelatedRegressions(JSON.stringify(baseline), JSON.stringify(baseline), cases));
  assert.doesNotThrow(() => assertNoUnrelatedRegressions(JSON.stringify(baseline), JSON.stringify([repaired, baseline[1]]), cases));
  assert.throws(() => assertNoUnrelatedRegressions(JSON.stringify(baseline), JSON.stringify([baseline[0], repaired]), cases),
    { code: 'unrelated-regression' });
  const differentDefect = { ...baseline[0], kind: 'no-fee statement' };
  assert.throws(() => assertNoUnrelatedRegressions(JSON.stringify(baseline), JSON.stringify([differentDefect, baseline[1]]), cases),
    { code: 'unrelated-regression' });
});

test('the verifier withholds the patch when unrelated results newly regress', async (t) => {
  const { directory, checkouts, git } = await verifierFixture(t);
  await assert.rejects(verifyCandidate(async (_file, args, { cwd }) => {
    if (args.includes('ci')) return '';
    if (args.includes('test/analyze-opportunity.test.ts')) return passingTap(11);
    assert.ok(args.includes('--eval'));
    const code = args.at(-1)!;
    if (code.includes(JSON.stringify(expectedInputs))) return JSON.stringify(probeResults);
    if (code.includes(JSON.stringify(negativeInputs))) return JSON.stringify(negativeResults);
    assert.ok(code.includes(unrelatedInputs));
    if (cwd !== checkouts.verifier) return JSON.stringify(unrelatedResults);
    const previouslyCorrect = unrelated.findIndex(({ expectedKind }) => expectedKind === 'payment demand');
    assert.ok(previouslyCorrect >= 0);
    return JSON.stringify(unrelatedResults.with(previouslyCorrect, {
      kind: 'insufficient evidence', evidence: null, explanation: 'synthetic new defect',
    }));
  }, git, 'fake-npm', checkouts, directory), { code: 'unrelated-regression' });
  await assert.rejects(readFile(join(directory, 'candidate.patch')), { code: 'ENOENT' });
});

test('a failing original test must not run anything else or emit a candidate patch', async (t) => {
  const { directory, checkouts, git } = await verifierFixture(t);
  let calls = 0;
  await assert.rejects(verifyCandidate(async (_file, args) => {
    calls++;
    return args.includes('ci') ? '' : passingTap(10);
  }, git, 'fake-npm', checkouts, directory), { code: 'original-tests-failed' });
  assert.equal(calls, 2);
  await assert.rejects(readFile(join(directory, 'candidate.patch')), { code: 'ENOENT' });
});
