import { LegalDocumentKind, type LegalRevisionNotice } from '@repo/legal-contract';
import type { ListedNotice, NoticeDetail } from '../model/noticeRows';

// One notice of each kind, two critical ones for the window, and a long body.
export const maintenance: ListedNotice = {
  id: 'n-12',
  title: '12월 20일(토) 새벽 서비스 점검',
  summary: '오전 2시부터 4시까지 로그인과 매칭 요청을 쓸 수 없어요.',
  severity: 'MAINTENANCE',
  publishedAt: '12월 14일',
  maintenance: '12월 20일 오전 2:00~4:00',
  month: '2026년 12월',
};

export const warning: ListedNotice = {
  id: 'n-11',
  title: '시즌 신청 마감이 사흘 남았어요',
  summary:
    '12월 17일 자정에 2027학년도 1학기 시즌 신청이 끝나요. 신청서를 아직 내지 않았다면 서둘러 주세요.',
  severity: 'WARNING',
  publishedAt: '12월 14일',
  maintenance: null,
  month: '2026년 12월',
};

export const critical: ListedNotice = {
  id: 'n-10',
  title: '학교 메일 인증 방식이 바뀌어요',
  summary: '12월 21일부터 로그인할 때 학교 메일로 받은 코드를 한 번 더 확인해요.',
  severity: 'CRITICAL',
  publishedAt: '12월 13일',
  maintenance: null,
  month: '2026년 12월',
};

export const critical2: ListedNotice = {
  id: 'n-9',
  title: '개인정보 처리방침이 바뀌어요',
  summary: '보존 기간 표가 새로 정리돼요. 바뀌는 내용을 확인해 주세요.',
  severity: 'CRITICAL',
  publishedAt: '12월 12일',
  maintenance: null,
  month: '2026년 12월',
};

export const info: ListedNotice = {
  id: 'n-8',
  title: '고객센터가 새로 열렸어요',
  summary: '자주 묻는 질문을 보고, 로그인하면 문의를 남길 수 있어요.',
  severity: 'INFO',
  publishedAt: '12월 10일',
  maintenance: null,
  month: '2026년 12월',
};

export const olderInfo: ListedNotice = {
  id: 'n-5',
  title: '돔두리를 시작해요',
  summary: '같은 기숙사에서 함께 지낼 룸메이트를 찾는 서비스예요.',
  severity: 'INFO',
  publishedAt: '11월 28일',
  maintenance: null,
  month: '2026년 11월',
};

export const noticeRows: readonly ListedNotice[] = [
  maintenance,
  warning,
  critical,
  critical2,
  info,
];
export const moreNoticeRows: readonly ListedNotice[] = [...noticeRows, olderInfo];

export const maintenanceDetail: NoticeDetail = {
  ...maintenance,
  body: '서비스를 더 안정적으로 운영하기 위해 점검을 해요.\n\n쓸 수 없는 기능: 로그인, 매칭 요청, 채팅\n\n점검이 일찍 끝나면 바로 다시 쓸 수 있어요. 점검 중에 보낸 요청은 저장되지 않으니 점검이 끝난 뒤 다시 보내 주세요.',
  updatedAt: null,
};

export const criticalDetail: NoticeDetail = {
  ...critical,
  body: '계정을 더 안전하게 지키기 위해 로그인 확인 방식을 바꿔요.\n\n12월 21일부터 새 기기에서 로그인하면 학교 메일로 여섯 자리 코드를 보내 드려요. 코드를 넣어야 로그인이 끝나요.\n\n이미 로그인한 기기는 그대로 쓸 수 있어요.',
  updatedAt: '12월 14일 오후 3:10',
};

export const critical2Detail: NoticeDetail = {
  ...critical2,
  body: '보존 기간 표가 새로 정리돼요.\n\n기록마다 얼마 동안 보관하는지 한 표에서 볼 수 있게 바꿨어요. 보관하는 기간은 그대로예요.',
  updatedAt: null,
};

/** A text longer than the window, a list and an address in it. */
export const longDetail: NoticeDetail = {
  ...critical2,
  id: 'n-7',
  body: [
    ...Array.from({ length: 6 }, (_, at) => [
      `${at + 1}. 보존 기간 표가 새로 정리돼요.`,
      '기록마다 얼마 동안 보관하는지 한 표에서 볼 수 있게 바꿨어요. 보관하는 기간은 그대로예요.\n- 로그인 기록\n- 문의와 답변\n- 신고 처리 기록',
    ]).flat(),
    '자세한 내용은 https://dormduri.com/privacy?version=2027-01-05&section=retention-periods-and-records 에서 볼 수 있어요.',
  ].join('\n\n'),
  updatedAt: null,
};

/** The longest title the contract takes (120 letters). */
export const longestTitle =
  '기숙사 입사 기간 동안 학교 메일 인증과 로그인 확인 방식이 함께 바뀌니 새 기기에서 로그인하기 전에 학교 메일을 받을 수 있는지 먼저 확인하고 메일함이 가득 찼다면 비워 두어야 인증 코드를 제때 받을 수 있다는 점을 꼭 알아 두세요.'
    .padEnd(120, '요')
    .slice(0, 120);

export const infoDetail: NoticeDetail = {
  ...info,
  body: '고객센터에서 자주 묻는 질문을 분류별로 볼 수 있어요.\n\n로그인하면 문의를 남기고 답변을 받을 수 있어요. 로그인이 안 될 때는 고객센터 홈의 안내를 보세요.',
  updatedAt: null,
};

/** Both public documents with a version announced. */
export const revisions: readonly LegalRevisionNotice[] = [
  LegalDocumentKind.PRIVACY_POLICY,
  LegalDocumentKind.TERMS_OF_SERVICE,
].map((kind) => ({
  kind,
  versionKey: '2027-01-05',
  status: 'scheduled',
  appliesFrom: '2027-01-05',
  appliesUntil: null,
  changeSummary: '변경 요약',
  consentRequired: false,
}));
