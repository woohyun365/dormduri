import { describe, expect, it } from 'vitest';
import {
  createPromotionLinkRequestSchema,
  ENTRY_SOURCE_COOKIE_DAYS,
  ENTRY_SOURCE_COOKIE_NAME,
  entrySignalRequestSchema,
  entrySignalResponseSchema,
  formatSignupSource,
  parseSignupSource,
  UNKNOWN_ENTRY_SOURCE,
} from '@repo/product-metrics-contract';

const linkId = '7d9f7a52-3c1e-4d8a-9a51-0f6f5f1f2a11';
const tags = { source: 'everytime', medium: 'post', campaign: 'spring-2027' };

describe('신호 요청', () => {
  it('정해진 경로나 견줄 이름표 하나를 받는다', () => {
    for (const request of [
      { action: 'visited', entryPage: 'LANDING', channel: 'SEARCH', linkId: null },
      { action: 'signup_opened', entryPage: 'LANDING', channel: 'PRINT', linkId },
      { action: 'visited', entryPage: 'SIGNUP', tags },
    ]) {
      expect(entrySignalRequestSchema.parse(request)).toEqual(request);
    }
  });

  it.each([
    [
      '목록 밖 행동',
      { action: 'signed_up', entryPage: 'LANDING', channel: 'SEARCH', linkId: null },
    ],
    ['목록 밖 경로', { action: 'visited', entryPage: 'LANDING', channel: 'GOOGLE', linkId: null }],
    [
      '목록 밖 첫 화면',
      { action: 'visited', entryPage: '/notices/1', channel: 'SEARCH', linkId: null },
    ],
    [
      '글자 규칙 밖 이름표',
      { action: 'visited', entryPage: 'LANDING', tags: { ...tags, source: 'a@b.c' } },
    ],
    ['빠진 이름표', { action: 'visited', entryPage: 'LANDING', tags: { source: 'everytime' } }],
    [
      '경로와 이름표를 함께',
      { action: 'visited', entryPage: 'LANDING', channel: 'SEARCH', linkId: null, tags },
    ],
    [
      '계약에 없는 칸',
      { action: 'visited', entryPage: 'LANDING', channel: 'SEARCH', linkId: null, referrer: 'x' },
    ],
  ])('%s은 거절한다', (_, request) => {
    expect(entrySignalRequestSchema.safeParse(request).success).toBe(false);
  });

  it('세지 않은 답에는 날짜와 경로가 없다', () => {
    // The BFF treats the two apart: no cookie while the service does not count, the cookie as it was after a failure.
    for (const reason of ['NOT_COUNTING', 'FAILED']) {
      const answer = { counted: false, reason };
      expect(entrySignalResponseSchema.parse(answer)).toEqual(answer);
    }
    expect(entrySignalResponseSchema.safeParse({ counted: false }).success).toBe(false);
    expect(entrySignalResponseSchema.safeParse({ counted: false, day: '2027-01-01' }).success).toBe(
      false,
    );
  });
});

describe('가입 경로 header와 cookie', () => {
  it('쓴 값을 그대로 읽는다', () => {
    for (const source of [
      { channel: 'PRINT', entryPage: 'LANDING', linkId },
      { channel: 'UNKNOWN', entryPage: 'OTHER', linkId: null },
    ] as const) {
      expect(parseSignupSource(formatSignupSource(source))).toEqual(source);
    }
  });

  it.each([
    [undefined],
    [''],
    ['SEARCH'],
    ['GOOGLE;LANDING;-'],
    ['SEARCH;LANDING;poster'],
    ['SEARCH;LANDING;-;더'],
    [['SEARCH;LANDING;-', 'AD;LANDING;-']],
  ])('%o은 알 수 없음으로 읽는다', (value) => {
    expect(parseSignupSource(value)).toEqual(UNKNOWN_ENTRY_SOURCE);
  });

  it('cookie 이름과 기간은 처리방침에 적은 값이다', () => {
    expect([ENTRY_SOURCE_COOKIE_NAME, ENTRY_SOURCE_COOKIE_DAYS]).toEqual([
      '__Host-entry-channel',
      7,
    ]);
  });
});

describe('홍보 링크 만들기', () => {
  it('이름의 앞뒤 빈칸을 떼고, 경로에 알 수 없음을 받지 않는다', () => {
    const request = { name: ' 봄 포스터 ', channel: 'PRINT', page: 'SIGNUP', tags };
    expect(createPromotionLinkRequestSchema.parse(request).name).toBe('봄 포스터');
    expect(createPromotionLinkRequestSchema.safeParse({ ...request, name: ' ' }).success).toBe(
      false,
    );
    expect(
      createPromotionLinkRequestSchema.safeParse({ ...request, channel: 'UNKNOWN' }).success,
    ).toBe(false);
  });
});
