import { githubRepository, intake, supportedIssueNumbers } from './issue.ts';
import type { GitHubRead } from './github-monitor.ts';

export const projectKey = 'OM2412_InternProof';
const maxResponseBytes = 256 * 1024;
const requestTimeoutMs = 5_000;
const pageSize = 50;
const maxPages = 5;

export type ScoutFetch = (url: URL, init: RequestInit) => Promise<Response>;
export type SonarScope = { branch: 'main' } | { pullRequest: number };
export type ScoutSourceStatus = 'complete' | 'partial' | 'unavailable';
export type ScoutErrorCode = 'rate-limited' | 'timeout' | 'request-failed' | 'redirect' | 'http-error' |
  'response-too-large' | 'invalid-json' | 'invalid-response' | 'invalid-finding' | 'duplicate-finding' |
  'no-quality-gate' | 'page-limit' | 'workflow-failed' | 'authentication-unavailable' | 'unexpected-github-account' |
  'github-cli-unavailable' | 'monitoring-budget-exhausted' | 'unapproved-github-endpoint';

export type ScoutError = { code: ScoutErrorCode; httpStatus?: number };
export type GitHubObservation = {
  source: 'github'; number: number; url: string; state: 'open' | 'closed'; disposition: 'registered';
};
export type GitHubScan = {
  source: 'github'; status: ScoutSourceStatus; issues: GitHubObservation[];
  errors: (ScoutError & { issueNumber: number })[];
};

export type SonarSeverity = 'BLOCKER' | 'CRITICAL' | 'MAJOR' | 'MINOR' | 'INFO';
export type SonarFinding = {
  source: 'sonarcloud'; key: string; severity: SonarSeverity; rule: string; component: string;
  line: number | null; disposition: 'needs-review';
};
export type QualityGateScan = { status: 'complete'; gate: 'OK' | 'WARN' | 'ERROR' } |
  { status: 'unavailable'; error: ScoutError };
export type SonarIssuesScan = {
  status: ScoutSourceStatus; findings: SonarFinding[]; pagesRead: number; totalReported: number | null;
  errors: (ScoutError & { page: number })[];
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export function validPullRequest(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function parseGitHubIssue(value: unknown, number: number, authenticated: boolean): GitHubObservation | undefined {
  if (!isObject(value) || value.number !== number || (value.state !== 'open' && value.state !== 'closed') ||
      Object.hasOwn(value, 'pull_request') || (authenticated &&
        value.repository_url !== `https://api.github.com/repos/${githubRepository}`)) return;
  const task = intake(number);
  // The URL and identity are local registry data, never the remote html_url or title/body.
  return { source: 'github', number: task.number, url: task.url, state: value.state, disposition: 'registered' };
}

function identifier(value: unknown, maxLength: number, forbidden: RegExp): value is string {
  return typeof value === 'string' && value.length <= maxLength && /^[a-zA-Z0-9]/u.test(value) &&
    !forbidden.test(value);
}

function safeRule(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 129) return false;
  const parts = value.split(':');
  return parts.length === 2 && parts.every((part) => identifier(part, 64, /[^\w.-]/u));
}

function safeComponent(value: unknown): value is string {
  if (value === projectKey) return true;
  if (typeof value !== 'string' || value.length > 256 || !value.startsWith(`${projectKey}:`)) return false;
  const path = value.slice(projectKey.length + 1);
  return !/[^\w./-]/u.test(path) && path.split('/').every((part) => part.length > 0 && part !== '.' && part !== '..');
}

function parseFinding(value: unknown): SonarFinding | undefined {
  if (!isObject(value)) return;
  const { key, severity, rule, component, line } = value;
  if (severity !== 'BLOCKER' && severity !== 'CRITICAL' && severity !== 'MAJOR' && severity !== 'MINOR' &&
      severity !== 'INFO') return;
  if (!identifier(key, 128, /[^\w-]/u) || !safeRule(rule) || !safeComponent(component) ||
      (line !== undefined && line !== null && (!validPullRequest(line) || line > 2_147_483_647))) return;
  return { source: 'sonarcloud', key, severity, rule, component, line: line ?? null, disposition: 'needs-review' };
}

function parsePage(value: unknown, page: number) {
  if (!isObject(value) || !Array.isArray(value.issues) || !isObject(value.paging)) return;
  const { pageIndex, pageSize: size, total } = value.paging;
  if (pageIndex !== page || !validPullRequest(size) || size > pageSize ||
      typeof total !== 'number' || !Number.isSafeInteger(total) || total < 0) return;
  const offset = (page - 1) * size;
  if ((page > 1 && offset >= total) || value.issues.length !== Math.min(size, total - offset)) return;
  return { size, total, issues: value.issues as unknown[] };
}

type JsonResponse = { value: unknown } | { error: ScoutError };

// Only the fixed source scanners below construct request URLs. The client never follows redirects, sends credentials,
// rereads a URL from response data, or saves provider-supplied error bodies/headers.
function publicRequester(fetcher: ScoutFetch, timeoutMs: number, deadlineMs = Infinity) {
  let rateLimited = false;
  return async (url: URL): Promise<JsonResponse> => {
    if (rateLimited) return { error: { code: 'rate-limited' } };
    const timeout = { error: { code: 'timeout' } } as const;
    const window = Math.min(timeoutMs, deadlineMs - Date.now());
    if (window < 1) return timeout;
    const controller = new AbortController();
    const deadline = performance.now() + window;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const checkTime = () => {
      if (performance.now() >= deadline) controller.abort();
      controller.signal.throwIfAborted();
    };
    const read = async (): Promise<JsonResponse> => {
      const response = await fetcher(url, { method: 'GET', redirect: 'manual', credentials: 'omit',
        headers: { accept: 'application/json' }, signal: controller.signal });
      const discard = (error: ScoutError): JsonResponse => {
        void response.body?.cancel().catch(() => {});
        return { error };
      };
      if (controller.signal.aborted || performance.now() >= deadline) return discard(timeout.error);
      if (response.redirected || (response.status >= 300 && response.status < 400)) {
        return discard({ code: 'redirect' });
      }
      const exhausted = response.headers.get('x-ratelimit-remaining') === '0';
      const throttled = response.status === 429 || (response.status === 403 &&
        (exhausted || response.headers.has('retry-after')));
      if (throttled || exhausted) rateLimited = true;
      if (throttled) return discard({ code: 'rate-limited', httpStatus: response.status });
      if (response.status !== 200) return discard({ code: 'http-error', httpStatus: response.status });
      const length = response.headers.get('content-length');
      if (length !== null && /^\d+$/u.test(length) && Number(length) > maxResponseBytes) {
        return discard({ code: 'response-too-large' });
      }
      if (!response.body) return { error: { code: 'invalid-json' } };
      const reader = response.body.getReader();
      const bytes = new Uint8Array(maxResponseBytes);
      let used = 0;
      let done = false;
      const cancel = () => { void reader.cancel().catch(() => {}); };
      controller.signal.addEventListener('abort', cancel, { once: true });
      try {
        while (true) {
          const item = await reader.read();
          checkTime();
          if (item.done) { done = true; break; }
          if (item.value.byteLength > bytes.length - used) return { error: { code: 'response-too-large' } };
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
      checkTime();
      return { value };
    };
    try {
      const expired = new Promise<JsonResponse>((resolve) => {
        timer = setTimeout(() => { controller.abort(); resolve(timeout); }, window);
      });
      return await Promise.race([read(), expired]);
    } catch {
      if (performance.now() >= deadline) controller.abort();
      return controller.signal.aborted ? timeout : { error: { code: 'request-failed' } };
    } finally {
      clearTimeout(timer);
    }
  };
}

export function scoutSources(scope: SonarScope, fetcher: ScoutFetch, timeoutMs = requestTimeoutMs,
  githubRead?: GitHubRead, deadlineMs?: number) {
  const timeout = Number.isFinite(timeoutMs) ? Math.min(requestTimeoutMs, Math.max(1, timeoutMs)) : requestTimeoutMs;
  const pr = 'pullRequest' in scope ? scope.pullRequest : undefined;
  if ('pullRequest' in scope && !validPullRequest(pr)) throw new Error('invalid-pull-request');
  // Each host has its own budget; the gate and issues endpoints share Sonar's throttle state.
  const github = githubRead ? (url: URL): Promise<JsonResponse> => {
    const window = Math.min(timeout, (deadlineMs ?? Infinity) - Date.now());
    return window < 1 ? Promise.resolve({ error: { code: 'timeout' } }) : githubRead.get(url, window);
  } : publicRequester(fetcher, timeout, deadlineMs);
  const sonar = publicRequester(fetcher, timeout, deadlineMs);
  const sonarUrl = (path: '/api/qualitygates/project_status' | '/api/issues/search') => {
    const url = new URL(path, 'https://sonarcloud.io');
    if (pr !== undefined) url.searchParams.set('pullRequest', String(pr));
    else url.searchParams.set('branch', 'main');
    return url;
  };

  return {
    async githubIssues(): Promise<GitHubScan> {
      const issues: GitHubObservation[] = [];
      const errors: GitHubScan['errors'] = [];
      for (const number of supportedIssueNumbers) {
        const url = new URL(`https://api.github.com/repos/${githubRepository}/issues/${number}`);
        const result = await github(url);
        if ('error' in result) { errors.push({ ...result.error, issueNumber: number }); continue; }
        const issue = parseGitHubIssue(result.value, number, githubRead !== undefined);
        if (issue) issues.push(issue);
        else errors.push({ code: 'invalid-response', issueNumber: number });
      }
      return { source: 'github', status: errors.length === 0 ? 'complete' : issues.length ? 'partial' : 'unavailable',
        issues, errors };
    },

    async qualityGate(): Promise<QualityGateScan> {
      const url = sonarUrl('/api/qualitygates/project_status');
      url.searchParams.set('projectKey', projectKey);
      const result = await sonar(url);
      if ('error' in result) return { status: 'unavailable', error: result.error };
      const value = result.value;
      const gate = isObject(value) && isObject(value.projectStatus) ? value.projectStatus.status : undefined;
      if (gate === 'OK' || gate === 'WARN' || gate === 'ERROR') return { status: 'complete', gate };
      return { status: 'unavailable', error: { code: gate === 'NONE' ? 'no-quality-gate' : 'invalid-response' } };
    },

    async sonarIssues(): Promise<SonarIssuesScan> {
      const findings: SonarFinding[] = [];
      const errors: SonarIssuesScan['errors'] = [];
      const seen = new Set<string>();
      let size: number | undefined;
      let totalReported: number | null = null;
      let pagesRead = 0;
      for (let page = 1; page <= maxPages; page++) {
        const url = sonarUrl('/api/issues/search');
        url.searchParams.set('componentKeys', projectKey);
        url.searchParams.set('resolved', 'false');
        url.searchParams.set('p', String(page));
        url.searchParams.set('ps', String(pageSize));
        const result = await sonar(url);
        if ('error' in result) { errors.push({ ...result.error, page }); break; }
        const parsed = parsePage(result.value, page);
        if (!parsed || (totalReported !== null && (parsed.total !== totalReported || parsed.size !== size))) {
          errors.push({ code: 'invalid-response', page });
          break;
        }
        size = parsed.size;
        totalReported = parsed.total;
        pagesRead++;
        const invalid = new Set<ScoutErrorCode>();
        for (const raw of parsed.issues) {
          const finding = parseFinding(raw);
          if (!finding) invalid.add('invalid-finding');
          else if (seen.has(finding.key)) invalid.add('duplicate-finding');
          else { seen.add(finding.key); findings.push(finding); }
        }
        for (const code of invalid) errors.push({ code, page });
        if (page * size >= totalReported) break;
        if (page === maxPages) errors.push({ code: 'page-limit', page });
      }
      return { status: errors.length === 0 ? 'complete' : pagesRead ? 'partial' : 'unavailable', findings,
        pagesRead, totalReported, errors };
    },
  };
}
