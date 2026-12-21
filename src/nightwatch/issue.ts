import type { OpportunityAnalysis } from '../analyze-opportunity.ts';
import { issue2NegativeCases } from './issue-2-feedback.ts';
import { NightwatchError } from './safety.ts';

export const githubRepository = 'OM2412/InternProof';
export const supportedIssueNumbers = Object.freeze([2, 3, 4, 5, 6] as const);
export type SupportedIssue = (typeof supportedIssueNumbers)[number];
export const analyzerPath = 'src/analyze-opportunity.ts';
export type RegressionPath = `test/nightwatch-issue-${SupportedIssue}.test.ts`;

export interface Fixture {
  readonly input: string;
  readonly expectedKind: OpportunityAnalysis['kind'];
  readonly evidence: string | null;
}

interface Task<N extends SupportedIssue> {
  readonly number: N;
  readonly url: string;
  readonly objective: string;
  readonly reproductions: readonly Fixture[];
  readonly acceptance: readonly Fixture[];
  readonly controls: readonly Fixture[];
  readonly paths: readonly [typeof analyzerPath, `test/nightwatch-issue-${N}.test.ts`];
}

const fixture = (input: string, expectedKind: Fixture['expectedKind'], evidence: string | null = null): Fixture =>
  Object.freeze({ input, expectedKind, evidence });

function task<N extends SupportedIssue>(number: N, objective: string, reproductions: readonly Fixture[],
  controls: readonly Fixture[], acceptance = reproductions): Task<N> {
  return Object.freeze({ number, url: `https://github.com/${githubRepository}/issues/${number}`, objective,
    reproductions: Object.freeze(reproductions), acceptance: Object.freeze(acceptance), controls: Object.freeze(controls),
    paths: Object.freeze([analyzerPath, `test/nightwatch-issue-${number}.test.ts`] as const),
  });
}

// Deliberately curated intake: do not retrieve issue bodies, comments, or attachments at runtime.
const examples = [
  {
    lead: 'Congratulations! You have been shortlisted for the internship.',
    demand: 'Please pay ₹499 to confirm your seat.',
    evidence: 'Please pay ₹499',
  },
  {
    lead: 'You are selected for our internship.',
    demand: 'After orientation, you must pay ₹899 to receive the offer letter.',
    evidence: 'you must pay ₹899',
  },
] as const;

const withSeparator = (separator: ' ' | '\n' | '\r\n') =>
  examples.map(({ lead, demand, evidence }) => Object.freeze({ input: `${lead}${separator}${demand}`, evidence }));

const originalIssue2 = withSeparator(' ');
export const issue2Cases = Object.freeze([...originalIssue2, ...withSeparator('\n'), ...withSeparator('\r\n')]);
const issue2Acceptance = issue2Cases.map(({ input, evidence }) => fixture(input, 'payment demand', evidence));
export const issue2 = task(2, 'Carry recruitment context across adjacent clauses only when the payment clearly belongs to the recruitment. Do not infer that an event, transport or other purchase is a recruitment fee.',
  issue2Acceptance.slice(0, originalIssue2.length), issue2NegativeCases, issue2Acceptance);
export const regressionPath = issue2.paths[1];

// These are locally curated synthetic reproductions and contrast cases. Remote issue bodies never enter the pipeline.
const sportsRegistration = fixture('A registration fee is mandatory for the sports competition.', 'insufficient evidence');
export const taskRegistry = Object.freeze({
  2: issue2,
  3: task(3, 'An explicit employer-paid fee is not an applicant obligation. When the payer is ambiguous, do not assume the applicant pays.', [
    fixture('The employer will cover the mandatory joining fee for all interns.', 'insufficient evidence'),
    fixture('The registration fee is payable by the employer, not the candidate.', 'insufficient evidence'),
  ], [
    fixture('A registration fee is mentioned for interns.', 'insufficient evidence'),
    fixture('🌙 Internship applicants: you must pay a joining fee of ₹750.', 'payment demand', 'you must pay a joining fee of ₹750'),
  ]),
  4: task(4, 'Negating a refund does not negate the fee or establish that payment is required. Preserve genuine fee waivers and affirmative charges.', [
    fixture('No registration fee refund is available.', 'insufficient evidence'),
  ], [
    fixture('We never charge a registration fee.', 'no-fee statement', 'We never charge a registration fee'),
    fixture('You must pay a registration fee of ₹500.', 'payment demand', 'You must pay a registration fee of ₹500'),
  ]),
  5: task(5, 'A protective warning not to pay is neither a demand nor a guarantee that fees are waived. Keep affirmative demands detectable.', [
    fixture('Never pay a mandatory registration fee to a recruiter.', 'insufficient evidence'),
  ], [
    fixture('Do not pay a registration fee to anyone.', 'insufficient evidence'),
    fixture('To apply for the internship, pay a registration fee of ₹300.', 'payment demand', 'pay a registration fee of ₹300'),
  ]),
  6: task(6, 'When the text explicitly ties the fee to an unrelated activity, it is not a recruiting fee. Preserve genuine recruitment fees and priced courses.', [sportsRegistration], [
    fixture('A joining fee of ₹450 is mandatory.', 'payment demand', 'A joining fee of ₹450 is mandatory'),
    fixture('An optional paid course costing ₹700, not an internship.', 'paid course', 'An optional paid course costing ₹700'),
  ], [sportsRegistration, fixture('A registration fee is mandatory for the chess tournament.', 'insufficient evidence')]),
});

export function isSupportedIssue(number: unknown): number is SupportedIssue {
  return supportedIssueNumbers.some((supported) => supported === number);
}

export function intake<N extends SupportedIssue>(number: N): (typeof taskRegistry)[N];
export function intake(number: number): Task<SupportedIssue>;
export function intake(number: number): Task<SupportedIssue> {
  if (!isSupportedIssue(number)) throw new NightwatchError('unsupported-issue');
  return taskRegistry[number];
}

export function parseIssueNumber(argument: string | undefined): SupportedIssue | undefined {
  const number = Number(argument);
  return String(number) === argument && isSupportedIssue(number) ? number : undefined;
}
