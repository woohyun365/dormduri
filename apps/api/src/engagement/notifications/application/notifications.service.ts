import { Injectable } from '@nestjs/common';
import type {
  HideNotificationsResponse,
  ListNotificationsQuery,
  MarkNotificationReadResponse,
  MarkNotificationsReadResponse,
  MarkNotificationTargetReadRequest,
  NotificationListResponse,
  NotificationUnreadCountResponse,
} from '@repo/notifications-contract';
import type { AuthenticatedUserContext } from '#platform/security/access/auth-actor-context.types.js';
import { HideNotificationsCommand } from '../commands/hide-notifications.command.js';
import { MarkNotificationsReadCommand } from '../commands/mark-notifications-read.command.js';
import { NotificationQueryService } from '../queries/notification-query.service.js';

@Injectable()
export class NotificationsService {
  constructor(
    private readonly queryService: NotificationQueryService,
    private readonly markReadCommand: MarkNotificationsReadCommand,
    private readonly hideCommand: HideNotificationsCommand,
  ) {}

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
    return this.markReadCommand.markManyRead(authUser.id, notificationIds);
  }

  markTargetRead(
    authUser: AuthenticatedUserContext,
    input: MarkNotificationTargetReadRequest,
  ): Promise<MarkNotificationsReadResponse> {
    return this.markReadCommand.markTargetRead(authUser.id, input);
  }

  markAllRead(authUser: AuthenticatedUserContext): Promise<MarkNotificationsReadResponse> {
    return this.markReadCommand.markAllRead(authUser.id);
  }

  markRead(
    authUser: AuthenticatedUserContext,
    notificationId: string,
  ): Promise<MarkNotificationReadResponse> {
    return this.markReadCommand.markRead(authUser.id, notificationId);
  }

  hide(
    authUser: AuthenticatedUserContext,
    notificationIds: readonly string[],
  ): Promise<HideNotificationsResponse> {
    return this.hideCommand.execute(authUser.id, notificationIds);
  }
}
