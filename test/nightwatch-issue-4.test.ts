import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeOpportunity } from '../src/analyze-opportunity.ts';

test('issue #4: a real fee waiver is distinct from a refund policy', () => {
  const text = 'We never charge a registration fee';
  const { kind, evidence } = analyzeOpportunity(`${text}.`);
  assert.equal(kind, 'no-fee statement');
  assert.deepEqual(evidence, { start: 0, end: text.length, text });
});

test('issue #4: denying a registration fee refund neither waives nor requires the fee', () => {
  const { kind, evidence } = analyzeOpportunity('No registration fee refund is available.');
  assert.equal(kind, 'insufficient evidence');
  assert.equal(evidence, null);
});

test('issue #4: an affirmative registration fee demand retains its exact evidence', () => {
  const text = 'You must pay a registration fee of ₹500';
  const { kind, evidence } = analyzeOpportunity(`${text}.`);
  assert.equal(kind, 'payment demand');
  assert.deepEqual(evidence, { start: 0, end: text.length, text });
});

test('issue #4: a refund denial does not hide a separate waiver in the same clause', () => {
  const text = 'no application fee is required';
  const input = `🌙 No registration fee refunds are available, and ${text}.`;
  const { kind, evidence } = analyzeOpportunity(input);
  const start = input.indexOf(text);
  assert.equal(kind, 'no-fee statement');
  assert.deepEqual(evidence, { start, end: start + text.length, text });
});
