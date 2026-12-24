import { randomUUID } from 'node:crypto';
import { withSchema } from './member-inquiries';

/**
 * Members with a nickname and an open session for the e2e run. The member service writes them in production; here the admin
 * connection writes the same rows to the disposable schema.
 */
export interface Member {
  readonly id: string;
  readonly email: string;
  readonly nickname: string;
}

export function createMember(nickname: string): Promise<Member> {
  return withSchema(async (client) => {
    const id = randomUUID();
    const email = `member-${id}@example.test`;
    await client.query(
      `INSERT INTO "UserAccount" (id, email, "emailNormalized", "emailVerifiedAt") VALUES ($1, $2, $2, NOW())`,
      [id, email],
    );
    await client.query(
      'INSERT INTO "UserDisplayIdentity" ("userId", nickname, "nicknameNormalized") VALUES ($1, $2, $2)',
      [id, nickname],
    );
    await client.query(
      `INSERT INTO "AuthSession" (id, "userId", "sessionTokenHash", "expiresAt")
       VALUES ($1, $2, $1, NOW() + INTERVAL '1 hour')`,
      [randomUUID(), id],
    );
    return { id, email, nickname };
  });
}

/** The member changed the college this academic year, so no change is left until an operator opens one. */
export function useUpCollegeChange({ id }: Member): Promise<void> {
  return withSchema(async (client) => {
    await client.query(
      `INSERT INTO "UserAcademicIdentityChangeAllowance"
         ("userId", "academicYear", "collegeChangeRemaining", "resetReason")
       VALUES ($1, 2026, 0, 'INITIAL_CYCLE_ALLOWANCE')`,
      [id],
    );
  });
}

/** How many college changes the member may still make. */
export function collegeChangesLeft({ id }: Member): Promise<number> {
  return withSchema(async (client) => {
    const { rows } = await client.query<{ left: number }>(
      `SELECT "collegeChangeRemaining" AS left FROM "UserAcademicIdentityChangeAllowance" WHERE "userId" = $1`,
      [id],
    );
    return rows[0]!.left;
  });
}

/** How many of the member's sessions are still open. */
export function openSessions({ id }: Member): Promise<number> {
  return withSchema(async (client) => {
    const { rows } = await client.query<{ sessions: number }>(
      'SELECT count(*)::int AS sessions FROM "AuthSession" WHERE "userId" = $1 AND "revokedAt" IS NULL',
      [id],
    );
    return rows[0]!.sessions;
  });
}

/** How many views of the member the audit holds (operator-access.md OA-R12). */
export function recordedMemberViews({ id }: Member): Promise<number> {
  return withSchema(async (client) => {
    const { rows } = await client.query<{ views: number }>(
      `SELECT count(*)::int AS views FROM "AdminAuditEvent"
       WHERE action = 'TARGET_VIEW' AND "targetType" = 'USER_ACCOUNT' AND "targetId" = $1`,
      [id],
    );
    return rows[0]!.views;
  });
}
