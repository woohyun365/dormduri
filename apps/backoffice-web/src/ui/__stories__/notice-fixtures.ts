import type {
  BackofficeNotice,
  BackofficeNoticeDetailResponse,
  SessionInfoResponse,
} from '@repo/shared/backoffice';
import type { ActiveSession } from '../../server/session';
import { activeOwner } from './fixtures';

// Notice story fixtures (design guide ⑨): fake notices and operators only (public repository). Every stage is as of one
// drawing time, so a story shows the same badge and the same actions on any day.

type NoticeDetail = BackofficeNoticeDetailResponse['notice'];

export const NOTICES_DRAWN_AT = '2026-12-01T01:00:00.000Z';

/** A content editor: the FAQ and notice permissions and no other. */
export const activeContentEditor: ActiveSession = {
  ...activeOwner,
  session: {
    ...activeOwner.session,
    account: {
      id: '6e8b72d4-0000-4000-8000-000000000006',
      email: 'content@example.test',
      displayName: '콘텐츠 운영자',
    },
    roles: ['CONTENT_EDITOR'],
    permissions: [
      'admin:faq:edit',
      'admin:faq:publish',
      'admin:notice:edit',
      'admin:notice:publish',
    ],
  } satisfies SessionInfoResponse,
};

const draft: NoticeDetail = {
  id: '0d1e2f30-0000-4000-8000-00000000a001',
  title: '겨울 방학 고객센터 운영 시간 안내',
  summary: '12월 21일부터 문의 답변이 평일 오후에 나갑니다.',
  body: '방학 동안 고객센터 운영 시간이 바뀝니다.\n\n문의는 하루 종일 남길 수 있고, 답변은 평일 오후 1시부터 6시 사이에 차례로 드립니다.',
  severity: 'INFO',
  status: 'DRAFT',
  revision: 2,
  publishedAt: null,
  expiresAt: null,
  maintenanceStartsAt: null,
  maintenanceEndsAt: null,
  withdrawnAt: null,
  createdByName: '콘텐츠 운영자',
  updatedByName: '시험 운영자',
  createdAt: '2026-11-30T08:00:00.000Z',
  updatedAt: '2026-11-30T09:12:00.000Z',
};

export const noticeDraft: NoticeDetail = draft;

/** A planned maintenance, written with its start ahead: publishing it makes a schedule. */
export const noticeMaintenanceDraft: NoticeDetail = {
  ...draft,
  id: '0d1e2f30-0000-4000-8000-00000000a002',
  title: '12월 5일 새벽 서비스 점검',
  summary: '점검하는 동안 로그인과 채팅을 쓸 수 없습니다.',
  body: '더 안정적인 서비스를 위해 점검합니다.\n점검하는 동안에는 로그인, 매칭, 채팅을 쓸 수 없습니다.',
  severity: 'MAINTENANCE',
  publishedAt: '2026-12-03T00:00:00.000Z',
  expiresAt: '2026-12-04T20:00:00.000Z',
  maintenanceStartsAt: '2026-12-04T17:00:00.000Z',
  maintenanceEndsAt: '2026-12-04T20:00:00.000Z',
};

/** A draft whose planned start passed before anyone published it. */
export const noticePassedDraft: NoticeDetail = {
  ...draft,
  id: '0d1e2f30-0000-4000-8000-00000000a003',
  publishedAt: '2026-11-30T15:00:00.000Z',
};

/** A maintenance already over: a publication is allowed, and the confirmation says so. */
export const noticeOverMaintenanceDraft: NoticeDetail = {
  ...noticeMaintenanceDraft,
  id: '0d1e2f30-0000-4000-8000-00000000a004',
  title: '11월 30일 점검 결과 안내',
  publishedAt: null,
  expiresAt: null,
  maintenanceStartsAt: '2026-11-29T17:00:00.000Z',
  maintenanceEndsAt: '2026-11-29T20:00:00.000Z',
};

export const noticeScheduled: NoticeDetail = {
  ...noticeMaintenanceDraft,
  id: '0d1e2f30-0000-4000-8000-00000000a005',
  status: 'PUBLISHED',
  revision: 3,
};

export const noticeLive: NoticeDetail = {
  ...draft,
  id: '0d1e2f30-0000-4000-8000-00000000a006',
  title: '채팅 알림이 늦게 가는 문제를 확인하고 있습니다',
  summary: '채팅은 정상이고 알림만 몇 분 늦을 수 있습니다.',
  body: '채팅 메시지는 정상으로 오가지만 알림이 몇 분 늦게 도착할 수 있습니다.\n원인을 확인하고 있으며 고치는 대로 알려 드리겠습니다.',
  severity: 'WARNING',
  status: 'PUBLISHED',
  revision: 4,
  publishedAt: '2026-11-30T23:30:00.000Z',
};

export const noticeEnded: NoticeDetail = {
  ...draft,
  id: '0d1e2f30-0000-4000-8000-00000000a007',
  title: '11월 모집 기간 안내',
  summary: '11월 모집은 11월 28일에 끝납니다.',
  status: 'PUBLISHED',
  revision: 3,
  publishedAt: '2026-11-10T00:00:00.000Z',
  expiresAt: '2026-11-28T15:00:00.000Z',
};

export const noticeWithdrawn: NoticeDetail = {
  ...draft,
  id: '0d1e2f30-0000-4000-8000-00000000a008',
  title: '계정 보안을 위해 비밀번호를 확인하세요',
  summary: '다른 서비스와 같은 비밀번호를 쓰고 있다면 바꾸세요.',
  body: '다른 서비스에서 새어 나간 비밀번호로 로그인하려는 시도를 확인했습니다.\n같은 비밀번호를 쓰고 있다면 비밀번호를 바꿔 주세요.',
  severity: 'CRITICAL',
  status: 'WITHDRAWN',
  revision: 5,
  publishedAt: '2026-11-20T01:00:00.000Z',
  withdrawnAt: '2026-11-22T06:00:00.000Z',
};

/** The longest title and names the contract takes, without a space to break at. */
export const noticeLong: NoticeDetail = {
  ...noticeLive,
  id: '0d1e2f30-0000-4000-8000-00000000a009',
  title: '공백없이이어지는아주긴공지제목'.repeat(8),
  summary: '공백없이이어지는아주긴공지요약'.repeat(16),
  severity: 'CRITICAL',
  createdByName: '이름이아주긴운영자'.repeat(8),
  updatedByName: '이름이아주긴운영자'.repeat(8),
};

function listed({ body: _body, ...notice }: NoticeDetail): BackofficeNotice {
  return notice;
}

/** One notice of every stage. */
export const notices: BackofficeNotice[] = [
  noticeDraft,
  noticeScheduled,
  noticeLive,
  noticeEnded,
  noticeWithdrawn,
].map(listed);

export const longNotices: BackofficeNotice[] = [listed(noticeLong)];

export const manyNotices: BackofficeNotice[] = Array.from({ length: 50 }, (_, index) => ({
  ...notices[index % notices.length]!,
  id: `0d1e2f30-0000-4000-8000-00000000b${String(index).padStart(3, '0')}`,
  title: `${notices[index % notices.length]!.title} ${index + 1}`,
}));

export const NOTICE_CURSOR = 'story-notice-cursor';
