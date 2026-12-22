import { randomUUID } from 'node:crypto';
import { operationsOverviewResponseSchema } from '@repo/shared/backoffice';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { OperationsCollector } from '../../src/operations/operations-collector.js';
import {
  BACKOFFICE_MAINTENANCE_TABLES,
  BackofficeTableStats,
} from '../../src/platform/observability/backoffice-table-stats.js';
import {
  bearer,
  bootstrapOwner,
  inviteOperator,
  startBackofficeTestApp,
  type BackofficeTestApp,
  type RegisteredOperator,
} from '../support/backoffice-test-app.js';
import {
  createIntegrationSandbox,
  type IntegrationSandbox,
} from '../support/integration-database.js';

/**
 * Operations overview and queue collector (D-BOF6) under the production grants: the runtime user reads
 * only `SupportTicket` status·lastMessageAt and `ReportCase` status·riskTier·receivedAt (D-BOF4).
 */
describe('operations overview and queue collector', () => {
  let sandbox: IntegrationSandbox;
  let test: BackofficeTestApp;
  let owner: RegisteredOperator;
  let operator: RegisteredOperator;

  const user = async () => {
    const id = randomUUID();
    await sandbox.admin.query(
      `INSERT INTO ${sandbox.table('UserAccount')} ("id", "email", "emailNormalized") VALUES ($1, $2, $2)`,
      [id, `${id}@member.test`],
    );
    return id;
  };
  const ticket = async (status: string, waitedSeconds: number) =>
    sandbox.admin.query(
      `INSERT INTO ${sandbox.table('SupportTicket')} ("id", "requesterUserId", "category", "subject", "status", "lastMessageAt")
       VALUES ($1, $2, 'ACCOUNT', 'private subject', $3::"SupportTicketStatus", now() - make_interval(secs => $4))`,
      [randomUUID(), await user(), status, waitedSeconds],
    );
  const report = async (riskTier: string, status: string, waitedSeconds: number) =>
    sandbox.admin.query(
      `INSERT INTO ${sandbox.table('ReportCase')} ("id", "reporterUserId", "targetType", "targetId", "reason", "riskTier", "status",
         "detail", "falseReportDisclaimerAcceptedAt", "targetSnapshot", "receivedAt", "reviewStartedAt")
       VALUES ($1, $2, 'PROFILE', $3, 'OTHER', $4::"ReportRiskTier", $5::"ReportStatus", 'private detail', now(), '{}'::jsonb,
         now() - make_interval(secs => $6), CASE WHEN $5 = 'IN_REVIEW' THEN now() END)`,
      [randomUUID(), randomUUID(), randomUUID(), riskTier, status, waitedSeconds],
    );
  const overview = async () => {
    const response = await test.http
      .get('/operations/overview')
      .set(bearer(owner.token))
      .expect(200);
    return response.body as Record<string, unknown>;
  };
  const gauge = async (name: string, labels = '') => {
    const line = (await test.metrics.render())
      .split('\n')
      .find((row) => row.startsWith(`${name}{`) && row.includes(labels));
    return line === undefined ? undefined : Number(line.slice(line.lastIndexOf(' ') + 1));
  };

  beforeAll(async () => {
    sandbox = await createIntegrationSandbox('bo_operations');
    test = await startBackofficeTestApp(sandbox);
    owner = await bootstrapOwner(test);
    operator = await inviteOperator(test, owner, 'no-operations@backoffice.test');
  });

  beforeEach(async () => {
    await sandbox.admin.query(`DELETE FROM ${sandbox.table('SupportTicket')}`);
    await sandbox.admin.query(`DELETE FROM ${sandbox.table('ReportCase')}`);
  });

  afterAll(async () => {
    await test?.close();
    await sandbox?.cleanup();
  });

  it('refuses a session without admin:operations:read', async () => {
    await test.http.get('/operations/overview').set(bearer(operator.token)).expect(403);
  });

  it('reports empty queues as zero counts and null waits', async () => {
    const body = await overview();
    expect(operationsOverviewResponseSchema.parse(body)).toEqual(body);
    expect(body).toMatchObject({
      supportTickets: { waiting: 0, oldestWaitSeconds: null },
      reportCases: [
        { riskTier: 'LOW', unreviewed: 0, oldestWaitSeconds: null },
        { riskTier: 'MEDIUM', unreviewed: 0, oldestWaitSeconds: null },
        { riskTier: 'HIGH', unreviewed: 0, oldestWaitSeconds: null },
      ],
      exceeded: [],
    });
  });

  it('counts waiting tickets and unreviewed reports by the database clock and names the crossed thresholds', async () => {
    await ticket('OPEN', 25 * 3_600);
    await ticket('WAITING_OPERATOR', 60);
    await ticket('WAITING_USER', 48 * 3_600);
    await ticket('RESOLVED', 48 * 3_600);
    await report('HIGH', 'SUBMITTED', 5 * 3_600);
    await report('HIGH', 'SUBMITTED', 30);
    await report('LOW', 'SUBMITTED', 25 * 3_600);
    await report('MEDIUM', 'IN_REVIEW', 48 * 3_600);

    const body = await overview();
    expect(operationsOverviewResponseSchema.parse(body)).toEqual(body);
    const ticketWait = (body.supportTickets as { oldestWaitSeconds: number }).oldestWaitSeconds;
    expect(body.supportTickets).toEqual({ waiting: 2, oldestWaitSeconds: ticketWait });
    expect(ticketWait).toBeGreaterThanOrEqual(25 * 3_600);
    expect(ticketWait).toBeLessThan(25 * 3_600 + 60);
    const lines = body.reportCases as {
      riskTier: string;
      unreviewed: number;
      oldestWaitSeconds: number | null;
    }[];
    expect(lines.map(({ riskTier, unreviewed }) => [riskTier, unreviewed])).toEqual([
      ['LOW', 1],
      ['MEDIUM', 0],
      ['HIGH', 2],
    ]);
    expect(lines[1]?.oldestWaitSeconds).toBeNull();
    expect(lines[2]?.oldestWaitSeconds).toBeGreaterThanOrEqual(5 * 3_600);
    expect(body.exceeded).toEqual([
      'SUPPORT_TICKET_WAIT',
      'REPORT_CASE_WAIT',
      'HIGH_RISK_REPORT_UNREVIEWED',
      'HIGH_RISK_REPORT_WAIT',
    ]);
  });

  it('answers with counts and times only, never a row, body, contact or id', async () => {
    await ticket('OPEN', 60);
    await report('HIGH', 'SUBMITTED', 60);
    const body = await overview();
    expect(Object.keys(body).sort()).toEqual([
      'exceeded',
      'measuredAt',
      'reportCases',
      'supportTickets',
      'thresholds',
    ]);
    expect(Object.keys(body.supportTickets as object).sort()).toEqual([
      'oldestWaitSeconds',
      'waiting',
    ]);
    for (const line of body.reportCases as object[]) {
      expect(Object.keys(line).sort()).toEqual(['oldestWaitSeconds', 'riskTier', 'unreviewed']);
    }
    const text = JSON.stringify(body);
    expect(text).not.toMatch(/private|@member\.test|[0-9a-f]{8}-[0-9a-f]{4}-/u);
  });

  it('sets the queue gauges from one collector run with the runtime grants', async () => {
    await ticket('WAITING_OPERATOR', 600);
    await report('HIGH', 'SUBMITTED', 120);
    await report('LOW', 'SUBMITTED', 30);
    await test.app.get(OperationsCollector).collectOnce();
    expect(await gauge('backoffice_report_case_unreviewed', 'risk_tier="high"')).toBe(1);
    expect(await gauge('backoffice_report_case_unreviewed', 'risk_tier="low"')).toBe(1);
    expect(await gauge('backoffice_report_case_unreviewed', 'risk_tier="medium"')).toBe(0);
    expect(await gauge('backoffice_support_ticket_wait_oldest_seconds')).toBeGreaterThanOrEqual(
      600,
    );
    expect(
      await gauge('backoffice_report_case_unreviewed_oldest_seconds', 'risk_tier="high"'),
    ).toBeGreaterThanOrEqual(120);
    const { rows } = await sandbox.admin.query<{ received: number; now: number }>(
      `SELECT EXTRACT(EPOCH FROM max("receivedAt"))::double precision AS received,
              EXTRACT(EPOCH FROM now())::double precision AS now
       FROM ${sandbox.table('ReportCase')} WHERE "riskTier" = 'HIGH'`,
    );
    expect(
      await gauge(
        'backoffice_report_case_unreviewed_newest_received_timestamp_seconds',
        'risk_tier="high"',
      ),
    ).toBe(Math.floor(rows[0]!.received));
    expect(
      await gauge('backoffice_operations_collector_last_success_timestamp_seconds'),
    ).toBeLessThanOrEqual(rows[0]!.now + 1);
  });

  // The runtime user reads pg_stat_user_tables of its own schema; a table name PostgreSQL does not
  // store that way would leave its gauges out without an error.
  it('sets the table gauges of every admin cleanup table from the database statistics', async () => {
    await test.app.get(BackofficeTableStats).collectOnce();
    for (const table of BACKOFFICE_MAINTENANCE_TABLES) {
      expect(
        await gauge('backoffice_db_table_dead_tuples', `table="${table}"`),
        table,
      ).toBeGreaterThanOrEqual(0);
      expect(
        await gauge('backoffice_db_table_dead_tuple_ratio', `table="${table}"`),
        table,
      ).toBeGreaterThanOrEqual(0);
    }
  });
});
