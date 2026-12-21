import { contractSteps, githubQualitySource, isBranch, isSha, prUrl, qualityTimeoutMs } from './quality-api.ts';
import type { HeadEvidence, JobEvidence, RunEvidence } from './quality-api.ts';
import type { GitHubAuth, GitHubRate, GitHubRead } from './github-monitor.ts';
import { projectKey, scoutSources, validPullRequest } from './scout-api.ts';
import type { QualityGateScan, ScoutError, ScoutFetch, SonarFinding, SonarIssuesScan } from './scout-api.ts';

export type CandidatePublication = { branch: string; sha: string; pr: number; url: string };
// timeoutMs is per request; deadlineMs bounds the full sequence of network reads.
export type QualityDependencies = { fetch?: ScoutFetch; github?: GitHubRead; now?: () => Date; timeoutMs?: number;
  deadlineMs?: number; baseBranch?: string; baseSha?: string };

type SonarEvidence = {
  projectKey: typeof projectKey; pullRequest: number; url: string; gateObservedAt: string; gate: QualityGateScan;
  // The PR-scoped public API does not identify a revision. The reviewed Actions scan+wait is the exact-head proof.
  correlation: 'trusted-ci-scan-and-wait' | 'pr-snapshot-only';
  issues?: Pick<SonarIssuesScan, 'status' | 'pagesRead' | 'totalReported' | 'errors'> & { observedAt: string };
};
export type QualityEvidence = {
  checkedAt: string;
  githubAuthentication: GitHubAuth;
  githubRateLimit?: GitHubRate;
  head?: HeadEvidence;
  finalHead?: HeadEvidence;
  ci?: { run: RunEvidence; job?: JobEvidence; workflowVerified?: true };
  sonar?: SonarEvidence;
  readError?: { source: 'github'; stage: 'head' | 'run' | 'workflow' | 'job' | 'final-run' | 'final-head' } & ScoutError;
};

type QualityDecision =
  | { status: 'pending'; reason: 'ci-not-found' | 'ci-in-progress' | 'ci-changed' }
  | { status: 'passed'; reason: 'exact-head-verified' }
  | { status: 'failed'; reason: 'invalid-candidate' | 'invalid-trust-config' | 'pr-closed' | 'untrusted-pr' | 'head-changed' |
      'base-changed' | 'untrusted-workflow' | 'ci-failed' | 'sonar-gate-failed' }
  | { status: 'needs-review'; reason: 'github-unavailable' | 'ci-checks-unverified' | 'sonar-gate-unavailable' |
      'sonar-findings-incomplete' | 'sonar-findings' };
export type CandidateQuality = QualityDecision & { evidence: QualityEvidence; findings: SonarFinding[] };

const failedPr = (kind: 'closed' | 'untrusted' | 'head-changed' | 'base-changed'): QualityDecision => ({
  status: 'failed', reason: kind === 'closed' ? 'pr-closed' : kind === 'untrusted' ? 'untrusted-pr' : kind,
});

function verifiedSteps(job: JobEvidence): boolean {
  if (job.status !== 'completed' || job.conclusion !== 'success' || !job.startedAt || !job.completedAt ||
      job.steps.length !== contractSteps.length) return false;
  let previousEnd = job.startedAt;
  return job.steps.every((step, index) => {
    if (step.name !== contractSteps[index] || step.status !== 'completed') return false;
    if (index === contractSteps.length - 1) return step.conclusion === 'skipped';
    if (!step.startedAt || !step.completedAt || step.startedAt < previousEnd || step.conclusion !== 'success') return false;
    previousEnd = step.completedAt;
    return true;
  });
}

export function checkCandidateQuality(candidate: CandidatePublication, dependencies: QualityDependencies = {}): Promise<CandidateQuality> {
  return checkQuality(candidate, dependencies);
}

// Observational preflight only. Pin the PR's current base separately from the historical base of
// its exact-head CI run. Candidate publication checks still require both to match the shift base.
export async function checkHistoricalPullRequest(pr: number, dependencies: QualityDependencies & { github: GitHubRead }) {
  const now = dependencies.now ?? (() => new Date());
  const github = githubQualitySource(dependencies.fetch ?? globalThis.fetch, qualityTimeoutMs(dependencies.timeoutMs),
    dependencies.github, dependencies.deadlineMs);
  const current = await github.current(pr, () => now().toISOString());
  if ('error' in current) return { status: 'blocked', reason: 'pr-unavailable', error: current.error } as const;
  if (current.value.kind === 'closed') return { status: 'skipped', reason: 'pr-closed' } as const;
  if (current.value.kind !== 'trusted') return { status: 'blocked', reason: 'untrusted-pr' } as const;
  const { evidence: head, repoId } = current.value;
  const run = await github.latestRun({ pr, sha: head.sha, branch: head.branch, baseBranch: head.base }, repoId);
  if ('error' in run) return { status: 'blocked', reason: 'historical-run-unavailable', error: run.error } as const;
  if (!run.value) return { status: 'blocked', reason: 'historical-run-not-found' } as const;
  const historicalBaseSha = run.value.baseSha;
  const quality = await checkQuality({ pr, url: head.url, branch: head.branch, sha: head.sha },
    { ...dependencies, baseBranch: head.base, baseSha: head.baseSha }, historicalBaseSha);
  return { status: quality.status === 'passed' ? 'passed' as const : 'blocked' as const, sha: head.sha,
    baseSha: head.baseSha, historicalBaseSha, quality };
}

async function checkQuality(candidate: CandidatePublication,
  dependencies: QualityDependencies, historicalBaseSha?: string): Promise<CandidateQuality> {
  const now = dependencies.now ?? (() => new Date());
  const observe = () => now().toISOString();
  const evidence: QualityEvidence = { checkedAt: observe(), githubAuthentication: dependencies.github ? 'unavailable' : 'anonymous' };
  const result = (decision: QualityDecision, findings: SonarFinding[] = []): CandidateQuality => {
    const monitoring = dependencies.github?.snapshot();
    if (monitoring) {
      evidence.githubAuthentication = monitoring.authentication;
      if (monitoring.rateLimit) evidence.githubRateLimit = monitoring.rateLimit;
    }
    return { ...decision, evidence, findings };
  };
  const githubError = (stage: NonNullable<QualityEvidence['readError']>['stage'], error: ScoutError): CandidateQuality => {
    evidence.readError = { source: 'github', stage, ...error };
    return result({ status: 'needs-review', reason: 'github-unavailable' });
  };
  const { baseBranch = 'main', baseSha } = dependencies;
  if (!isBranch(baseBranch) || (baseSha !== undefined && !isSha(baseSha))) {
    return result({ status: 'failed', reason: 'invalid-trust-config' });
  }
  if (!candidate || !isBranch(candidate.branch) || candidate.branch === baseBranch || !isSha(candidate.sha) ||
      !validPullRequest(candidate.pr) || candidate.url !== prUrl(candidate.pr)) {
    return result({ status: 'failed', reason: 'invalid-candidate' });
  }
  // Snapshot the caller's scalar identity before awaiting any provider.
  const { branch, sha, pr } = candidate;
  const target = { branch, sha, pr, baseBranch, baseSha };
  const timeout = qualityTimeoutMs(dependencies.timeoutMs);
  const inputFetch = dependencies.fetch ?? globalThis.fetch;
  const read: ScoutFetch = (url, init) => inputFetch(url, { ...init, cache: 'no-store' });
  const github = githubQualitySource(read, timeout, dependencies.github, dependencies.deadlineMs);
  const first = await github.head(target, observe);
  if ('error' in first) return githubError('head', first.error);
  if (first.value.kind !== 'trusted') return result(failedPr(first.value.kind));
  const { repoId } = first.value;
  evidence.head = first.value.evidence;
  const listed = await github.latestRun(target, repoId);
  if ('error' in listed) return githubError('run', listed.error);
  const run = listed.value;
  if (run === null) return result({ status: 'pending', reason: 'ci-not-found' });
  const ci: NonNullable<QualityEvidence['ci']> = { run };
  evidence.ci = ci;
  const expectedRunBase = historicalBaseSha ?? baseSha;
  if (expectedRunBase !== undefined && run.baseSha !== expectedRunBase) return result(failedPr('base-changed'));
  if (run.status !== 'completed') return result({ status: 'pending', reason: 'ci-in-progress' });

  const finish = async (decision: QualityDecision, findings: SonarFinding[] = []): Promise<CandidateQuality> => {
    const latest = await github.latestRun(target, repoId);
    const final = await github.head(target, observe);
    if ('error' in final) return githubError('final-head', final.error);
    if (final.value.kind !== 'trusted') return result(failedPr(final.value.kind));
    if (final.value.repoId !== repoId) return result(failedPr('untrusted'));
    evidence.finalHead = final.value.evidence;
    if ('error' in latest) return githubError('final-run', latest.error);
    if (!latest.value || latest.value.id !== run.id || latest.value.attempt !== run.attempt ||
        latest.value.status !== run.status || latest.value.conclusion !== run.conclusion ||
        latest.value.baseSha !== run.baseSha || latest.value.createdAt !== run.createdAt || latest.value.updatedAt !== run.updatedAt) {
      return result({ status: 'pending', reason: 'ci-changed' });
    }
    return result(decision, findings);
  };

  for (const ref of new Set([sha, run.baseSha])) {
    const contract = await github.workflowAt(ref);
    if ('error' in contract) return githubError('workflow', contract.error);
    if (!contract.value) return finish({ status: 'failed', reason: 'untrusted-workflow' });
  }
  ci.workflowVerified = true;
  const job = await github.job(run);
  if ('error' in job) {
    if (run.conclusion === 'success') return githubError('job', job.error);
    evidence.readError = { source: 'github', stage: 'job', ...job.error };
  } else if (job.value) ci.job = job.value;
  const ciFailed = run.conclusion !== 'success';
  if (!ciFailed && (!ci.job || !verifiedSteps(ci.job))) {
    return finish({ status: 'needs-review', reason: 'ci-checks-unverified' });
  }

  // The PR APIs expose current snapshots, not an analysis revision. Only a completed, successful scan+wait
  // from the reviewed workflow on this exact head proves a fresh green gate; an OK from the PR snapshot
  // alone never advances a candidate. The snapshot must separately agree, and the head/attempt must remain
  // stable. Fetch issues for both green and failed CI/gates: they are human-review signals from the PR
  // snapshot, not exact-commit analysis attestations. In particular, a failed scan may not have uploaded
  // anything for this head, so its Sonar observation is explicitly marked as a snapshot only.
  const sonar = scoutSources({ pullRequest: pr }, read, timeout, undefined, dependencies.deadlineMs);
  const gate = await sonar.qualityGate();
  const dashboard = new URL('/project/overview', 'https://sonarcloud.io');
  dashboard.searchParams.set('id', projectKey);
  dashboard.searchParams.set('pullRequest', String(pr));
  const sonarEvidence: SonarEvidence = { projectKey, pullRequest: pr, url: dashboard.href,
    gateObservedAt: observe(), gate, correlation: ciFailed ? 'pr-snapshot-only' : 'trusted-ci-scan-and-wait' };
  evidence.sonar = sonarEvidence;
  const { findings, ...issues } = await sonar.sonarIssues();
  sonarEvidence.issues = { ...issues, observedAt: observe() };
  if (ciFailed) return finish({ status: 'failed', reason: 'ci-failed' }, findings);
  if (gate.status !== 'complete') return finish({ status: 'needs-review', reason: 'sonar-gate-unavailable' }, findings);
  if (gate.gate !== 'OK') return finish({ status: 'failed', reason: 'sonar-gate-failed' }, findings);
  if (issues.status !== 'complete') return finish({ status: 'needs-review', reason: 'sonar-findings-incomplete' }, findings);
  if (findings.length) return finish({ status: 'needs-review', reason: 'sonar-findings' }, findings);
  return finish({ status: 'passed', reason: 'exact-head-verified' });
}
