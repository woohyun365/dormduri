import { Inject, Injectable } from '@nestjs/common';
import type { ActiveMatchActionResponse } from '@repo/shared/match/contract';
import type { AuthenticatedUserContext } from '../../../platform/security/access/auth-actor-context.types.js';
import { PrismaService } from '../../../platform/database/prisma.service.js';
import { SeasonParticipantsService } from '../../../season-participants/application/season-participants.service.js';
import {
  SEASON_CONTEXT_PORT,
  type SeasonContextPort,
} from '../../../seasons/ports/season-context.port.js';
import { createMatchContextOwner } from '../../context/match-context.resolver.js';
import { toDetailedActiveMatchSummary } from '../presenters/active-match.presenter.js';
import { matchesErrors } from '../../errors/matches.errors.js';
import { ActiveMatchLifecycleEventWriter } from '../lifecycle-events/active-match-lifecycle-event.writer.js';
import { ActiveMatchRepository } from '../persistence/active-match.repository.js';

@Injectable()
export class CancelUnmatchRequestCommand {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(SEASON_CONTEXT_PORT)
    private readonly seasonsService: SeasonContextPort,
    private readonly seasonParticipantsService: SeasonParticipantsService,
    private readonly activeMatchRepository: ActiveMatchRepository,
    private readonly lifecycleEventWriter: ActiveMatchLifecycleEventWriter,
  ) {}

  private get contextOwner() {
    return createMatchContextOwner({
      prisma: this.prisma,
      seasonsService: this.seasonsService,
      seasonParticipantsService: this.seasonParticipantsService,
      requestTargetNotFound: () => matchesErrors.requestTargetNotFound(),
      requestSelfTargetNotAllowed: () => matchesErrors.requestSelfTargetNotAllowed(),
    });
  }

  async execute(
    authUser: AuthenticatedUserContext,
    activeMatchId: string,
  ): Promise<ActiveMatchActionResponse> {
    const now = await this.prisma.getDatabaseNow();
    const currentContext = await this.contextOwner.getCurrentMatchContext(authUser.id, now);

    if (!currentContext?.seasonContext || !currentContext.participant) {
      throw matchesErrors.unmatchRequestCancelNotAllowed();
    }

    const participantId = currentContext.participant.id;
    const seasonContext = currentContext.seasonContext;

    return this.prisma.runSerializableTransaction(async (tx) => {
      const { activeMatch: synchronizedActiveMatch, lockedAt } =
        await this.activeMatchRepository.loadValidatedActiveMatchForUnmatch(
          tx,
          activeMatchId,
          seasonContext,
        );
      const viewerPendingRequest = await this.activeMatchRepository.findViewerPendingUnmatchRequest(
        tx,
        synchronizedActiveMatch.id,
        participantId,
      );

      if (!viewerPendingRequest) {
        throw matchesErrors.unmatchRequestCancelNotAllowed();
      }

      const cancelledUnmatchRequest =
        await this.activeMatchRepository.cancelViewerPendingUnmatchRequest(
          tx,
          viewerPendingRequest.id,
          lockedAt,
        );

      await this.lifecycleEventWriter.recordUnmatchRequestCancelled(tx, {
        activeMatchId: synchronizedActiveMatch.id,
        actorUserId: authUser.id,
        sourceUnmatchRequestId: cancelledUnmatchRequest.id,
        occurredAt: lockedAt,
        metadata: {
          transitionOwner: 'match.unmatch.cancel',
          previousStatus: 'ACTIVE',
          nextStatus: 'ACTIVE',
          unmatchRequestStatus: cancelledUnmatchRequest.status,
        },
      });

      const refreshedActiveMatch = await this.activeMatchRepository.reloadActiveMatchOrThrow(
        tx,
        synchronizedActiveMatch.id,
      );

      return {
        activeMatch: toDetailedActiveMatchSummary(
          refreshedActiveMatch,
          participantId,
          seasonContext,
          lockedAt,
        ),
      };
    });
  }
}
