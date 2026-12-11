import { describe, expect, it } from 'vitest';
import { formatRemainingTime } from './remainingTime';

// VL-04: the lock's time left is shown as digits and read aloud as words.
describe('formatRemainingTime', () => {
  it('shows minutes and seconds and says them in words', () => {
    expect(formatRemainingTime(272)).toEqual({ visible: '4:32', spoken: '4분 32초' });
    expect(formatRemainingTime(61)).toEqual({ visible: '1:01', spoken: '1분 1초' });
  });

  it('leaves out a zero part from the words', () => {
    expect(formatRemainingTime(300)).toEqual({ visible: '5:00', spoken: '5분' });
    expect(formatRemainingTime(60)).toEqual({ visible: '1:00', spoken: '1분' });
    expect(formatRemainingTime(59)).toEqual({ visible: '0:59', spoken: '59초' });
  });

  it('rounds a part second up and shows no time below zero', () => {
    expect(formatRemainingTime(1.2)).toEqual({ visible: '0:02', spoken: '2초' });
    expect(formatRemainingTime(0)).toEqual({ visible: '0:00', spoken: '0초' });
    expect(formatRemainingTime(-5)).toEqual({ visible: '0:00', spoken: '0초' });
    expect(formatRemainingTime(Number.NaN)).toEqual({ visible: '0:00', spoken: '0초' });
  });
});
