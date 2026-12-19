import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { analyzerPath, intake, issue2, regressionPath } from '../src/nightwatch/issue.ts';
import { childEnv } from '../src/nightwatch/safety.ts';
import { omegaTriage, parseDecision } from '../src/nightwatch/triage.ts';
import { assertIssueResults, verifyCandidate } from '../src/nightwatch/verify.ts';
import { tirionArgs } from '../src/nightwatch/worker.ts';
import { assertChangedFiles, Git } from '../src/nightwatch/worktree.ts';
import type { Checkouts } from '../src/nightwatch/worktree.ts';

const allowed = ` M ${analyzerPath}\0?? ${regressionPath}\0`;
const probeResults = issue2.reproductions.map(({ input, evidence }) => {
  const start = input.indexOf(evidence);
  return { kind: 'payment demand', evidence: { text: evidence, start, end: start + evidence.length } };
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
    assert.ok(args.includes('--no-mcp'));
    assert.equal(options.cwd, directory);
    assert.equal(options.timeout, 90_000);
    const spec = JSON.parse(await readFile(args[3], 'utf8'));
    assert.equal(spec.model, 'google:gemini-2.5-flash');
    assert.deepEqual(spec.tools, []);
    assert.deepEqual(spec.sandbox, { mode: 'none' });
    assert.deepEqual(JSON.parse(args[5]).syntheticExamples, issue2.reproductions.map(({ input }) => input));
    return '{"decision":"repair"}';
  }, 'omega-launch.cjs', directory);
  assert.equal(parseDecision(result), 'repair');
  const args = tirionArgs();
  const option = (name: string) => args[args.indexOf(name) + 1];
  assert.equal(option('--access'), 'workspace');
  assert.equal(option('--prompt-permission-mode'), 'fail-on-ask');
  assert.equal(option('--shell-sandbox'), 'required');
  assert.ok(!args.includes('--allow-network') && !args.includes('shell'));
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

test('verification requires both payment demands and exact UTF-16 offsets', () => {
  assert.doesNotThrow(() => assertIssueResults(JSON.stringify(probeResults)));
  for (const invalid of [[], [probeResults[0]],
    [probeResults[0], { ...probeResults[1], kind: 'insufficient evidence' }],
    [{ ...probeResults[0], evidence: { ...probeResults[0].evidence, end: 76 } }, probeResults[1]],
    [{ ...probeResults[0], evidence: { ...probeResults[0].evidence, text: '₹499' } }, probeResults[1]]]) {
    assert.throws(() => assertIssueResults(JSON.stringify(invalid)), { code: 'issue-evidence-failed' });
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

test('verifier uses fixed commands, and only publishes a patch after all simulated checks', async (t) => {
  const { directory, checkouts, git } = await verifierFixture(t);
  const order: string[] = [];
  await verifyCandidate(async (_file, args, { cwd }) => {
    assert.equal(cwd, checkouts.verifier);
    if (args.includes('test/analyze-opportunity.test.ts')) { order.push('original'); return passingTap(11); }
    if (args.includes(regressionPath)) { order.push('regressions'); return passingTap(2); }
    if (args.includes('--eval')) { order.push('probe'); return JSON.stringify(probeResults); }
    order.push(args.slice(1).join(' '));
    return '';
  }, git, 'fake-npm', checkouts, directory);
  assert.deepEqual(order, ['ci --ignore-scripts --no-audit --no-fund', 'original', 'probe', 'regressions', 'run typecheck', 'test', 'run build']);
  assert.equal(await readFile(join(directory, 'candidate.patch'), 'utf8'), 'synthetic patch\n');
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
