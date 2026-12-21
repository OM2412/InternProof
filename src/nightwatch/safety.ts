import { execFile } from 'node:child_process';
import { realpath, stat } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { promisify } from 'node:util';

export type Failure = 'unsupported-issue' | 'malformed-triage' | 'triage-failed' |
  'workspace-failed' | 'worker-failed' | 'worker-interrupted' | 'forbidden-change' |
  'missing-change' | 'verification-failed' | 'workflow-failed' | 'runtime-locked' |
  'persistence-failed' | 'dependency-install-failed' | 'original-tests-failed' |
  'issue-evidence-failed' | 'issue-negative-cases-failed' | 'regression-tests-failed' |
  'typecheck-failed' | 'tests-failed' | 'build-failed' | 'unrelated-regression' | 'recovery-corrupt' |
  'recovery-incompatible' | 'recovery-active' | 'recovery-busy' | 'recovery-completed' |
  'reconciliation-required' | 'shift-deadline' | 'preflight-blocked';

export class NightwatchError extends Error {
  readonly code: Failure;
  constructor(code: Failure) {
    super(code);
    this.code = code;
  }
}

export function failureCode(error: unknown, fallback: Failure): Failure {
  return error instanceof NightwatchError ? error.code : fallback;
}

// Default and maximum for GitHub and Sonar monitoring requests, not local subprocesses.
export function monitoringTimeoutMs(value?: number): number {
  const maximum = 20_000;
  return value !== undefined && Number.isFinite(value) ? Math.min(maximum, Math.max(1, value)) : maximum;
}

export function childEnv(source = process.env, cli = false): Record<string, string> {
  const names = ['PATH', 'PATHEXT', 'SystemRoot', 'WINDIR', 'COMSPEC', 'TEMP', 'TMP', 'TMPDIR'];
  if (cli) names.push('HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA');
  const values = new Map(Object.entries(source).map(([name, value]) => [name.toUpperCase(), value]));
  return Object.fromEntries(names.flatMap((name) => {
    const value = values.get(name.toUpperCase());
    return value === undefined ? [] : [[name, value]];
  }));
}

export async function findFile(candidates: readonly string[]): Promise<string> {
  for (const path of candidates) {
    if (isAbsolute(path) && (await stat(path).catch(() => undefined))?.isFile()) return realpath(path);
  }
  throw new NightwatchError('workspace-failed');
}

export interface CommandOptions {
  cwd: string;
  env?: Record<string, string>;
  timeout?: number;
}

export type Execute = (file: string, args: readonly string[], options: CommandOptions) => Promise<string>;

const runFile = promisify(execFile);
export const execute: Execute = async (file, args, options) => {
  const { stdout } = await runFile(file, [...args], {
    cwd: options.cwd, env: options.env ?? childEnv(), encoding: 'utf8',
    timeout: options.timeout ?? 60_000, maxBuffer: 1024 * 1024, windowsHide: true,
    shell: false,
  });
  return stdout;
};
