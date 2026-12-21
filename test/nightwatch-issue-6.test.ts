import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeOpportunity } from '../src/analyze-opportunity.ts';

test('issue #6: an optional paid course retains its own classification', () => {
  const text = 'An optional paid course costing ₹700';
  const { kind, evidence } = analyzeOpportunity(`${text}, not an internship.`);
  assert.equal(kind, 'paid course');
  assert.deepEqual(evidence, { start: 0, end: text.length, text });
});
