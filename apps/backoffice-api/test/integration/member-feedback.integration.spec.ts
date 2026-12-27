import { randomUUID } from 'node:crypto';
import { memberFeedbackResponseSchema } from '@repo/shared/backoffice';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
import { reportData, type ReportData } from '../support/report-data.js';

/**
 * What members answered, against real PostgreSQL as `dormduri_backoffice` with the grant table applied (README §18).
 */
describe('backoffice member feedback', () => {
  let sandbox: IntegrationSandbox;
  let test: BackofficeTestApp;
  let data: ReportData;
  let owner: RegisteredOperator;
  let support: RegisteredOperator;
  let editor: RegisteredOperator;

  const get = (operator: RegisteredOperator) =>
    test.http.get('/member-feedback').set(bearer(operator.token));
  const read = async (operator = support) =>
    memberFeedbackResponseSchema.parse((await get(operator).expect(200)).body);
  const period = (startsOn: string, endsOn: string, counts: Record<string, number>) =>
    data.db.memberFeedbackPeriod.create({
      data: {
        survey: 'WITHDRAWAL',
        question: 'REASON',
        startsOn: new Date(startsOn),
        endsOn: new Date(endsOn),
        counts: {
          create: Object.entries(counts).map(([choice, count]) => ({ choice, count })),
        },
      },
    });

  beforeAll(async () => {
    sandbox = await createIntegrationSandbox('bo_member_feedback');
    data = reportData(sandbox);
    test = await startBackofficeTestApp(sandbox);
    owner = await bootstrapOwner(test);
    support = await inviteOperator(test, owner, 'support@backoffice.test');
    editor = await inviteOperator(test, owner, 'editor@backoffice.test');
    await data.db.adminRoleAssignment.createMany({
      data: [
        { id: randomUUID(), accountId: support.accountId, role: 'SUPPORT_OPERATOR' },
        { id: randomUUID(), accountId: editor.accountId, role: 'CONTENT_EDITOR' },
      ],
    });
  });

  afterAll(async () => {
    await test?.close();
    await data?.close();
    await sandbox?.cleanup();
  });

  it('has nothing to show before the first answer', async () => {
    expect(await read()).toEqual({ surveys: [] });
  });

  it('shows the ended periods without a small count, and the running month only as collecting', async () => {
    await period('2026-01-01', '2026-02-28', { RARELY_USED: 6, OTHER: 4 });
    await period('2026-03-01', '2026-03-31', { RARELY_USED: 12, HARD_TO_USE: 3, NOT_CHOSEN: 2 });
    await period('2999-01-01', '2999-01-31', { OTHER: 77 });

    const answer = await get(support).expect(200);

    expect(memberFeedbackResponseSchema.parse(answer.body)).toEqual({
      surveys: [
        {
          survey: 'WITHDRAWAL',
          question: 'REASON',
          collecting: true,
          periods: [
            {
              startsOn: '2026-03-01',
              endsOn: '2026-03-31',
              total: 17,
              choices: [{ choice: 'RARELY_USED', count: 12 }],
              smallChoicesTotal: 5,
            },
            {
              startsOn: '2026-01-01',
              endsOn: '2026-02-28',
              total: 10,
              choices: [],
              smallChoicesTotal: 10,
            },
          ],
        },
      ],
    });
    expect(answer.text).not.toMatch(/HARD_TO_USE|NOT_CHOSEN|OTHER|77/u);
    expect(await read(owner)).toEqual(answer.body);
  });

  it('opens to the owner and the case handling role only', async () => {
    const refused = await get(editor);
    expect(refused.status).toBe(403);
    expect(refused.body.error.code).toBe('permission_denied');
    await test.http.get('/member-feedback').expect(401);
  });

  it('opens no member, so it leaves no view', async () => {
    const views = () => data.db.adminAuditEvent.count({ where: { action: 'TARGET_VIEW' } });
    const before = await views();
    await read();
    expect(await views()).toBe(before);
  });
});
