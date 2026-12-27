import { Injectable } from '@nestjs/common';
import type { LegalDocumentKind } from '@repo/legal-contract';
import { legalEffectiveInstant } from '@repo/legal-util';
import type { Prisma } from '@repo/database/client';
import { acquireTransactionAdvisoryLock } from '@repo/database/sql';
import { PrismaService } from '#platform/database/prisma.service.js';
import {
  findRevisionNoticeDueVersions,
  isLegalRevisionNoticeLive,
} from '../queries/legal-revision-notice.query.js';

/** What one version's revision notice mail says (the mail owner renders the name and address). */
export interface LegalRevisionNoticeMail {
  readonly legalVersionId: string;
  readonly documentKind: LegalDocumentKind;
  /** Effective date, YYYY-MM-DD (KST). */
  readonly appliesFrom: string;
  readonly changeSummary: string;
  /** The effective instant; a mail not sent by then is not sent. */
  readonly expiresAt: Date;
}

/**
 * Queues one notice mail per member in the caller's transaction and returns how many it queued. The
 * lifecycle sweep passes the auth mail outbox here, so legal does not import auth mail.
 */
export type LegalRevisionNoticeMailAppender = (
  tx: Prisma.TransactionClient,
  notice: LegalRevisionNoticeMail,
  now: Date,
) => Promise<number>;

// One version's notice is one transaction whose work grows with the member count (one outbox row per
// member). On a local PostgreSQL the time grew with the member count and 40,000 members passed Prisma's
// 5 s default; the transaction gets a minute.
export const LEGAL_REVISION_NOTICE_TRANSACTION_TIMEOUT_MS = 60_000;
const LEGAL_REVISION_NOTICE_TRANSACTION_RETRIES = 3;
// One queue for every version: the send times of a version follow the last mail queued for any of them.
const LEGAL_REVISION_NOTICE_LOCK = ['legal_revision_notice', 'queue'] as const;

export interface LegalRevisionNoticeSweepResult {
  /** Versions whose notice mails this run queued. */
  noticedVersions: number;
  /** Notice mails queued, summed over those versions. */
  queuedMails: number;
}

/**
 * The revision notice of approved significant versions (legal-basis LB-R10). Each due version
 * gets one serializable transaction that checks again that it has no notice row and is not withdrawn,
 * queues the mails and writes the row whose key is the version id, so two runs that overlap leave one
 * notice. The later run waits for the lock until the earlier one has committed: without it a conflict cancels
 * the later run again and again while the earlier one still writes its commit. Its snapshot is from before
 * the wait, so it meets one conflict, runs again, finds the row and queues nothing.
 */
@Injectable()
export class LegalRevisionNoticeCommand {
  constructor(private readonly prisma: PrismaService) {}

  async queueDueNotices(
    now: Date,
    append: LegalRevisionNoticeMailAppender,
  ): Promise<LegalRevisionNoticeSweepResult> {
    const result: LegalRevisionNoticeSweepResult = { noticedVersions: 0, queuedMails: 0 };
    for (const version of await findRevisionNoticeDueVersions(this.prisma, now)) {
      const queued = await this.prisma.runSerializableTransaction(
        async (tx) => {
          await tx.$queryRawTyped(acquireTransactionAdvisoryLock(...LEGAL_REVISION_NOTICE_LOCK));
          const noticed = await tx.legalRevisionNotice.findUnique({
            where: { legalVersionId: version.id },
            select: { legalVersionId: true },
          });
          if (noticed || !(await isLegalRevisionNoticeLive(tx, version.id))) {
            return null;
          }
          const appliesFrom = version.effectiveDate.toISOString().slice(0, 10);
          const recipientCount = await append(
            tx,
            {
              legalVersionId: version.id,
              documentKind: version.kind,
              appliesFrom,
              changeSummary: version.changeSummary,
              expiresAt: legalEffectiveInstant(appliesFrom),
            },
            now,
          );
          await tx.legalRevisionNotice.create({
            data: { legalVersionId: version.id, recipientCount, createdAt: now },
          });
          return recipientCount;
        },
        LEGAL_REVISION_NOTICE_TRANSACTION_RETRIES,
        { timeoutMs: LEGAL_REVISION_NOTICE_TRANSACTION_TIMEOUT_MS },
      );
      if (queued !== null) {
        result.noticedVersions += 1;
        result.queuedMails += queued;
      }
    }
    return result;
  }
}
