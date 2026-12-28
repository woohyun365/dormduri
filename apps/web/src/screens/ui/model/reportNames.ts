import type { ReportTargetType } from '@repo/safety-contract';

export const reportTargetLabels: Record<ReportTargetType, string> = {
  PROFILE: '프로필',
  MATCH_REQUEST: '매칭 요청',
  CHAT_THREAD: '대화',
  CHAT_MESSAGE: '대화 메시지',
  SUPPORT_TICKET: '문의',
};

/**
 * What a report is called where it stands alone: its page's title, the line of an appeal about it and its notification,
 * whose service may know a kind of report this build does not.
 */
export function reportTitle(targetType: string, targetLabel: string): string {
  const kind = (reportTargetLabels as Partial<Record<string, string>>)[targetType];
  return `${kind ? `${kind} · ` : ''}${targetLabel} 신고`;
}
