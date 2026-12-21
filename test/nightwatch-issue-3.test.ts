import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeOpportunity } from '../src/analyze-opportunity.ts';

test('issue #3: an explicit applicant obligation still has exact UTF-16 evidence', () => {
  const input = '🌙 Internship applicants: you must pay a joining fee of ₹750.';
  const { kind, evidence } = analyzeOpportunity(input);
  const text = 'you must pay a joining fee of ₹750';
  const start = input.indexOf(text);
  assert.equal(kind, 'payment demand');
  assert.deepEqual(evidence, { start, end: start + text.length, text });
});
