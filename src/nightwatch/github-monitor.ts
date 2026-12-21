import { spawn } from 'node:child_process';
import { delimiter, isAbsolute, join } from 'node:path';
import { githubRepository, isSupportedIssue } from './issue.ts';
import { isObject } from './persistence.ts';
import { isBranch, isSha } from './quality-api.ts';
import { childEnv, findFile } from './safety.ts';
import { validPullRequest } from './scout-api.ts';
import type { ScoutError } from './scout-api.ts';

const host = 'github.com';
const origin = 'https://api.github.com';
const repoPath = `/repos/${githubRepository}`;
const expectedAccount = 'OM2412';
const maxBody = 256 * 1024;
const maxHeaders = 16 * 1024;
export const monitoringRequestLimit = 3600;
export const githubQuotaReserve = 50;

export type GitHubRate = { limit?: number; remaining?: number; resetAt?: number; retryAt?: number };
export type GitHubAuth = 'authenticated' | 'anonymous' | 'unavailable' | 'simulated';
export type GitHubResult<T = unknown> = { value: T } | { error: ScoutError };
export interface GitHubRead {
  get(url: URL, timeoutMs?: number): Promise<GitHubResult>;
  snapshot(): { authentication: 'authenticated' | 'unavailable'; rateLimit?: GitHubRate };
}

type CommandResult = { stdout: Buffer; ok: boolean } | { error: 'timeout' | 'response-too-large' | 'request-failed' };
export type MonitoringCommand = (file: string, args: readonly string[], options: {
  cwd: string; env: Record<string, string>; timeout: number;
}) => Promise<CommandResult>;

export function githubMonitorEnv(source = process.env) {
  return { ...childEnv(source, true), GH_HOST: host, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1',
    GH_NO_EXTENSION_UPDATE_NOTIFIER: '1', GH_TELEMETRY: 'false', NO_COLOR: '1' };
}

export function availableGh() {
  const exe = process.platform === 'win32' ? 'gh.exe' : 'gh';
  return findFile((childEnv().PATH ?? '').split(delimiter).filter(isAbsolute).map((dir) => join(dir, exe)));
}

// Do not inherit stderr, a terminal, proxy/debug overrides, or token environment variables. Kill on
// excess output or deadline, and never expose process errors (which may contain argv or output).
const runGh: MonitoringCommand = (file, args, { cwd, env, timeout }) => new Promise((resolve) => {
  const child = spawn(file, args, { cwd, env, windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'ignore'] });
  const deadline = performance.now() + timeout;
  const chunks: Buffer[] = [];
  let size = 0;
  let settled = false;
  const finish = (result: CommandResult) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    resolve(result);
    if ('error' in result) child.kill('SIGKILL');
  };
  const timer = setTimeout(() => finish({ error: 'timeout' }), timeout);
  child.stdout.on('data', (chunk: Buffer) => {
    if (settled) return;
    size += chunk.length;
    if (size > maxBody + maxHeaders) finish({ error: 'response-too-large' });
    else chunks.push(chunk);
  });
  child.once('error', () => finish({ error: 'request-failed' }));
  child.once('close', (code) => {
    if (!settled) finish(performance.now() >= deadline ? { error: 'timeout' } :
      { stdout: Buffer.concat(chunks, size), ok: code === 0 });
  });
});

export function githubRepoUrl(path = '', query?: Record<string, string>): URL {
  const url = new URL(`${origin}${repoPath}${path}`);
  url.search = new URLSearchParams(query).toString();
  return url;
}

const positive = (value: string) => /^[1-9]\d*$/u.test(value) && validPullRequest(Number(value));

// Defense in depth at the process boundary. No caller-supplied headers, methods, arbitrary hosts,
// repository names, pagination links or workflow paths can reach gh.
function approvedEndpoint(url: URL): string | undefined {
  if (url.origin !== origin || url.username || url.password || url.hash || !url.pathname.startsWith(repoPath)) return;
  const path = url.pathname.slice(repoPath.length);
  const params = url.searchParams;
  const exact = (...keys: string[]) => params.size === keys.length && keys.every((key) => params.has(key));
  const encoded = (branch: string) => {
    try { return isBranch(decodeURIComponent(branch)) && encodeURIComponent(decodeURIComponent(branch)) === branch; }
    catch { return false; }
  };
  const issue = /^\/issues\/([1-9]\d*)$/u.exec(path);
  const pr = /^\/pulls\/([1-9]\d*)$/u.exec(path);
  const job = /^\/actions\/runs\/([1-9]\d*)\/attempts\/([1-9]\d*)\/jobs$/u.exec(path);
  const branch = /^\/branches\/([^/]+)$/u.exec(path);
  if ((exact() && (path === '' || (issue && isSupportedIssue(Number(issue[1]))) || (pr && positive(pr[1])) ||
        (branch && encoded(branch[1])))) ||
      (path === '/actions/workflows/ci.yml/runs' && exact('head_sha', 'event', 'branch', 'per_page') &&
        isSha(params.get('head_sha')) && params.get('event') === 'pull_request' && isBranch(params.get('branch')) && params.get('per_page') === '20') ||
      (path === '/contents/.github/workflows/ci.yml' && exact('ref') && isSha(params.get('ref'))) ||
      (job && positive(job[1]) && positive(job[2]) && exact('per_page') && params.get('per_page') === '20')) {
    return `${url.pathname.slice(1)}${url.search}`;
  }
}

const fail = (code: ScoutError['code'], httpStatus?: number): { error: ScoutError } =>
  ({ error: httpStatus === undefined ? { code } : { code, httpStatus } });

function parseHttp(stdout: Buffer) {
  const headerEnd = /\r?\n\r?\n/u.exec(stdout.subarray(0, maxHeaders).toString('latin1'));
  if (!headerEnd) return;
  const first = stdout.subarray(0, headerEnd.index).toString('latin1').split(/\r?\n/u);
  const status = /^HTTP\/\d(?:\.\d)? ([2-5]\d\d)(?: [^\r\n]*)?$/u.exec(first[0]);
  if (!status) return;
  const headers = new Headers();
  for (const line of first.slice(1)) {
    const colon = line.indexOf(':');
    if (colon < 1) return;
    const name = line.slice(0, colon);
    const value = line.slice(colon + 1);
    if (!/^[\w-]+$/u.test(name) || value.includes('\r')) return;
    // Headers validates the value and trims optional SP/HTAB without overlapping regex matches.
    try { headers.append(name, value); } catch { return; }
  }
  return { status: Number(status[1]), headers, body: stdout.subarray(headerEnd.index + headerEnd[0].length) };
}

const number = (text: string | null) => text !== null && /^\d{1,12}$/u.test(text) ? Number(text) : undefined;

function rateFrom(headers: Headers, now: number): GitHubRate {
  const limit = number(headers.get('x-ratelimit-limit'));
  const remaining = number(headers.get('x-ratelimit-remaining'));
  const reset = number(headers.get('x-ratelimit-reset'));
  const retry = headers.get('retry-after');
  const delay = number(retry);
  const retryAt = delay !== undefined ? now + delay * 1000 : retry && /GMT$/u.test(retry) ? Date.parse(retry) : Number.NaN;
  return { ...(limit === undefined ? {} : { limit }), ...(remaining === undefined ? {} : { remaining }),
    ...(reset === undefined ? {} : { resetAt: reset * 1000 }), ...(Number.isFinite(retryAt) ? { retryAt } : {}) };
}

type MonitorOptions = {
  command?: string; cwd: string; run?: MonitoringCommand; env?: NodeJS.ProcessEnv;
  now?: () => number; deadline?: number; used?: number; limit?: number; cooldownUntil?: number;
  reserve?: () => Promise<void>; onCooldown?: (until: number) => Promise<void>;
};

// Owned by one local controller, not an Omega tool. Reservations count before launch, including
// failed/uncertain requests. A cooldown never sleeps in a request or advances the shift deadline.
export function createGitHubMonitor(options: MonitorOptions) {
  const { command, cwd, run = runGh, now = Date.now, deadline = Infinity, limit = monitoringRequestLimit } = options;
  const env = githubMonitorEnv(options.env);
  let used = options.used ?? 0;
  let cooldown = options.cooldownUntil ?? 0;
  let rateLimit: GitHubRate | undefined;
  let account: Promise<GitHubResult<typeof expectedAccount>> | undefined;
  let authenticated = false;

  async function request(endpoint: string, expires: number): Promise<GitHubResult> {
    if (now() >= expires) return fail('timeout');
    if (!command) return fail('github-cli-unavailable');
    if (now() < cooldown) return fail('rate-limited');
    if (used >= limit) return fail('monitoring-budget-exhausted');
    used++;
    try {
      await options.reserve?.();
      const timeout = Math.floor(expires - now());
      if (timeout <= 0) return fail('timeout');
      const reply = await run(command, ['api', '--hostname', host, '--method', 'GET', '--include',
        '--header', 'Accept: application/vnd.github+json', '--header', 'X-GitHub-Api-Version: 2022-11-28', endpoint],
      { cwd, env, timeout });
      if (now() >= expires) return fail('timeout');
      if ('error' in reply) return fail(reply.error);
      if (reply.stdout.length > maxBody + maxHeaders) return fail('response-too-large');
      const http = parseHttp(reply.stdout);
      if (!http) return fail(reply.ok || reply.stdout.length ? 'invalid-response' :
        endpoint === 'user' ? 'authentication-unavailable' : 'request-failed');
      const { status, headers, body } = http;
      const currentRate = rateFrom(headers, now());
      if (Object.keys(currentRate).length) rateLimit = currentRate;
      const length = headers.get('content-length');
      const oversized = body.length > maxBody || (length !== null && /^\d+$/u.test(length) && Number(length) > maxBody);
      // This recognizes secondary throttling without retaining a server-supplied error message.
      const secondary = status === 403 && !oversized && /"message"\s*:\s*"You have exceeded a secondary rate limit/iu.test(body.toString('utf8'));
      const throttled = status === 429 || (status === 403 &&
        (currentRate.remaining === 0 || currentRate.retryAt !== undefined || secondary));
      const low = currentRate.remaining !== undefined && currentRate.remaining <= githubQuotaReserve;
      if (throttled || low) {
        const until = Math.max(now() + 60_000, currentRate.retryAt ?? 0,
          low ? currentRate.resetAt ?? 0 : 0);
        if (until > cooldown) {
          cooldown = until;
          await options.onCooldown?.(until);
        }
      }
      if (status === 401) return fail('authentication-unavailable', status);
      if (throttled) return fail('rate-limited', status);
      // --include exposes the final response only; gh has no switch to disable internal redirects.
      if (status >= 300 && status < 400) return fail('redirect', status);
      if (status !== 200) return fail('http-error', status);
      if (oversized) return fail('response-too-large');
      if (!reply.ok) return fail('request-failed');
      if (now() >= expires) return fail('timeout');
      try { return { value: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)) as unknown }; }
      catch { return fail('invalid-json'); }
    } catch { return fail('request-failed'); }
  }

  const expiresIn = (ms?: number) => Math.min(deadline,
    now() + (ms !== undefined && Number.isFinite(ms) ? Math.min(5_000, Math.max(1, ms)) : 5_000));
  function identity(expires: number) {
    return account ??= (async (): Promise<GitHubResult<typeof expectedAccount>> => {
      const result = await request('user', expires);
      if ('error' in result) return result;
      if (!isObject(result.value) || typeof result.value.login !== 'string' ||
          result.value.login.toLowerCase() !== expectedAccount.toLowerCase()) return fail('unexpected-github-account');
      authenticated = true;
      return { value: expectedAccount };
    })();
  }

  return {
    beginPoll() { account = undefined; authenticated = false; },
    authenticate: (timeoutMs?: number) => identity(expiresIn(timeoutMs)),
    async get(url: URL, timeoutMs?: number): Promise<GitHubResult> {
      const endpoint = approvedEndpoint(url);
      if (endpoint === undefined) return fail('unapproved-github-endpoint');
      const expires = expiresIn(timeoutMs);
      const login = await identity(expires);
      if ('error' in login) return login;
      const result = await request(endpoint, expires);
      if ('error' in result && (result.error.code === 'authentication-unavailable' ||
          result.error.code === 'request-failed')) {
        // A failed process without HTTP headers cannot prove that the saved login still works.
        authenticated = false;
        account = Promise.resolve(result);
      }
      return result;
    },
    snapshot: () => ({ authentication: authenticated ? 'authenticated' as const : 'unavailable' as const,
      ...(rateLimit ? { rateLimit: { ...rateLimit } } : {}) }),
  };
}
