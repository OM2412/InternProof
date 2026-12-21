import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeOpportunity } from '../src/analyze-opportunity.ts';

for (const activity of ['sports competition', 'chess tournament']) {
  test(`issue #6: a registration fee for a ${activity} is not a recruiting fee`, () => {
    const { kind, evidence } = analyzeOpportunity(`A registration fee is mandatory for the ${activity}.`);
    assert.equal(kind, 'insufficient evidence');
    assert.equal(evidence, null);
  });
}

test('issue #6: a mandatory joining fee remains a payment demand', () => {
  const text = 'A joining fee of ₹450 is mandatory';
  const { kind, evidence } = analyzeOpportunity(`${text}.`);
  assert.equal(kind, 'payment demand');
  assert.deepEqual(evidence, { start: 0, end: text.length, text });
});

test('issue #6: an event fee does not hide a separate recruiting fee in the same clause', () => {
  const text = 'a joining fee of ₹450 is mandatory';
  const input = `🌙 A registration fee is mandatory for the chess tournament, and ${text} for the internship.`;
  const { kind, evidence } = analyzeOpportunity(input);
  const start = input.indexOf(text);
  assert.equal(kind, 'payment demand');
  assert.deepEqual(evidence, { start, end: start + text.length, text });
});

test('issue #6: an optional paid course retains its own classification', () => {
  const text = 'An optional paid course costing ₹700';
  const { kind, evidence } = analyzeOpportunity(`${text}, not an internship.`);
  assert.equal(kind, 'paid course');
  assert.deepEqual(evidence, { start: 0, end: text.length, text });
});
