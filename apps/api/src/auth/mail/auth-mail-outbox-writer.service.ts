import { Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import type { LegalDocumentKind } from '@repo/legal-contract';
import { AuthMailEnvelopeWriter } from './auth-mail-envelope-writer.service.js';
import { AuthMailOutboxRepository } from './auth-mail-outbox.repository.js';

const PASSWORD_CHANGED_MAIL_EXPIRY_MS = 24 * 60 * 60 * 1_000;
// Revision notice mails become available five per second. The dispatcher claims in availableAt order, so
// a version's notice mails, queued at once, leave room for verification mails and stay under the SES rate.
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
   * Queues the revision notice of one legal version to every member (a User row not deleted) in the
   * caller's transaction and returns how many it queued. Each outbox row names its member
   * (targetUserId), so the rows are the list of who the notice went to.
   */
  async appendLegalRevisionNotices(
    tx: Prisma.TransactionClient,
    notice: LegalRevisionNoticeOutboxInput,
    now: Date,
  ): Promise<number> {
    const members = await tx.user.findMany({
      where: { deletedAt: null },
      select: { id: true, email: true },
      orderBy: { id: 'asc' },
    });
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
          now.getTime() + Math.floor(index / LEGAL_REVISION_NOTICE_MAILS_PER_SECOND) * 1_000,
        ),
      })),
      expiresAt: notice.expiresAt,
    });
    return members.length;
  }
}
