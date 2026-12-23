import { randomUUID } from 'node:crypto';
import { normalizeForModeration } from '@repo/moderation-util';
import type { IntegrationSandbox } from './integration-database.js';

export interface TermInput {
  readonly term: string;
  readonly category?: 'BLOCKED_TEXT' | 'RESERVED_NICKNAME';
  readonly matchMode?: 'EXACT' | 'INCLUDES' | 'PREFIX';
  readonly surface?: 'ALL' | 'NICKNAME' | 'INTRO';
  readonly source?: 'REFERENCE' | 'OPERATIONS';
  readonly isActive?: boolean;
}

export interface MemberInput {
  readonly nickname: string;
  readonly kind?: 'MEMBER' | 'SYNTHETIC_OWNER_CHECK';
  readonly withdrawn?: boolean;
}

export interface ReviewItem {
  readonly id: string;
  readonly status: string;
  readonly closedAt: Date | null;
  readonly operatorAuditEventId: string | null;
  readonly dismissedTermIds: string[];
}

/** Members, terms and review items of one suite schema, written and read as the schema owner. */
export function moderationData(sandbox: IntegrationSandbox) {
  const table = (name: string) => sandbox.table(name);
  return {
    async term(input: TermInput): Promise<string> {
      const id = randomUUID();
      await sandbox.admin.query(
        `INSERT INTO ${table('ModerationTerm')}
           ("id", "term", "normalizedTerm", "category", "matchMode", "surface", "source", "isActive")
         VALUES ($1, $2, $3, $4::"ModerationTermCategory", $5::"ModerationMatchMode", $6::"ModerationSurface",
           $7::"ModerationTermSource", $8)`,
        [
          id,
          input.term,
          normalizeForModeration(input.term),
          input.category ?? 'BLOCKED_TEXT',
          input.matchMode ?? 'INCLUDES',
          input.surface ?? 'ALL',
          input.source ?? 'OPERATIONS',
          input.isActive ?? true,
        ],
      );
      return id;
    },
    async setTermActive(id: string, isActive: boolean): Promise<void> {
      await sandbox.admin.query(
        `UPDATE ${table('ModerationTerm')} SET "isActive" = $2, "updatedAt" = now() WHERE "id" = $1`,
        [id, isActive],
      );
    },
    async member(input: MemberInput): Promise<string> {
      const id = randomUUID();
      const email = `${id}@school.test`;
      await sandbox.admin.query(
        `INSERT INTO ${table('UserAccount')} ("id", "email", "emailNormalized", "kind", "deletedAt")
         VALUES ($1, $2, $2, $3::"UserAccountKind", CASE WHEN $4 THEN now() END)`,
        [id, email, input.kind ?? 'MEMBER', input.withdrawn ?? false],
      );
      await sandbox.admin.query(
        `INSERT INTO ${table('UserDisplayIdentity')} ("userId", "nickname", "nicknameNormalized", "updatedAt")
         VALUES ($1, $2, $3, now() - interval '30 days')`,
        [id, input.nickname, `${input.nickname}-${id}`],
      );
      return id;
    },
    /** A change of the nickname as the app writes it: the row's `updatedAt` moves; `nicknameChangedAt` may be empty. */
    async rename(userId: string, nickname: string): Promise<void> {
      await sandbox.admin.query(
        `UPDATE ${table('UserDisplayIdentity')} SET "nickname" = $2, "nicknameChangedAt" = NULL, "updatedAt" = now()
         WHERE "userId" = $1`,
        [userId, nickname],
      );
    },
    /** Every review item of a member, oldest first. */
    async items(userId: string): Promise<ReviewItem[]> {
      const { rows } = await sandbox.admin.query<ReviewItem>(
        `SELECT "id", "status", "closedAt", "operatorAuditEventId", "dismissedTermIds" FROM ${table('NicknameReviewItem')}
         WHERE "userId" = $1 ORDER BY "detectedAt", "closedAt" NULLS LAST, "id"`,
        [userId],
      );
      return rows;
    },
    async statuses(userId: string): Promise<string[]> {
      return (await this.items(userId)).map(({ status }) => status);
    },
    async clear(): Promise<void> {
      await sandbox.admin.query(`DELETE FROM ${table('NicknameReviewItem')}`);
      await sandbox.admin.query(`DELETE FROM ${table('UserAccount')}`);
      await sandbox.admin.query(`DELETE FROM ${table('ModerationTerm')}`);
    },
    async audits(action: string) {
      const { rows } = await sandbox.admin.query<{
        id: string;
        actorAccountId: string;
        targetType: string | null;
        targetId: string | null;
        result: string;
        reason: string | null;
        requestId: string | null;
        metadata: Record<string, unknown> | null;
      }>(
        `SELECT "id", "actorAccountId", "targetType", "targetId", "result", "reason", "requestId", "metadata"
         FROM ${table('AdminAuditEvent')} WHERE "action" = $1::"AdminAuditAction" ORDER BY "occurredAt", "id"`,
        [action],
      );
      return rows;
    },
  };
}

export type ModerationData = ReturnType<typeof moderationData>;
