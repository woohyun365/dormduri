import { describe, expect, it } from 'vitest';
import { NoticesController } from './notices.controller.js';

// @nestjs/throttler keeps a route's own limit and window under these keys plus the throttler name.
const THROTTLER_LIMIT_METADATA = 'THROTTLER:LIMITdefault';
const THROTTLER_TTL_METADATA = 'THROTTLER:TTLdefault';

function limitOf(methodName: keyof NoticesController) {
  const handler = Object.getOwnPropertyDescriptor(NoticesController.prototype, methodName)
    ?.value as object;
  return {
    limit: Reflect.getMetadata(THROTTLER_LIMIT_METADATA, handler) as unknown,
    ttl: Reflect.getMetadata(THROTTLER_TTL_METADATA, handler) as unknown,
  };
}

describe('NoticesController', () => {
  it('배너 읽기만 따로 정한 1분 600회 한도를 쓰고 다른 공지 읽기는 기본 한도를 쓴다', () => {
    expect(limitOf('getGlobalNoticeBanner')).toEqual({ limit: 600, ttl: 60_000 });
    for (const methodName of ['listGlobalNotices', 'getGlobalNotice'] as const) {
      expect(limitOf(methodName)).toEqual({ limit: undefined, ttl: undefined });
    }
  });
});
