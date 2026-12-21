import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeOpportunity } from '../src/analyze-opportunity.ts';

test('issue #5: protective advice does not assert a demand or a fee waiver', () => {
  const { kind, evidence } = analyzeOpportunity('Do not pay a registration fee to anyone.');
  assert.equal(kind, 'insufficient evidence');
  assert.equal(evidence, null);
});

test('issue #5: a mandatory fee mentioned in protective advice is not a demand or waiver', () => {
  const { kind, evidence } = analyzeOpportunity('Never pay a mandatory registration fee to a recruiter.');
  assert.equal(kind, 'insufficient evidence');
  assert.equal(evidence, null);
});

test('issue #5: an affirmative registration fee instruction remains a demand', () => {
  const input = 'To apply for the internship, pay a registration fee of ₹300.';
  const text = 'pay a registration fee of ₹300';
  const start = input.indexOf(text);
  const { kind, evidence } = analyzeOpportunity(input);
  assert.equal(kind, 'payment demand');
  assert.deepEqual(evidence, { text, start, end: start + text.length });
});

test('issue #5: a warning does not hide a separate demand in the same clause', () => {
  const input = '🚨 Never pay a mandatory registration fee to a recruiter, only a joining fee of ₹300 is required.';
  const text = 'a joining fee of ₹300 is required';
  const start = input.indexOf(text);
  const { kind, evidence } = analyzeOpportunity(input);
  assert.equal(kind, 'payment demand');
  assert.deepEqual(evidence, { text, start, end: start + text.length });
});
