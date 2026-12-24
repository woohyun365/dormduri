import { describe, expect, it } from 'vitest';
import {
  approvedDisclosureRequest,
  cancelledDisclosureRequest,
  disclosureRequest,
  expiredDisclosureRequest,
  identityDisclosureRequest,
  openedDisclosureRequest,
  rejectedDisclosureRequest,
} from '@/ui/__stories__/retention-fixtures';
import {
  decisionFailureWords,
  disclosureStage,
  itemSummary,
  openDeadline,
  openFailureWords,
  targetSummary,
} from './disclosure-request';

const APPROVED_AT = '2026-11-24T00:45:10.000Z';
const approved = { ...approvedDisclosureRequest, closedAt: APPROVED_AT };

describe('disclosureStage', () => {
  it('splits an approved request by its one opening and its 24 hours', () => {
    expect(openDeadline(approved)).toBe('2026-11-25T00:45:10.000Z');
    expect(disclosureStage(approved, '2026-11-25T00:45:09.999Z')).toBe('ready');
    expect(disclosureStage(approved, '2026-11-25T00:45:10.000Z')).toBe('lapsed');
    // An opened request stays opened after the window.
    expect(disclosureStage(openedDisclosureRequest, '2026-12-24T00:00:00.000Z')).toBe('opened');
  });

  it('names every other status', () => {
    const now = '2026-11-24T01:00:00.000Z';
    expect(disclosureStage(disclosureRequest, now)).toBe('pending');
    expect(disclosureStage(rejectedDisclosureRequest, now)).toBe('rejected');
    expect(disclosureStage(cancelledDisclosureRequest, now)).toBe('cancelled');
    expect(disclosureStage(expiredDisclosureRequest, now)).toBe('expired');
    expect(openDeadline(disclosureRequest)).toBeNull();
  });
});

describe('what a request names', () => {
  it('counts vault objects by kind, or by number alone when the kinds are gone', () => {
    expect(targetSummary(disclosureRequest)).toBe('채팅 메시지 2건, 매칭 기록 1건');
    expect(targetSummary({ ...disclosureRequest, vaultObjectCounts: [] })).toBe('보관 기록 3건');
    expect(targetSummary(identityDisclosureRequest)).toBe('식별 정보 1건');
  });

  it('names the identity fields, or the whole vault object', () => {
    expect(itemSummary(identityDisclosureRequest)).toBe('email, 회원 id');
    expect(itemSummary(disclosureRequest)).toBe('보관 기록 전체');
  });
});

describe('decisionFailureWords', () => {
  it('names a passed decision time, and nothing the status does not tell', () => {
    expect(decisionFailureWords('EXPIRED')).toBe(
      '결정 기한이 지나 만료된 요청입니다. 진행하려면 새로 요청해야 합니다.',
    );
    for (const status of ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] as const) {
      expect(decisionFailureWords(status)).toMatch(/^이미 처리됐거나/u);
    }
  });
});

describe('openFailureWords', () => {
  it('tells an earlier opening from one that spent this approval', () => {
    expect(openFailureWords('conflict', 'opened')).toBe(
      '이미 연 요청입니다. 다시 보려면 새로 요청하세요.',
    );
    for (const code of ['internal_error', 'upstream_unavailable', 'network_error'] as const) {
      expect(openFailureWords(code, 'opened')).toBe(
        '열지 못했습니다. 이 승인은 다시 쓸 수 없으니 새로 요청하세요.',
      );
    }
  });

  it('says when the approval is still good, late or not there', () => {
    expect(openFailureWords('internal_error', 'ready')).toBe(
      '열지 못했습니다. 승인은 그대로이니 잠시 뒤 다시 여세요.',
    );
    expect(openFailureWords('conflict', 'lapsed')).toBe(
      '승인 뒤 24시간이 지나 열 수 없습니다. 새로 요청하세요.',
    );
    expect(openFailureWords('conflict', 'pending')).toBe('아직 승인되지 않은 요청입니다.');
    expect(openFailureWords('conflict', 'cancelled')).toMatch(/^이미 처리됐거나/u);
  });
});
