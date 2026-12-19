import { NightwatchError } from './safety.ts';

export const analyzerPath = 'src/analyze-opportunity.ts';
export const regressionPath = 'test/nightwatch-issue-2.test.ts';

// Deliberately curated intake: do not retrieve issue bodies, comments, or attachments.
export const issue2 = {
  number: 2,
  url: 'https://github.com/OM2412/InternProof/issues/2',
  expectedKind: 'payment demand',
  reproductions: [
    {
      input: 'Congratulations! You have been shortlisted for the internship.\nPlease pay ₹499 to confirm your seat.',
      evidence: 'Please pay ₹499',
    },
    {
      input: 'You are selected for our internship.\nAfter orientation, you must pay ₹899 to receive the offer letter.',
      evidence: 'you must pay ₹899',
    },
  ],
} as const;

export function intake(number: number): typeof issue2 {
  if (number !== issue2.number) throw new NightwatchError('unsupported-issue');
  return issue2;
}
