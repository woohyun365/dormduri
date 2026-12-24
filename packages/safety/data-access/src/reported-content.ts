import type { Prisma } from '@repo/database/client';
import type { MeasuredText } from './content-measures.js';

export type ReportedContentClient = Pick<
  Prisma.TransactionClient,
  | 'seasonParticipantProfile'
  | 'seasonParticipantProfileHistory'
  | 'matchRequest'
  | 'conversationMessage'
  | 'contentMeasure'
>;

/** How many messages an operator sees around a reported one, on each side, and of a reported conversation. */
export const MESSAGES_AROUND_REPORTED = 10;
export const MESSAGES_OF_REPORTED_THREAD = 20;

/** What a report points at; the member service wrote these ids at intake. */
export interface ReportPointer {
  readonly targetType:
    'PROFILE' | 'MATCH_REQUEST' | 'CHAT_THREAD' | 'CHAT_MESSAGE' | 'SUPPORT_TICKET';
  readonly reporterUserId: string;
  readonly targetUserId: string | null;
  readonly targetParticipantId: string | null;
  readonly targetThreadId: string | null;
  readonly targetMessageId: string | null;
  readonly targetMatchRequestId: string | null;
  readonly receivedAt: Date;
}

export interface ReportedText {
  readonly kind: 'SEASON_PROFILE_INTRO' | 'MATCH_REQUEST_NOTE' | 'CHAT_MESSAGE';
  readonly author: 'REPORTED_MEMBER' | 'REPORTER';
  /**
   * `RETAINED`: the original is kept for the restricted store and is read through a retention request only
   * (operator-access.md OA-R11). `DELETED`: the text was deleted, or the original kept for a withdrawn member was
   * disposed. `EMPTY`: nothing was written there.
   */
  readonly state: 'SHOWN' | 'HIDDEN' | 'RETAINED' | 'DELETED' | 'EMPTY';
  /** null when the original is not here. */
  readonly text: string | null;
  readonly sentAt: Date | null;
  /** The text the report names, not one shown for its context. */
  readonly reported: boolean;
  /** Set when a content measure can hide the text: another member can still read it and the reported member wrote it. */
  readonly measurable: MeasuredText | null;
}

/**
 * The reported text, read from its own row at every view and copied nowhere: the intro or the note, a message with ten on
 * each side, or the last twenty messages of a conversation before the report came in. Nothing else of a conversation is
 * read (docs/policies/incident-enforcement.md).
 */
export async function readReportedContent(
  client: ReportedContentClient,
  report: ReportPointer,
): Promise<ReportedText[]> {
  switch (report.targetType) {
    case 'PROFILE':
      return readIntro(client, report);
    case 'MATCH_REQUEST':
      return readNote(client, report);
    case 'CHAT_MESSAGE':
    case 'CHAT_THREAD':
      return readMessages(client, report);
    case 'SUPPORT_TICKET':
      return [];
  }
}

async function readIntro(
  client: ReportedContentClient,
  report: ReportPointer,
): Promise<ReportedText[]> {
  const { targetParticipantId } = report;
  if (targetParticipantId === null) return [];
  const profile = await client.seasonParticipantProfile.findUnique({
    where: { participantId: targetParticipantId },
    select: { intro: true, introHiddenAt: true },
  });
  if (!profile) return [];
  const target = { targetType: 'SEASON_PROFILE_INTRO', targetId: targetParticipantId } as const;
  const { intro, introHiddenAt } = profile;
  if (intro !== '') return [oneText(target, intro, introHiddenAt, 'REPORTED_MEMBER')];
  const deletedAt = await measureDeletionTime(client, target, report.targetUserId);
  const copies = await client.seasonParticipantProfileHistory.findMany({
    where: { participantId: targetParticipantId },
    select: { intro: true, retainedVaultObjectId: true, redactedAt: true },
  });
  return [noText(target, emptyIntroState(copies, deletedAt), 'REPORTED_MEMBER')];
}

interface IntroCopy {
  readonly intro: string;
  readonly retainedVaultObjectId: string | null;
  readonly redactedAt: Date | null;
}

/**
 * Why no intro is left on the profile. A withdrawal empties it at once, but the copy made at the registration keeps the
 * text until the sweep moves that copy to the restricted store, and the row stays after the stored original is disposed.
 * A deletion by a content measure empties the copies too, except those that had moved by then. A moved copy does not say
 * whether its intro was blank, so it never reads as `EMPTY`.
 */
function emptyIntroState(
  copies: readonly IntroCopy[],
  deletedAt: Date | null,
): 'RETAINED' | 'DELETED' | 'EMPTY' {
  const left =
    deletedAt === null
      ? copies
      : copies.filter(({ redactedAt }) => redactedAt !== null && redactedAt <= deletedAt);
  if (left.some((copy) => copy.intro !== '' || copy.retainedVaultObjectId !== null))
    return 'RETAINED';
  const disposed = left.some(({ redactedAt }) => redactedAt !== null);
  return disposed || deletedAt !== null ? 'DELETED' : 'EMPTY';
}

async function readNote(
  client: ReportedContentClient,
  report: ReportPointer,
): Promise<ReportedText[]> {
  const { targetMatchRequestId, targetParticipantId } = report;
  if (targetMatchRequestId === null) return [];
  const request = await client.matchRequest.findUnique({
    where: { id: targetMatchRequestId },
    select: { requesterParticipantId: true, note: true, noteHiddenAt: true },
  });
  if (!request) return [];
  const target = { targetType: 'MATCH_REQUEST_NOTE', targetId: targetMatchRequestId } as const;
  // The sender may report the request too; the note is then the reporter's own.
  const author =
    request.requesterParticipantId === targetParticipantId ? 'REPORTED_MEMBER' : 'REPORTER';
  if (request.note) return [oneText(target, request.note, request.noteHiddenAt, author)];
  const writerId = author === 'REPORTED_MEMBER' ? report.targetUserId : report.reporterUserId;
  const deletedAt = await measureDeletionTime(client, target, writerId);
  return [noText(target, deletedAt !== null ? 'DELETED' : 'EMPTY', author)];
}

/** When the time to appeal a hidden text ran out, which deleted it; null when that did not happen. */
async function measureDeletionTime(
  client: ReportedContentClient,
  { targetType, targetId }: MeasuredText,
  writerId: string | null,
): Promise<Date | null> {
  if (writerId === null) return null;
  const measure = await client.contentMeasure.findFirst({
    where: { targetUserId: writerId, targetType, targetId, status: 'DELETED' },
    orderBy: { closedAt: 'desc' },
    select: { closedAt: true },
  });
  return measure?.closedAt ?? null;
}

function oneText(
  target: MeasuredText,
  text: string,
  hiddenAt: Date | null,
  author: ReportedText['author'],
): ReportedText {
  const shown = hiddenAt === null;
  return {
    kind: target.targetType,
    author,
    state: shown ? 'SHOWN' : 'HIDDEN',
    text,
    sentAt: null,
    reported: true,
    measurable: shown && author === 'REPORTED_MEMBER' ? target : null,
  };
}

function noText(
  target: MeasuredText,
  state: 'RETAINED' | 'DELETED' | 'EMPTY',
  author: ReportedText['author'],
): ReportedText {
  return {
    kind: target.targetType,
    author,
    state,
    text: null,
    sentAt: null,
    reported: true,
    measurable: null,
  };
}

const MESSAGE_SELECT = {
  id: true,
  senderParticipantId: true,
  body: true,
  bodyState: true,
  bodyRetainedAt: true,
  bodyDisposedAt: true,
  sentAt: true,
  deletedAt: true,
} as const satisfies Prisma.ConversationMessageSelect;

type MessageRow = Prisma.ConversationMessageGetPayload<{ select: typeof MESSAGE_SELECT }>;

async function readMessages(
  client: ReportedContentClient,
  report: ReportPointer,
): Promise<ReportedText[]> {
  const rows =
    report.targetType === 'CHAT_MESSAGE'
      ? await readAround(client, report)
      : await readLatest(client, report);
  return rows.map((row) => ({
    kind: 'CHAT_MESSAGE',
    author: row.senderParticipantId === report.targetParticipantId ? 'REPORTED_MEMBER' : 'REPORTER',
    ...messageText(row),
    sentAt: row.sentAt,
    reported: report.targetType === 'CHAT_THREAD' || row.id === report.targetMessageId,
    // A content measure reaches public texts only (docs/policies/incident-enforcement.md).
    measurable: null,
  }));
}

async function readLatest(
  client: ReportedContentClient,
  { targetThreadId, receivedAt }: ReportPointer,
): Promise<MessageRow[]> {
  if (targetThreadId === null) return [];
  const rows = await client.conversationMessage.findMany({
    where: { threadId: targetThreadId, sentAt: { lte: receivedAt } },
    orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
    take: MESSAGES_OF_REPORTED_THREAD,
    select: MESSAGE_SELECT,
  });
  return rows.reverse();
}

async function readAround(
  client: ReportedContentClient,
  { targetMessageId, targetThreadId }: ReportPointer,
): Promise<MessageRow[]> {
  if (targetMessageId === null || targetThreadId === null) return [];
  const message = await client.conversationMessage.findFirst({
    where: { id: targetMessageId, threadId: targetThreadId },
    select: MESSAGE_SELECT,
  });
  if (!message) return [];
  const { id, sentAt } = message;
  const take = MESSAGES_AROUND_REPORTED;
  const before = await client.conversationMessage.findMany({
    where: {
      threadId: targetThreadId,
      sentAt: { lte: sentAt },
      OR: [{ sentAt: { lt: sentAt } }, { id: { lt: id } }],
    },
    orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
    take,
    select: MESSAGE_SELECT,
  });
  const after = await client.conversationMessage.findMany({
    where: {
      threadId: targetThreadId,
      sentAt: { gte: sentAt },
      OR: [{ sentAt: { gt: sentAt } }, { id: { gt: id } }],
    },
    orderBy: [{ sentAt: 'asc' }, { id: 'asc' }],
    take,
    select: MESSAGE_SELECT,
  });
  return [...before.reverse(), message, ...after];
}

/** A removed body holds a notice to the members in place of the text, so only a plain one is the original. */
function messageText(row: MessageRow): Pick<ReportedText, 'state' | 'text'> {
  if (row.bodyState === 'PLAIN' && row.deletedAt === null)
    return { state: 'SHOWN', text: row.body };
  const retained = row.bodyRetainedAt !== null && row.bodyDisposedAt === null;
  return { state: retained && row.bodyState !== 'DISPOSED' ? 'RETAINED' : 'DELETED', text: null };
}
