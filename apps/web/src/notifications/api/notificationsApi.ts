import {
  receivedHideNotificationsResponseSchema,
  receivedMarkNotificationReadResponseSchema,
  receivedMarkNotificationsReadResponseSchema,
  receivedNotificationListResponseSchema,
  receivedNotificationUnreadCountResponseSchema,
  type HideNotificationsResponse,
  type MarkNotificationReadResponse,
  type MarkNotificationTargetReadRequest,
  type MarkNotificationsReadResponse,
  type NotificationUnreadCountResponse,
  type ReceivedNotificationListResponse,
} from '@repo/notifications-contract';
import { signedInRequest, type AccountResult } from '@/auth/api';

const NOTIFICATIONS = '/api/notifications';

export type NotificationListQuery = {
  readonly filter: 'ALL' | 'UNREAD';
  readonly cursor?: string;
  readonly limit?: number;
};

// The member's notifications through the BFF, read with the contract's received schemas: a field or a kind this build
// does not know does not fail the read.
export const notificationsApi = {
  list: (
    { filter, cursor, limit }: NotificationListQuery,
    signal?: AbortSignal,
  ): Promise<AccountResult<ReceivedNotificationListResponse>> => {
    const query = new URLSearchParams({
      filter,
      ...(cursor === undefined ? {} : { cursor }),
      ...(limit === undefined ? {} : { limit: String(limit) }),
    });
    return signedInRequest(
      `${NOTIFICATIONS}?${query.toString()}`,
      receivedNotificationListResponseSchema,
      { signal },
    );
  },

  unreadCount: (): Promise<AccountResult<NotificationUnreadCountResponse>> =>
    signedInRequest(`${NOTIFICATIONS}/unread-count`, receivedNotificationUnreadCountResponseSchema),

  markRead: (id: string): Promise<AccountResult<MarkNotificationReadResponse>> =>
    signedInRequest(
      `${NOTIFICATIONS}/${encodeURIComponent(id)}/read`,
      receivedMarkNotificationReadResponseSchema,
      { method: 'POST' },
    ),

  /** What the member has seen of one inquiry, report or measure on its own page. */
  markTargetRead: (
    seen: MarkNotificationTargetReadRequest,
  ): Promise<AccountResult<MarkNotificationsReadResponse>> =>
    signedInRequest(`${NOTIFICATIONS}/read-target`, receivedMarkNotificationsReadResponseSchema, {
      method: 'POST',
      body: seen,
    }),

  /** Takes rows out of the member's inbox, each with every notification of its line up to it. */
  hide: (notificationIds: readonly string[]): Promise<AccountResult<HideNotificationsResponse>> =>
    signedInRequest(`${NOTIFICATIONS}/hide`, receivedHideNotificationsResponseSchema, {
      method: 'POST',
      body: { notificationIds },
    }),

  markAllRead: (): Promise<AccountResult<MarkNotificationsReadResponse>> =>
    signedInRequest(`${NOTIFICATIONS}/read-all`, receivedMarkNotificationsReadResponseSchema, {
      method: 'POST',
    }),
};
