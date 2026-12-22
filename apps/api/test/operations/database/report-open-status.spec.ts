import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ReportStatus } from '@repo/database/enums';
import { describe, expect, it } from 'vitest';
import {
  CLOSED_REPORT_STATUSES,
  OPEN_REPORT_STATUSES,
} from '../../../src/social-safety/reports/policies/report-open-status.policy.js';

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(
  CURRENT_DIR,
  '../../../../../packages/database/prisma/migrations',
);
const OPEN_REPORT_INDEX = 'ReportCase_reporter_target_reason_open_key';

// The last migration that creates the duplicate intake index holds its current status list.
function readOpenReportIndexStatuses(): string[] {
  const definitions = readdirSync(MIGRATIONS_DIR)
    .filter((name) => /^\d{12,14}_/u.test(name))
    .sort()
    .flatMap((name) => {
      const sql = readFileSync(path.join(MIGRATIONS_DIR, name, 'migration.sql'), 'utf8');
      const pattern = new RegExp(
        `CREATE UNIQUE INDEX "${OPEN_REPORT_INDEX}"[^;]*WHERE "status" IN \\(([^)]*)\\);`,
        'gu',
      );
      return [...sql.matchAll(pattern)].map((match) => match[1] ?? '');
    });
  expect(definitions.length, `${OPEN_REPORT_INDEX} definition`).toBeGreaterThan(0);
  return (definitions.at(-1) ?? '')
    .split(',')
    .map((status) => status.trim().replace(/^'|'$/gu, ''))
    .sort();
}

describe('open report status set', () => {
  // A new status fails here until it is placed in the open or the closed list. Duplicate intake and the account
  // deletion hold (data-retention.md DR-R7) read the open list.
  it('열린 신고 상태는 끝난 상태를 뺀 ReportStatus 전부다', () => {
    const closed: readonly ReportStatus[] = CLOSED_REPORT_STATUSES;
    expect([...OPEN_REPORT_STATUSES].sort()).toEqual(
      Object.values(ReportStatus)
        .filter((status) => !closed.includes(status))
        .sort(),
    );
  });

  it('중복 신고 partial unique index가 같은 열린 상태를 쓴다', () => {
    expect(readOpenReportIndexStatuses()).toEqual([...OPEN_REPORT_STATUSES].sort());
  });
});
