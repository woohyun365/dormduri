import { Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import type { LegalDocumentKind } from '@repo/legal-contract';
import { AuthMailEnvelopeWriter } from './auth-mail-envelope-writer.service.js';
import { AuthMailOutboxRepository } from './auth-mail-outbox.repository.js';
import { activeMemberAccountWhere } from '../../accounts/records/account-records.reader.js';

const PASSWORD_CHANGED_MAIL_EXPIRY_MS = 24 * 60 * 60 * 1_000;
// Revision notice mails become available five per second, counted over every notice still queued: a
// version's mails start the second after the last queued notice mail, so versions noticed by one sweep do
// not add up their rates. The dispatcher claims up to its batch size each tick (8 a second by default) and takes
// every other mail before a revision notice, so a verification mail queued meanwhile does not wait behind them.
const LEGAL_REVISION_NOTICE_MAILS_PER_SECOND = 5;

export type LegalRevisionNoticeOutboxInput = {
  legalVersionId: string;
  documentKind: LegalDocumentKind;
  /** Effective date, YYYY-MM-DD (KST). */
  appliesFrom: string;
  changeSummary: string;
  /** The effective instant; the dispatcher supersedes a mail still queued then. */
  expiresAt: Date;
};

@Injectable()
export class AuthMailOutboxWriter {
  constructor(
    private readonly envelopeWriter: AuthMailEnvelopeWriter,
    private readonly repository: AuthMailOutboxRepository,
  ) {}

  async appendPasswordChanged(
    tx: Prisma.TransactionClient,
    input: { targetUserId: string; email: string; now: Date },
  ): Promise<void> {
    const envelope = this.envelopeWriter.encrypt({
      schemaVersion: 1,
      mailKind: 'PASSWORD_CHANGED',
      email: input.email,
    });
    await this.repository.appendPasswordChanged(tx, {
      targetUserId: input.targetUserId,
      envelope,
      now: input.now,
      expiresAt: new Date(input.now.getTime() + PASSWORD_CHANGED_MAIL_EXPIRY_MS),
    });
  }

  /**
   * Queues the revision notice of one legal version to every active member (an account not deleted and of
   * kind MEMBER; synthetic accounts get none, D-ADB10) in the caller's transaction and returns how many it
   * queued. Each outbox row names its member (targetUserId), so the rows are the list of who the notice
   * went to.
   */
  async appendLegalRevisionNotices(
    tx: Prisma.TransactionClient,
    notice: LegalRevisionNoticeOutboxInput,
    now: Date,
  ): Promise<number> {
    const members = await tx.userAccount.findMany({
      where: activeMemberAccountWhere,
      select: { id: true, email: true },
      orderBy: { id: 'asc' },
    });
    const lastQueuedAt = await this.repository.findLastQueuedLegalRevisionNoticeAt(tx, now);
    const startsAt = lastQueuedAt ? lastQueuedAt.getTime() + 1_000 : now.getTime();
    await this.repository.appendLegalRevisionNotices(tx, {
      mails: members.map((member, index) => ({
        targetUserId: member.id,
        envelope: this.envelopeWriter.encrypt({
          schemaVersion: 1,
          mailKind: 'LEGAL_REVISION_NOTICE',
          email: member.email,
          legalVersionId: notice.legalVersionId,
          documentKind: notice.documentKind,
          appliesFrom: notice.appliesFrom,
          changeSummary: notice.changeSummary,
        }),
        availableAt: new Date(
          startsAt + Math.floor(index / LEGAL_REVISION_NOTICE_MAILS_PER_SECOND) * 1_000,
        ),
      })),
      expiresAt: notice.expiresAt,
    });
    return members.length;
  }
}
