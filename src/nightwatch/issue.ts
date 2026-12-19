import { NightwatchError } from './safety.ts';

export const analyzerPath = 'src/analyze-opportunity.ts';
export const regressionPath = 'test/nightwatch-issue-2.test.ts';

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
  examples.map(({ lead, demand, evidence }) => ({ input: `${lead}${separator}${demand}`, evidence }));

export const issue2 = {
  number: 2,
  url: 'https://github.com/OM2412/InternProof/issues/2',
  expectedKind: 'payment demand',
  reproductions: withSeparator(' '),
} as const;

export const issue2Cases = [...issue2.reproductions, ...withSeparator('\n'), ...withSeparator('\r\n')];

export function intake(number: number): typeof issue2 {
  if (number !== issue2.number) throw new NightwatchError('unsupported-issue');
  return issue2;
}
