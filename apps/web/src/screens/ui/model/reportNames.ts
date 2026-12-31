import type { ReportReason, ReportTargetType } from '@repo/safety-contract';

export const reportTargetLabels: Record<ReportTargetType, string> = {
  PROFILE: '프로필',
  MATCH_REQUEST: '매칭 요청',
  CHAT_THREAD: '대화',
  CHAT_MESSAGE: '대화 메시지',
  SUPPORT_TICKET: '문의',
};

/** Why a report was made: the same names where the member picks one and where the record shows it. */
export const reportReasonLabels: Record<ReportReason, string> = {
  SEXUAL_HARASSMENT: '성희롱·성적 불쾌감',
  THREAT: '협박·위협',
  PERSONAL_INFO_EXPOSURE: '개인정보 노출',
  GENDER_IMPERSONATION: '성별 사칭',
  FALSE_PROFILE: '허위 프로필',
  SPAM_OR_AD: '스팸·광고',
  HATE_OR_DISCRIMINATION: '혐오·차별 표현',
  OTHER: '기타',
};

/** What a report is about, as the service sends it: its kind and whom, with no words around the nickname. */
export type ReportTarget = {
  /** The service may know a kind of report this build does not. */
  readonly targetType: string;
  /** None when no nickname was kept, or when the member has left. */
  readonly targetNickname: string | null;
  readonly targetWithdrawn: boolean;
};

const unnamed: Record<ReportTargetType, string> = {
  PROFILE: '신고한 사용자',
  MATCH_REQUEST: '매칭 요청 상대',
  CHAT_THREAD: '대화 상대',
  CHAT_MESSAGE: '채팅 메시지 상대',
  SUPPORT_TICKET: '문의 대상',
};

const ofKind = (labels: Record<ReportTargetType, string>, kind: string) =>
  (labels as Partial<Record<string, string>>)[kind];

/** Whom a report is about: the nickname with '님', or a word in its place that takes none. */
export function reportedMember({ targetType, targetNickname, targetWithdrawn }: ReportTarget) {
  if (targetWithdrawn) return '탈퇴한 사용자';
  if (targetNickname === null) return ofKind(unnamed, targetType) ?? unnamed.PROFILE;
  return targetNickname.endsWith('님') ? targetNickname : `${targetNickname}님`;
}

/** What a report is called where it stands alone: the line of an appeal about it and its notification. */
export function reportTitle(target: ReportTarget): string {
  const kind = ofKind(reportTargetLabels, target.targetType);
  return `${kind ? `${kind} · ` : ''}${reportedMember(target)} 신고`;
}
