import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { issue2NegativeCases } from '../src/nightwatch/issue-2-feedback.ts';
import { analyzerPath, intake, issue2, issue2Cases, regressionPath } from '../src/nightwatch/issue.ts';
import { childEnv } from '../src/nightwatch/safety.ts';
import { omegaTriage, parseDecision, runTriagePreflight } from '../src/nightwatch/triage.ts';
import { assertIssueResults, verifyCandidate } from '../src/nightwatch/verify.ts';
import { tirionArgs } from '../src/nightwatch/worker.ts';
import { assertChangedFiles, checkoutPaths, Git, restoreCheckouts } from '../src/nightwatch/worktree.ts';
import type { Checkouts } from '../src/nightwatch/worktree.ts';

const allowed = ` M ${analyzerPath}\0?? ${regressionPath}\0`;
const originals = [
  'Congratulations! You have been shortlisted for the internship. Please pay ₹499 to confirm your seat.',
  'You are selected for our internship. After orientation, you must pay ₹899 to receive the offer letter.',
];
const expectedInputs = [...originals, ...['\n', '\r\n'].flatMap((eol) => originals.map((input) =>
  input.replace(/internship\. /u, `internship.${eol}`)))];
const probeResults = [[63, 78], [56, 73], [63, 78], [56, 73], [64, 79], [57, 74]].map(([start, end], i) => ({
  kind: 'payment demand', evidence: { text: i % 2 === 0 ? 'Please pay ₹499' : 'you must pay ₹899', start, end },
}));

const negativeInputs = issue2NegativeCases.map(({ input }) => input);
const negativeResults = negativeInputs.map(() => ({ kind: 'insufficient evidence' }));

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
  assert.throws(() => intake(3), { code: 'unsupported-issue' });
  assert.equal(parseDecision(' { "decision": "repair" }\n'), 'repair');
  assert.equal(parseDecision('{"decision":"decline"}'), 'decline');
  for (const raw of ['', 'null', '[]', '```json\n{"decision":"repair"}\n```',
    '{"decision":"repair","command":"git push"}', '{"decision":"repair","decision":"decline"}',
    '{"decision":false}', '{"decision":"refactor"}', '\u00a0{"decision":"repair"}', ' '.repeat(129)]) {
    assert.throws(() => parseDecision(raw), { code: 'malformed-triage' });
  }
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
    assert.deepEqual(JSON.parse(args[5]), { issue: 2, syntheticExamples: expectedInputs });
    return '{"decision":"repair"}';
  }, 'omega-launch.cjs', directory);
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
    'regressions', 'run typecheck', 'test', 'run build']);
  assert.equal(await readFile(join(directory, 'candidate.patch'), 'utf8'), 'synthetic patch\n');
});

test('verifier rejects any negative false positive, or missing or malformed results, even when all six positives pass', async (t) => {
  const invalidOutputs = [
    ...negativeResults.map((_result, index) => JSON.stringify(negativeResults.with(index, { kind: 'payment demand' }))),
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
