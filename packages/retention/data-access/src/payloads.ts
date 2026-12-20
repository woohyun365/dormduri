// The payload of each vault target. Version 1 of the nickname and academic identity audit payloads held the whole
// event row (operator id, approval reference, report and sanction ids); version 2 holds the subject's own data only.
// Both versions stay readable.

export interface RetainedNicknameAuditPayloadV1 {
  schemaVersion: 1;
  event: Record<string, unknown>;
}

export interface RetainedNicknameAuditPayloadV2 {
  schemaVersion: 2;
  eventId: string;
  previousNickname: string;
  nextNickname: string;
  changedAt: string;
  /** true when the subject changed it; who else changed it is in the backoffice audit. */
  changedBySubject: boolean;
}

export type RetainedNicknameAuditPayload =
  RetainedNicknameAuditPayloadV1 | RetainedNicknameAuditPayloadV2;

export interface RetainedAcademicIdentityAuditPayloadV1 {
  schemaVersion: 1;
  event: Record<string, unknown>;
}

export interface RetainedAcademicIdentityAuditPayloadV2 {
  schemaVersion: 2;
  eventId: string;
  previousCollegeCode: string;
  nextCollegeCode: string;
  previousBirthYear: number;
  nextBirthYear: number;
  changedAt: string;
  changedBySubject: boolean;
}

export type RetainedAcademicIdentityAuditPayload =
  RetainedAcademicIdentityAuditPayloadV1 | RetainedAcademicIdentityAuditPayloadV2;

export interface RetainedSeasonProfileHistoryPayload {
  schemaVersion: 1;
  history: Record<string, unknown>;
}

export interface RetainedMatchHistoryPayload {
  schemaVersion: 1;
  subjectRole: 'VIEWER' | 'COUNTERPART';
  entry: Record<string, unknown>;
}

// Sessions and events of one withdrawn member are separate vault objects: one for the sessions, one per moved batch
// of events.
export type RetainedAuthSecurityRecordPayload =
  | { schemaVersion: 1; sessions: Array<Record<string, unknown>> }
  | { schemaVersion: 1; events: Array<Record<string, unknown>> };

export function parseRetainedNicknameAuditPayload(payload: unknown): RetainedNicknameAuditPayload {
  const invalid = '[retained-vault-payload] nickname audit payload invalid';
  const candidate = asRecord(payload, invalid);
  if (candidate.schemaVersion === 2) {
    if (
      !isString(candidate.eventId) ||
      !isString(candidate.previousNickname) ||
      !isString(candidate.nextNickname) ||
      !isString(candidate.changedAt) ||
      typeof candidate.changedBySubject !== 'boolean'
    ) {
      throw new Error(invalid);
    }
    return {
      schemaVersion: 2,
      eventId: candidate.eventId,
      previousNickname: candidate.previousNickname,
      nextNickname: candidate.nextNickname,
      changedAt: candidate.changedAt,
      changedBySubject: candidate.changedBySubject,
    };
  }
  const event = asRecord(candidate.event, invalid);
  if (candidate.schemaVersion !== 1 || !isString(event.id)) {
    throw new Error(invalid);
  }
  return { schemaVersion: 1, event };
}

export function parseRetainedAcademicIdentityAuditPayload(
  payload: unknown,
): RetainedAcademicIdentityAuditPayload {
  const invalid = '[retained-vault-payload] academic identity audit payload invalid';
  const candidate = asRecord(payload, invalid);
  if (candidate.schemaVersion === 2) {
    if (
      !isString(candidate.eventId) ||
      !isString(candidate.previousCollegeCode) ||
      !isString(candidate.nextCollegeCode) ||
      !Number.isInteger(candidate.previousBirthYear) ||
      !Number.isInteger(candidate.nextBirthYear) ||
      !isString(candidate.changedAt) ||
      typeof candidate.changedBySubject !== 'boolean'
    ) {
      throw new Error(invalid);
    }
    return {
      schemaVersion: 2,
      eventId: candidate.eventId,
      previousCollegeCode: candidate.previousCollegeCode,
      nextCollegeCode: candidate.nextCollegeCode,
      previousBirthYear: candidate.previousBirthYear as number,
      nextBirthYear: candidate.nextBirthYear as number,
      changedAt: candidate.changedAt,
      changedBySubject: candidate.changedBySubject,
    };
  }
  const event = asRecord(candidate.event, invalid);
  if (
    candidate.schemaVersion !== 1 ||
    !isString(event.id) ||
    !isString(event.previousCollegeCode) ||
    !isString(event.nextCollegeCode)
  ) {
    throw new Error(invalid);
  }
  return { schemaVersion: 1, event };
}

export function parseRetainedSeasonProfileHistoryPayload(
  payload: unknown,
): RetainedSeasonProfileHistoryPayload {
  const invalid = '[retained-vault-payload] profile history payload invalid';
  const candidate = asRecord(payload, invalid);
  const history = asRecord(candidate.history, invalid);
  if (candidate.schemaVersion !== 1 || !isString(history.id) || !isString(history.participantId)) {
    throw new Error(invalid);
  }
  return { schemaVersion: 1, history };
}

export function parseRetainedMatchHistoryPayload(payload: unknown): RetainedMatchHistoryPayload {
  const invalid = '[retained-vault-payload] match history payload invalid';
  const candidate = asRecord(payload, invalid);
  const entry = asRecord(candidate.entry, invalid);
  if (
    candidate.schemaVersion !== 1 ||
    (candidate.subjectRole !== 'VIEWER' && candidate.subjectRole !== 'COUNTERPART') ||
    !isString(entry.id)
  ) {
    throw new Error(invalid);
  }
  return { schemaVersion: 1, subjectRole: candidate.subjectRole, entry };
}

export function parseRetainedAuthSecurityRecordPayload(
  payload: unknown,
): RetainedAuthSecurityRecordPayload {
  const invalid = '[retained-vault-payload] auth security record payload invalid';
  const candidate = asRecord(payload, invalid);
  const { sessions, events } = candidate;
  if (candidate.schemaVersion !== 1 || Array.isArray(sessions) === Array.isArray(events)) {
    throw new Error(invalid);
  }
  const rows = (Array.isArray(sessions) ? sessions : (events as unknown[])).map((row) => {
    const record = asRecord(row, invalid);
    if (!isString(record.id)) {
      throw new Error(invalid);
    }
    return record;
  });
  return Array.isArray(sessions)
    ? { schemaVersion: 1, sessions: rows }
    : { schemaVersion: 1, events: rows };
}

/** RetainedIdentity.encryptedIdentifierPayload: the identifier anchor of a withdrawn account. */
export interface RetainedIdentifierPayload {
  schemaVersion: 1;
  originalUserId: string;
  email: string;
  emailNormalized: string;
}

/** The AAD of every identifier payload envelope (the anchor has no per-row AAD column). */
export const RETAINED_IDENTIFIER_AAD = 'dormduri:retained-identity:v1';

export function parseRetainedIdentifierPayload(payload: unknown): RetainedIdentifierPayload {
  const invalid = '[retained-vault-payload] identifier payload invalid';
  const candidate = asRecord(payload, invalid);
  if (
    candidate.schemaVersion !== 1 ||
    !isString(candidate.originalUserId) ||
    !isString(candidate.email) ||
    !isString(candidate.emailNormalized)
  ) {
    throw new Error(invalid);
  }
  return {
    schemaVersion: 1,
    originalUserId: candidate.originalUserId,
    email: candidate.email,
    emailNormalized: candidate.emailNormalized,
  };
}

/** CHAT_MESSAGE_BODY: one retained message body; the envelope AAD is the row's stored aad. */
export interface RetainedChatMessageBodyPayload {
  schemaVersion: 1;
  messageId: string;
  threadId: string;
  senderParticipantId: string | null;
  sentAt: string;
  body: string;
  bodyVersionAtRetention: number;
  retainedAt: string;
  tombstoneReason: string;
  /** Part of schema version 1 payloads. The identity link review that set it is gone, so it stays null. */
  identityLinkReviewedAt: string | null;
}

export function parseRetainedChatMessageBodyPayload(
  payload: unknown,
): RetainedChatMessageBodyPayload {
  const invalid = '[retained-vault-payload] chat message body payload invalid';
  const candidate = asRecord(payload, invalid);
  if (
    candidate.schemaVersion !== 1 ||
    !isString(candidate.messageId) ||
    !isString(candidate.threadId) ||
    !isStringOrNull(candidate.senderParticipantId) ||
    !isString(candidate.sentAt) ||
    !isString(candidate.body) ||
    typeof candidate.bodyVersionAtRetention !== 'number' ||
    !isString(candidate.retainedAt) ||
    !isString(candidate.tombstoneReason) ||
    !isStringOrNull(candidate.identityLinkReviewedAt)
  ) {
    throw new Error(invalid);
  }
  return candidate as unknown as RetainedChatMessageBodyPayload;
}

function asRecord(value: unknown, errorMessage: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(errorMessage);
  }
  return value as Record<string, unknown>;
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function isStringOrNull(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}
