import { Injectable } from '@nestjs/common';
import {
  LegalAcceptanceAction,
  legalPendingConsentsResponseSchema,
  type LegalPendingConsentsResponse,
} from '@repo/legal-contract';
import { PrismaService } from '../../platform/database/prisma.service.js';
import { isPrismaKnownRequestError } from '../../platform/database/prisma-error.js';
import { legalErrors } from '../errors/legal.errors.js';
import { ReconsentCompletionRegistry } from '../ports/reconsent-completion.port.js';
import { toLegalDocumentResponse } from '../presenters/legal-document.presenter.js';
import {
  findPendingConsents,
  type PendingConsent,
} from '../queries/legal-reconsent-pending.query.js';

function toPendingResponse(pending: readonly PendingConsent[]): LegalPendingConsentsResponse {
  return legalPendingConsentsResponseSchema.parse({
    pending: pending.map(({ kind, current }) => ({
      kind,
      document: toLegalDocumentResponse(current),
    })),
  });
}

/** Reconsent for signed-up members (the screen belongs to the Auth axis, the request gate to auth access). */
@Injectable()
export class LegalReconsentCommand {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reconsentCompletion: ReconsentCompletionRegistry,
  ) {}

  async getPending(userId: string): Promise<LegalPendingConsentsResponse> {
    const now = await this.prisma.getDatabaseNow();
    return toPendingResponse(await findPendingConsents(this.prisma, userId, now));
  }

  /**
   * Records an AGREE for each named version. Every id must be the version in effect of a kind the
   * member owes, else nothing is written (fail-closed like signup acceptance). The pending check and
   * the insert run in one serializable transaction, and the unique (member, version) key turns a
   * concurrent duplicate into the same 409.
   */
  async record(
    userId: string,
    documentVersionIds: readonly string[],
  ): Promise<LegalPendingConsentsResponse> {
    const now = await this.prisma.getDatabaseNow();
    try {
      return await this.prisma.runSerializableTransaction(async (tx) => {
        const pending = await findPendingConsents(tx, userId, now);
        const requested = new Set(documentVersionIds);
        const accepted = pending.filter(({ current }) => requested.has(current.id));
        if (accepted.length !== requested.size) {
          throw legalErrors.consentStale();
        }
        await tx.legalAcceptanceRecord.createMany({
          data: accepted.map(({ kind, current }) => ({
            userId,
            documentVersionId: current.id,
            kind,
            action: LegalAcceptanceAction.AGREE,
            acceptedAt: now,
            source: 'RECONSENT',
          })),
        });
        const remaining = pending.filter((entry) => !accepted.includes(entry));
        if (remaining.length === 0) {
          // Nothing is owed any more: every session of the member leaves the reconsent gate now.
          await this.reconsentCompletion.completeReconsent(tx, userId);
        }
        return toPendingResponse(remaining);
      });
    } catch (error) {
      // A concurrent reconsent for the same version already recorded it.
      if (isPrismaKnownRequestError(error, 'P2002')) {
        throw legalErrors.consentStale();
      }
      throw error;
    }
  }
}
