import { describe, expect, it } from 'vitest';
import {
  disputeHold,
  doneHoldRequest,
  goneHoldRequest,
  placeHoldRequest,
  releaseHoldRequest,
  reviewDueHold,
  waitingHoldRequest,
} from '@/ui/__stories__/retention-fixtures';
import {
  endOfDay,
  holdReasonText,
  holdRequestName,
  holdRequestStage,
  holdTargetText,
  holdUntilDays,
  requestTargetText,
} from './hold-request';

describe('holdRequestStage', () => {
  it('tells an approval not carried out yet from one that was', () => {
    expect(holdRequestStage(placeHoldRequest)).toBe('pending');
    expect(holdRequestStage(waitingHoldRequest)).toBe('waiting');
    expect(holdRequestStage(doneHoldRequest)).toBe('done');
  });

  it('says a hold reached nothing, but not of a release, which leaves nothing to keep', () => {
    expect(holdRequestStage(goneHoldRequest)).toBe('gone');
    expect(holdRequestStage({ ...goneHoldRequest, kind: 'RETENTION_HOLD_RELEASE' })).toBe('done');
  });

  it('shows how the others closed', () => {
    expect(holdRequestStage({ ...placeHoldRequest, status: 'REJECTED' })).toBe('rejected');
    expect(holdRequestStage({ ...placeHoldRequest, status: 'CANCELLED' })).toBe('cancelled');
    expect(holdRequestStage({ ...placeHoldRequest, status: 'EXPIRED' })).toBe('expired');
  });
});

describe('the words of a hold and its request', () => {
  it('names the request by what it does', () => {
    expect(holdRequestName(placeHoldRequest)).toBe('보존 걸기');
    expect(holdRequestName(releaseHoldRequest)).toBe('보존 풀기');
    const { content } = placeHoldRequest;
    if (content.kind !== 'RETENTION_HOLD') throw new Error('unexpected fixture');
    expect(
      holdRequestName({
        ...placeHoldRequest,
        content: { ...content, retentionCaseId: reviewDueHold.retentionCaseId },
      }),
    ).toBe('계속 보존');
  });

  it('gives the legal kind with the reason and counts the targets', () => {
    expect(holdReasonText(reviewDueHold)).toBe('법적 보존(수사기관 요청)');
    expect(holdReasonText(disputeHold)).toBe('분쟁 대응');
    expect(holdTargetText(reviewDueHold)).toBe('식별 정보 1건, 보관 기록 19건');
    expect(holdTargetText(disputeHold)).toBe('보관 기록 3건');
    expect(requestTargetText(placeHoldRequest)).toBe('식별 정보 1건과 그 회원의 보관 기록 전부');
    expect(requestTargetText(releaseHoldRequest)).toBe('이 보존에 담긴 정보 전부');
  });
});

describe('the days a hold can end on', () => {
  it('counts days in Korea, from tomorrow to a last day that ends within three years', () => {
    // 2026-11-24 23:30 and 2026-11-25 00:30 in Korea are one UTC day.
    expect(holdUntilDays('2026-11-24T14:30:00.000Z').min).toBe('2026-11-25');
    expect(holdUntilDays('2026-11-24T15:30:00.000Z').min).toBe('2026-11-26');
    const now = '2026-11-24T14:30:00.000Z';
    const { max } = holdUntilDays(now);
    expect(max).toBe('2029-11-23');
    expect(Date.parse(endOfDay(max))).toBeLessThan(Date.parse('2029-11-24T14:30:00.000Z'));
  });

  it('ends a hold with the chosen day in Korea', () => {
    expect(new Date(endOfDay('2027-05-31')).toISOString()).toBe('2027-05-31T14:59:59.000Z');
  });
});
