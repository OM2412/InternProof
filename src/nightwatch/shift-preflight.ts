import { readFile, realpath } from 'node:fs/promises';
import { availableGh, createGitHubMonitor, githubQuotaReserve, githubRepoUrl } from './github-monitor.ts';
import type { MonitoringCommand } from './github-monitor.ts';
import { githubRepository } from './issue.ts';
import { isObject } from './persistence.ts';
import { isBranch, isSha } from './quality-api.ts';
import { checkHistoricalPullRequest } from './quality.ts';
import { availableGit } from './repair-services.ts';
import { childEnv, execute } from './safety.ts';
import { validPullRequest } from './scout-api.ts';
import type { ScoutFetch } from './scout-api.ts';
import { runScout } from './scout.ts';
import { resolveOmegaEntry } from './triage.ts';
import { resolveTirionExecutable, runWorkerPreflight } from './worker.ts';
import { Git, sourceBase } from './worktree.ts';

const preflightWindow = 300_000;
const expectedOmega = '1.5.0';
const exercisePr = 7;
const validBaseBranch = (value: unknown): value is string => isBranch(value) && /^[A-Za-z0-9]/u.test(value) &&
  value.length <= 128 && !value.startsWith('nightwatch/');

export function parseShiftPreflightArgs(args: readonly string[]) {
  return args.length === 2 && args[0] === '--base-branch' && validBaseBranch(args[1]) ? args[1] : undefined;
}

async function localCheckout(workspace: string) {
  const git = new Git(await availableGit(), (file, args, opts) => execute(file, args, { ...opts, timeout: 5_000 }));
  const sha = await sourceBase(git, workspace);
  const changes = await git.call(workspace, '--no-optional-locks', 'status', '--porcelain=v1', '-z',
    '--untracked-files=all', '--ignore-submodules=none');
  return { sha, clean: changes === '' };
}

async function omegaVersions(workspace: string) {
  const entry = await resolveOmegaEntry();
  const raw = await execute(process.execPath, [entry, '--version'], { cwd: workspace, env: childEnv(process.env, true), timeout: 5_000 });
  const cli = /^(?:omega(?:-cli)?(?: version)? )?v?(\d+\.\d+\.\d+)$/iu.exec(raw.trim())?.[1];
  const sdkPackage = new URL('../package.json', import.meta.resolve('@future-agi/omega-core'));
  const sdk: unknown = JSON.parse(await readFile(sdkPackage, 'utf8'));
  return { cli, sdk: isObject(sdk) && sdk.name === '@future-agi/omega-core' ? sdk.version : undefined };
}

type PreflightDependencies = {
  locateGh?: typeof availableGh; runGh?: MonitoringCommand; fetch?: ScoutFetch;
  checkout?: typeof localCheckout; omega?: typeof omegaVersions; worker?: () => Promise<{ version: string }>;
};

// Dependencies are read-only: no publisher, repair services, run store, or paid provider is initialized.
export async function runShiftPreflight(workspace: string, baseBranch: string, deps: PreflightDependencies = {}) {
  const mode = 'shift-preflight';
  if (!validBaseBranch(baseBranch)) return { mode, status: 'blocked', reason: 'invalid-base-branch' } as const;
  const deadline = Date.now() + preflightWindow;
  const [gh, local, omega, worker] = await Promise.all([
    Promise.resolve().then(() => (deps.locateGh ?? availableGh)()).catch(() => undefined),
    Promise.resolve().then(() => (deps.checkout ?? localCheckout)(workspace)).catch(() => undefined),
    Promise.resolve().then(() => (deps.omega ?? omegaVersions)(workspace)).catch(() => undefined),
    Promise.resolve().then(() => deps.worker ? deps.worker() : resolveTirionExecutable().then((exe) => runWorkerPreflight(exe)))
      .catch(() => undefined),
  ]);
  const github = createGitHubMonitor({ cwd: workspace, command: gh, run: deps.runGh, deadline, limit: 24 });
  const auth = await github.authenticate();
  const repository = await github.get(githubRepoUrl());
  const remote = await github.get(githubRepoUrl(`/branches/${encodeURIComponent(baseBranch)}`));
  const remoteSha = 'value' in remote && isObject(remote.value) && remote.value.name === baseBranch &&
    isObject(remote.value.commit) && isSha(remote.value.commit.sha) &&
    remote.value.commit.url === githubRepoUrl(`/commits/${remote.value.commit.sha}`).href ? remote.value.commit.sha : undefined;
  const repositoryOk = 'value' in repository && isObject(repository.value) && validPullRequest(repository.value.id) &&
    typeof repository.value.full_name === 'string' && repository.value.full_name.toLowerCase() === githubRepository.toLowerCase();
  const scan = await runScout({}, { github, fetch: deps.fetch, deadlineMs: deadline });
  const historical = await checkHistoricalPullRequest(exercisePr, { github, fetch: deps.fetch, deadlineMs: deadline });
  const rate = github.snapshot().rateLimit;
  const localSha = isSha(local?.sha) ? local.sha : undefined;
  const node = process.versions.node;
  const tirionVersion = worker && /^\d{1,6}(?:\.\d{1,6}){2,3}(?:\+[0-9a-f]{7,40})?$/iu.test(worker.version) ? worker.version : undefined;
  const check = (ok: boolean, reason: string) => ok ? { status: 'passed' } as const : { status: 'blocked', reason } as const;
  const discoveryOk = scan.workflow.status === 'succeeded' && scan.github.status === 'complete' &&
    scan.githubAuthentication === 'authenticated';
  const checks = {
    githubCli: check(Boolean(gh), 'github-cli-unavailable'),
    authentication: 'value' in auth ? { status: 'passed' as const, account: auth.value } :
      { status: 'blocked' as const, error: auth.error },
    repository: { ...check(repositoryOk, 'repository-unverified'), ...('error' in repository ? { error: repository.error } : {}) },
    workspace: check(local?.clean === true && localSha !== undefined, local ? 'dirty-or-uncommitted-workspace' : 'workspace-unavailable'),
    baseRevision: { ...check(localSha !== undefined && localSha === remoteSha, remoteSha && localSha ? 'revision-mismatch' : 'revision-unavailable'),
      localSha, remoteSha, ...('error' in remote ? { error: remote.error } : {}) },
    githubDiscovery: { ...check(discoveryOk, 'github-discovery-incomplete'), authentication: scan.githubAuthentication,
      issuesObserved: scan.github.issues.length, errors: scan.github.errors },
    sonarDiscovery: { ...check(scan.workflow.status === 'succeeded' && scan.sonar.qualityGate.status === 'complete' &&
      scan.sonar.issues.status === 'complete', 'sonar-discovery-incomplete'), scope: scan.sonar.scope,
      qualityGate: scan.sonar.qualityGate, issueErrors: scan.sonar.issues.errors, findingsObserved: scan.sonar.issues.findings.length },
    rateLimit: { ...check(rate?.limit !== undefined && rate.remaining !== undefined && rate.remaining > githubQuotaReserve &&
      rate.resetAt !== undefined, 'github-rate-limit-unavailable-or-low'), observed: rate },
    node: { ...check(node.startsWith('24.'), 'node-24-required'), version: node },
    omega: { ...check(omega?.cli === expectedOmega && omega.sdk === expectedOmega, 'omega-1.5.0-required'),
      cliCompatible: omega?.cli === expectedOmega, sdkCompatible: omega?.sdk === expectedOmega },
    worker: { ...check(tirionVersion !== undefined, 'tirion-unavailable'), version: tirionVersion },
    historicalGuardian: { pr: exercisePr, ...historical, scope: 'this-pr-and-exact-head-only' as const },
  };
  return { mode, status: Object.values(checks).every(({ status }) => status !== 'blocked') ? 'ready' : 'blocked',
    repository: githubRepository, baseBranch, checks } as const;
}

if (import.meta.main) {
  const branch = parseShiftPreflightArgs(process.argv.slice(2));
  try {
    const summary = branch ? await runShiftPreflight(await realpath(process.cwd()), branch) :
      { mode: 'shift-preflight', status: 'blocked', reason: 'invalid-arguments' };
    console.log(JSON.stringify(summary));
    process.exitCode = summary.status === 'ready' ? 0 : branch ? 1 : 2;
  } catch {
    console.log(JSON.stringify({ mode: 'shift-preflight', status: 'blocked', reason: 'preflight-failed' }));
    process.exitCode = 1;
  }
}
