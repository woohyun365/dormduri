import { randomUUID } from 'node:crypto';
import {
  memberFeedbackNotesResponseSchema,
  memberFeedbackResponseSchema,
} from '@repo/shared/backoffice';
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

  describe('what members wrote', () => {
    const notesOf = async () =>
      memberFeedbackNotesResponseSchema.parse(
        (await test.http.get('/member-feedback/notes').set(bearer(owner.token)).expect(200)).body,
      );
    const remove = (operator: RegisteredOperator, noteId: string) =>
      test.http.post(`/member-feedback/notes/${noteId}/delete`).set(bearer(operator.token));
    const write = async (startsOn: string, bodies: readonly string[]) => {
      const { id: periodId } = await data.db.memberFeedbackPeriod.findFirstOrThrow({
        where: { startsOn: new Date(startsOn) },
      });
      const rows = bodies.map((body) => ({ id: randomUUID(), periodId, body }));
      await data.db.memberFeedbackNote.createMany({ data: rows });
      return rows;
    };

    beforeAll(async () => {
      await period('2025-11-01', '2025-11-30', { OTHER: 9 });
      await write('2025-11-01', ['a small period']);
      await write('2026-03-01', ['one', 'two', 'three']);
      await write('2999-01-01', ['a running month']);
    });

    it('shows the owner the notes of the shown periods only, by their ids, and leaves no view', async () => {
      const views = () => data.db.adminAuditEvent.count({ where: { action: 'TARGET_VIEW' } });
      const before = await views();

      const { periods } = await notesOf();

      expect(periods.map(({ startsOn, endsOn }) => [startsOn, endsOn])).toEqual([
        ['2026-03-01', '2026-03-31'],
      ]);
      const notes = periods[0]?.notes ?? [];
      expect(notes.map(({ body }) => body).sort()).toEqual(['one', 'three', 'two']);
      expect(notes.map(({ id }) => id)).toEqual(notes.map(({ id }) => id).sort());
      expect(await views()).toBe(before);
    });

    it('says nothing of the notes to anyone else, not even in the counts', async () => {
      const [note] = (await notesOf()).periods[0]?.notes ?? [];
      const body = (await get(support).expect(200)).text;
      expect(body).not.toMatch(/note|one|two|three/u);
      for (const operator of [support, editor]) {
        const refused = await test.http
          .get('/member-feedback/notes')
          .set(bearer(operator.token))
          .expect(403);
        expect(refused.body).toMatchObject({ error: { code: 'permission_denied' } });
        await remove(operator, String(note?.id)).expect(403);
      }
      await test.http.get('/member-feedback/notes').expect(401);
      expect((await notesOf()).periods[0]?.notes).toHaveLength(3);
    });

    it('deletes one note and records its period, and nothing it said', async () => {
      const notes = (await notesOf()).periods[0]?.notes ?? [];
      const gone = notes[1];

      const answer = await remove(owner, String(gone?.id)).expect(204);
      expect(answer.text).toBe('');

      expect((await notesOf()).periods[0]?.notes).toEqual(notes.filter((note) => note !== gone));
      const events = await data.db.adminAuditEvent.findMany({
        where: { action: 'MEMBER_FEEDBACK_NOTE_DELETE' },
      });
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        actorAccountId: owner.accountId,
        targetType: null,
        targetId: null,
        reason: null,
        result: 'SUCCEEDED',
        metadata: { startsOn: '2026-03-01', endsOn: '2026-03-31' },
      });
      // A note that is gone already is no second event.
      await remove(owner, String(gone?.id)).expect(404);
      expect(
        await data.db.adminAuditEvent.count({ where: { action: 'MEMBER_FEEDBACK_NOTE_DELETE' } }),
      ).toBe(1);
    });

    it('keeps the note when the deletion cannot be recorded', async () => {
      const [kept] = (await notesOf()).periods[0]?.notes ?? [];
      await sandbox.admin.query('ALTER TABLE "AdminAuditEvent" RENAME TO "AdminAuditEventAway"');
      try {
        await remove(owner, String(kept?.id)).expect(500);
      } finally {
        await sandbox.admin.query('ALTER TABLE "AdminAuditEventAway" RENAME TO "AdminAuditEvent"');
      }
      expect((await notesOf()).periods[0]?.notes).toContainEqual(kept);
    });
  });
});
