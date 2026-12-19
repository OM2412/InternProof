import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeOpportunity } from '../src/analyze-opportunity.ts';

function assertDemand(input: string, text: string, start: number, end: number): void {
  const result = analyzeOpportunity(input);
  assert.equal(result.kind, 'payment demand', JSON.stringify(input));
  assert.deepEqual(result.evidence, { text, start, end });
  assert.equal(input.slice(start, end), text);
}

test('issue #2: payment to confirm a shortlisted seat is a recruitment demand', () => {
  for (const [separator, start, end] of [[' ', 63, 78], ['\n', 63, 78], ['\r\n', 64, 79]] as const) {
    const input = `Congratulations! You have been shortlisted for the internship.${separator}Please pay ₹499 to confirm your seat.`;
    assertDemand(input, 'Please pay ₹499', start, end);
  }
});

test('issue #2: payment to receive an offer letter is a recruitment demand', () => {
  for (const [separator, start, end] of [[' ', 56, 73], ['\n', 56, 73], ['\r\n', 57, 74]] as const) {
    const input = `You are selected for our internship.${separator}After orientation, you must pay ₹899 to receive the offer letter.`;
    assertDemand(input, 'you must pay ₹899', start, end);
  }
});

test('a selection notice does not establish an unrelated or non-adjacent payment demand', () => {
  const unrelated = analyzeOpportunity('You are selected for our internship. Please pay ₹899 for lunch.');
  assert.equal(unrelated.kind, 'insufficient evidence');
  assert.deepEqual(unrelated.evidence, { text: '₹899', start: 48, end: 52 });

  const course = analyzeOpportunity('You are selected for our internship. Optional paid course. Please pay ₹899 to confirm your seat.');
  assert.equal(course.kind, 'paid course');
  assert.deepEqual(course.evidence, { text: 'Optional paid course', start: 37, end: 57 });
});
