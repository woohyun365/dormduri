import { reportMemberOutcomeSchema, reportMemberStatusSchema } from '@repo/safety-contract';
import * as safetyUtil from '@repo/safety-util';
import { describe, expect, it } from 'vitest';

const {
  CLOSED_REPORT_STATUSES,
  OPEN_REPORT_STATUSES,
  REPORT_RESOLUTIONS,
  REPORT_STATUSES,
  canMoveReport,
  toReportMemberOutcome,
  toReportMemberStatus,
} = safetyUtil;

describe('신고 상태 규칙', () => {
  it('공개 surface는 상태·결과 목록과 규칙 함수뿐이다', () => {
    expect(Object.keys(safetyUtil).sort()).toEqual([
      'CLOSED_REPORT_STATUSES',
      'CONTENT_MEASURE_APPEAL_DAYS',
      'OPEN_REPORT_STATUSES',
      'REPORT_RESOLUTIONS',
      'REPORT_STATUSES',
      'RESTRICTING_SANCTION_KINDS',
      'SANCTION_HISTORY_DAYS',
      'SANCTION_SEVERITIES',
      'SANCTION_STEP_KINDS',
      'SUSPENSION_DAYS',
      'canMoveReport',
      'contentMeasureNoticeStatus',
      'introForOthers',
      'matchRequestNoteForOthers',
      'parseEnforcementNoticeId',
      'sanctionHistoryStart',
      'sanctionNoticeStatus',
      'suggestSanctionStep',
      'suspensionEnd',
      'toEnforcementNoticeId',
      'toReportMemberOutcome',
      'toReportMemberStatus',
    ]);
  });

  it('모든 상태는 열린 상태와 끝난 상태 가운데 하나다', () => {
    expect([...OPEN_REPORT_STATUSES, ...CLOSED_REPORT_STATUSES].sort()).toEqual(
      [...REPORT_STATUSES].sort(),
    );
    expect(OPEN_REPORT_STATUSES).toEqual(['SUBMITTED', 'IN_REVIEW']);
    expect(CLOSED_REPORT_STATUSES).toEqual(['RESOLVED']);
  });

  it('검토 시작, 검토 뒤 결정, 바로 결정만 허용한다', () => {
    const allowed = REPORT_STATUSES.flatMap((from) =>
      REPORT_STATUSES.filter((to) => canMoveReport(from, to)).map((to) => `${from} > ${to}`),
    );
    expect(allowed).toEqual([
      'SUBMITTED > IN_REVIEW',
      'SUBMITTED > RESOLVED',
      'IN_REVIEW > RESOLVED',
    ]);
  });

  it('회원에게는 상태를 회원 단계로 보인다', () => {
    expect(REPORT_STATUSES.map(toReportMemberStatus)).toEqual([
      'RECEIVED',
      'IN_REVIEW',
      'RESOLVED',
    ]);
    for (const status of REPORT_STATUSES) {
      expect(reportMemberStatusSchema.safeParse(toReportMemberStatus(status)).success).toBe(true);
    }
  });

  it('회원에게는 조치함과 조치 없음만 보이고 반려를 나누지 않는다', () => {
    expect(REPORT_RESOLUTIONS.map((value) => [value, toReportMemberOutcome(value)])).toEqual([
      ['DISMISSED', 'NO_ACTION'],
      ['NO_ACTION', 'NO_ACTION'],
      ['ACTION_TAKEN', 'ACTION_TAKEN'],
    ]);
    for (const resolution of REPORT_RESOLUTIONS) {
      expect(reportMemberOutcomeSchema.safeParse(toReportMemberOutcome(resolution)).success).toBe(
        true,
      );
    }
    expect(toReportMemberOutcome(null)).toBeNull();
  });
});
