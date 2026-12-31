import { Injectable } from '@nestjs/common';
import type {
  ListNotificationsQuery,
  MarkNotificationReadResponse,
  MarkNotificationsReadResponse,
  MarkNotificationTargetReadRequest,
  NotificationListResponse,
  NotificationUnreadCountResponse,
} from '@repo/notifications-contract';
import type { AuthenticatedUserContext } from '#platform/security/access/auth-actor-context.types.js';
import { NotificationQueryService } from '../queries/notification-query.service.js';

@Injectable()
export class NotificationsService {
  constructor(private readonly queryService: NotificationQueryService) {}

  listNotifications(
    authUser: AuthenticatedUserContext,
    input: ListNotificationsQuery,
  ): Promise<NotificationListResponse> {
    return this.queryService.listNotifications(authUser.id, input);
  }

  getUnreadCount(authUser: AuthenticatedUserContext): Promise<NotificationUnreadCountResponse> {
    return this.queryService.getUnreadCount(authUser.id);
  }

  markManyRead(
    authUser: AuthenticatedUserContext,
    notificationIds: readonly string[],
  ): Promise<MarkNotificationsReadResponse> {
    return this.queryService.markManyRead(authUser.id, notificationIds);
  }

  markTargetRead(
    authUser: AuthenticatedUserContext,
    input: MarkNotificationTargetReadRequest,
  ): Promise<MarkNotificationsReadResponse> {
    return this.queryService.markTargetRead(authUser.id, input);
  }

  markAllRead(authUser: AuthenticatedUserContext): Promise<MarkNotificationsReadResponse> {
    return this.queryService.markAllRead(authUser.id);
  }

  markRead(
    authUser: AuthenticatedUserContext,
    notificationId: string,
  ): Promise<MarkNotificationReadResponse> {
    return this.queryService.markRead(authUser.id, notificationId);
  }
}
