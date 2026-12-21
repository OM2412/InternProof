import { lstat, mkdtemp, open, realpath, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { inspectNightwatchResult } from './engine.ts';
import { githubRepository, intake, isSupportedIssue } from './issue.ts';
import type { SupportedIssue } from './issue.ts';
import { digest, digestJson, inspectDirectory, isObject, newJson, validRunId } from './persistence.ts';
import { commitIdentity, githubCandidateRemote, isPublisherRepository, PublicationDeadline, publicationTimeLeft,
  RemoteObjectConflict, validGitHubSha } from './publisher-github.ts';
import type { CandidateCommit, CandidateRemote, RemotePullRequest } from './publisher-github.ts';
import type { Git } from './worktree.ts';

export type PublishCandidateInput = {
  runRoot: string; runId: string; issue: SupportedIssue; base: string; patchSha256: string; shiftDirectory: string; workspace: string;
};
export type PublicationReceipt = { branch: string; sha: string; pr: number; url: string };
export type PublishCandidateResult = { status: 'published'; receipt: PublicationReceipt } |
  { status: 'unavailable'; reason: 'publication-disabled' | 'github-unavailable' | 'publication-unconfirmed' | 'publication-deadline' } |
  { status: 'blocked'; reason: 'invalid-candidate' | 'forbidden-change' | 'publication-state-conflict' | 'remote-conflict' | 'base-moved' };
export type PublishCandidateOptions = { enabled?: boolean; git?: Git; baseBranch?: string; deadlineMs?: number; remote?: CandidateRemote };

type BlockedReason = Extract<PublishCandidateResult, { status: 'blocked' }>['reason'];
class Blocked extends Error {
  readonly reason: BlockedReason;
  constructor(reason: BlockedReason) { super(reason); this.reason = reason; }
}
const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT';
const sha256 = /^[a-f0-9]{64}$/u;
const oid = '[a-f0-9]{40}';
const rawEntry = new RegExp(`^:(000000|100644) 100644 (${oid}) (${oid}) ([AM])$`, 'u');
const regularLimit = 128 * 1024;
const within = (parent: string, child: string) => {
  const path = relative(parent, child);
  return path !== '' && !isAbsolute(path) && path !== '..' && !path.startsWith(`..${sep}`);
};

function validBaseBranch(branch: string) {
  return branch.length <= 128 && /^[a-zA-Z0-9][a-zA-Z0-9._/-]*$/u.test(branch) && !branch.includes('..') &&
    !branch.startsWith('nightwatch/') && branch.split('/').every((part) =>
      part && !part.startsWith('.') && !part.endsWith('.') && !part.endsWith('.lock'));
}

async function regularFile(path: string, limit: number): Promise<Buffer> {
  const stat = await lstat(path);
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > limit || await realpath(path) !== path) throw new Error();
  const handle = await open(path, 'r');
  try {
    const opened = await handle.stat();
    if (opened.ino !== stat.ino || opened.dev !== stat.dev || opened.size !== stat.size || opened.nlink !== 1) throw new Error();
    const buffer = Buffer.alloc(stat.size + 1);
    const { bytesRead } = await handle.read({ buffer, length: buffer.length, position: 0 });
    if (bytesRead !== stat.size) throw new Error();
    return buffer.subarray(0, bytesRead);
  } finally { await handle.close(); }
}

async function readCandidate(input: PublishCandidateInput) {
  const { runRoot, runId, issue, base, patchSha256, shiftDirectory, workspace } = input;
  if (!isSupportedIssue(issue) || !validRunId(runId) || !validGitHubSha(base) || !sha256.test(patchSha256) ||
      ![workspace, runRoot, shiftDirectory].every((path) => isAbsolute(path) && resolve(path) === path) ||
      runRoot !== join(workspace, '.runtime', 'nightwatch') || !within(runRoot, shiftDirectory)) throw new Error();
  const runDirectory = join(runRoot, runId);
  if (shiftDirectory === runDirectory || within(runDirectory, shiftDirectory)) throw new Error();
  for (const path of [workspace, runRoot, runDirectory, shiftDirectory, join(runDirectory, 'effects')]) await inspectDirectory(path);
  const result = await inspectNightwatchResult(runRoot, runId, issue, base);
  if (result?.status !== 'verified' || result.patchSha256 !== patchSha256) throw new Error();
  const patch = await regularFile(join(runDirectory, 'candidate.patch'), 4 * 1024 * 1024);
  if (!patch.length || digest(patch) !== patchSha256) throw new Error();
  return { runDirectory, patch };
}

async function stageCommit(git: Git, scratch: string, input: PublishCandidateInput, patch: Buffer) {
  const { workspace, base, issue, runId } = input;
  const checkout = join(scratch, 'checkout');
  const patchPath = join(scratch, 'candidate.patch');
  const root = (await git.call(workspace, 'rev-parse', '--show-toplevel')).trim();
  if (await realpath(root) !== workspace) throw new Error();
  await git.call(scratch, 'clone', '--local', '--no-hardlinks', '--dissociate', '--no-checkout', '--no-tags', '--template=',
    '--', workspace, checkout);
  await git.call(checkout, 'remote', 'remove', 'origin');
  await git.call(checkout, 'checkout', '--detach', base);
  if ((await git.call(checkout, 'rev-parse', '--verify', 'HEAD^{commit}')).trim() !== base || await git.status(checkout)) throw new Error();
  await writeFile(patchPath, patch, { flag: 'wx', mode: 0o600 });
  await git.call(checkout, 'apply', '--index', '--whitespace=nowarn', '--', patchPath);

  const paths = intake(issue).paths;
  const entries = (await git.call(checkout, 'diff', '--cached', '--raw', '--no-abbrev', '--no-renames', '-z', base, '--')).split('\0');
  if (entries.length !== 5 || entries.at(-1) !== '') throw new Error();
  const staged = new Map<string, { sha: string; status: string }>();
  for (let offset = 0; offset < 4; offset += 2) {
    const match = rawEntry.exec(entries[offset]);
    const path = entries[offset + 1];
    if (!match || staged.has(path) || !paths.some((expected) => path === expected)) throw new Error();
    const [, mode, oldSha, sha, status] = match;
    if (sha === '0'.repeat(40) || sha === oldSha || (status === 'A'
      ? path !== paths[1] || mode !== '000000' || oldSha !== '0'.repeat(40)
      : mode !== '100644' || oldSha === '0'.repeat(40))) throw new Error();
    staged.set(path, { sha, status });
  }
  const statuses = (await git.status(checkout)).split('\0');
  if (statuses.length !== 3 || statuses.at(-1) !== '' || !paths.every((path) =>
    statuses.includes(`${staged.get(path)?.status}  ${path}`))) throw new Error();
  const stagedPatch = await git.call(checkout, 'diff', '--cached', '--no-ext-diff', '--no-textconv', '--binary', 'HEAD', '--', ...paths);
  if (!Buffer.from(stagedPatch).equals(patch)) throw new Error();

  const blobs = await Promise.all(paths.map(async (path) => {
    const bytes = await regularFile(join(checkout, path), regularLimit);
    const content = await git.call(checkout, 'cat-file', 'blob', staged.get(path)!.sha);
    if (content.includes('\0') || !Buffer.from(content).equals(bytes) ||
      (await git.call(checkout, 'hash-object', '--no-filters', '--', path)).trim() !== staged.get(path)!.sha) throw new Error();
    return { path, sha: staged.get(path)!.sha, content: bytes.toString('base64') };
  }));
  const baseTree = (await git.call(checkout, 'rev-parse', '--verify', 'HEAD^{tree}')).trim();
  const tree = (await git.call(checkout, 'write-tree')).trim();
  if (!validGitHubSha(baseTree) || !validGitHubSha(tree) || tree === baseTree) throw new Error();
  const message = `NightWatch candidate for issue #${issue}\n\nRun: ${runId}\n`;
  const identity = `${commitIdentity.name} <${commitIdentity.email}> ${commitIdentity.gitDate}`;
  return async (): Promise<CandidateCommit> => {
    const commitFile = join(scratch, 'commit.txt');
    // Materialize the unsigned commit expected from GitHub's Git DB, without hooks or ambient identity.
    await writeFile(commitFile, `tree ${tree}\nparent ${base}\nauthor ${identity}\ncommitter ${identity}\n\n${message}`, { flag: 'wx' });
    const sha = (await git.call(checkout, 'hash-object', '-w', '-t', 'commit', '--', commitFile)).trim();
    if (!validGitHubSha(sha) || sha === base) throw new Error();
    return { sha, base, baseTree, tree, blobs, message };
  };
}

type PublicationIntent = { schema: 1; repository: string; runId: string; issue: SupportedIssue; base: string;
  baseBranch: string; patchSha256: string; branch: string; sha: string };

async function record(path: string): Promise<Record<string, unknown> | undefined> {
  try {
    const data: unknown = JSON.parse((await regularFile(path, 16 * 1024)).toString('utf8'));
    if (!isObject(data)) throw new Error();
    const { digest: checksum, ...body } = data;
    if (checksum !== digestJson(body)) throw new Error();
    return body;
  } catch (error) {
    if (missing(error)) return undefined;
    throw new Blocked('publication-state-conflict');
  }
}

async function save(path: string, value: object): Promise<boolean> {
  try {
    await newJson(path, { ...value, digest: digestJson(value) });
    // newJson fsyncs the record and installs it without replacement. Sync its directory on POSIX too.
    if (process.platform !== 'win32') {
      const directory = await open(dirname(path), 'r');
      try { await directory.sync(); }
      finally { await directory.close(); }
    }
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw new Blocked('publication-state-conflict');
  }
}

const prUrl = (pr: number) => `https://github.com/${githubRepository}/pull/${pr}`;
const validPr = (pr: unknown): pr is number => typeof pr === 'number' && Number.isSafeInteger(pr) && pr > 0 && pr !== 8;

function localReceipt(value: unknown, intent: PublicationIntent): PublicationReceipt {
  if (!isObject(value) || !validPr(value.pr) || value.url !== prUrl(value.pr) || value.branch !== intent.branch ||
      value.sha !== intent.sha) throw new Blocked('publication-state-conflict');
  return { branch: intent.branch, sha: intent.sha, pr: value.pr, url: prUrl(value.pr) };
}

function remoteReceipt(pulls: readonly RemotePullRequest[], intent: PublicationIntent): PublicationReceipt | undefined {
  const matches = pulls.filter((pr) => pr.headRef === intent.branch);
  if (!matches.length) return undefined;
  const [pr] = matches;
  if (matches.length !== 1 || !validPr(pr.number) || (pr.state !== 'open') || pr.url !== prUrl(pr.number) ||
      !isPublisherRepository(pr.headRepo) || !isPublisherRepository(pr.baseRepo) || pr.baseRef !== intent.baseBranch ||
      pr.headSha !== intent.sha) throw new Blocked('remote-conflict');
  return { branch: intent.branch, sha: intent.sha, pr: pr.number, url: prUrl(pr.number) };
}

async function publishRemote(remote: CandidateRemote, candidate: CandidateCommit, intent: PublicationIntent,
  runDirectory: string, deadlineMs?: number): Promise<PublishCandidateResult> {
  const { branch, sha, baseBranch, base, issue, runId } = intent;
  const intentPath = join(runDirectory, 'publication.intent.json');
  const prStartedPath = join(runDirectory, 'publication.pr-started.json');
  const receiptPath = join(runDirectory, 'publication.receipt.json');
  const intentDigest = digestJson(intent);
  const authorization = { intentDigest };
  const inspect = async () => {
    const receipt = remoteReceipt(await remote.pullRequests(branch), intent);
    const ref = await remote.ref(branch);
    if ((ref !== undefined && ref !== sha) || (receipt && ref !== sha)) throw new Blocked('remote-conflict');
    return { ref, receipt };
  };
  const checkBase = async () => {
    if (await remote.ref(baseBranch) !== base) throw new Blocked('base-moved');
  };
  const getIntent = async () => {
    const value = await record(intentPath);
    if (value && digestJson(value) !== intentDigest) throw new Blocked('publication-state-conflict');
    return value;
  };
  const getStarted = async () => {
    const value = await record(prStartedPath);
    if (value && digestJson(value) !== digestJson(authorization)) throw new Blocked('publication-state-conflict');
    return value;
  };
  const getReceipt = async () => {
    const value = await record(receiptPath);
    if (!value) return undefined;
    if (value.intentDigest !== intentDigest) throw new Blocked('publication-state-conflict');
    return localReceipt(value.receipt, intent);
  };
  const finish = async (receipt: PublicationReceipt): Promise<PublishCandidateResult> => {
    if (!await getStarted()) throw new Blocked('remote-conflict');
    if (!await save(receiptPath, { intentDigest, receipt })) {
      const prior = await getReceipt();
      if (!prior || digestJson(prior) !== digestJson(receipt)) throw new Blocked('publication-state-conflict');
    }
    return { status: 'published', receipt };
  };
  const unconfirmed = { status: 'unavailable', reason: 'publication-unconfirmed' } as const;
  let prior = await getIntent();
  const saved = await getReceipt();
  let started = await getStarted();
  if (saved || started) prior ??= await getIntent();
  if ((!prior && (saved || started)) || (saved && !started)) throw new Blocked('publication-state-conflict');
  let observed = await inspect();
  if (saved) {
    if (!observed.receipt || digestJson(saved) !== digestJson(observed.receipt)) throw new Blocked('remote-conflict');
    return { status: 'published', receipt: saved };
  }
  if (!prior) {
    // Do not adopt a pre-existing branch or PR that has no matching durable intent.
    prior = await getIntent();
    if (!prior) {
      if (observed.ref || observed.receipt) throw new Blocked('remote-conflict');
      await checkBase();
      if (!await save(intentPath, intent) && !await getIntent()) throw new Blocked('publication-state-conflict');
    }
  }
  if (observed.receipt) return finish(observed.receipt);
  started ??= await getStarted();
  if (started) {
    if (observed.ref !== sha) throw new Blocked('remote-conflict');
    return unconfirmed;
  }

  if (!observed.ref) {
    await checkBase();
    publicationTimeLeft(deadlineMs);
    await remote.upload(candidate);
    observed = await inspect();
    if (observed.receipt) return finish(observed.receipt);
    if (!observed.ref) {
      if (await getStarted()) throw new Blocked('remote-conflict');
      await checkBase();
      // A timeout or already-created response is not proof of failure; inspect the exact ref again.
      publicationTimeLeft(deadlineMs);
      await remote.createRef(branch, sha).catch(() => undefined);
      observed = await inspect();
      if (observed.receipt) return finish(observed.receipt);
      if (!observed.ref) return unconfirmed;
    }
  }

  // Reconcile again immediately before reserving the one-shot PR attempt.
  const beforeCreate = await inspect();
  if (beforeCreate.receipt) return finish(beforeCreate.receipt);
  if (beforeCreate.ref !== sha) throw new Blocked('remote-conflict');
  await checkBase();
  publicationTimeLeft(deadlineMs);
  if (!await save(prStartedPath, authorization)) {
    if (!await getStarted()) throw new Blocked('publication-state-conflict');
    const current = await inspect();
    return current.receipt ? finish(current.receipt) : unconfirmed;
  }
  // Once reserved, an unknown outcome can be reconciled by reads, but never by another create.
  publicationTimeLeft(deadlineMs);
  await remote.createPullRequest(branch, baseBranch, issue, runId).catch(() => undefined);
  const current = await inspect();
  if (current.ref !== sha) throw new Blocked('remote-conflict');
  return current.receipt ? finish(current.receipt) : unconfirmed;
}

export async function publishCandidate(input: PublishCandidateInput, options: PublishCandidateOptions = {}): Promise<PublishCandidateResult> {
  if (options.enabled !== true) return { status: 'unavailable', reason: 'publication-disabled' };
  const { git, baseBranch = 'main', deadlineMs } = options;
  if (!git || !validBaseBranch(baseBranch)) return { status: 'blocked', reason: 'invalid-candidate' };
  let scratch: string | undefined;
  try {
    publicationTimeLeft(deadlineMs);
    const verified = await readCandidate(input).catch(() => { throw new Blocked('invalid-candidate'); });
    publicationTimeLeft(deadlineMs);
    scratch = await mkdtemp(join(input.shiftDirectory, 'publisher-')).catch(() => { throw new Blocked('publication-state-conflict'); });
    const materialize = await stageCommit(git, scratch, input, verified.patch).catch(() => { throw new Blocked('forbidden-change'); });
    publicationTimeLeft(deadlineMs);
    const remote = options.remote ?? await githubCandidateRemote(scratch, deadlineMs);
    publicationTimeLeft(deadlineMs);
    if (!remote || !await remote.preflight().then(() => true, (error: unknown) => {
      if (error instanceof PublicationDeadline) throw error;
      publicationTimeLeft(deadlineMs);
      return false;
    })) return { status: 'unavailable', reason: 'github-unavailable' };
    publicationTimeLeft(deadlineMs);
    const candidate = await materialize().catch(() => { throw new Blocked('forbidden-change'); });
    const { runId, issue, base, patchSha256 } = input;
    const intent: PublicationIntent = { schema: 1, repository: githubRepository, runId, issue, base, baseBranch, patchSha256,
      branch: `nightwatch/candidate/issue-${issue}/${runId}`, sha: candidate.sha };
    return await publishRemote(remote, candidate, intent, verified.runDirectory, deadlineMs);
  } catch (error) {
    if (error instanceof PublicationDeadline) return { status: 'unavailable', reason: 'publication-deadline' };
    if (error instanceof Blocked) return { status: 'blocked', reason: error.reason };
    if (error instanceof RemoteObjectConflict) return { status: 'blocked', reason: 'remote-conflict' };
    return { status: 'unavailable', reason: 'publication-unconfirmed' };
  } finally {
    if (scratch) await rm(scratch, { recursive: true, force: true }).catch(() => undefined);
  }
}
