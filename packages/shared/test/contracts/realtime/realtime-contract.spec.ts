import { describe, expect, it } from 'vitest';
import * as realtimeIndex from '@repo/shared/realtime';
import {
  REALTIME_DISCONNECT_EVENT,
  REALTIME_ERROR_EVENT,
  realtimeBrowserTicketResponseSchema,
  realtimeConnectionFailureReasonSchema,
  realtimeConnectionFailureSignalSchema,
  realtimeDisconnectEventSchema,
  realtimeDisconnectReasonSchema,
  realtimeErrorCodeSchema,
  realtimeErrorEventSchema,
  realtimeHandshakeAuthSchema,
  realtimeTicketResponseSchema,
  realtimeTicketSchema,
} from '@repo/shared/realtime/contract';

const ticket = 'A'.repeat(21) + '-_' + 'z9'.repeat(10);
const expiresAt = '2026-12-15T00:01:00.000Z';

describe('realtime shared contract', () => {
  it('realtime package root와 contract 하위 경로는 같은 schema를 export한다', () => {
    expect(realtimeIndex.realtimeTicketResponseSchema).toBe(realtimeTicketResponseSchema);
    expect(realtimeIndex.realtimeDisconnectEventSchema).toBe(realtimeDisconnectEventSchema);
    expect(realtimeIndex.realtimeConnectionFailureSignalSchema).toBe(
      realtimeConnectionFailureSignalSchema,
    );
    expect(realtimeIndex.realtimeErrorEventSchema).toBe(realtimeErrorEventSchema);
  });

  describe('ticket', () => {
    it('ticket은 base64url 43자만 받는다', () => {
      expect(ticket).toHaveLength(43);
      expect(realtimeTicketSchema.safeParse(ticket).success).toBe(true);
      for (const invalid of [
        '',
        ticket.slice(1),
        `${ticket}A`,
        `${ticket.slice(1)}+`,
        `${ticket.slice(1)}=`,
      ]) {
        expect(realtimeTicketSchema.safeParse(invalid).success).toBe(false);
      }
    });

    it('API ticket 응답은 ticket과 만료 시각만이고 옛 chat scope 같은 여분 key를 거부한다', () => {
      expect(realtimeTicketResponseSchema.parse({ ticket, expiresAt })).toEqual({
        ticket,
        expiresAt,
      });
      expect(
        realtimeTicketResponseSchema.safeParse({ ticket, expiresAt, scope: 'chat:realtime' })
          .success,
      ).toBe(false);
      expect(
        realtimeTicketResponseSchema.safeParse({ ticket, expiresAt: 'tomorrow' }).success,
      ).toBe(false);
      expect(realtimeTicketResponseSchema.safeParse({ ticket }).success).toBe(false);
    });

    it('BFF ticket 응답은 path 없는 http(s) socket origin을 더한다', () => {
      for (const socketOrigin of ['https://dormduri.com', 'http://localhost:3000']) {
        expect(
          realtimeBrowserTicketResponseSchema.safeParse({ ticket, expiresAt, socketOrigin })
            .success,
        ).toBe(true);
      }
      for (const socketOrigin of [
        'https://dormduri.com/',
        'https://dormduri.com/socket.io/',
        'https://dormduri.com?x=1',
        'https://dormduri.com#a',
        'https://dormduri.com\\socket.io',
        'https://user:secret@dormduri.com',
        'https://dormduri.com:443',
        'wss://dormduri.com',
        'dormduri.com',
      ]) {
        expect(
          realtimeBrowserTicketResponseSchema.safeParse({ ticket, expiresAt, socketOrigin })
            .success,
        ).toBe(false);
      }
      expect(realtimeBrowserTicketResponseSchema.safeParse({ ticket, expiresAt }).success).toBe(
        false,
      );
    });

    it('URL.canParse가 없는 browser에서도 socket origin을 판정한다', () => {
      const canParse = Object.getOwnPropertyDescriptor(URL, 'canParse');
      Reflect.deleteProperty(URL, 'canParse');
      try {
        for (const [socketOrigin, accepted] of [
          ['https://dormduri.com', true],
          ['https://user:secret@dormduri.com', false],
          ['not a url', false],
        ] as const) {
          expect(
            realtimeBrowserTicketResponseSchema.safeParse({ ticket, expiresAt, socketOrigin })
              .success,
          ).toBe(accepted);
        }
      } finally {
        if (canParse) Object.defineProperty(URL, 'canParse', canParse);
      }
    });

    it('BFF ticket 응답은 session id 같은 여분 key를 거부한다', () => {
      const socketOrigin = 'https://dormduri.com';
      expect(
        realtimeBrowserTicketResponseSchema.safeParse({ ticket, expiresAt, socketOrigin }).success,
      ).toBe(true);
      for (const extra of [
        { sessionId: 'session-1' },
        { scope: 'chat:realtime' },
        { socketPath: '/socket.io/' },
      ]) {
        expect(
          realtimeBrowserTicketResponseSchema.safeParse({
            ticket,
            expiresAt,
            socketOrigin,
            ...extra,
          }).success,
        ).toBe(false);
      }
    });

    it('handshake auth는 ticket 하나만 받는다', () => {
      expect(realtimeHandshakeAuthSchema.safeParse({ ticket }).success).toBe(true);
      expect(realtimeHandshakeAuthSchema.safeParse({ ticket, token: 'access' }).success).toBe(
        false,
      );
      expect(realtimeHandshakeAuthSchema.safeParse({}).success).toBe(false);
    });
  });

  describe('연결 거부 event', () => {
    it('event 이름과 code 둘이 platform 값과 같다', () => {
      expect(REALTIME_ERROR_EVENT).toBe('realtime.error');
      expect(realtimeErrorCodeSchema.options).toEqual([
        'REALTIME_UNAUTHENTICATED',
        'REALTIME_RATE_LIMITED',
      ]);
      expect(realtimeErrorEventSchema.options.map((option) => option.shape.code.value)).toEqual(
        realtimeErrorCodeSchema.options,
      );
    });

    it('인증 실패는 code만, 빈도 거부는 1 이상 정수 retryAfterSeconds를 함께 받는다', () => {
      expect(realtimeErrorEventSchema.safeParse({ code: 'REALTIME_UNAUTHENTICATED' }).success).toBe(
        true,
      );
      expect(
        realtimeErrorEventSchema.safeParse({ code: 'REALTIME_RATE_LIMITED', retryAfterSeconds: 12 })
          .success,
      ).toBe(true);
      for (const invalid of [
        { code: 'REALTIME_RATE_LIMITED' },
        { code: 'REALTIME_RATE_LIMITED', retryAfterSeconds: 0 },
        { code: 'REALTIME_RATE_LIMITED', retryAfterSeconds: 1.5 },
        { code: 'REALTIME_UNAUTHENTICATED', retryAfterSeconds: 1 },
        { code: 'REALTIME_RATE_LIMITED', retryAfterSeconds: 1, userId: 'user-1' },
        { code: 'CHAT_REALTIME_UNAUTHENTICATED' },
        { code: 'SESSION_ENDED' },
      ]) {
        expect(realtimeErrorEventSchema.safeParse(invalid).success).toBe(false);
      }
    });
  });

  describe('끊김 이유 event', () => {
    it('event 이름은 거부 event와 다르고 이유는 셋이다', () => {
      expect(REALTIME_DISCONNECT_EVENT).toBe('realtime.disconnect');
      expect(REALTIME_DISCONNECT_EVENT).not.toBe(REALTIME_ERROR_EVENT);
      expect(realtimeDisconnectReasonSchema.options).toEqual([
        'SESSION_ENDED',
        'RECONSENT_REQUIRED',
        'ACCOUNT_RESTRICTED',
      ]);
    });

    it('이유 셋은 통과하고 값 밖·여분 key는 거부한다', () => {
      for (const reason of realtimeDisconnectReasonSchema.options) {
        expect(realtimeDisconnectEventSchema.parse({ reason })).toEqual({ reason });
      }
      expect(realtimeDisconnectEventSchema.safeParse({ reason: 'ACCOUNT_DELETED' }).success).toBe(
        false,
      );
      expect(
        realtimeDisconnectEventSchema.safeParse({ reason: 'SESSION_ENDED', userId: 'user-1' })
          .success,
      ).toBe(false);
      expect(realtimeDisconnectEventSchema.safeParse({}).success).toBe(false);
    });
  });

  describe('연결 실패 신호', () => {
    it('이유는 셋이다', () => {
      expect(realtimeConnectionFailureReasonSchema.options).toEqual([
        'WEBSOCKET_ERROR',
        'CONNECT_TIMEOUT',
        'RECONNECT_FAILED',
      ]);
    });

    it('신호는 이유 하나만 받고 사용자 식별자 같은 여분 key와 값 밖 이유를 거부한다', () => {
      for (const reason of realtimeConnectionFailureReasonSchema.options) {
        expect(realtimeConnectionFailureSignalSchema.parse({ reason })).toEqual({ reason });
      }
      for (const invalid of [
        { reason: 'TICKET_UNAVAILABLE' },
        { reason: 'websocket_error' },
        { reason: 'WEBSOCKET_ERROR', userId: 'user-1' },
        { reason: 'WEBSOCKET_ERROR', namespace: '/notifications' },
        {},
      ]) {
        expect(realtimeConnectionFailureSignalSchema.safeParse(invalid).success).toBe(false);
      }
    });
  });
});
