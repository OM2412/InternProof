import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeOpportunity } from '../src/analyze-opportunity.ts';
import type { OpportunityAnalysis } from '../src/analyze-opportunity.ts';

function assertEvidence(input: string, result: OpportunityAnalysis, expected: string): void {
  assert.ok(result.evidence, 'the finding should identify its source text');
  const { start, end, text } = result.evidence;
  assert.equal(text, expected);
  assert.equal(start, input.indexOf(expected));
  assert.equal(end, start + expected.length);
  assert.equal(input.slice(start, end), expected);
}

test('modified fee phrases such as refundable registration fee are recognized in recruitment demands', () => {
  const fullSample =
    'Congratulations! You have been selected for a Software Developer Internship. ' +
    'To confirm your position, pay a refundable registration fee of ₹2,500. ' +
    'Send the payment through UPI before the deadline. Contact: hr@example.com';
  const fullResult = analyzeOpportunity(fullSample);
  assert.equal(fullResult.kind, 'payment demand');
  assertEvidence(fullSample, fullResult, 'pay a refundable registration fee of ₹2,500');

  const direct = 'Pay a refundable registration fee of ₹2,500.';
  const directResult = analyzeOpportunity(direct);
  assert.equal(directResult.kind, 'payment demand');
  assertEvidence(direct, directResult, 'Pay a refundable registration fee of ₹2,500');

  const obligated = 'You must pay a refundable registration fee.';
  const obligatedResult = analyzeOpportunity(obligated);
  assert.equal(obligatedResult.kind, 'payment demand');
  assertEvidence(obligated, obligatedResult, 'You must pay a refundable registration fee');
});

test('false-positive protections hold for denials, employer-paid fees, stipends, events, and paid courses', () => {
  const noFee = 'No registration fee is required.';
  const noFeeResult = analyzeOpportunity(noFee);
  assert.equal(noFeeResult.kind, 'no-fee statement');
  assertEvidence(noFee, noFeeResult, 'No registration fee is required');

  const noRefundableFee = 'No refundable registration fee is required.';
  assert.equal(analyzeOpportunity(noRefundableFee).kind, 'no-fee statement');

  const employerPaid = 'The employer will pay the registration fee.';
  assert.equal(analyzeOpportunity(employerPaid).kind, 'insufficient evidence');
  assert.equal(analyzeOpportunity('The employer will pay the refundable registration fee.').kind, 'insufficient evidence');

  const stipendInput = 'You will receive a stipend of ₹10,000.';
  const stipendResult = analyzeOpportunity(stipendInput);
  assert.equal(stipendResult.kind, 'stipend offer');
  assertEvidence(stipendInput, stipendResult, 'You will receive a stipend of ₹10,000');

  assert.equal(analyzeOpportunity('Pay a registration fee of ₹300 for the sports tournament.').kind, 'insufficient evidence');
  assert.equal(analyzeOpportunity('For the college chess competition, you must pay a refundable registration fee of ₹300.').kind, 'insufficient evidence');

  const paidCourse = 'This is a paid training course costing ₹4,999. Pay a refundable registration fee of ₹500 to enroll.';
  const courseResult = analyzeOpportunity(paidCourse);
  assert.equal(courseResult.kind, 'paid course');
  assertEvidence(paidCourse, courseResult, 'a paid training course costing ₹4,999');
});

test('analysis is deterministic and never sends supplied listing text over the network', () => {
  const listing = 'Private listing note 🌱: You must pay a refundable registration fee of ₹2,500.'
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    throw new Error('analyzer must not make network requests');
  };

  try {
    const first = analyzeOpportunity(listing);
    const second = analyzeOpportunity(listing);
    assert.deepEqual(second, first);
    assert.equal(first.kind, 'payment demand');
    assertEvidence(listing, first, 'You must pay a refundable registration fee of ₹2,500');
    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});