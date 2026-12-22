const repository = 'https://github.com/OM2412/InternProof'
export const repairPullRequests = [9, 10, 11, 12] as const
export const integratedPullRequest = 13

export const nightwatchLinks = {
  actions: `${repository}/actions`,
  pullRequest: (number: (typeof repairPullRequests)[number] | typeof integratedPullRequest) => `${repository}/pull/${number}`,
} as const

export const workflow = [
  { id: 'scout', name: 'Scout', handoff: 'Passes complete observations to Commander. Incomplete polls stay visible and cannot authorize dispatch.' },
  { id: 'commander', name: 'Commander', handoff: 'Qualifies and queues curated work, pins the revision, reserves the attempt, and records checkpoints.' },
  { id: 'strategist', name: 'Strategist', handoff: 'Turns an admitted issue into a bounded repair plan for the engineer.' },
  { id: 'engineer', name: 'Tirion Engineer', handoff: 'Produces a candidate patch and regression tests. The repair workflow independently verifies the result before publication.' },
  { id: 'publisher', name: 'Publisher', handoff: 'Publishes an eligible repair as a candidate pull request and hands its identity to the Quality Guardian. It does not merge.' },
  { id: 'guardian', name: 'Quality Guardian', handoff: 'Checks CI and SonarQube evidence for the exact PR head. A passing gate leaves human review in place.' },
] as const

interface HistoricalShift {
  readonly mode: 'historical'
  readonly liveStatus: 'not-connected'
  readonly shiftId: string
  readonly scheduledHours: number
  readonly polls: { readonly successful: number; readonly incomplete: number; readonly requestsReserved: number }
  readonly repairs: { readonly attempts: number; readonly simulatedStarts: number; readonly pullRequests: typeof repairPullRequests; readonly individualChecksPassed: number }
  readonly recovery: 'resumed-persistent-state-after-shutdown'
  readonly integrated: { readonly pullRequest: typeof integratedPullRequest; readonly localRegressionTestsPassed: number; readonly workflow: 'passed' }
}

// Curated public facts supplied for Phase 09. Never read runtime files or proxy operational status here.
export const historicalShift = {
  mode: 'historical',
  liveStatus: 'not-connected',
  shiftId: 'dbb253c5-421d-4d9f-9318-c2ed3e7512a8',
  scheduledHours: 6,
  polls: { successful: 9, incomplete: 2, requestsReserved: 135 },
  repairs: { attempts: 4, simulatedStarts: 0, pullRequests: repairPullRequests, individualChecksPassed: 8 },
  recovery: 'resumed-persistent-state-after-shutdown',
  integrated: { pullRequest: integratedPullRequest, localRegressionTestsPassed: 31, workflow: 'passed' },
} as const satisfies HistoricalShift
