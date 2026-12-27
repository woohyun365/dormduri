import { describe, expect, it } from 'vitest';
import { MIN_ANSWERS_PER_PERIOD, resolveFeedbackPeriod } from './feedback-period.policy.js';

describe('resolveFeedbackPeriod', () => {
  const ended = (answers: number) => ({ endsOn: '2027-01-31', answers }) as const;

  it.each([
    [
      '앞 기간이 없으면 이번 달',
      null,
      { kind: 'new', startsOn: '2027-02-01', endsOn: '2027-02-28' },
    ],
    ['마지막 날까지는 지금 기간', { endsOn: '2027-02-15', answers: 0 }, { kind: 'current' }],
    [
      '답이 많아도 끝나지 않은 기간은 지금 기간',
      { endsOn: '2027-02-28', answers: 50 },
      { kind: 'current' },
    ],
    [
      '답이 모자란 채 끝났으면 이번 달까지 늘림',
      ended(MIN_ANSWERS_PER_PERIOD - 1),
      { kind: 'extend', endsOn: '2027-02-28' },
    ],
    [
      '답이 찬 채 끝났으면 새 기간',
      ended(MIN_ANSWERS_PER_PERIOD),
      { kind: 'new', startsOn: '2027-02-01', endsOn: '2027-02-28' },
    ],
  ] as const)('%s', (_, latest, expected) => {
    expect(resolveFeedbackPeriod('2027-02-15', latest)).toEqual(expected);
  });

  it('해가 바뀌는 달과 윤년 2월의 끝 날을 맞춘다', () => {
    expect(resolveFeedbackPeriod('2027-12-31', null)).toMatchObject({ endsOn: '2027-12-31' });
    expect(resolveFeedbackPeriod('2028-02-01', null)).toMatchObject({ endsOn: '2028-02-29' });
  });
});
