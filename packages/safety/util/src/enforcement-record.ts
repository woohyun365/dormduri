import type { EnforcementNoticeStatus } from '@repo/safety-contract';

export type SanctionKind =
  'FEEDBACK' | 'WARNING' | 'CONTENT_RESTRICTION' | 'SUSPENSION' | 'PERMANENT_BAN';
export type ContentMeasureStatus = 'HIDDEN' | 'DELETED' | 'RESTORED';

// Feedback and a warning restrict nothing, so they have no period and read as ended from the start.
export const RESTRICTING_SANCTION_KINDS = [
  'CONTENT_RESTRICTION',
  'SUSPENSION',
  'PERMANENT_BAN',
] as const satisfies readonly SanctionKind[];

/** How long a member may appeal before a hidden text is deleted (docs/policies/incident-enforcement.md). */
export const CONTENT_MEASURE_APPEAL_DAYS = 30;

/** A sanction is active while its restriction holds: not revoked, and before its end if it has one. */
export function sanctionNoticeStatus(
  sanction: { kind: SanctionKind; endsAt: Date | null; revokedAt: Date | null },
  now: Date,
): EnforcementNoticeStatus {
  const restricts = (RESTRICTING_SANCTION_KINDS as readonly SanctionKind[]).includes(sanction.kind);
  const ended = sanction.endsAt !== null && sanction.endsAt.getTime() <= now.getTime();
  return restricts && sanction.revokedAt === null && !ended ? 'ACTIVE' : 'ENDED';
}

export function contentMeasureNoticeStatus(status: ContentMeasureStatus): EnforcementNoticeStatus {
  return status === 'HIDDEN' ? 'ACTIVE' : 'ENDED';
}

export type EnforcementRecordType = 'sanction' | 'content-measure';

export interface EnforcementRecordRef {
  type: EnforcementRecordType;
  recordId: string;
}

/**
 * The notice id a member sees: the ledger it comes from and the row in it. The two are joined with a dot, because an
 * appeal carries the id in a page address and the login return address takes no colon.
 */
export function toEnforcementNoticeId(ref: EnforcementRecordRef): string {
  return `${ref.type}.${ref.recordId}`;
}

export function parseEnforcementNoticeId(value: string): EnforcementRecordRef | null {
  const separator = value.indexOf('.');
  const type = value.slice(0, separator);
  const recordId = value.slice(separator + 1);
  if (separator < 0 || recordId.length === 0 || recordId !== recordId.trim()) return null;
  return type === 'sanction' || type === 'content-measure' ? { type, recordId } : null;
}
