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

test('a mandatory joining fee is a demand and points to the exact instruction', () => {
  const input = '🌙 Remote internship.\r\nTo join, you must pay a joining fee of ₹750. Keep your receipt.';
  const result = analyzeOpportunity(input);
  assert.equal(result.kind, 'payment demand');
  assertEvidence(input, result, 'you must pay a joining fee of ₹750');
  assert.match(result.explanation, /payment from the applicant/i);
});

test('adding an explicit denial changes the meaning of the same fee phrase', () => {
  const demand = 'Pay a registration fee.';
  const denial = 'We never charge a registration fee.';
  assert.equal(analyzeOpportunity(demand).kind, 'payment demand');
  const result = analyzeOpportunity(denial);
  assert.equal(result.kind, 'no-fee statement');
  assertEvidence(denial, result, 'We never charge a registration fee');
  assert.match(result.explanation, /not charged or required/i);
});

test('a stipend is money paid to the intern, not a recruitment fee', () => {
  const input = 'Selected interns will receive a monthly stipend of ₹12,000.';
  const result = analyzeOpportunity(input);
  assert.equal(result.kind, 'stipend offer');
  assertEvidence(input, result, 'interns will receive a monthly stipend of ₹12,000');
  assert.match(result.explanation, /paid to the applicant or intern/i);
});

test('an optional course with a stated price and no job claim is not a fee demand', () => {
  const input = 'This is an optional paid course costing ₹1,200, not an internship. To enroll, you must pay a registration fee of ₹1,200.';
  const result = analyzeOpportunity(input);
  assert.equal(result.kind, 'paid course');
  assertEvidence(input, result, 'an optional paid course costing ₹1,200');
});

test('an unlabeled amount does not establish who pays it or why', () => {
  const input = 'Night shift internship, remote. Amount: ₹2,000. Details to follow.';
  const result = analyzeOpportunity(input);
  assert.equal(result.kind, 'insufficient evidence');
  assertEvidence(input, result, '₹2,000');
  assert.match(result.explanation, /does not establish who pays/i);
});

test('empty and whitespace-only text provide no evidence', () => {
  for (const input of ['', ' \t\r\n']) {
    const result = analyzeOpportunity(input);
    assert.equal(result.kind, 'insufficient evidence');
    assert.equal(result.evidence, null);
  }
});

test('a Hindi-English obligation to pay is recognized without translating its evidence', () => {
  const examples = [
    ['Internship join karne ke liye Rs. 500 registration fee deni hogi.', 'Rs. 500 registration fee deni hogi'],
    ['इंटर्नशिप के लिए ₹500 रजिस्ट्रेशन फीस देनी होगी।', '₹500 रजिस्ट्रेशन फीस देनी होगी'],
  ] as const;
  for (const [input, evidence] of examples) {
    const result = analyzeOpportunity(input);
    assert.equal(result.kind, 'payment demand');
    assertEvidence(input, result, evidence);
  }
});

test('a stipend and a no-fee statement do not hide a separate mandatory charge', () => {
  const input = 'Interns receive a monthly stipend of ₹8,000. No application fee is required, but a joining fee of ₹450 is mandatory.';
  const result = analyzeOpportunity(input);
  assert.equal(result.kind, 'payment demand');
  assertEvidence(input, result, 'a joining fee of ₹450 is mandatory');
});

test('warnings, questions, and hypothetical fees are not instructions to pay', () => {
  for (const input of [
    'If someone asks you to pay a registration fee, contact us.',
    'Is a joining fee of ₹300 required?',
    'Do not pay a registration fee to anyone.',
    'We will pay the joining fee for every intern.',
    'The employer must pay a joining fee on behalf of the intern.',
  ]) {
    assert.equal(analyzeOpportunity(input).kind, 'insufficient evidence', input);
  }
});

test('a course fee is not a recruitment demand when the text explicitly denies offering a job', () => {
  const input = 'This paid course is not a job and you must pay a registration fee to enroll.';
  const result = analyzeOpportunity(input);
  assert.equal(result.kind, 'paid course');
  assertEvidence(input, result, 'paid course');
});

test('a paid course does not hide a separate recruitment fee', () => {
  const input = 'An optional paid course costs ₹700. To apply for the internship, pay a registration fee of ₹300.';
  const result = analyzeOpportunity(input);
  assert.equal(result.kind, 'payment demand');
  assertEvidence(input, result, 'pay a registration fee of ₹300');
});
