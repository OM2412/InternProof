import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { issue2NegativeCases } from './issue-2-feedback.ts';
import { analyzerPath, issue2, issue2Cases, regressionPath } from './issue.ts';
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

export function assertIssueResults(raw: string): void {
  try {
    const results: unknown = JSON.parse(raw);
    if (!Array.isArray(results) || results.length !== issue2Cases.length) throw new Error();
    for (const [i, { input, evidence }] of issue2Cases.entries()) {
      const result = results[i];
      const start = input.indexOf(evidence);
      const end = start + evidence.length;
      if (result?.kind !== issue2.expectedKind || result.evidence?.start !== start ||
          result.evidence?.end !== end || result.evidence?.text !== input.slice(start, end)) throw new Error();
    }
  } catch {
    throw new NightwatchError('issue-evidence-failed');
  }
}

function restrict(read: string, write?: string): string[] {
  return ['--permission', `--allow-fs-read=${read}`, ...(write ? [`--allow-fs-write=${write}`] : [])];
}

export async function verifyCandidate(run: Execute, git: Git, npmEntry: string, checkouts: Checkouts,
  directory: string): Promise<void> {
  await stageCandidate(git, checkouts);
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
  const probeInputs = (inputs: readonly string[]) => run(node, [...permissions, '--input-type=module', '--eval', `
    import { analyzeOpportunity } from './src/analyze-opportunity.ts';
    const inputs = ${JSON.stringify(inputs)};
    const results = inputs.map((input) => analyzeOpportunity(input));
    console.log(JSON.stringify(results));
  `], options);
  assertIssueResults(await check('issue-evidence-failed', () => probeInputs(issue2Cases.map(({ input }) => input))));
  await check('issue-negative-cases-failed', async () => {
    const results: unknown = JSON.parse(await probeInputs(issue2NegativeCases.map(({ input }) => input)));
    if (!Array.isArray(results) || results.length !== issue2NegativeCases.length ||
      issue2NegativeCases.some(({ expectedKind }, index) => results[index]?.kind !== expectedKind)) {
      throw new NightwatchError('issue-negative-cases-failed');
    }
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
