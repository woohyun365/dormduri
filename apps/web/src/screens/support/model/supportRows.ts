import type {
  SupportAppealCategory,
  SupportAppealOutcome,
  SupportMessageSenderType,
  SupportTicketCategory,
  SupportTicketStatus,
} from '@repo/shared/support';

// A FAQ entry and an inquiry as the help center draws them; the controller maps the API answers into these
// (./supportAnswers.ts).
export type FaqEntry = {
  readonly id: string;
  readonly category: SupportTicketCategory;
  readonly question: string;
  readonly answer: string;
};

export type InquiryRow = {
  readonly id: string;
  readonly category: SupportTicketCategory;
  readonly subject: string;
  readonly status: SupportTicketStatus;
  /** The time label of the last message. */
  readonly lastAt: string;
};

/** One group of the member's inquiries, a page at a time. */
export type InquiryPage = {
  readonly rows: readonly InquiryRow[];
  readonly hasMore: boolean;
};

/** The member's inquiries: the ones still open, in any state, and the closed ones. */
export type InquiryGroup = 'active' | 'closed';
export type InquiryGroups = Readonly<Record<InquiryGroup, InquiryPage>>;

export type InquiryMessage = {
  readonly id: string;
  readonly sender: SupportMessageSenderType;
  readonly at: string;
  readonly body: string;
};

/** What an appeal is about: a measure on the member, or the result of a report they made (REPORT_RESULT). */
export type AppealAbout = 'measure' | 'report';

/** The report or the measure an appeal is about, as a link to its page. */
export type AppealedRecord = {
  readonly title: string;
  readonly path: string;
};

/**
 * That record, or how its read beside the inquiry goes: `unanswered` once it got no answer and is asked again behind the
 * page. Null when it cannot be read, and for any other inquiry.
 */
export type AppealedRead = AppealedRecord | 'loading' | 'unanswered' | null;

export type InquiryDetail = {
  readonly id: string;
  readonly category: SupportTicketCategory;
  readonly appealCategory: SupportAppealCategory | null;
  readonly subject: string;
  readonly status: SupportTicketStatus;
  /** The day and time it was written. */
  readonly createdAt: string;
  /** The oldest first; the first one is the inquiry itself (support-communication.md SC-R8). */
  readonly messages: readonly InquiryMessage[];
  /** The kind of record an appeal names; null when it names none. */
  readonly appealOf: AppealAbout | null;
  /** What the operators decided on the appeal; only a decided one has it. */
  readonly decision?: SupportAppealOutcome;
};

export type StatusTone = 'neutral' | 'caution' | 'positive';

// An inquiry waiting for the member stands out (it needs their answer); an answered one reads as done.
export function inquiryTone(status: SupportTicketStatus): StatusTone {
  if (status === 'WAITING_USER') return 'caution';
  if (status === 'RESOLVED') return 'positive';
  return 'neutral';
}

/** What the operators did with an inquiry while its page is open; a new `id` is read out again. */
export type InquiryAnnouncement = {
  readonly id: number;
  readonly text: string;
  /** Every answer of theirs that came so far, in their order. */
  readonly answerIds: readonly string[];
};
