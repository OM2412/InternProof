import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeOpportunity } from '../src/analyze-opportunity.ts';

test('issue #3: an explicitly employer-paid fee is not an applicant obligation', () => {
  for (const input of [
    'The employer will cover the mandatory joining fee for all interns.',
    'The registration fee is payable by the employer, not the candidate.',
  ]) {
    const { kind, evidence } = analyzeOpportunity(input);
    assert.equal(kind, 'insufficient evidence', input);
    assert.equal(evidence, null, input);
  }
});

test('issue #3: merely mentioning a fee does not identify who pays it', () => {
  const { kind, evidence } = analyzeOpportunity('A registration fee is mentioned for interns.');
  assert.equal(kind, 'insufficient evidence');
  assert.equal(evidence, null);
});

test('issue #3: an explicit applicant obligation still has exact UTF-16 evidence', () => {
  const input = '🌙 Internship applicants: you must pay a joining fee of ₹750.';
  const { kind, evidence } = analyzeOpportunity(input);
  const text = 'you must pay a joining fee of ₹750';
  const start = input.indexOf(text);
  assert.equal(kind, 'payment demand');
  assert.deepEqual(evidence, { start, end: start + text.length, text });
});

test('issue #3: an employer-paid fee does not hide a separate applicant obligation', () => {
  const input = 'The employer will cover the mandatory joining fee, and you must pay a registration fee.';
  const { kind, evidence } = analyzeOpportunity(input);
  const text = 'you must pay a registration fee';
  const start = input.indexOf(text);
  assert.equal(kind, 'payment demand');
  assert.deepEqual(evidence, { start, end: start + text.length, text });
});
