import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { analyzerPath } from './issue.ts';
import type { Fixture } from './issue.ts';
import { isObject, validBase } from './persistence.ts';
import { childEnv } from './safety.ts';
import type { CommandOptions, Execute } from './safety.ts';
import type { Git } from './worktree.ts';

const kinds: readonly Fixture['expectedKind'][] = ['payment demand', 'insufficient evidence', 'no-fee statement', 'stipend offer', 'paid course'];
const isKind = (value: unknown): value is Fixture['expectedKind'] => kinds.some((kind) => kind === value);

export function parseProbeResults(raw: string, cases: readonly Fixture[]) {
  const results: unknown = JSON.parse(raw);
  if (!Array.isArray(results) || results.length !== cases.length) throw new Error('Invalid probe results');
  return cases.map(({ input }, i) => {
    const result: unknown = results[i];
    if (!isObject(result) || !isKind(result.kind) || typeof result.explanation !== 'string') throw new Error('Invalid analyzer contract');
    const { kind, evidence } = result;
    if (evidence === null && kind === 'insufficient evidence') return { kind, evidence };
    if (!isObject(evidence)) throw new Error('Invalid UTF-16 evidence');
    const { start, end, text } = evidence;
    if (typeof start !== 'number' || typeof end !== 'number' || !Number.isInteger(start) || !Number.isInteger(end) ||
        start < 0 || end <= start || end > input.length || text !== input.slice(start, end)) throw new Error('Invalid UTF-16 evidence');
    return { kind, evidence: { start, end, text } };
  });
}

export function expectedProbeResult({ input, expectedKind, evidence }: Fixture) {
  if (evidence === null) return { kind: expectedKind, evidence: null };
  const start = input.indexOf(evidence);
  if (start < 0) throw new Error('Invalid trusted fixture');
  return { kind: expectedKind, evidence: { start, end: start + evidence.length, text: evidence } };
}

export function runAnalyzerProbe(run: Execute, module: string, fixtures: readonly Fixture[], options: CommandOptions) {
  return run(process.execPath, ['--permission', `--allow-fs-read=${options.cwd}`, '--input-type=module', '--eval', `
    import { analyzeOpportunity } from ${JSON.stringify(module)};
    const inputs = ${JSON.stringify(fixtures.map(({ input }) => input))};
    console.log(JSON.stringify(inputs.map((input) => analyzeOpportunity(input))));
  `], options);
}

export type BaselineProbe = (directory: string, cases: readonly Fixture[]) => Promise<string>;

// Read by immutable commit, not by working-tree path. Only this standalone analyzer and its local
// synthetic inputs are used in the restricted child. The probe neither creates repair worktrees nor uses a model.
export function committedAnalyzerProbe(run: Execute, git: Git, workspace: string, base: string): BaselineProbe {
  return async (directory, cases) => {
    if (!validBase(base)) throw new Error('Invalid baseline revision');
    const source = await git.call(workspace, '--no-replace-objects', 'cat-file', 'blob', `${base}:${analyzerPath}`);
    if (!source || Buffer.byteLength(source) > 128 * 1024 || source.includes('\0')) throw new Error('Invalid baseline analyzer');
    const cwd = await mkdtemp(join(directory, 'triage-baseline-'));
    try {
      await writeFile(join(cwd, 'analyze-opportunity.ts'), source, { flag: 'wx', mode: 0o600 });
      return await runAnalyzerProbe(run, './analyze-opportunity.ts', cases, { cwd, env: childEnv(), timeout: 15_000 });
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  };
}
