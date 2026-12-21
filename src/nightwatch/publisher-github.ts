import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { delimiter, isAbsolute, join } from 'node:path';
import { githubRepository } from './issue.ts';
import { isObject } from './persistence.ts';
import { childEnv, execute, findFile } from './safety.ts';
import type { Execute } from './safety.ts';

const repo = `repos/${githubRepository}`;
export const commitIdentity = Object.freeze({ name: 'InternProof NightWatch', email: 'nightwatch@internproof.invalid',
  date: '2000-01-01T00:00:00Z', gitDate: '946684800 +0000' });

export type CandidateCommit = {
  sha: string; base: string; baseTree: string; tree: string; message: string;
  blobs: readonly { path: string; sha: string; content: string }[];
};

export type RemotePullRequest = {
  number: number; state: string; url: string; headRef: string; headSha: string; headRepo: string | null;
  baseRef: string; baseRepo: string | null;
};

export interface CandidateRemote {
  preflight(): Promise<void>;
  ref(branch: string): Promise<string | undefined>;
  pullRequests(branch: string): Promise<readonly RemotePullRequest[]>;
  upload(candidate: CandidateCommit): Promise<void>;
  createRef(branch: string, sha: string): Promise<void>;
  createPullRequest(branch: string, baseBranch: string, issue: number, runId: string): Promise<void>;
}

export const validGitHubSha = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{40}$/u.test(value);
export const isPublisherRepository = (name: unknown): name is string =>
  typeof name === 'string' && name.toLowerCase() === githubRepository.toLowerCase();

export class RemoteObjectConflict extends Error {}
export class PublicationDeadline extends Error {}

export function publicationTimeLeft(deadlineMs?: number): number {
  if (deadlineMs === undefined) return 20_000;
  const remaining = Math.floor(deadlineMs - Date.now());
  if (!Number.isFinite(remaining) || remaining <= 0) throw new PublicationDeadline();
  return Math.min(20_000, remaining);
}

export async function githubCandidateRemote(cwd: string, deadlineMs?: number): Promise<CandidateRemote | undefined> {
  const env = { ...childEnv(process.env, true), GH_HOST: 'github.com', GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1',
    GH_NO_EXTENSION_UPDATE_NOTIFIER: '1', GH_PAGER: '' };
  const exe = process.platform === 'win32' ? 'gh.exe' : 'gh';
  const gh = await findFile((childEnv().PATH ?? '').split(delimiter).filter(isAbsolute).map((dir) => join(dir, exe)))
    .catch(() => undefined);
  if (!gh) return undefined;
  return githubRemoteCommands(gh, cwd, execute, env, deadlineMs);
}

// Only fixed endpoint families and argv are used. Request JSON is passed by file (no payload or credentials in argv).
export function githubRemoteCommands(gh: string, cwd: string, run: Execute, env: Record<string, string>,
  deadlineMs?: number): CandidateRemote {
  const call = async (args: string[]) => run(gh, args, { cwd, env, timeout: publicationTimeLeft(deadlineMs) });
  const api = (method: 'GET' | 'POST', endpoint: string, ...args: string[]) =>
    call(['api', '--hostname', 'github.com', '--method', method, endpoint, ...args]);
  const get = async (endpoint: string, jq?: string): Promise<unknown> =>
    JSON.parse(await api('GET', endpoint, ...(jq ? ['--jq', jq] : [])));
  const post = async (endpoint: string, data: object, jq: string): Promise<unknown> => {
    const temporary = await mkdtemp(join(cwd, 'github-request-'));
    const request = join(temporary, 'request.json');
    try {
      await writeFile(request, JSON.stringify(data), { flag: 'wx', mode: 0o600 });
      return JSON.parse(await api('POST', endpoint, '--input', request, '--jq', jq));
    } finally {
      await rm(temporary, { recursive: true, force: true }).catch(() => undefined);
    }
  };
  const assertObject = async (endpoint: string, data: object, expected: string) => {
    if (await post(endpoint, data, '{sha: .sha}').then((value) => isObject(value) ? value.sha : undefined) !== expected) {
      throw new RemoteObjectConflict();
    }
  };

  return {
    async preflight() {
      await call(['auth', 'status', '--hostname', 'github.com', '--active']);
      const value = await get(repo, '{full_name, can_push: .permissions.push}');
      if (!isObject(value) || !isPublisherRepository(value.full_name) || value.can_push !== true) throw new Error();
    },
    async ref(branch) {
      const ref = `refs/heads/${branch}`;
      const encodedBranch = branch.split('/').map(encodeURIComponent).join('/');
      const values = await get(`${repo}/git/matching-refs/heads/${encodedBranch}`,
        'map({ref, sha: .object.sha, type: .object.type})');
      if (!Array.isArray(values) || values.length >= 100 || values.some((value) => !isObject(value) ||
          typeof value.ref !== 'string' || !value.ref.startsWith(ref))) throw new Error();
      const exact = values.filter((value) => value.ref === ref);
      if (exact.length > 1 || values.some((value) => value.ref.startsWith(`${ref}/`))) throw new RemoteObjectConflict();
      if (!exact.length) return undefined;
      if (exact[0].type !== 'commit' || !validGitHubSha(exact[0].sha)) throw new RemoteObjectConflict();
      return exact[0].sha;
    },
    async pullRequests(branch) {
      // Include all states and owners, so a fork with the same head ref or a closed PR cannot be mistaken for absence.
      const found: RemotePullRequest[] = [];
      const seen = new Set<number>();
      for (let page = 1; page <= 10; page++) {
        const values = await get(`${repo}/pulls?state=all&sort=created&direction=asc&per_page=100&page=${page}`,
          'map({number, state, url: .html_url, headRef: .head.ref, headSha: .head.sha, headRepo: .head.repo.full_name, baseRef: .base.ref, baseRepo: .base.repo.full_name})');
        if (!Array.isArray(values) || values.length > 100) throw new Error();
        for (const value of values) {
          if (!isObject(value) || typeof value.number !== 'number' || !Number.isSafeInteger(value.number) || value.number <= 0 ||
              seen.has(value.number) || typeof value.headRef !== 'string') throw new Error();
          seen.add(value.number);
          if (value.headRef !== branch) continue;
          if (typeof value.state !== 'string' || typeof value.url !== 'string' || !validGitHubSha(value.headSha) ||
              (typeof value.headRepo !== 'string' && value.headRepo !== null) || typeof value.baseRef !== 'string' ||
              (typeof value.baseRepo !== 'string' && value.baseRepo !== null)) throw new RemoteObjectConflict();
          found.push({ number: value.number, state: value.state, url: value.url, headRef: value.headRef,
            headSha: value.headSha, headRepo: value.headRepo, baseRef: value.baseRef, baseRepo: value.baseRepo });
        }
        if (values.length < 100) return found;
      }
      throw new Error(); // The bounded inventory is inconclusive; never POST on that evidence.
    },
    async upload(candidate) {
      for (const blob of candidate.blobs) {
        await assertObject(`${repo}/git/blobs`, { content: blob.content, encoding: 'base64' }, blob.sha);
      }
      await assertObject(`${repo}/git/trees`, { base_tree: candidate.baseTree,
        tree: candidate.blobs.map(({ path, sha }) => ({ path, sha, mode: '100644', type: 'blob' })) }, candidate.tree);
      const { name, email, date } = commitIdentity;
      const identity = { name, email, date };
      await assertObject(`${repo}/git/commits`, { message: candidate.message, tree: candidate.tree,
        parents: [candidate.base], author: identity, committer: identity }, candidate.sha);
    },
    async createRef(branch, sha) {
      // POST alone is a server-atomic create. There are deliberately no update/delete/force endpoints.
      await post(`${repo}/git/refs`, { ref: `refs/heads/${branch}`, sha }, '{ref}');
    },
    async createPullRequest(branch, baseBranch, issue, runId) {
      await post(`${repo}/pulls`, { head: branch, base: baseBranch,
        title: `NightWatch candidate for issue #${issue}`, body: `Verified NightWatch run: ${runId}\n\nRelated to #${issue}.`,
        draft: true, maintainer_can_modify: false }, '{number}');
    },
  };
}
