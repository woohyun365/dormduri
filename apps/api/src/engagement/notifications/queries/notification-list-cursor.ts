import type { NotificationListFilter } from '@repo/notifications-contract';
import {
  OpaqueTokenError,
  signOpaqueHmacToken,
  verifyOpaqueHmacToken,
} from '#platform/security/opaque-hmac-token.js';

export const NOTIFICATION_LIST_CURSOR_HMAC_SECRET_ENV = 'NOTIFICATION_LIST_CURSOR_HMAC_SECRET';
export const DEFAULT_NOTIFICATION_LIST_CURSOR_HMAC_SECRET = 'local-notification-list-cursor-secret';

const NOTIFICATION_LIST_CURSOR_TTL_MS = 10 * 60 * 1000;

/** The last line of the page before, and when its list was first read: later pages count only what was there then. */
export type NotificationListCursorBoundary = {
  createdAt: Date;
  notificationId: string;
  asOf: Date;
};

// Version 2 binds the list filter: a cursor of the unread list does not continue the full list, and the other way. A
// cursor without `asOf` comes from an API older than the lines; it was issued when its page was read.
type NotificationListCursorPayload = {
  v: 2;
  purpose: 'NOTIFICATION_LIST_CURSOR';
  viewerUserId: string;
  filter: NotificationListFilter;
  after: {
    createdAt: string;
    notificationId: string;
    asOf?: string;
  };
  issuedAt: number;
  expiresAt: number;
};

export function createNotificationListCursorOwner(
  secret = readNotificationListCursorSecret(process.env),
) {
  return {
    signCursor(input: {
      viewerUserId: string;
      filter: NotificationListFilter;
      after: NotificationListCursorBoundary;
      now: Date;
    }): string {
      const issuedAt = input.now.getTime();
      return signOpaqueHmacToken(
        {
          v: 2,
          purpose: 'NOTIFICATION_LIST_CURSOR',
          viewerUserId: input.viewerUserId,
          filter: input.filter,
          after: {
            createdAt: input.after.createdAt.toISOString(),
            notificationId: input.after.notificationId,
            asOf: input.after.asOf.toISOString(),
          },
          issuedAt,
          expiresAt: issuedAt + NOTIFICATION_LIST_CURSOR_TTL_MS,
        } satisfies NotificationListCursorPayload,
        secret,
      );
    },

    verifyCursor(input: {
      cursor: string;
      viewerUserId: string;
      filter: NotificationListFilter;
      now: Date;
    }): NotificationListCursorBoundary {
      const payload = verifyOpaqueHmacToken(input.cursor, secret);
      const parsed = parsePayload(payload);
      if (
        parsed.viewerUserId !== input.viewerUserId ||
        parsed.filter !== input.filter ||
        parsed.expiresAt < input.now.getTime() ||
        parsed.issuedAt > input.now.getTime() + 60_000
      ) {
        throw new OpaqueTokenError('Invalid notification list cursor scope.');
      }

      const createdAt = parseDate(parsed.after.createdAt);
      const asOf = parseDate(parsed.after.asOf ?? parsed.issuedAt);
      if (!createdAt || !asOf) {
        throw new OpaqueTokenError('Invalid notification list cursor boundary.');
      }

      return {
        createdAt,
        notificationId: parsed.after.notificationId,
        asOf,
      };
    },
  };
}

function parsePayload(payload: unknown): NotificationListCursorPayload {
  if (!payload || typeof payload !== 'object') {
    throw new OpaqueTokenError('Invalid notification list cursor payload.');
  }

  const candidate = payload as Partial<NotificationListCursorPayload>;
  if (
    candidate.v !== 2 ||
    candidate.purpose !== 'NOTIFICATION_LIST_CURSOR' ||
    typeof candidate.viewerUserId !== 'string' ||
    (candidate.filter !== 'ALL' && candidate.filter !== 'UNREAD') ||
    typeof candidate.issuedAt !== 'number' ||
    typeof candidate.expiresAt !== 'number' ||
    !candidate.after ||
    typeof candidate.after !== 'object' ||
    typeof candidate.after.createdAt !== 'string' ||
    typeof candidate.after.notificationId !== 'string' ||
    (candidate.after.asOf !== undefined && typeof candidate.after.asOf !== 'string')
  ) {
    throw new OpaqueTokenError('Invalid notification list cursor payload.');
  }

  return candidate as NotificationListCursorPayload;
}

function parseDate(value: string | number) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function readNotificationListCursorSecret(env: NodeJS.ProcessEnv) {
  return (
    env[NOTIFICATION_LIST_CURSOR_HMAC_SECRET_ENV]?.trim() ||
    DEFAULT_NOTIFICATION_LIST_CURSOR_HMAC_SECRET
  );
}
