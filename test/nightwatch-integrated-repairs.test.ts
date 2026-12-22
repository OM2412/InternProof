import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeOpportunity } from '../src/analyze-opportunity.ts';

test('combined repairs: non-recruitment fees, employer payment, refund denial and protective advice do not hide an applicant obligation', () => {
  const demand = 'you must pay a joining fee of ₹450';
  const input = '🌙 The employer will cover the mandatory registration fee. '
    + 'A registration fee is mandatory for the chess tournament. No registration fee refund is available. '
    + 'Never pay a mandatory registration fee to a recruiter. For this internship, ' + demand + '.';
  const result = analyzeOpportunity(input);
  const start = input.indexOf(demand);
  assert.equal(result.kind, 'payment demand');
  assert.deepEqual(result.evidence, { text: demand, start, end: start + demand.length });
});

test('combined repairs: the four independent exclusions do not invent a recruitment claim', () => {
  const input = 'The employer will cover the mandatory joining fee for interns. '
    + 'A registration fee is mandatory for the sports competition. '
    + 'No registration fee refunds are available. '
    + 'Never pay a mandatory registration fee to a recruiter.';
  const result = analyzeOpportunity(input);
  assert.equal(result.kind, 'insufficient evidence');
  assert.equal(result.evidence, null);
});
