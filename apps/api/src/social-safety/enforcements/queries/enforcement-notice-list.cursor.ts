import {
  parseEnforcementNoticeId,
  toEnforcementNoticeId,
  type EnforcementRecordRef,
} from '@repo/safety-util';

interface EnforcementNoticeListCursorPayload {
  id: string;
  createdAt: string;
}

/** The last notice of a page: when it was made and the ledger row it stands for. */
export interface EnforcementNoticeListCursor {
  record: EnforcementRecordRef;
  createdAt: Date;
}

export function encodeEnforcementNoticeListCursor(input: EnforcementNoticeListCursor): string {
  const payload: EnforcementNoticeListCursorPayload = {
    id: toEnforcementNoticeId(input.record),
    createdAt: input.createdAt.toISOString(),
  };
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

export function decodeEnforcementNoticeListCursor(
  cursor: string | null | undefined,
): EnforcementNoticeListCursor | null {
  if (!cursor) return null;
  try {
    const payload = JSON.parse(
      Buffer.from(cursor, 'base64url').toString('utf8'),
    ) as Partial<EnforcementNoticeListCursorPayload>;
    if (!payload.id || !payload.createdAt) return null;
    const record = parseEnforcementNoticeId(payload.id);
    const createdAt = new Date(payload.createdAt);
    if (!record || Number.isNaN(createdAt.getTime())) return null;
    return { record, createdAt };
  } catch {
    return null;
  }
}
