import { reportedMember, reportTargetLabels } from '../../ui/model/reportNames';
import type { ReportRow } from './safetyRows';

type Reported = Pick<ReportRow, 'targetType' | 'targetNickname' | 'targetWithdrawn'>;

/**
 * A report by whom and then what it is about (Owner 2026-12-29): '푸른고래님 대화 메시지'. The word in place of a nickname
 * that was not kept already says what was reported ('매칭 요청 상대'), except for a profile.
 */
export function reportName(report: Reported): string {
  const { targetType, targetNickname, targetWithdrawn } = report;
  const member = reportedMember(report);
  return targetNickname === null && !targetWithdrawn && targetType !== 'PROFILE'
    ? member
    : `${member} ${reportTargetLabels[targetType]}`;
}

/** The title of the report's own page. */
export const reportPageTitle = (report: Reported) => `${reportName(report)} 신고`;
