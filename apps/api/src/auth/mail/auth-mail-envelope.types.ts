import type { AuthMailKind } from '@repo/database/enums';
import type { LegalDocumentKind } from '@repo/legal-contract';

export type VerificationAuthMailEnvelope = {
  schemaVersion: 1;
  mailKind: 'SIGNUP_VERIFICATION' | 'PASSWORD_RESET_VERIFICATION';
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
): mailKind is 'SIGNUP_VERIFICATION' | 'PASSWORD_RESET_VERIFICATION' {
  return mailKind === 'SIGNUP_VERIFICATION' || mailKind === 'PASSWORD_RESET_VERIFICATION';
}
