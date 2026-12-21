import { lstat, readFile, realpath, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { intake } from './issue.ts';
import type { SupportedIssue } from './issue.ts';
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

export function checkoutPaths(directory: string, base: string): Checkouts {
  return { base, worker: join(directory, 'worker'), verifier: join(directory, 'verifier'), gitStore: join(directory, 'git-store') };
}

export async function sourceBase(git: Git, source: string): Promise<string> {
  const root = (await git.call(source, 'rev-parse', '--show-toplevel')).trim();
  if (await realpath(root) !== source) throw new NightwatchError('workspace-failed');
  const base = (await git.call(source, 'rev-parse', '--verify', 'HEAD^{commit}')).trim();
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u.test(base)) throw new NightwatchError('workspace-failed');
  return base;
}

export async function prepareCheckouts(git: Git, source: string, directory: string, base: string): Promise<Checkouts> {
  if (await sourceBase(git, source) !== base) throw new NightwatchError('workspace-failed');
  const { worker, verifier, gitStore } = checkoutPaths(directory, base);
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

export async function restoreCheckouts(git: Git, checkouts: Checkouts, repaired: boolean, verified: boolean,
  issue: SupportedIssue = 2): Promise<void> {
  const { base, worker, verifier, gitStore } = checkouts;
  const common = join(gitStore, '.git');
  try {
    for (const path of [gitStore, common, worker, verifier]) {
      if (!(await lstat(path)).isDirectory() || await realpath(path) !== path) throw new Error();
    }
    for (const checkout of [worker, verifier]) {
      const admin = join(common, 'worktrees', basename(checkout));
      if (!(await lstat(admin)).isDirectory() || await realpath(admin) !== admin) throw new Error();
      const pointer = join(checkout, '.git');
      const backlink = join(admin, 'gitdir');
      for (const path of [pointer, backlink]) {
        const stat = await lstat(path);
        if (!stat.isFile() || stat.size > 32 * 1024 || await realpath(path) !== path) throw new Error();
      }
      const target = /^gitdir: ([^\r\n]+)\r?\n?$/u.exec(await readFile(pointer, 'utf8'))?.[1];
      const back = (await readFile(backlink, 'utf8')).trim();
      if (!target || !isAbsolute(target) || resolve(target) !== admin || !isAbsolute(back) || resolve(back) !== pointer ||
          await realpath((await git.call(checkout, 'rev-parse', '--show-toplevel')).trim()) !== checkout ||
          await realpath((await git.call(checkout, 'rev-parse', '--absolute-git-dir')).trim()) !== admin ||
          await realpath((await git.call(checkout, 'rev-parse', '--path-format=absolute', '--git-common-dir')).trim()) !== common ||
          (await git.call(checkout, 'rev-parse', '--symbolic-full-name', 'HEAD')).trim() !== 'HEAD' ||
          (await git.call(checkout, 'rev-parse', '--verify', 'HEAD^{commit}')).trim() !== base) throw new Error();
    }
    const workerStatus = await git.status(worker);
    if (repaired) assertChangedFiles(workerStatus, issue);
    else if (workerStatus) throw new Error();
    // A completed verification already has a sealed patch receipt. Before verification,
    // a dirty verifier instead indicates an interrupted or externally altered checkout.
    if (!verified && await git.status(verifier)) throw new Error();
  } catch {
    throw new NightwatchError('reconciliation-required');
  }
}

export function assertChangedFiles(porcelain: string, issue: SupportedIssue = 2): void {
  const [analyzerPath, regressionPath] = intake(issue).paths;
  const seen = new Set<string>();
  if (porcelain && !porcelain.endsWith('\0')) throw new NightwatchError('forbidden-change');
  for (const entry of porcelain.split('\0').slice(0, -1)) {
    const status = entry.slice(0, 2);
    const path = entry.slice(3);
    const modified = [' M', 'M ', 'MM'].includes(status);
    const allowed = (path === analyzerPath && modified) ||
      (path === regressionPath && (modified || ['??', 'A ', 'AM'].includes(status)));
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

export async function stageCandidate(git: Git, checkouts: Checkouts, issue: SupportedIssue = 2): Promise<string> {
  const [analyzerPath, regressionPath] = intake(issue).paths;
  const { worker, verifier, base } = checkouts;
  for (const checkout of [worker, verifier]) {
    const head = (await git.call(checkout, 'rev-parse', 'HEAD')).trim();
    if (head !== base) throw new NightwatchError('forbidden-change');
  }
  assertChangedFiles(await git.status(worker), issue);
  if (await git.status(verifier)) throw new NightwatchError('forbidden-change');
  const baseline = await readCandidate(verifier, analyzerPath);
  const analyzer = await readCandidate(worker, analyzerPath);
  const regression = await readCandidate(worker, regressionPath);
  const destination = join(verifier, regressionPath);
  if (await realpath(dirname(destination)) !== resolve(dirname(destination))) throw new NightwatchError('forbidden-change');
  const trackedRegression = await readCandidate(verifier, regressionPath).then(() => true, (error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  });
  await writeFile(join(verifier, analyzerPath), analyzer);
  await writeFile(destination, regression, { flag: trackedRegression ? 'w' : 'wx' });
  assertChangedFiles(await git.status(verifier), issue);
  return baseline;
}
