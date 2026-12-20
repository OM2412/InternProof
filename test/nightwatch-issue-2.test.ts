import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeOpportunity } from '../src/analyze-opportunity.ts';

const positiveCases = [
  {
    name: 'confirming an internship seat',
    selection: 'Congratulations! You have been shortlisted for the internship.',
    instruction: 'Please pay ₹499 to confirm your seat.',
    evidence: 'Please pay ₹499',
  },
  {
    name: 'receiving an offer letter',
    selection: 'You are selected for our internship.',
    instruction: 'After orientation, you must pay ₹899 to receive the offer letter.',
    evidence: 'you must pay ₹899',
  },
];

for (const { name, selection, instruction, evidence } of positiveCases) {
  for (const [layout, separator] of [['same line', ' '], ['LF', '\n'], ['CRLF', '\r\n']] as const) {
    test(`${name} is a payment demand (${layout})`, () => {
      const input = `${selection}${separator}${instruction}`;
      const result = analyzeOpportunity(input);
      assert.equal(result.kind, 'payment demand');
      assert.ok(result.evidence);
      const { text, start, end } = result.evidence;
      const expectedStart = input.indexOf(evidence);
      assert.equal(text, evidence);
      assert.equal(start, expectedStart);
      assert.equal(end, expectedStart + evidence.length);
      assert.equal(input.slice(start, end), evidence);
    });
  }
}

const negativeCases = [
  ['shuttle bus seat', 'You are selected for our internship. Please pay ₹499 to confirm your seat on the shuttle bus.'],
  ['optional lunch order', 'Congratulations! You have been shortlisted for the internship. Please pay ₹250 for your optional lunch order.'],
  ['concert ticket', 'You are selected for our internship. After orientation, you must pay ₹899 to receive your concert ticket.'],
] as const;

for (const [purpose, input] of negativeCases) {
  test(`paying for a ${purpose} is not a recruitment payment demand`, () => {
    assert.equal(analyzeOpportunity(input).kind, 'insufficient evidence');
  });
}
