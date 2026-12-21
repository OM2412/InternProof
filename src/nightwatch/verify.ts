import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { intake, supportedIssueNumbers } from './issue.ts';
import type { Fixture, SupportedIssue } from './issue.ts';
import { atomicWrite } from './persistence.ts';
import { childEnv, NightwatchError } from './safety.ts';
import type { Execute, Failure } from './safety.ts';
import { stageCandidate } from './worktree.ts';
import type { Checkouts, Git } from './worktree.ts';

async function check<T>(code: Failure, operation: () => Promise<T>): Promise<T> {
  try { return await operation(); }
  catch { throw new NightwatchError(code); }
}

function assertPassingTap(output: string, expected: (count: number) => boolean, code: Failure): void {
  const counts = [...output.matchAll(/^# (tests|pass|fail|skipped|todo) (\d+)\r?$/gmu)];
  const summary = new Map(counts.map(([, key, count]) => [key, Number(count)]));
  const tests = summary.get('tests');
  if (counts.length !== 5 || tests === undefined || !expected(tests) || summary.get('pass') !== tests ||
    summary.get('fail') !== 0 || summary.get('skipped') !== 0 || summary.get('todo') !== 0) throw new NightwatchError(code);
}

const kinds: readonly Fixture['expectedKind'][] = ['payment demand', 'insufficient evidence', 'no-fee statement', 'stipend offer', 'paid course'];

function probeResults(raw: string, cases: readonly Fixture[]) {
  const results: unknown = JSON.parse(raw);
  if (!Array.isArray(results) || results.length !== cases.length) throw new Error('Invalid probe results');
  return cases.map(({ input }, i) => {
    const result = results[i];
    if (!kinds.includes(result?.kind) || typeof result.explanation !== 'string') throw new Error('Invalid analyzer contract');
    const { kind, evidence } = result;
    if (evidence === null && kind === 'insufficient evidence') return { kind, evidence };
    const { start, end, text } = evidence ?? {};
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > input.length ||
        text !== input.slice(start, end)) throw new Error('Invalid UTF-16 evidence');
    return { kind, evidence: { start, end, text } };
  });
}

function expected({ input, expectedKind, evidence }: Fixture) {
  if (evidence === null) return JSON.stringify({ kind: expectedKind, evidence: null });
  const start = input.indexOf(evidence);
  if (start < 0) throw new Error('Invalid trusted fixture');
  return JSON.stringify({ kind: expectedKind, evidence: { start, end: start + evidence.length, text: evidence } });
}

function assertFixtures(raw: string, cases: readonly Fixture[], failure: Failure): void {
  try {
    if (probeResults(raw, cases).some((result, i) => JSON.stringify(result) !== expected(cases[i]))) throw new Error();
  } catch {
    throw new NightwatchError(failure);
  }
}

export function assertIssueResults(raw: string, issue: SupportedIssue = 2): void {
  assertFixtures(raw, intake(issue).acceptance, 'issue-evidence-failed');
}

export function otherTaskFixtures(issue: SupportedIssue): readonly Fixture[] {
  return supportedIssueNumbers.filter((number) => number !== issue).flatMap((number) => {
    const task = intake(number);
    return [...task.acceptance, ...task.controls];
  });
}

export function assertNoUnrelatedRegressions(before: string, after: string, cases: readonly Fixture[]): void {
  try {
    const baseline = probeResults(before, cases);
    if (probeResults(after, cases).some((result, i) => {
      const observed = JSON.stringify(result);
      return observed !== expected(cases[i]) && observed !== JSON.stringify(baseline[i]);
    })) throw new Error();
  } catch {
    throw new NightwatchError('unrelated-regression');
  }
}

function restrict(read: string, write?: string): string[] {
  return ['--permission', `--allow-fs-read=${read}`, ...(write ? [`--allow-fs-write=${write}`] : [])];
}

export async function verifyCandidate(run: Execute, git: Git, npmEntry: string, checkouts: Checkouts,
  directory: string, issue: SupportedIssue = 2): Promise<void> {
  const task = intake(issue);
  const [analyzerPath, regressionPath] = task.paths;
  const baseline = await stageCandidate(git, checkouts, issue);
  const cwd = checkouts.verifier;
  const env: Record<string, string> = { ...childEnv(), npm_config_userconfig: join(directory, 'empty-user.npmrc'),
    npm_config_globalconfig: join(directory, 'empty-global.npmrc'), npm_config_cache: join(directory, 'npm-cache') };
  const node = process.execPath;
  const permissions = restrict(cwd);
  const options = { cwd, env, timeout: 180_000 };
  await check('dependency-install-failed', () => run(node, [npmEntry, 'ci', '--ignore-scripts', '--no-audit', '--no-fund'], options));
  const testFile = async (path: string, expected: (count: number) => boolean, code: Failure) => {
    const tap = await check(code, () => run(node, [...permissions, '--test', '--test-isolation=none',
      '--test-reporter=tap', path], options));
    assertPassingTap(tap, expected, code);
  };
  await testFile('test/analyze-opportunity.test.ts', (count) => count === 11, 'original-tests-failed');

  // Use fixed probes, not output claimed by Tirion or assertions it wrote.
  const probe = (fixtures: readonly Fixture[], root = cwd, module = `./${analyzerPath}`) =>
    run(node, [...restrict(root), '--input-type=module', '--eval', `
      import { analyzeOpportunity } from ${JSON.stringify(module)};
      const inputs = ${JSON.stringify(fixtures.map(({ input }) => input))};
      console.log(JSON.stringify(inputs.map((input) => analyzeOpportunity(input))));
    `], { ...options, cwd: root });
  assertIssueResults(await check('issue-evidence-failed', () => probe(task.acceptance)), issue);
  assertFixtures(await check('issue-negative-cases-failed', () => probe(task.controls)), task.controls, 'issue-negative-cases-failed');
  await check('unrelated-regression', async () => {
    // Execute the pristine committed analyzer separately, not in the candidate's Node process.
    const baselineRoot = join(directory, 'baseline-probe');
    await mkdir(baselineRoot);
    await atomicWrite(join(baselineRoot, 'analyze-opportunity.ts'), baseline);
    const others = otherTaskFixtures(issue);
    assertNoUnrelatedRegressions(await probe(others, baselineRoot, './analyze-opportunity.ts'), await probe(others), others);
  });
  await testFile(regressionPath, (count) => count >= 2, 'regression-tests-failed');

  const npm = async (args: string[], allowed: string[]): Promise<void> => {
    // npm applies node_options to lifecycle scripts, not to npm itself. Use
    // forward slashes to avoid backslash quoting rules in Node's option parser.
    const nodeOptions = allowed.map((arg) => JSON.stringify(arg.replaceAll('\\', '/'))).join(' ');
    await run(node, [npmEntry, ...args], { ...options, env: { ...env, npm_config_node_options: nodeOptions } });
  };
  const scratch = join(cwd, '.runtime', 'test-scratch');
  await mkdir(scratch, { recursive: true });
  env.NIGHTWATCH_TEST_SCRATCH = scratch;
  const dist = join(cwd, 'dist');
  await mkdir(dist, { recursive: true });
  await check('typecheck-failed', () => npm(['run', 'typecheck'], permissions));
  await check('tests-failed', () => npm(['test'], restrict(cwd, scratch)));
  await check('build-failed', () => npm(['run', 'build'], restrict(cwd, dist)));

  await git.call(cwd, 'add', '--', analyzerPath, regressionPath);
  const patch = await git.call(cwd, 'diff', '--cached', '--no-ext-diff', '--no-textconv', '--binary',
    'HEAD', '--', analyzerPath, regressionPath);
  if (!patch) throw new NightwatchError('verification-failed');
  await atomicWrite(join(directory, 'candidate.patch'), patch);
}
