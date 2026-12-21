import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeOpportunity } from '../src/analyze-opportunity.ts';

test('issue #4: a real fee waiver is distinct from a refund policy', () => {
  const text = 'We never charge a registration fee';
  const { kind, evidence } = analyzeOpportunity(`${text}.`);
  assert.equal(kind, 'no-fee statement');
  assert.deepEqual(evidence, { start: 0, end: text.length, text });
});
