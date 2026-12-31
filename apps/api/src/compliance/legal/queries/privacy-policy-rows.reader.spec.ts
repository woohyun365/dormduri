import { describe, expect, it } from 'vitest';
import { policyRowsAnswerHoldsMs } from './privacy-policy-rows.reader.js';

describe('policyRowsAnswerHoldsMs', () => {
  it('keeps an answer for a minute and never past midnight in Korea', () => {
    expect(policyRowsAnswerHoldsMs(new Date('2027-01-01T12:00:00+09:00'))).toBe(60_000);
    expect(policyRowsAnswerHoldsMs(new Date('2027-01-01T23:59:50+09:00'))).toBe(10_000);
  });
});
