import {
  NOTICE_TITLE_MAX_LENGTH,
  newEndProblem,
  publicationTimesProblem,
  type BackofficeNotice,
  type BackofficeNoticeDetailResponse,
} from '@repo/shared/backoffice';

export type NoticeDetail = BackofficeNoticeDetailResponse['notice'];

/** The fields as the screen holds them: text, and times as `datetime-local` values in Korean time (empty for none). */
export interface NoticeForm {
  readonly title: string;
  readonly summary: string;
  readonly body: string;
  readonly severity: BackofficeNotice['severity'];
  readonly startsAt: string;
  readonly endsAt: string;
  readonly maintenanceStartsAt: string;
  readonly maintenanceEndsAt: string;
}

export const EMPTY_NOTICE_FORM: NoticeForm = {
  title: '',
  summary: '',
  body: '',
  severity: 'INFO',
  startsAt: '',
  endsAt: '',
  maintenanceStartsAt: '',
  maintenanceEndsAt: '',
};

const KST_OFFSET_MS = 9 * 60 * 60_000;

/** An instant as a `datetime-local` value of Korean time, whatever the browser's time zone. */
export function toKstInput(iso: string | null): string {
  if (iso === null) return '';
  return new Date(Date.parse(iso) + KST_OFFSET_MS).toISOString().slice(0, 16);
}

export function fromKstInput(value: string): string | null {
  return value ? new Date(`${value}:00+09:00`).toISOString() : null;
}

export function noticeForm(notice: NoticeDetail): NoticeForm {
  return {
    title: notice.title,
    summary: notice.summary,
    body: notice.body,
    severity: notice.severity,
    startsAt: toKstInput(notice.publishedAt),
    endsAt: toKstInput(notice.expiresAt),
    maintenanceStartsAt: toKstInput(notice.maintenanceStartsAt),
    maintenanceEndsAt: toKstInput(notice.maintenanceEndsAt),
  };
}

/** A new draft from an ended or withdrawn notice: its text and importance, with every time left to choose again. */
export function copiedNoticeForm(notice: NoticeDetail): NoticeForm {
  const { title, summary, body, severity } = notice;
  return { ...EMPTY_NOTICE_FORM, title, summary, body, severity };
}

/** What a draft save and a published update both send; maintenance times go only with a maintenance notice. */
export function contentBody(form: NoticeForm) {
  const maintenance = form.severity === 'MAINTENANCE';
  return {
    title: form.title.trim(),
    summary: form.summary.trim(),
    body: form.body.trim(),
    severity: form.severity,
    expiresAt: fromKstInput(form.endsAt),
    maintenanceStartsAt: maintenance ? fromKstInput(form.maintenanceStartsAt) : null,
    maintenanceEndsAt: maintenance ? fromKstInput(form.maintenanceEndsAt) : null,
  };
}

/** The end of a maintenance notice follows the maintenance end until the operator sets another. */
export function withMaintenanceEnd(form: NoticeForm, maintenanceEndsAt: string): NoticeForm {
  const follows = form.endsAt === '' || form.endsAt === form.maintenanceEndsAt;
  return { ...form, maintenanceEndsAt, endsAt: follows ? maintenanceEndsAt : form.endsAt };
}

const isAfter = (end: string, start: string) => Date.parse(end) > Date.parse(start);

/** What the API would refuse in the text and the maintenance times, in words that name the field. */
function contentProblems(form: NoticeForm): string[] {
  const problems: string[] = [];
  const title = form.title.trim();
  if (!title) problems.push('제목을 입력하세요.');
  // The field stops typing at the limit, but keeps the longer title of an older notice.
  if (title.length > NOTICE_TITLE_MAX_LENGTH) {
    problems.push(`제목을 ${NOTICE_TITLE_MAX_LENGTH}자 이내로 줄이세요.`);
  }
  if (!form.summary.trim()) problems.push('요약을 입력하세요.');
  if (!form.body.trim()) problems.push('본문을 입력하세요.');
  if (form.severity === 'MAINTENANCE') {
    if (!form.maintenanceStartsAt || !form.maintenanceEndsAt) {
      problems.push('점검 시작과 점검 끝을 모두 정하세요.');
    } else if (!isAfter(form.maintenanceEndsAt, form.maintenanceStartsAt)) {
      problems.push('점검 끝을 점검 시작보다 뒤로 고치세요.');
    }
  }
  return problems;
}

const END_BEFORE_START = '게시 끝을 게시 시작보다 뒤로 고치거나 비우세요.';
const END_PASSED = '게시 끝이 이미 지났습니다. 뒤 시각으로 고치거나 비우세요.';

/** A draft may keep times that passed; its end still comes after its planned start. */
export function draftProblems(form: NoticeForm): string[] {
  const problems = contentProblems(form);
  if (form.startsAt && form.endsAt && !isAfter(form.endsAt, form.startsAt)) {
    problems.push(END_BEFORE_START);
  }
  return problems;
}

/** A scheduled or live notice keeps its start; a new end is ahead of now and after that start. */
export function publishedProblems(
  form: NoticeForm,
  publishedAt: string | null,
  now: string,
): string[] {
  const problems = contentProblems(form);
  const problem = newEndProblem(publishedAt, fromKstInput(form.endsAt), now);
  if (problem === 'END_PASSED') problems.push(END_PASSED);
  if (problem === 'END_NOT_AFTER_START') problems.push(END_BEFORE_START);
  return problems;
}

/** Why a saved draft cannot be published as it is: its planned start or its end passed. */
export function publicationProblems(
  notice: Pick<BackofficeNotice, 'publishedAt' | 'expiresAt'>,
  now: string,
): string[] {
  const problem = publicationTimesProblem(notice.publishedAt, notice.expiresAt, now);
  if (problem === 'START_PASSED') {
    return [
      '예정한 게시 시작이 지났습니다. 지금 올리려면 비우고, 예약하려면 뒤 시각으로 고친 뒤 저장하세요.',
    ];
  }
  return problem === 'END_NOT_AFTER_START' ? [END_PASSED] : [];
}

/** A maintenance notice whose maintenance is over when it starts: allowed, but seldom meant. */
export function maintenanceOver(
  notice: Pick<BackofficeNotice, 'publishedAt' | 'maintenanceEndsAt'>,
  now: string,
): boolean {
  return (
    notice.maintenanceEndsAt !== null &&
    !isAfter(notice.maintenanceEndsAt, notice.publishedAt ?? now)
  );
}
