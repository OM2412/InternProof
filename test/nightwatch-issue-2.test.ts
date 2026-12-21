import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeOpportunity } from '../src/analyze-opportunity.ts';

// Contrast case that passes the original analyzer. The scoped repair adds the missing shortlist/orientation reproductions here.
test('issue #2: a seat at an event about internships is not a recruitment fee', () => {
  const input = 'Our event features a talk about internships. Please pay ₹499 to confirm your seat.';
  const { kind, evidence } = analyzeOpportunity(input);
  const start = input.indexOf('₹499');
  assert.equal(kind, 'insufficient evidence');
  assert.deepEqual(evidence, { start, end: start + '₹499'.length, text: '₹499' });
});
