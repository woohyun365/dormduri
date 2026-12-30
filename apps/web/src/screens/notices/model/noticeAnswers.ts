import type {
  GlobalNotice,
  GlobalNoticeListResponse,
  GlobalNoticePreview,
} from '@repo/shared/notices';
import { formatDay, formatDayAndTime } from '../../ui/model/seoulTime';
import type { NoticeDetail, NoticePage, NoticeRow } from './noticeRows';

const time = { timeZone: 'Asia/Seoul', hour: 'numeric', minute: '2-digit' } as const;
const monthAndDay = { month: 'long', day: 'numeric' } as const;
const year = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric' });
const month = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: 'long',
});
const range = {
  thisYear: new Intl.DateTimeFormat('ko-KR', { ...monthAndDay, ...time }),
  otherYear: new Intl.DateTimeFormat('ko-KR', { year: 'numeric', ...monthAndDay, ...time }),
};

// '12월 20일 오전 2:00~4:00', with the year once either end is not of this year.
function formatMaintenance(startsAt: string | null, endsAt: string | null, now: Date) {
  if (startsAt === null || endsAt === null) return null;
  const ends = [new Date(startsAt), new Date(endsAt)] as const;
  const inThisYear = ends.every((end) => year.format(end) === year.format(now));
  return range[inThisYear ? 'thisYear' : 'otherYear'].formatRange(...ends);
}

export function toNoticeRow(notice: GlobalNoticePreview, now: Date): NoticeRow {
  return {
    id: notice.id,
    title: notice.title,
    summary: notice.summary,
    severity: notice.severity,
    publishedAt: formatDay(notice.publishedAt, now),
    maintenance: formatMaintenance(notice.maintenanceStartsAt, notice.maintenanceEndsAt, now),
  };
}

export function toNoticePage(answer: GlobalNoticeListResponse, now: Date): NoticePage {
  return {
    rows: answer.items.map((notice) => ({
      ...toNoticeRow(notice, now),
      month: month.format(new Date(notice.publishedAt)),
    })),
    hasMore: answer.pageInfo.nextCursor !== null,
  };
}

// Publishing writes the row as well, so only a change a minute or more after it is one the reader should know of.
const PUBLISHING_MS = 60_000;

export function toNoticeDetail(notice: GlobalNotice, now: Date): NoticeDetail {
  const changedAfter = Date.parse(notice.updatedAt) - Date.parse(notice.publishedAt);
  return {
    ...toNoticeRow(notice, now),
    body: notice.body,
    updatedAt: changedAfter >= PUBLISHING_MS ? formatDayAndTime(notice.updatedAt, now) : null,
  };
}
