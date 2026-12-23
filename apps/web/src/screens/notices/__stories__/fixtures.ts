import type { NoticeDetail, NoticeRow } from '../model/noticeRows';

// One notice of each kind, two critical ones for the window, and a long body.
export const maintenance: NoticeRow = {
  id: 'n-12',
  title: '12월 20일(토) 새벽 서비스 점검',
  summary: '오전 2시부터 4시까지 로그인과 매칭 요청을 쓸 수 없어요.',
  severity: 'MAINTENANCE',
  publishedAt: '12월 14일',
  until: '12월 20일 오전 4:00',
  maintenance: '12월 20일 오전 2:00~4:00',
};

export const warning: NoticeRow = {
  id: 'n-11',
  title: '시즌 신청 마감이 사흘 남았어요',
  summary:
    '12월 17일 자정에 2027학년도 1학기 시즌 신청이 끝나요. 신청서를 아직 내지 않았다면 서둘러 주세요.',
  severity: 'WARNING',
  publishedAt: '12월 14일',
  until: '12월 18일 오전 12:00',
  maintenance: null,
};

export const critical: NoticeRow = {
  id: 'n-10',
  title: '학교 메일 인증 방식이 바뀌어요',
  summary: '12월 21일부터 로그인할 때 학교 메일로 받은 코드를 한 번 더 확인해요.',
  severity: 'CRITICAL',
  publishedAt: '12월 13일',
  until: '12월 31일 오후 11:59',
  maintenance: null,
};

export const critical2: NoticeRow = {
  id: 'n-9',
  title: '개인정보 처리방침이 바뀌어요',
  summary: '보존 기간 표가 새로 정리돼요. 바뀌는 내용을 확인해 주세요.',
  severity: 'CRITICAL',
  publishedAt: '12월 12일',
  until: null,
  maintenance: null,
};

export const info: NoticeRow = {
  id: 'n-8',
  title: '고객센터가 새로 열렸어요',
  summary: '자주 묻는 질문을 보고, 로그인하면 문의를 남길 수 있어요.',
  severity: 'INFO',
  publishedAt: '12월 10일',
  until: null,
  maintenance: null,
};

export const olderInfo: NoticeRow = {
  id: 'n-5',
  title: '돔두리를 시작해요',
  summary: '같은 기숙사에서 함께 지낼 룸메이트를 찾는 서비스예요.',
  severity: 'INFO',
  publishedAt: '11월 28일',
  until: null,
  maintenance: null,
};

export const noticeRows: readonly NoticeRow[] = [maintenance, warning, critical, critical2, info];
export const moreNoticeRows: readonly NoticeRow[] = [...noticeRows, olderInfo];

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

export const infoDetail: NoticeDetail = {
  ...info,
  body: '고객센터에서 자주 묻는 질문을 분류별로 볼 수 있어요.\n\n로그인하면 문의를 남기고 답변을 받을 수 있어요. 로그인이 안 될 때는 고객센터 홈의 안내를 보세요.',
  updatedAt: null,
};
