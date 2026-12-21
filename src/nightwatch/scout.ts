import { AgentWorkflowRunner, OmegaRuntime, ProviderRegistry, ToolRegistry, defineTool, defineWorkflow,
  inputStep, outputStep, toolStep, workflowEdge } from '@future-agi/omega-core';
import type { JsonObject } from '@future-agi/omega-core';
import { githubRepository, supportedIssueNumbers } from './issue.ts';
import type { SupportedIssue } from './issue.ts';
import type { GitHubAuth, GitHubRate, GitHubRead } from './github-monitor.ts';
import { projectKey, scoutSources } from './scout-api.ts';
import type { GitHubScan, QualityGateScan, ScoutFetch, SonarIssuesScan, SonarScope } from './scout-api.ts';

export interface ScoutOptions { offline?: boolean; pr?: number }
export interface ScoutDependencies { fetch?: ScoutFetch; github?: GitHubRead; now?: () => Date; timeoutMs?: number; deadlineMs?: number }
type Observed<T> = T & { observedAt: string | null };
type Eligibility = 'eligible' | 'closed' | 'unknown';

export interface ScoutReport {
  schemaVersion: 1;
  mode: 'online' | 'offline-simulated' | 'injected-simulated';
  status: 'complete' | 'incomplete';
  startedAt: string;
  finishedAt: string;
  github: Observed<GitHubScan> & { repository: typeof githubRepository };
  githubAuthentication: GitHubAuth;
  githubRateLimit?: GitHubRate;
  sonar: { source: 'sonarcloud'; projectKey: typeof projectKey; scope: SonarScope;
    qualityGate: Observed<QualityGateScan>; issues: Observed<SonarIssuesScan> };
  tasks: { issue: SupportedIssue; eligibility: Eligibility }[];
  workflow: { status: 'succeeded' | 'failed'; completed: string[]; error?: 'workflow-failed' };
}

const stages = ['input', 'github-issues', 'sonar-quality-gate', 'sonar-issues', 'output'] as const;

function definition() {
  return defineWorkflow({ id: 'internproof-nightwatch-scout', name: 'InternProof NightWatch Scout', version: '1',
    steps: [inputStep(stages[0]), toolStep(stages[1], stages[1]), toolStep(stages[2], stages[2]),
      toolStep(stages[3], stages[3]), outputStep(stages[4])],
    edges: stages.slice(1).map((stage, index) => workflowEdge(stages[index], stage)),
  }).workflow;
}

// Offline uses synthetic HTTP fixtures and the same tools and validators. No injected or global fetch is called.
const simulatedFetch: ScoutFetch = async (url) => {
  if (url.hostname === 'api.github.com') {
    const number = Number(url.pathname.split('/').at(-1));
    return Response.json({ number, state: number === 6 ? 'closed' : 'open' });
  }
  if (url.pathname === '/api/qualitygates/project_status') return Response.json({ projectStatus: { status: 'OK' } });
  return Response.json({ paging: { pageIndex: 1, pageSize: 50, total: 1 }, issues: [
    { key: 'simulated-finding', severity: 'MINOR', rule: 'typescript:S1135',
      component: `${projectKey}:src/simulated.ts`, line: 1 },
  ] });
};

export async function runScout(options: ScoutOptions = {}, dependencies: ScoutDependencies = {}): Promise<ScoutReport> {
  const { offline, pr } = options;
  const scope: SonarScope = pr === undefined ? { branch: 'main' } : { pullRequest: pr };
  const mode = offline ? 'offline-simulated' : dependencies.fetch ? 'injected-simulated' : 'online';
  const monitor = offline ? undefined : dependencies.github;
  const now = dependencies.now ?? (() => new Date());
  const startedAt = now().toISOString();
  const source = scoutSources(scope, offline ? simulatedFetch : (dependencies.fetch ?? fetch), dependencies.timeoutMs,
    monitor, offline ? undefined : dependencies.deadlineMs);
  const scans: { github?: Observed<GitHubScan>; gate?: Observed<QualityGateScan>; sonar?: Observed<SonarIssuesScan> } = {};
  const observed = <T extends object>(result: T): Observed<T> => ({ ...result, observedAt: now().toISOString() });
  const tool = (name: string, execute: () => Promise<JsonObject>) => defineTool({
    name, description: `Read fixed Scout data: ${name}`, inputSchema: { type: 'object' },
    annotations: { readOnly: true }, execute,
  });

  let completed: string[] = [];
  let workflowSucceeded = false;
  try {
    // The tool receipts are small; only parsed and normalized observations are kept for the report.
    const tools = new ToolRegistry();
    tools.register(tool(stages[1], async () => {
      const result = await source.githubIssues();
      scans.github = observed(result);
      return { status: result.status, count: result.issues.length };
    }));
    tools.register(tool(stages[2], async () => {
      const result = await source.qualityGate();
      scans.gate = observed(result);
      return { status: result.status };
    }));
    tools.register(tool(stages[3], async () => {
      const result = await source.sonarIssues();
      scans.sonar = observed(result);
      return { status: result.status, count: result.findings.length };
    }));
    const runner = new AgentWorkflowRunner({
      runtime: new OmegaRuntime({ tools, providers: new ProviderRegistry(), journal: false }),
      journal: false, maxConcurrency: 1, maxSupersteps: stages.length + 1,
    });
    const run = await runner.run(definition(), { input: {} });
    completed = run.steps.filter((step) => step.status === 'succeeded').map((step) => step.nodeId);
    workflowSucceeded = run.status === 'succeeded' && completed.length === stages.length &&
      completed.every((stage, index) => stage === stages[index]);
  } catch {
    // Do not emit exception text from dependencies or the runtime.
  }

  const github: Observed<GitHubScan> = scans.github ?? { source: 'github', status: 'unavailable', observedAt: null, issues: [],
    errors: supportedIssueNumbers.map((issueNumber) => ({ code: 'workflow-failed', issueNumber })) };
  const qualityGate: Observed<QualityGateScan> = scans.gate ?? { status: 'unavailable', observedAt: null, error: { code: 'workflow-failed' } };
  const issues: Observed<SonarIssuesScan> = scans.sonar ?? { status: 'unavailable', observedAt: null, findings: [],
    pagesRead: 0, totalReported: null, errors: [{ code: 'workflow-failed', page: 1 }] };
  const tasks = supportedIssueNumbers.map((issue) => {
    const state = github.issues.find(({ number }) => number === issue)?.state;
    const eligibility: Eligibility = state === 'open' ? 'eligible' : state === 'closed' ? 'closed' : 'unknown';
    return { issue, eligibility };
  });
  const status = workflowSucceeded && github.status === 'complete' && qualityGate.status === 'complete' &&
    issues.status === 'complete' ? 'complete' : 'incomplete';
  const monitoring = monitor?.snapshot();
  return { schemaVersion: 1, mode, status, startedAt, finishedAt: now().toISOString(),
    github: { ...github, repository: githubRepository }, tasks,
    githubAuthentication: offline ? 'simulated' : monitoring?.authentication ?? 'anonymous',
    ...(monitoring?.rateLimit ? { githubRateLimit: monitoring.rateLimit } : {}),
    sonar: { source: 'sonarcloud', projectKey, scope, qualityGate, issues },
    workflow: workflowSucceeded ? { status: 'succeeded', completed } :
      { status: 'failed', completed, error: 'workflow-failed' } };
}
