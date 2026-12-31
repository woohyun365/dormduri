import { randomUUID } from 'node:crypto';
import { withSchema } from './member-inquiries';

/**
 * An ended period of the withdrawal reasons with enough answers to show, and what members wrote in it. The member service
 * writes them in production.
 */
export function createWithdrawalNotes(bodies: readonly string[]): Promise<void> {
  return withSchema(async (client) => {
    const periodId = randomUUID();
    await client.query(
      `INSERT INTO "MemberFeedbackPeriod" (id, survey, question, "startsOn", "endsOn")
       VALUES ($1, 'WITHDRAWAL', 'REASON', '2026-11-01', '2026-11-30')`,
      [periodId],
    );
    await client.query(
      `INSERT INTO "MemberFeedbackCount" ("periodId", choice, count) VALUES ($1, 'OTHER', 12)`,
      [periodId],
    );
    await client.query(
      `INSERT INTO "MemberFeedbackNote" (id, "periodId", body)
       SELECT gen_random_uuid()::text, $1, body FROM unnest($2::text[]) AS body`,
      [periodId, bodies],
    );
  });
}

/** The id of the note with this text. */
export function withdrawalNoteId(body: string): Promise<string> {
  return withSchema(async (client) => {
    const { rows } = await client.query<{ id: string }>(
      'SELECT id FROM "MemberFeedbackNote" WHERE body = $1',
      [body],
    );
    return rows[0]!.id;
  });
}

/** What the audit keeps of the deleted notes (operator-access.md OA-R12). */
export function recordedNoteDeletions(): Promise<unknown[]> {
  return withSchema(async (client) => {
    const { rows } = await client.query<{ metadata: unknown }>(
      `SELECT metadata FROM "AdminAuditEvent" WHERE action = 'MEMBER_FEEDBACK_NOTE_DELETE'`,
    );
    return rows.map(({ metadata }) => metadata);
  });
}
