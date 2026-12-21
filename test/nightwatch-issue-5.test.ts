import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeOpportunity } from '../src/analyze-opportunity.ts';

test('issue #5: protective advice does not assert a demand or a fee waiver', () => {
  const { kind, evidence } = analyzeOpportunity('Do not pay a registration fee to anyone.');
  assert.equal(kind, 'insufficient evidence');
  assert.equal(evidence, null);
});
