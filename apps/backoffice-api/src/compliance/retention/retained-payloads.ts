import {
  openRetentionEnvelope,
  parseRetainedAcademicIdentityAuditPayload,
  parseRetainedAuthSecurityRecordPayload,
  parseRetainedChatMessageBodyPayload,
  parseRetainedIdentifierPayload,
  parseRetainedMatchHistoryPayload,
  parseRetainedNicknameAuditPayload,
  parseRetainedSeasonProfileHistoryPayload,
  RETAINED_IDENTIFIER_AAD,
  type RetentionKeyPurpose,
  type RetentionOpenKeyrings,
} from '@repo/retention-data-access';
import type { RetainedIdentityItem, RetainedVaultObjectTarget } from '@repo/shared/backoffice';

interface VaultOpener {
  readonly purpose: RetentionKeyPurpose;
  readonly parse: (plaintext: unknown) => object;
}

/** The key and parser of each vault object kind. A conversation segment has no parser yet, so it does not open. */
const VAULT_OPENERS: Readonly<Record<RetainedVaultObjectTarget, VaultOpener | null>> = {
  CHAT_MESSAGE_BODY: { purpose: 'CHAT_BODY', parse: parseRetainedChatMessageBodyPayload },
  SEASON_PROFILE_HISTORY: {
    purpose: 'SEASON_PROFILE_HISTORY',
    parse: parseRetainedSeasonProfileHistoryPayload,
  },
  MATCH_HISTORY_ENTRY: { purpose: 'MATCH_HISTORY', parse: parseRetainedMatchHistoryPayload },
  NICKNAME_AUDIT_EVENT: { purpose: 'NICKNAME_AUDIT', parse: parseRetainedNicknameAuditPayload },
  ACADEMIC_IDENTITY_AUDIT_EVENT: {
    purpose: 'ACADEMIC_IDENTITY_AUDIT',
    parse: parseRetainedAcademicIdentityAuditPayload,
  },
  AUTH_SECURITY_RECORD: {
    purpose: 'AUTH_SECURITY_RECORD',
    parse: parseRetainedAuthSecurityRecordPayload,
  },
  CHAT_MESSAGE_SEGMENT: null,
};

export const OPENABLE_VAULT_TARGETS: readonly RetainedVaultObjectTarget[] = (
  Object.keys(VAULT_OPENERS) as RetainedVaultObjectTarget[]
).filter((target) => VAULT_OPENERS[target] !== null);

/** Opens one vault object; throws when its kind has no parser, its key is gone or its envelope does not open. */
export function openVaultObject(
  keyrings: RetentionOpenKeyrings,
  row: {
    readonly target: RetainedVaultObjectTarget;
    readonly encryptedPayload: unknown;
    readonly aad: string;
  },
): Record<string, unknown> {
  const opener = VAULT_OPENERS[row.target];
  if (!opener) {
    throw new Error('this vault object kind has no payload parser');
  }
  return {
    ...openRetentionEnvelope({
      keyring: keyrings[opener.purpose],
      envelope: row.encryptedPayload,
      aad: Buffer.from(row.aad),
      parsePlaintext: opener.parse,
    }),
  };
}

/** Opens one retained identity and returns the requested items only. */
export function openIdentity(
  keyrings: RetentionOpenKeyrings,
  envelope: unknown,
  items: readonly RetainedIdentityItem[],
): { email?: string; originalUserId?: string } {
  const payload = openRetentionEnvelope({
    keyring: keyrings.IDENTITY,
    envelope,
    aad: Buffer.from(RETAINED_IDENTIFIER_AAD),
    parsePlaintext: parseRetainedIdentifierPayload,
  });
  return {
    ...(items.includes('EMAIL') ? { email: payload.email } : {}),
    ...(items.includes('ORIGINAL_USER_ID') ? { originalUserId: payload.originalUserId } : {}),
  };
}
