import type { AuthMailKind, VerificationCodePurpose } from '@repo/database/enums';
import type { LegalDocumentKind } from '@repo/legal-contract';

/** The code mails: one kind per verification code purpose. */
export type VerificationAuthMailKind =
  | 'SIGNUP_VERIFICATION'
  | 'PASSWORD_RESET_VERIFICATION'
  | 'PASSWORD_CHANGE_VERIFICATION'
  | 'RECOVERY_EMAIL_VERIFICATION'
  | 'FIND_EMAIL_VERIFICATION';

const VERIFICATION_MAIL_KIND_BY_PURPOSE = {
  SIGNUP: 'SIGNUP_VERIFICATION',
  RESET_PASSWORD: 'PASSWORD_RESET_VERIFICATION',
  CHANGE_PASSWORD: 'PASSWORD_CHANGE_VERIFICATION',
  RECOVERY_EMAIL: 'RECOVERY_EMAIL_VERIFICATION',
  FIND_EMAIL: 'FIND_EMAIL_VERIFICATION',
} as const satisfies Record<VerificationCodePurpose, VerificationAuthMailKind>;

export function verificationMailKindFor(
  purpose: VerificationCodePurpose,
): VerificationAuthMailKind {
  return VERIFICATION_MAIL_KIND_BY_PURPOSE[purpose];
}

export type VerificationAuthMailEnvelope = {
  schemaVersion: 1;
  mailKind: VerificationAuthMailKind;
  email: string;
  code: string;
  expiresInSeconds: number;
};

export type PasswordChangedAuthMailEnvelope = {
  schemaVersion: 1;
  mailKind: 'PASSWORD_CHANGED';
  email: string;
};

export type LegalRevisionNoticeAuthMailEnvelope = {
  schemaVersion: 1;
  mailKind: 'LEGAL_REVISION_NOTICE';
  email: string;
  /** The approved version the notice is for; the dispatcher skips the mail once it is withdrawn. */
  legalVersionId: string;
  documentKind: LegalDocumentKind;
  /** Effective date, YYYY-MM-DD (KST). */
  appliesFrom: string;
  changeSummary: string;
};

export type AuthMailEnvelope =
  | VerificationAuthMailEnvelope
  | PasswordChangedAuthMailEnvelope
  | LegalRevisionNoticeAuthMailEnvelope;

export type EncryptedAuthMailEnvelope = {
  payloadCiphertext: Buffer;
  payloadIv: Buffer;
  payloadAuthTag: Buffer;
  keyVersion: string;
};

export function isVerificationAuthMailKind(
  mailKind: AuthMailKind,
): mailKind is VerificationAuthMailKind {
  return (
    mailKind === 'SIGNUP_VERIFICATION' ||
    mailKind === 'PASSWORD_RESET_VERIFICATION' ||
    mailKind === 'PASSWORD_CHANGE_VERIFICATION' ||
    mailKind === 'RECOVERY_EMAIL_VERIFICATION' ||
    mailKind === 'FIND_EMAIL_VERIFICATION'
  );
}
