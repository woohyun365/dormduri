import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import {
  hideNotificationsRequestSchema,
  listNotificationsQuerySchema,
  markNotificationsReadRequestSchema,
  markNotificationTargetReadRequestSchema,
  type HideNotificationsRequest,
  type ListNotificationsQuery,
  type MarkNotificationsReadRequest,
  type MarkNotificationTargetReadRequest,
} from '@repo/notifications-contract';
import {
  AllowSyntheticAccount,
  RequireCapability,
} from '#platform/security/access/auth-access.decorator.js';
import { CurrentUser } from '#platform/security/access/authenticated-user.decorator.js';
import type { AuthenticatedUserContext } from '#platform/security/access/auth-actor-context.types.js';
import { parseQueryObject, parseRequestBody } from '#platform/http/zod-request.js';
import { ZodRequestPipe } from '#platform/http/zod-request.pipe.js';
import { NotificationsService } from './application/notifications.service.js';

/**
 * The member's own notifications. A synthetic account (deploy smoke, scheduled check) reads the list and the unread count
 * and can neither mark anything read nor take it out (docs/policies/account.md AC-R19).
 */
@Controller('api/notifications')
@RequireCapability()
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @AllowSyntheticAccount()
  @Get()
  listNotifications(
    @CurrentUser() authUser: AuthenticatedUserContext,
    @Query(
      new ZodRequestPipe((query: unknown) =>
        parseQueryObject(listNotificationsQuerySchema, query, {
          code: 'INVALID_QUERY',
          errorMessage: '알림 목록 요청이 올바르지 않습니다.',
        }),
      ),
    )
    query: ListNotificationsQuery,
  ) {
    return this.notificationsService.listNotifications(authUser, query);
  }

  @AllowSyntheticAccount()
  @Get('unread-count')
  getUnreadCount(@CurrentUser() authUser: AuthenticatedUserContext) {
    return this.notificationsService.getUnreadCount(authUser);
  }

  @Post('read')
  markManyRead(
    @CurrentUser() authUser: AuthenticatedUserContext,
    @Body(
      new ZodRequestPipe((body: unknown) =>
        parseRequestBody(
          markNotificationsReadRequestSchema,
          body ?? {},
          '알림 읽음 요청 본문이 올바르지 않습니다.',
        ),
      ),
    )
    body: MarkNotificationsReadRequest,
  ) {
    return this.notificationsService.markManyRead(authUser, body.notificationIds);
  }

  @Post('read-target')
  markTargetRead(
    @CurrentUser() authUser: AuthenticatedUserContext,
    @Body(
      new ZodRequestPipe((body: unknown) =>
        parseRequestBody(
          markNotificationTargetReadRequestSchema,
          body ?? {},
          '알림 읽음 요청 본문이 올바르지 않습니다.',
        ),
      ),
    )
    body: MarkNotificationTargetReadRequest,
  ) {
    return this.notificationsService.markTargetRead(authUser, body);
  }

  @Post('read-all')
  markAllRead(@CurrentUser() authUser: AuthenticatedUserContext) {
    return this.notificationsService.markAllRead(authUser);
  }

  @Post('hide')
  hide(
    @CurrentUser() authUser: AuthenticatedUserContext,
    @Body(
      new ZodRequestPipe((body: unknown) =>
        parseRequestBody(
          hideNotificationsRequestSchema,
          body ?? {},
          '알림 지우기 요청 본문이 올바르지 않습니다.',
        ),
      ),
    )
    body: HideNotificationsRequest,
  ) {
    return this.notificationsService.hide(authUser, body.notificationIds);
  }

  @Post(':notificationId/read')
  markRead(
    @CurrentUser() authUser: AuthenticatedUserContext,
    @Param('notificationId') notificationId: string,
  ) {
    return this.notificationsService.markRead(authUser, notificationId);
  }
}
