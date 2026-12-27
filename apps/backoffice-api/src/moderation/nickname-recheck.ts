import { readMemberNicknamePage, readMemberNicknames } from '@repo/account-data-access';
import {
  findOpenNicknameReviewUserIds,
  nicknameJudge,
  readNicknameTermList,
  reconcileNicknameReviews,
  type NicknameJudge,
  type NicknameTermList,
} from '@repo/moderation-data-access';
import type { NicknameRecheck } from '@repo/shared/backoffice';
import { z } from 'zod';
import {
  adminActor,
  type AdminAuditWriter,
  type AuditActor,
} from '#operator/audit/admin-audit-writer.js';
import type { BackofficeRuntimePrisma } from '#platform/database/backoffice-prisma.js';
import { transactionNow } from '#platform/database/transaction-now.js';

const MEMBERS_PER_READ = 1_000;
/** How often a check starts again because the word list changed while it ran. */
const MAX_ROUNDS = 3;

const AUDIT_SELECT = { occurredAt: true, metadata: true } as const;
const countsSchema = z.object({
  checkedCount: z.number().int(),
  openedCount: z.number().int(),
  clearedCount: z.number().int(),
});

/**
 * Judges every member's nickname with the word list in use and brings the review list in line (community-safety.md). The
 * first part reads page by page outside a transaction. The second is one serializable transaction: it reads the word list
 * again, judges only the members the first part found and those with an open item, and writes the items and one audit
 * row. When the list changed in between the check starts again, so a recorded check always covers every member with the
 * list of its time.
 */
export class NicknameRecheckRunner {
  constructor(
    private readonly prisma: BackofficeRuntimePrisma,
    private readonly audit: AdminAuditWriter,
  ) {}

  async run(actor: AuditActor): Promise<NicknameRecheck> {
    for (let round = 1; round <= MAX_ROUNDS; round += 1) {
      const list = await readNicknameTermList(this.prisma);
      const judge = nicknameJudge(list);
      const scan = await this.scan(judge);
      const recheck = await this.apply(actor, list, judge, scan);
      if (recheck !== null) return recheck;
    }
    throw new Error(`the word list changed during each of ${MAX_ROUNDS} checks`);
  }

  /** The last check, or null before the first one. Its audit row is its only record. */
  async last(): Promise<NicknameRecheck | null> {
    const row = await this.prisma.adminAuditEvent.findFirst({
      where: { action: 'NICKNAME_RECHECK' },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      select: AUDIT_SELECT,
    });
    return row === null ? null : toRecheck(row);
  }

  private async scan(judge: NicknameJudge) {
    const foundUserIds: string[] = [];
    let checkedCount = 0;
    let afterUserId: string | null = null;
    for (;;) {
      const page = await readMemberNicknamePage(this.prisma, afterUserId, MEMBERS_PER_READ);
      checkedCount += page.length;
      for (const member of page) {
        if (judge(member).length > 0) foundUserIds.push(member.userId);
      }
      const last = page.at(-1);
      if (last === undefined || page.length < MEMBERS_PER_READ) {
        return { checkedCount, foundUserIds };
      }
      afterUserId = last.userId;
    }
  }

  private apply(
    actor: AuditActor,
    list: NicknameTermList,
    judge: NicknameJudge,
    scan: { readonly checkedCount: number; readonly foundUserIds: readonly string[] },
  ): Promise<NicknameRecheck | null> {
    return this.prisma.serializable(async (tx) => {
      const current = await readNicknameTermList(tx);
      if (current.version !== list.version) return null;
      const openUserIds = await findOpenNicknameReviewUserIds(tx);
      const members = await readMemberNicknames(tx, [
        ...new Set([...scan.foundUserIds, ...openUserIds]),
      ]);
      const counts = await reconcileNicknameReviews(
        tx,
        members,
        judge,
        openUserIds,
        await transactionNow(tx),
      );
      const auditId = await this.audit.record(tx, {
        ...adminActor(actor),
        action: 'NICKNAME_RECHECK',
        result: 'SUCCEEDED',
        metadata: { checkedCount: scan.checkedCount, ...counts },
      });
      return toRecheck(
        await tx.adminAuditEvent.findUniqueOrThrow({
          where: { id: auditId },
          select: AUDIT_SELECT,
        }),
      );
    });
  }
}

function toRecheck(row: {
  readonly occurredAt: Date;
  readonly metadata: unknown;
}): NicknameRecheck {
  return { checkedAt: row.occurredAt.toISOString(), ...countsSchema.parse(row.metadata) };
}
