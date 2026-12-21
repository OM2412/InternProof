import { githubRepository } from './issue.ts';
import type { GitHubRead } from './github-monitor.ts';
import { validPullRequest } from './scout-api.ts';
import type { ScoutError, ScoutFetch } from './scout-api.ts';

export const workflowPath = '.github/workflows/ci.yml';
const workflowFile = 'ci.yml';
// Git blob of the reviewed local workflow: names alone cannot prove that a PR did not replace the scan.
const contractBlob = 'ddf183762466a64d214cb7bac6d2a51eab549d94';
const maxBytes = 256 * 1024;
const requestTimeoutMs = 5_000;
const pageSize = 20;
const githubWeb = `https://github.com/${githubRepository}`;
const gitHubApi = `https://api.github.com/repos/${githubRepository}`;

export const prUrl = (pr: number) => `${githubWeb}/pull/${pr}`;
const runUrl = (id: number, attempt: number) => `${githubWeb}/actions/runs/${id}/attempts/${attempt}`;
const jobUrl = (runId: number, id: number) => `${githubWeb}/actions/runs/${runId}/job/${id}`;
const obj = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
export const isSha = (value: unknown): value is string =>
  typeof value === 'string' && value.length === 40 && !/[^0-9a-f]/u.test(value);
export const isBranch = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 200 && value !== '@' && !/[^\w./-]/u.test(value) &&
  !value.includes('..') && !value.endsWith('.') && value.split('/').every((part) =>
    part.length > 0 && !part.startsWith('.') && !part.endsWith('.lock'));

function timestamp(value: unknown): string | undefined {
  if (typeof value !== 'string' || (value.length !== 20 && value.length !== 24) ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/u.test(value)) return;
  const date = new Date(value);
  if (!Number.isFinite(date.valueOf())) return;
  const iso = date.toISOString();
  if (iso === value || `${iso.slice(0, 19)}Z` === value) return iso;
}

export function qualityTimeoutMs(value: number | undefined): number {
  return value !== undefined && Number.isFinite(value) ? Math.min(requestTimeoutMs, Math.max(1, value)) : requestTimeoutMs;
}

type ApiResult<T> = { value: T } | { error: ScoutError };
const invalid = { error: { code: 'invalid-response' } } as const;

// GitHub routes below are built only from local literals and validated scalar identifiers. Never use
// response URLs/Link headers, cookies, auth, or redirects. The deadline covers fetch and streamed JSON.
function githubRequester(fetcher: ScoutFetch, timeoutMs: number, github?: GitHubRead, deadlineMs = Infinity) {
  let rateLimited = false;
  return async (path: string, params?: Record<string, string>): Promise<ApiResult<unknown>> => {
    if (rateLimited) return { error: { code: 'rate-limited' } };
    const url = new URL(`${gitHubApi}${path}`);
    url.search = new URLSearchParams(params).toString();
    const timedOut = { error: { code: 'timeout' } } as const;
    const window = Math.min(timeoutMs, deadlineMs - Date.now());
    if (window < 1) return timedOut;
    if (github) return github.get(url, window);
    const controller = new AbortController();
    const deadline = performance.now() + window;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const expired = () => controller.signal.aborted || performance.now() >= deadline;
    const read = async (): Promise<ApiResult<unknown>> => {
      const response = await fetcher(url, { method: 'GET', redirect: 'manual', credentials: 'omit', cache: 'no-store',
        headers: { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' }, signal: controller.signal });
      const discard = (error: ScoutError): ApiResult<unknown> => {
        void response.body?.cancel().catch(() => {});
        return { error };
      };
      if (expired()) return discard(timedOut.error);
      if (response.redirected || (response.status >= 300 && response.status < 400)) return discard({ code: 'redirect' });
      const exhausted = response.headers.get('x-ratelimit-remaining') === '0';
      const throttled = response.status === 429 || (response.status === 403 &&
        (exhausted || response.headers.has('retry-after')));
      if (exhausted || throttled) rateLimited = true;
      if (throttled) return discard({ code: 'rate-limited', httpStatus: response.status });
      if (response.status !== 200) return discard({ code: 'http-error', httpStatus: response.status });
      const length = response.headers.get('content-length');
      if (length !== null && Number(length) > maxBytes) return discard({ code: 'response-too-large' });
      if (!response.body) return { error: { code: 'invalid-json' } };
      const reader = response.body.getReader();
      const cancel = () => { void reader.cancel().catch(() => {}); };
      controller.signal.addEventListener('abort', cancel, { once: true });
      const bytes = new Uint8Array(maxBytes);
      let used = 0;
      let done = false;
      try {
        while (true) {
          const item = await reader.read();
          if (expired()) return timedOut;
          if (item.done) { done = true; break; }
          if (item.value.byteLength > maxBytes - used) return { error: { code: 'response-too-large' } };
          bytes.set(item.value, used);
          used += item.value.byteLength;
        }
      } finally {
        controller.signal.removeEventListener('abort', cancel);
        if (!done) cancel();
        reader.releaseLock();
      }
      let value: unknown;
      try { value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, used))); }
      catch { return { error: { code: 'invalid-json' } }; }
      return expired() ? timedOut : { value };
    };
    try {
      const expiration = new Promise<ApiResult<unknown>>((resolve) => {
        timer = setTimeout(() => { controller.abort(); resolve(timedOut); }, window);
      });
      return await Promise.race([read(), expiration]);
    } catch {
      return expired() ? timedOut : { error: { code: 'request-failed' } };
    } finally {
      clearTimeout(timer);
    }
  };
}

function repository(value: unknown): { id: number; trusted: boolean } | undefined {
  if (!obj(value) || !validPullRequest(value.id) || typeof value.full_name !== 'string') return;
  return { id: value.id, trusted: value.full_name.toLowerCase() === githubRepository.toLowerCase() };
}

export type HeadEvidence = {
  pr: number; url: string; branch: string; sha: string; base: string; baseSha: string;
  repository: typeof githubRepository; observedAt: string;
};
type TrustedPullRequest = { kind: 'trusted'; evidence: HeadEvidence; repoId: number };
type PullRequest = TrustedPullRequest | { kind: 'closed' | 'untrusted' | 'head-changed' | 'base-changed' };
type Target = { pr: number; sha: string; branch: string; baseBranch: string; baseSha?: string };

function parsePullRequest(value: unknown, target: Target, observedAt: string): PullRequest | undefined {
  if (!obj(value) || value.number !== target.pr || !obj(value.base) || !obj(value.head) ||
      !isBranch(value.base.ref) || !isBranch(value.head.ref) || !isSha(value.base.sha) || !isSha(value.head.sha) ||
      (value.state !== 'open' && value.state !== 'closed')) return;
  if (value.state === 'closed') return { kind: 'closed' };
  if (value.head.repo === null || value.base.repo === null) return { kind: 'untrusted' };
  const base = repository(value.base.repo);
  const head = repository(value.head.repo);
  if (!base || !head) return;
  if (!base.trusted || !head.trusted || base.id !== head.id || value.base.ref !== target.baseBranch) return { kind: 'untrusted' };
  if (value.head.sha !== target.sha || value.head.ref !== target.branch) return { kind: 'head-changed' };
  if (target.baseSha !== undefined && value.base.sha !== target.baseSha) return { kind: 'base-changed' };
  return { kind: 'trusted', repoId: base.id, evidence: {
    pr: target.pr, url: prUrl(target.pr), branch: target.branch, sha: target.sha, base: target.baseBranch,
    baseSha: value.base.sha, repository: githubRepository, observedAt,
  } };
}

const statuses = ['completed', 'queued', 'in_progress', 'requested', 'waiting', 'pending'] as const;
const conclusions = ['success', 'failure', 'neutral', 'cancelled', 'skipped', 'timed_out', 'action_required', 'stale', 'startup_failure'] as const;
type CheckStatus = typeof statuses[number];
type Conclusion = typeof conclusions[number];
const includes = <T extends string>(choices: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && (choices as readonly string[]).includes(value);

function checkState(value: Record<string, unknown>): { status: CheckStatus; conclusion: Conclusion | null } | undefined {
  if (!includes(statuses, value.status)) return;
  if (value.status === 'completed') {
    if (includes(conclusions, value.conclusion)) return { status: value.status, conclusion: value.conclusion };
  } else if (value.conclusion === null) return { status: value.status, conclusion: null };
}

export type RunEvidence = {
  id: number; attempt: number; url: string; workflow: typeof workflowPath; event: 'pull_request'; headSha: string;
  baseSha: string; status: CheckStatus; conclusion: Conclusion | null; createdAt: string; updatedAt: string;
};

// The run association records use repository IDs rather than full_name. Check the historical base revision
// from that association, not today's base ref, since pull_request workflows run on GitHub's merge ref.
function parseRun(value: unknown, target: Target, repoId: number): RunEvidence | undefined {
  if (!obj(value) || !validPullRequest(value.id) || !validPullRequest(value.run_attempt) ||
      value.event !== 'pull_request' || value.path !== workflowPath || value.head_sha !== target.sha ||
      value.head_branch !== target.branch || !Array.isArray(value.pull_requests)) return;
  const repo = repository(value.repository);
  const headRepo = repository(value.head_repository);
  if (!repo?.trusted || !headRepo?.trusted || repo.id !== repoId || headRepo.id !== repoId) return;
  const matching = value.pull_requests.filter((item: unknown) => obj(item) && item.number === target.pr);
  if (matching.length !== 1) return;
  const { base, head } = matching[0] as Record<string, unknown>;
  if (!obj(base) || !obj(head) || !obj(base.repo) || !obj(head.repo) || base.repo.id !== repoId ||
      head.repo.id !== repoId || base.ref !== target.baseBranch || !isSha(base.sha) || head.ref !== target.branch ||
      head.sha !== target.sha) return;
  const state = checkState(value);
  const createdAt = timestamp(value.created_at);
  const updatedAt = timestamp(value.updated_at);
  if (!state || !createdAt || !updatedAt || updatedAt < createdAt) return;
  return { id: value.id, attempt: value.run_attempt, url: runUrl(value.id, value.run_attempt), workflow: workflowPath,
    event: 'pull_request', headSha: target.sha, baseSha: base.sha, ...state, createdAt, updatedAt };
}

function rows(value: unknown, field: string): ApiResult<unknown[]> {
  if (!obj(value) || !Array.isArray(value[field]) || typeof value.total_count !== 'number' ||
      !Number.isSafeInteger(value.total_count) || value.total_count < 0) return invalid;
  if (value.total_count > pageSize) return { error: { code: 'page-limit' } };
  const entries = value[field] as unknown[];
  return entries.length === value.total_count ? { value: entries } : invalid;
}

export const jobName = 'Typecheck, tests, build and SonarQube';
export const contractSteps = [
  'Check out source and history', 'Set up Node.js 24', 'Install locked dependencies', 'Typecheck',
  'Run tests and generate LCOV coverage', 'Build', 'Require a coverage report', 'Authenticate to SonarQube with OIDC',
  'Scan and wait for the quality gate', 'Explain fork pull request analysis',
] as const;
export type StepEvidence = {
  name: typeof contractSteps[number]; number: number; status: CheckStatus; conclusion: Conclusion | null;
  startedAt: string | null; completedAt: string | null;
};
export type JobEvidence = {
  id: number; name: typeof jobName; url: string; status: CheckStatus; conclusion: Conclusion | null;
  startedAt: string | null; completedAt: string | null; steps: StepEvidence[];
};

function parseJob(value: unknown, run: RunEvidence): JobEvidence | undefined {
  if (!obj(value) || !validPullRequest(value.id) || value.run_id !== run.id || value.run_attempt !== run.attempt ||
      value.head_sha !== run.headSha || value.name !== jobName || !Array.isArray(value.steps) || value.steps.length > 50) return;
  const state = checkState(value);
  const startedAt = value.started_at === null ? null : timestamp(value.started_at);
  const completedAt = value.completed_at === null ? null : timestamp(value.completed_at);
  if (!state || startedAt === undefined || completedAt === undefined || (startedAt && startedAt < run.createdAt) ||
      (completedAt && (!startedAt || completedAt < startedAt || completedAt > run.updatedAt))) return;
  const steps: StepEvidence[] = [];
  const names = new Set<string>();
  const numbers = new Set<number>();
  for (const step of value.steps as unknown[]) {
    if (!obj(step) || !validPullRequest(step.number) || numbers.has(step.number) || typeof step.name !== 'string') return;
    numbers.add(step.number);
    if (!includes(contractSteps, step.name)) continue; // Do not carry GitHub-generated (or unknown) names into evidence.
    if (names.has(step.name)) return;
    names.add(step.name);
    const stepState = checkState(step);
    const start = step.started_at === null ? null : timestamp(step.started_at);
    const end = step.completed_at === null ? null : timestamp(step.completed_at);
    if (!stepState || start === undefined || end === undefined || (start && (!startedAt || start < startedAt)) ||
        (end && (!start || end < start || (completedAt && end > completedAt)))) return;
    steps.push({ name: step.name, number: step.number, ...stepState, startedAt: start, completedAt: end });
  }
  steps.sort((a, b) => a.number - b.number);
  return { id: value.id, name: jobName, url: jobUrl(run.id, value.id), ...state, startedAt, completedAt, steps };
}

export function githubQualitySource(fetcher: ScoutFetch, timeoutMs: number, github?: GitHubRead, deadlineMs?: number) {
  const get = githubRequester(fetcher, timeoutMs, github, deadlineMs);
  return {
    async current(pr: number, observedAt: () => string): Promise<ApiResult<PullRequest>> {
      if (!validPullRequest(pr)) return invalid;
      const result = await get(`/pulls/${pr}`);
      if ('error' in result) return result;
      const value = result.value;
      if (!obj(value) || value.number !== pr || !obj(value.base)) return invalid;
      if (value.state === 'closed') return repository(value.base.repo)?.trusted ?
        { value: { kind: 'closed' } } : { value: { kind: 'untrusted' } };
      if (!obj(value.head) || !isBranch(value.base.ref) || !isBranch(value.head.ref) ||
          !isSha(value.base.sha) || !isSha(value.head.sha)) return invalid;
      const parsed = parsePullRequest(value, { pr, sha: value.head.sha, branch: value.head.ref,
        baseBranch: value.base.ref, baseSha: value.base.sha }, observedAt());
      return parsed ? { value: parsed } : invalid;
    },
    async head(target: Target, observedAt: () => string): Promise<ApiResult<PullRequest>> {
      const result = await get(`/pulls/${target.pr}`);
      if ('error' in result) return result;
      const parsed = parsePullRequest(result.value, target, observedAt());
      return parsed ? { value: parsed } : invalid;
    },
    async latestRun(target: Target, repoId: number): Promise<ApiResult<RunEvidence | null>> {
      const response = await get(`/actions/workflows/${workflowFile}/runs`, {
        head_sha: target.sha, event: 'pull_request', branch: target.branch, per_page: String(pageSize),
      });
      if ('error' in response) return response;
      const listed = rows(response.value, 'workflow_runs');
      if ('error' in listed) return listed;
      const parsed: RunEvidence[] = [];
      const seen = new Set<number>();
      for (const entry of listed.value) {
        const run = parseRun(entry, target, repoId);
        if (!run || seen.has(run.id)) return invalid;
        parsed.push(run);
        seen.add(run.id);
      }
      parsed.sort((a, b) => a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : b.id - a.id);
      return { value: parsed[0] ?? null };
    },
    async workflowAt(sha: string): Promise<ApiResult<boolean>> {
      const result = await get(`/contents/${workflowPath}`, { ref: sha });
      if ('error' in result) return result;
      const value = result.value;
      if (!obj(value) || value.type !== 'file' || value.path !== workflowPath || !isSha(value.sha)) return invalid;
      return { value: value.sha === contractBlob };
    },
    async job(run: RunEvidence): Promise<ApiResult<JobEvidence | null>> {
      const response = await get(`/actions/runs/${run.id}/attempts/${run.attempt}/jobs`, { per_page: String(pageSize) });
      if ('error' in response) return response;
      const listed = rows(response.value, 'jobs');
      if ('error' in listed) return listed;
      if (listed.value.length === 0) return { value: null };
      // The reviewed workflow declares exactly one job. Extra jobs are not evidence from that contract.
      if (listed.value.length !== 1) return invalid;
      const parsed = parseJob(listed.value[0], run);
      return parsed ? { value: parsed } : invalid;
    },
  };
}
