import { Body, Controller, HttpCode, Inject, Post, UseGuards } from '@nestjs/common';
import {
  passwordResetCompleteRequestSchema,
  type PasswordResetCompleteRequest,
} from '@repo/shared/backoffice';
import { PublicRoute } from '../../platform/security/route-access.js';
import { RequestId } from '../../platform/http/request-decorators.js';
import { ZodPipe } from '../../platform/http/zod-pipe.js';
import { LoginRateLimitGuard } from '../login/login-rate-limit.js';
import { AdminPasswordService } from './admin-password.service.js';

/** Entering a reset code needs no session, so it shares the login attempt ceiling. */
@Controller('auth/password-reset')
@UseGuards(LoginRateLimitGuard)
export class PasswordResetController {
  constructor(@Inject(AdminPasswordService) private readonly passwords: AdminPasswordService) {}

  @Post()
  @PublicRoute()
  @HttpCode(204)
  async complete(
    @Body(new ZodPipe(passwordResetCompleteRequestSchema)) body: PasswordResetCompleteRequest,
    @RequestId() requestId: string,
  ) {
    await this.passwords.completeReset(body, requestId);
  }
}
