import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as safetyContract from '@repo/safety-contract';

const manifest = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
) as { exports: Record<string, unknown> };

describe('safety contract export surface', () => {
  it('package root 하나만 export한다', () => {
    expect(Object.keys(manifest.exports)).toEqual(['.']);
  });

  it('소비자가 쓰는 신고·조치 고지 schema와 값을 내보내고 package 안 날짜 schema는 내보내지 않는다', () => {
    for (const name of [
      'REPORT_DETAIL_MAX_LENGTH',
      'createReportRequestSchema',
      'createReportResponseSchema',
      'reportReceiptSchema',
      'listReportsQuerySchema',
      'reportListResponseSchema',
      'reportDetailResponseSchema',
      'listEnforcementNoticesQuerySchema',
      'enforcementNoticeListResponseSchema',
      'enforcementNoticeDetailResponseSchema',
      'safetyRecordSummarySchema',
      'memberAppealTicketSchema',
      'EnforcementActionType',
      'EnforcementNoticeStatus',
      'EnforcementReasonCategory',
    ]) {
      expect([name, name in safetyContract]).toEqual([name, true]);
    }
    expect('isoDateTimeStringSchema' in safetyContract).toBe(false);
  });
});
