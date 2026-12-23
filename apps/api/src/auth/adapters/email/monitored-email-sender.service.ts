import { Inject, Injectable } from '@nestjs/common';
import type {
  EmailSendReceipt,
  EmailSender,
  FindEmailCodeMailInput,
  LegalRevisionNoticeMailInput,
  PasswordChangedMailInput,
  PasswordChangeCodeMailInput,
  PasswordResetMailInput,
  RecoveryEmailCodeMailInput,
  VerificationCodeMailInput,
} from './email-sender.interface.js';
import { EMAIL_SENDER_DELEGATE } from './email-sender.interface.js';
import { isEmailProviderCategorizedError } from '../../../platform/mail/ses-email-error.js';
import {
  AuthSecurityEventService,
  recordAuthSecurityEventSafely,
} from '../../security-events/auth-security-event.service.js';
import { AUTH_SECURITY_EVENT_METRICS } from '../../security-events/auth-security-event.types.js';

function providerErrorCategory(error: unknown) {
  if (isEmailProviderCategorizedError(error)) {
    return error.providerErrorCategory;
  }

  if (error instanceof Error) {
    return error.name || 'Error';
  }

  return typeof error;
}

@Injectable()
export class MonitoredEmailSenderService implements EmailSender {
  constructor(
    @Inject(EMAIL_SENDER_DELEGATE) private readonly delegate: EmailSender,
    private readonly securityEvents: AuthSecurityEventService,
  ) {}

  async sendVerificationCode(input: VerificationCodeMailInput): Promise<EmailSendReceipt> {
    return this.sendWithMonitoring('SIGNUP', input, () =>
      this.delegate.sendVerificationCode(input),
    );
  }

  async sendPasswordResetCode(input: PasswordResetMailInput): Promise<EmailSendReceipt> {
    return this.sendWithMonitoring('RESET_PASSWORD', input, () =>
      this.delegate.sendPasswordResetCode(input),
    );
  }

  async sendPasswordChangeCode(input: PasswordChangeCodeMailInput): Promise<EmailSendReceipt> {
    return this.sendWithMonitoring('CHANGE_PASSWORD', input, () =>
      this.delegate.sendPasswordChangeCode(input),
    );
  }

  async sendRecoveryEmailCode(input: RecoveryEmailCodeMailInput): Promise<EmailSendReceipt> {
    return this.sendWithMonitoring('RECOVERY_EMAIL', input, () =>
      this.delegate.sendRecoveryEmailCode(input),
    );
  }

  async sendFindEmailCode(input: FindEmailCodeMailInput): Promise<EmailSendReceipt> {
    return this.sendWithMonitoring('FIND_EMAIL', input, () =>
      this.delegate.sendFindEmailCode(input),
    );
  }

  async sendPasswordChanged(input: PasswordChangedMailInput): Promise<EmailSendReceipt> {
    return this.sendWithMonitoring('PASSWORD_CHANGED', input, () =>
      this.delegate.sendPasswordChanged(input),
    );
  }

  async sendLegalRevisionNotice(input: LegalRevisionNoticeMailInput): Promise<EmailSendReceipt> {
    return this.sendWithMonitoring('LEGAL_REVISION_NOTICE', input, () =>
      this.delegate.sendLegalRevisionNotice(input),
    );
  }

  private async sendWithMonitoring(
    purpose:
      | 'SIGNUP'
      | 'RESET_PASSWORD'
      | 'CHANGE_PASSWORD'
      | 'RECOVERY_EMAIL'
      | 'FIND_EMAIL'
      | 'PASSWORD_CHANGED'
      | 'LEGAL_REVISION_NOTICE',
    input:
      | VerificationCodeMailInput
      | PasswordResetMailInput
      | PasswordChangeCodeMailInput
      | RecoveryEmailCodeMailInput
      | FindEmailCodeMailInput
      | PasswordChangedMailInput
      | LegalRevisionNoticeMailInput,
    send: () => Promise<EmailSendReceipt>,
  ): Promise<EmailSendReceipt> {
    try {
      const receipt = await send();
      await recordAuthSecurityEventSafely(this.securityEvents, {
        type: 'MAIL_SEND_SUCCESS',
        severity: 'INFO',
        emailNormalized: input.email,
        metadata: {
          purpose,
          metricName: AUTH_SECURITY_EVENT_METRICS.mailSendSuccess,
          ...('expiresInSeconds' in input ? { ttlSeconds: input.expiresInSeconds } : {}),
        },
      });
      return receipt;
    } catch (error) {
      await recordAuthSecurityEventSafely(this.securityEvents, {
        type: 'MAIL_SEND_FAILURE',
        severity: 'WARNING',
        emailNormalized: input.email,
        metadata: {
          purpose,
          metricName: AUTH_SECURITY_EVENT_METRICS.mailSendFailure,
          providerErrorCategory: providerErrorCategory(error),
          ...('expiresInSeconds' in input ? { ttlSeconds: input.expiresInSeconds } : {}),
        },
      });
      throw error;
    }
  }
}
