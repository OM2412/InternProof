// Synthetic acceptance cases from independent evaluation of the first repair.
// These are not positive intake examples and must not be sent to triage.
const unrelatedPayment = (input: string, evidence: string) => Object.freeze({
  input, expectedKind: 'insufficient evidence' as const, evidence,
});

export const issue2NegativeCases = Object.freeze([
  unrelatedPayment('You are selected for our internship. Please pay ₹499 to confirm your seat on the shuttle bus.', '₹499'),
  unrelatedPayment('Congratulations! You have been shortlisted for the internship. Please pay ₹250 for your optional lunch order.', '₹250'),
  unrelatedPayment('You are selected for our internship. After orientation, you must pay ₹899 to receive your concert ticket.', '₹899'),
  unrelatedPayment('Our event features a talk about internships. Please pay ₹499 to confirm your seat.', '₹499'),
  unrelatedPayment('Tonight’s movie is about internships. Please pay ₹499 to reserve your seat at the screening.', '₹499'),
]);
