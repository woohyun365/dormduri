import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { adminDatabaseUrl } from './database';

/**
 * Members and their inquiries for the e2e run. The member service writes them in production; here the admin connection
 * writes the same rows to the disposable schema the global setup made.
 */
export const E2E_SCHEMA_ENV = 'BACKOFFICE_E2E_SCHEMA';

export async function withSchema<T>(run: (client: Client) => Promise<T>): Promise<T> {
  const schema = process.env[E2E_SCHEMA_ENV];
  if (!schema || !/^bo_web_e2e_[0-9a-f]{32}$/u.test(schema)) {
    throw new Error(`${E2E_SCHEMA_ENV} does not name a schema of the global setup`);
  }
  const client = new Client({ connectionString: adminDatabaseUrl() });
  await client.connect();
  try {
    await client.query(`SET search_path TO "${schema}"`);
    return await run(client);
  } finally {
    await client.end();
  }
}

export interface MemberInquiry {
  readonly id: string;
  readonly memberId: string;
}

/** A new member with one open inquiry, received an hour ago. */
export function createMemberInquiry(subject: string, body: string): Promise<MemberInquiry> {
  return withSchema(async (client) => {
    const [id, memberId] = [randomUUID(), randomUUID()];
    const email = `member-${memberId}@example.test`;
    await client.query(
      'INSERT INTO "UserAccount" (id, email, "emailNormalized") VALUES ($1, $2, $2)',
      [memberId, email],
    );
    await client.query(
      `INSERT INTO "SupportTicket"
         (id, "requesterUserId", category, subject, "lastMessageAt", "statusChangedAt", "createdAt")
       SELECT $1, $2, 'BUG', $3, at, at, at FROM (SELECT NOW() - INTERVAL '1 hour' AS at) received`,
      [id, memberId, subject],
    );
    await client.query(
      `INSERT INTO "SupportTicketMessage" (id, "ticketId", "senderType", "senderUserId", body, "createdAt")
       VALUES ($1, $2, 'USER', $3, $4, NOW() - INTERVAL '1 hour')`,
      [randomUUID(), id, memberId, body],
    );
    return { id, memberId };
  });
}

/** The member writes again: the inquiry waits for an operator and its state time moves. */
export function writeAsMember({ id, memberId }: MemberInquiry, body: string): Promise<void> {
  return withSchema(async (client) => {
    await client.query(
      `INSERT INTO "SupportTicketMessage" (id, "ticketId", "senderType", "senderUserId", body)
       VALUES ($1, $2, 'USER', $3, $4)`,
      [randomUUID(), id, memberId, body],
    );
    await client.query(
      `UPDATE "SupportTicket"
       SET status = 'WAITING_OPERATOR', "statusChangedAt" = NOW(), "lastMessageAt" = NOW()
       WHERE id = $1`,
      [id],
    );
  });
}

/** How many views of the inquiry the audit holds (operator-access.md OA-R12). */
export function recordedViews({ id }: MemberInquiry): Promise<number> {
  return withSchema(async (client) => {
    const { rows } = await client.query<{ views: number }>(
      `SELECT count(*)::int AS views FROM "AdminAuditEvent"
       WHERE action = 'TARGET_VIEW' AND "targetType" = 'SUPPORT_TICKET' AND "targetId" = $1`,
      [id],
    );
    return rows[0]!.views;
  });
}
