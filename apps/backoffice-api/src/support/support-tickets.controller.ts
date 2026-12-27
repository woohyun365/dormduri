import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Injectable,
  Param,
  Post,
  Query,
  type PipeTransform,
} from '@nestjs/common';
import {
  backofficeSupportTicketQueueQuerySchema,
  backofficeSupportTicketReplyRequestSchema,
  backofficeSupportTicketResolveRequestSchema,
  type BackofficeSupportTicketQueueQuery,
  type BackofficeSupportTicketReplyRequest,
  type BackofficeSupportTicketResolveRequest,
} from '@repo/shared/backoffice';
import { RequirePermission } from '../platform/security/route-access.js';
import { BackofficeApiError } from '../platform/http/api-error.js';
import type { AdminRequestSession } from '../platform/http/request-context.js';
import { CurrentSession, RequestId } from '../platform/http/request-decorators.js';
import { ZodPipe } from '../platform/http/zod-pipe.js';
import { SupportTicketsService } from './support-tickets.service.js';

const MAX_TICKET_ID_LENGTH = 128;

/** Tickets belong to the member service, whose ids are not all UUIDs. */
@Injectable()
class SupportTicketIdPipe implements PipeTransform<unknown, string> {
  transform(value: unknown): string {
    if (typeof value !== 'string' || value === '' || value.length > MAX_TICKET_ID_LENGTH) {
      throw new BackofficeApiError('not_found');
    }
    return value;
  }
}

/** Backoffice support ticket routes (README §10). An answer changes no account, so it asks for no re-authentication. */
@Controller('support/tickets')
export class SupportTicketsController {
  constructor(@Inject(SupportTicketsService) private readonly tickets: SupportTicketsService) {}

  @Get()
  @RequirePermission('admin:support:read')
  queue(
    @Query(new ZodPipe(backofficeSupportTicketQueueQuerySchema))
    query: BackofficeSupportTicketQueueQuery,
  ) {
    return this.tickets.queue(query);
  }

  @Get(':ticketId')
  @RequirePermission('admin:support:read')
  detail(
    @CurrentSession() session: AdminRequestSession,
    @Param('ticketId', SupportTicketIdPipe) ticketId: string,
    @RequestId() requestId: string,
  ) {
    return this.tickets.detail(session, ticketId, requestId);
  }

  /** An open inquiry asks this on its own to learn whether it moved. */
  @Get(':ticketId/state')
  @RequirePermission('admin:support:read', { background: true })
  state(@Param('ticketId', SupportTicketIdPipe) ticketId: string) {
    return this.tickets.state(ticketId);
  }

  /** The detail again, which an open inquiry reads on its own once it moved. */
  @Get(':ticketId/latest')
  @RequirePermission('admin:support:read', { background: true })
  latest(
    @CurrentSession() session: AdminRequestSession,
    @Param('ticketId', SupportTicketIdPipe) ticketId: string,
    @RequestId() requestId: string,
  ) {
    return this.tickets.detail(session, ticketId, requestId);
  }

  @Post(':ticketId/replies')
  @RequirePermission('admin:support:reply')
  @HttpCode(200)
  reply(
    @CurrentSession() session: AdminRequestSession,
    @Param('ticketId', SupportTicketIdPipe) ticketId: string,
    @Body(new ZodPipe(backofficeSupportTicketReplyRequestSchema))
    body: BackofficeSupportTicketReplyRequest,
    @RequestId() requestId: string,
  ) {
    return this.tickets.reply(session, ticketId, body, requestId);
  }

  @Post(':ticketId/resolve')
  @RequirePermission('admin:support:reply')
  @HttpCode(200)
  resolve(
    @CurrentSession() session: AdminRequestSession,
    @Param('ticketId', SupportTicketIdPipe) ticketId: string,
    @Body(new ZodPipe(backofficeSupportTicketResolveRequestSchema))
    body: BackofficeSupportTicketResolveRequest,
    @RequestId() requestId: string,
  ) {
    return this.tickets.resolve(session, ticketId, body, requestId);
  }
}
