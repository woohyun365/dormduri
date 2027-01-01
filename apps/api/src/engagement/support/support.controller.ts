import {
  Body,
  Controller,
  createParamDecorator,
  Get,
  Param,
  Patch,
  Post,
  Query,
  type ExecutionContext,
} from '@nestjs/common';
import {
  appendSupportTicketMessageRequestSchema,
  createSupportTicketRequestSchema,
  hideSupportTicketsRequestSchema,
  listSupportFaqQuerySchema,
  listSupportTicketsQuerySchema,
  updateSupportTicketEmailReplyConsentRequestSchema,
  type AppendSupportTicketMessageRequest,
  type CreateSupportTicketRequest,
  type HideSupportTicketsRequest,
  type ListSupportFaqQuery,
  type ListSupportTicketsQuery,
  type UpdateSupportTicketEmailReplyConsentRequest,
} from '@repo/shared/support';
import {
  AllowRestrictedAccount,
  AllowSyntheticAccount,
  Public,
  RequireCapability,
} from '#platform/security/access/auth-access.decorator.js';
import { CurrentUser } from '#platform/security/access/authenticated-user.decorator.js';
import type { AuthenticatedUserContext } from '#platform/security/access/auth-actor-context.types.js';
import { parsePathParam, parseQueryObject, parseRequestBody } from '#platform/http/zod-request.js';
import { ZodRequestPipe } from '#platform/http/zod-request.pipe.js';
import type { SchemaParser } from '#platform/http/zod-request-types.js';
import { SupportService } from './application/support.service.js';

const supportIdPathSchema = createSupportTicketRequestSchema.shape.relatedEntityId
  .unwrap()
  .unwrap();

interface RawTicketWrite {
  ticketId: unknown;
  body: unknown;
}

interface TicketWrite<Body> {
  ticketId: string;
  body: Body;
}

// Extract only; validation stays in one ordered Pipe because Nest resolves parameters concurrently.
const RawTicketWriteInput = createParamDecorator(
  (_: unknown, context: ExecutionContext): RawTicketWrite => {
    const request = context
      .switchToHttp()
      .getRequest<{ params: { ticketId: string }; body?: unknown }>();
    return { ticketId: request.params.ticketId, body: request.body };
  },
);

/** Checks the ticket id first, then the body, for a write on one ticket. */
function ticketWritePipe<Body>(bodySchema: SchemaParser<Body>, bodyErrorMessage: string) {
  return new ZodRequestPipe((input: RawTicketWrite): TicketWrite<Body> => ({
    ticketId: parsePathParam(supportIdPathSchema, input.ticketId, {
      code: 'INVALID_SUPPORT_TICKET_ID',
      errorMessage: '문의 식별자가 올바르지 않습니다.',
      fieldName: 'ticketId',
    }),
    body: parseRequestBody(bodySchema, input.body ?? {}, bodyErrorMessage),
  }));
}

@Controller()
export class SupportController {
  constructor(private readonly supportService: SupportService) {}

  @Public()
  @Get('api/support/faq')
  listFaq(
    @Query(
      new ZodRequestPipe((query: unknown) =>
        parseQueryObject(listSupportFaqQuerySchema, query, {
          code: 'INVALID_SUPPORT_FAQ_QUERY',
          errorMessage: 'FAQ 목록 요청이 올바르지 않습니다.',
        }),
      ),
    )
    query: ListSupportFaqQuery,
  ) {
    return this.supportService.listFaq(query);
  }

  @Public()
  @Get('api/support/faq/:articleId')
  getFaq(
    @Param(
      'articleId',
      new ZodRequestPipe((value: unknown) =>
        parsePathParam(supportIdPathSchema, value, {
          code: 'INVALID_SUPPORT_FAQ_ID',
          errorMessage: 'FAQ 식별자가 올바르지 않습니다.',
          fieldName: 'articleId',
        }),
      ),
    )
    articleId: string,
  ) {
    return this.supportService.getFaq(articleId);
  }

  // A restricted member opens appeals and privacy requests here; the command refuses the other categories (SC-R7).
  @AllowRestrictedAccount()
  @RequireCapability()
  @Post('api/support/tickets')
  createTicket(
    @CurrentUser() authUser: AuthenticatedUserContext,
    @Body(
      new ZodRequestPipe((body: unknown) =>
        parseRequestBody(
          createSupportTicketRequestSchema,
          body ?? {},
          '문의 생성 요청 본문이 올바르지 않습니다.',
        ),
      ),
    )
    body: CreateSupportTicketRequest,
  ) {
    return this.supportService.createTicket(authUser, body);
  }

  @AllowRestrictedAccount()
  @AllowSyntheticAccount()
  @RequireCapability()
  @Get('api/support/tickets')
  listOwnTickets(
    @CurrentUser() authUser: AuthenticatedUserContext,
    @Query(
      new ZodRequestPipe((query: unknown) =>
        parseQueryObject(listSupportTicketsQuerySchema, query, {
          code: 'INVALID_SUPPORT_TICKET_QUERY',
          errorMessage: '문의 목록 요청이 올바르지 않습니다.',
        }),
      ),
    )
    parsed: ListSupportTicketsQuery,
  ) {
    return this.supportService.listOwnTickets(authUser, parsed);
  }

  @RequireCapability()
  @Post('api/support/tickets/hide')
  hideOwnTickets(
    @CurrentUser() authUser: AuthenticatedUserContext,
    @Body(
      new ZodRequestPipe((body: unknown) =>
        parseRequestBody(
          hideSupportTicketsRequestSchema,
          body ?? {},
          '문의 지우기 요청 본문이 올바르지 않습니다.',
        ),
      ),
    )
    body: HideSupportTicketsRequest,
  ) {
    return this.supportService.hideOwnTickets(authUser, body.ticketIds);
  }

  @AllowRestrictedAccount()
  @RequireCapability()
  @Get('api/support/tickets/:ticketId')
  getOwnTicket(
    @CurrentUser() authUser: AuthenticatedUserContext,
    @Param(
      'ticketId',
      new ZodRequestPipe((ticketId: unknown) =>
        parsePathParam(supportIdPathSchema, ticketId, {
          code: 'INVALID_SUPPORT_TICKET_ID',
          errorMessage: '문의 식별자가 올바르지 않습니다.',
          fieldName: 'ticketId',
        }),
      ),
    )
    parsed: string,
  ) {
    return this.supportService.getOwnTicket(authUser, parsed);
  }

  @AllowRestrictedAccount()
  @RequireCapability()
  @Post('api/support/tickets/:ticketId/messages')
  appendOwnMessage(
    @CurrentUser() authUser: AuthenticatedUserContext,
    @RawTicketWriteInput(
      ticketWritePipe(
        appendSupportTicketMessageRequestSchema,
        '문의 메시지 요청 본문이 올바르지 않습니다.',
      ),
    )
    input: TicketWrite<AppendSupportTicketMessageRequest>,
  ) {
    return this.supportService.appendOwnMessage(authUser, input.ticketId, input.body);
  }

  // Only a page of an earlier version asks for it: the value is kept and no mail follows it (SC-R5).
  @AllowRestrictedAccount()
  @RequireCapability()
  @Patch('api/support/tickets/:ticketId/email-reply-consent')
  setOwnEmailReplies(
    @CurrentUser() authUser: AuthenticatedUserContext,
    @RawTicketWriteInput(
      ticketWritePipe(
        updateSupportTicketEmailReplyConsentRequestSchema,
        '메일 답변 설정 요청 본문이 올바르지 않습니다.',
      ),
    )
    input: TicketWrite<UpdateSupportTicketEmailReplyConsentRequest>,
  ) {
    return this.supportService.setOwnEmailReplies(authUser, input.ticketId, input.body);
  }
}
