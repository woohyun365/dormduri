import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_SESSION_END_CHANNEL,
  ACCOUNT_SESSION_END_MAX_USER_IDS,
  accountSessionEndSignalPayloadSchema,
} from '@repo/account-contract';

const NOTIFY_PAYLOAD_LIMIT_BYTES = 8000;

describe('session end signal contract', () => {
  it('channel 이름은 account_session_end이고 PostgreSQL identifier 길이 안이다', () => {
    expect(ACCOUNT_SESSION_END_CHANNEL).toBe('account_session_end');
    expect(ACCOUNT_SESSION_END_CHANNEL).toMatch(/^[a-z_][a-z0-9_]{0,62}$/);
  });

  it('payload는 중복 없는 user id 1~100개를 받는다', () => {
    expect(ACCOUNT_SESSION_END_MAX_USER_IDS).toBe(100);
    for (const userIds of [
      ['user-1'],
      ['cmabc123def456ghi789jkl0', '0b9a4c1e-2f3d-4e5a-8b6c-7d8e9f0a1b2c'],
      Array.from({ length: 100 }, (_, index) => `user-${index}`),
    ]) {
      expect(accountSessionEndSignalPayloadSchema.parse({ userIds })).toEqual({ userIds });
    }
  });

  it('빈 목록·101개·중복·형식 밖 id를 거부한다', () => {
    for (const userIds of [
      [],
      Array.from({ length: 101 }, (_, index) => `user-${index}`),
      ['user-1', 'user-1'],
      [''],
      ['a'.repeat(65)],
      ['사용자'],
      ['user 1'],
      ['user"1'],
      [1],
    ]) {
      expect(accountSessionEndSignalPayloadSchema.safeParse({ userIds }).success).toBe(false);
    }
  });

  it('adapter가 읽는 nsp·attachmentId와 이유 같은 여분 key를 거부한다', () => {
    for (const extra of [
      { nsp: '/notifications' },
      { attachmentId: '1' },
      { reason: 'SESSION_ENDED' },
    ]) {
      expect(
        accountSessionEndSignalPayloadSchema.safeParse({ userIds: ['user-1'], ...extra }).success,
      ).toBe(false);
    }
    expect(accountSessionEndSignalPayloadSchema.safeParse({}).success).toBe(false);
  });

  it('가장 큰 payload도 NOTIFY 8000 bytes 한도보다 작다', () => {
    const largest = {
      userIds: Array.from({ length: ACCOUNT_SESSION_END_MAX_USER_IDS }, (_, index) =>
        `${index}`.padStart(64, 'x'),
      ),
    };
    expect(accountSessionEndSignalPayloadSchema.safeParse(largest).success).toBe(true);
    expect(new TextEncoder().encode(JSON.stringify(largest)).length).toBeLessThan(
      NOTIFY_PAYLOAD_LIMIT_BYTES,
    );
  });
});
