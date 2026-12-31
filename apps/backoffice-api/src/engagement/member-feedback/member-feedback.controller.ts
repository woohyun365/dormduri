import { Controller, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import type { MemberFeedbackNotesResponse, MemberFeedbackResponse } from '@repo/shared/backoffice';
import type { AdminRequestSession } from '#platform/http/request-context.js';
import { CurrentSession, RequestId } from '#platform/http/request-decorators.js';
import { UuidParamPipe } from '#platform/http/zod-pipe.js';
import { RequirePermission } from '#platform/security/route-access.js';
import { MemberFeedbackService } from './member-feedback.service.js';

/** What members answered, as counts per ended period, and what they wrote, for the owner only (README §18). */
@Controller('member-feedback')
export class MemberFeedbackController {
  constructor(@Inject(MemberFeedbackService) private readonly feedback: MemberFeedbackService) {}

  @Get()
  @RequirePermission('admin:feedback:read')
  counts(): Promise<MemberFeedbackResponse> {
    return this.feedback.counts();
  }

  @Get('notes')
  @RequirePermission('admin:feedback:note-review')
  notes(): Promise<MemberFeedbackNotesResponse> {
    return this.feedback.notes();
  }

  @Post('notes/:noteId/delete')
  @RequirePermission('admin:feedback:note-review')
  @HttpCode(204)
  deleteNote(
    @CurrentSession() session: AdminRequestSession,
    @Param('noteId', UuidParamPipe) noteId: string,
    @RequestId() requestId: string,
  ): Promise<void> {
    return this.feedback.deleteNote(session, noteId, requestId);
  }
}
