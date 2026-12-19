import { lstat, readFile, realpath, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { analyzerPath, regressionPath } from './issue.ts';
import { childEnv, execute, NightwatchError } from './safety.ts';
import type { Execute } from './safety.ts';

export interface Checkouts {
  readonly base: string;
  readonly worker: string;
  readonly verifier: string;
  readonly gitStore: string;
}

export class Git {
  readonly command: string;
  readonly run: Execute;
  constructor(command: string, run: Execute = execute) {
    this.command = command;
    this.run = run;
  }

  call(cwd: string, ...args: string[]): Promise<string> {
    const nullDevice = process.platform === 'win32' ? 'NUL' : '/dev/null';
    return this.run(this.command, ['-c', `core.hooksPath=${nullDevice}`, '-c', 'core.fsmonitor=false',
      '-c', 'core.autocrlf=false', '-c', 'core.longpaths=true', ...args], {
      cwd, env: { ...childEnv(), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: nullDevice, GIT_TERMINAL_PROMPT: '0' },
    });
  }

  status(cwd: string): Promise<string> {
    return this.call(cwd, 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignored=matching', '--no-renames');
  }
}

export async function prepareCheckouts(git: Git, source: string, directory: string): Promise<Checkouts> {
  const root = (await git.call(source, 'rev-parse', '--show-toplevel')).trim();
  if (await realpath(root) !== source) throw new NightwatchError('workspace-failed');
  const base = (await git.call(source, 'rev-parse', '--verify', 'HEAD^{commit}')).trim();
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u.test(base)) throw new NightwatchError('workspace-failed');
  const worker = join(directory, 'worker');
  const verifier = join(directory, 'verifier');
  const gitStore = join(directory, 'git-store');
  // Copy objects instead of sharing hardlinks or alternates. The worker
  // never shares the primary checkout's gitdir.
  await git.call(directory, 'clone', '--local', '--no-hardlinks', '--dissociate', '--no-checkout', '--no-tags',
    '--', source, gitStore);
  await git.call(gitStore, 'remote', 'remove', 'origin');
  for (const checkout of [worker, verifier]) {
    await git.call(gitStore, 'worktree', 'add', '--detach', checkout, base);
    if (await git.status(checkout)) throw new NightwatchError('workspace-failed');
  }
  return { base, gitStore, worker, verifier };
}

export function assertChangedFiles(porcelain: string): void {
  const seen = new Set<string>();
  if (porcelain && !porcelain.endsWith('\0')) throw new NightwatchError('forbidden-change');
  for (const entry of porcelain.split('\0').slice(0, -1)) {
    const status = entry.slice(0, 2);
    const path = entry.slice(3);
    const allowed = (path === analyzerPath && [' M', 'M ', 'MM'].includes(status)) ||
      (path === regressionPath && ['??', 'A ', 'AM'].includes(status));
    if (!allowed || entry[2] !== ' ' || seen.has(path)) throw new NightwatchError('forbidden-change');
    seen.add(path);
  }
  if (seen.size !== 2) throw new NightwatchError('missing-change');
}

async function readCandidate(root: string, relative: string): Promise<string> {
  const path = join(root, relative);
  const stat = await lstat(path);
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 128 * 1024 || await realpath(path) !== resolve(path)) {
    throw new NightwatchError('forbidden-change');
  }
  const bytes = await readFile(path);
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    if (text.includes('\0')) throw new NightwatchError('forbidden-change');
    return text;
  } catch {
    throw new NightwatchError('forbidden-change');
  }
}

export async function stageCandidate(git: Git, checkouts: Checkouts): Promise<void> {
  const { worker, verifier, base } = checkouts;
  for (const checkout of [worker, verifier]) {
    const head = (await git.call(checkout, 'rev-parse', 'HEAD')).trim();
    if (head !== base) throw new NightwatchError('forbidden-change');
  }
  assertChangedFiles(await git.status(worker));
  if (await git.status(verifier)) throw new NightwatchError('forbidden-change');
  const analyzer = await readCandidate(worker, analyzerPath);
  const regression = await readCandidate(worker, regressionPath);
  await writeFile(join(verifier, analyzerPath), analyzer);
  await writeFile(join(verifier, regressionPath), regression, { flag: 'wx' });
  assertChangedFiles(await git.status(verifier));
}
