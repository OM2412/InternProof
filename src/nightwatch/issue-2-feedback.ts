// Synthetic acceptance cases from independent evaluation of the first repair.
// These are not positive intake examples and must not be sent to triage.
export const issue2NegativeCases = [
  {
    input: 'You are selected for our internship. Please pay ₹499 to confirm your seat on the shuttle bus.',
    expectedKind: 'insufficient evidence',
  },
  {
    input: 'Congratulations! You have been shortlisted for the internship. Please pay ₹250 for your optional lunch order.',
    expectedKind: 'insufficient evidence',
  },
  {
    input: 'You are selected for our internship. After orientation, you must pay ₹899 to receive your concert ticket.',
    expectedKind: 'insufficient evidence',
  },
] as const;
