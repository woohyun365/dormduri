import type { LegalDocumentKind } from '@repo/legal-contract';

export interface VerificationCodeMailInput {
  email: string;
  code: string;
  expiresInSeconds: number;
  correlationId?: string;
  /** Cuts the send off when the wait for it ends. */
  abortSignal?: AbortSignal;
}

export interface PasswordResetMailInput {
  email: string;
  code: string;
  expiresInSeconds: number;
  correlationId?: string;
  /** Cuts the send off when the wait for it ends. */
  abortSignal?: AbortSignal;
}

export interface PasswordChangeCodeMailInput {
  email: string;
  code: string;
  expiresInSeconds: number;
  correlationId?: string;
  /** Cuts the send off when the wait for it ends. */
  abortSignal?: AbortSignal;
}

export interface RecoveryEmailCodeMailInput {
  email: string;
  code: string;
  expiresInSeconds: number;
  correlationId?: string;
  /** Cuts the send off when the wait for it ends. */
  abortSignal?: AbortSignal;
}

export interface FindEmailCodeMailInput {
  email: string;
  code: string;
  expiresInSeconds: number;
  correlationId?: string;
  /** Cuts the send off when the wait for it ends. */
  abortSignal?: AbortSignal;
}

/** Takes no abort signal: nothing sends this mail again, so a slow send is left to finish. */
export interface PasswordChangedMailInput {
  email: string;
  correlationId?: string;
}

/** Takes no abort signal, for the same reason as PasswordChangedMailInput. */
export interface LegalRevisionNoticeMailInput {
  email: string;
  documentKind: LegalDocumentKind;
  /** Effective date, YYYY-MM-DD (KST). */
  appliesFrom: string;
  changeSummary: string;
  correlationId?: string;
}

export interface EmailSendReceipt {
  providerMessageId: string | null;
}

export interface EmailSender {
  sendVerificationCode(input: VerificationCodeMailInput): Promise<EmailSendReceipt>;
  sendPasswordResetCode(input: PasswordResetMailInput): Promise<EmailSendReceipt>;
  sendPasswordChangeCode(input: PasswordChangeCodeMailInput): Promise<EmailSendReceipt>;
  sendRecoveryEmailCode(input: RecoveryEmailCodeMailInput): Promise<EmailSendReceipt>;
  sendFindEmailCode(input: FindEmailCodeMailInput): Promise<EmailSendReceipt>;
  sendPasswordChanged(input: PasswordChangedMailInput): Promise<EmailSendReceipt>;
  sendLegalRevisionNotice(input: LegalRevisionNoticeMailInput): Promise<EmailSendReceipt>;
}

export const EMAIL_SENDER = Symbol('EMAIL_SENDER');
export const EMAIL_SENDER_DELEGATE = Symbol('EMAIL_SENDER_DELEGATE');
