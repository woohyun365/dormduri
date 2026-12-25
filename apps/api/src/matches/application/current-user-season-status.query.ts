import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../platform/database/prisma.service.js';
import {
  CurrentUserSeasonStatusRegistry,
  type CurrentUserSeasonStatus,
  type CurrentUserSeasonStatusInput,
  type CurrentUserSeasonStatusPort,
} from '../../profiles/ports/current-user-season-status.port.js';
import { CurrentSeasonParticipationViewQuery } from '../../season-participants/application/current-season-participation-view.query.js';
import { SeasonParticipantsService } from '../../season-participants/application/season-participants.service.js';
import {
  buildCurrentUserCapabilities,
  buildCurrentUserCapabilityInput,
} from '../../season-participants/capabilities/index.js';
import {
  canCurrentDormitoryMatch,
  isIdentityLockedByRegistration,
} from '../../season-participants/policies/index.js';
import { toOperatedDormitoryIdSet } from '../../season-participants/public-target-policy/index.js';
import {
  SEASON_CONTEXT_PORT,
  type SeasonContextPort,
} from '../../seasons/ports/season-context.port.js';
import { resolveCampusServiceState } from '../../seasons/runtime/campus-service-state.query.js';
import {
  MATCH_ACTIVE_VIEW_PORT,
  type MatchActiveViewPort,
} from './ports/match-active-view.port.js';

/** The season and matching part of the current-user screen, answered through the port profiles defines. */
@Injectable()
export class CurrentUserSeasonStatusQuery implements CurrentUserSeasonStatusPort {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(SEASON_CONTEXT_PORT)
    private readonly seasonContext: SeasonContextPort,
    private readonly participationView: CurrentSeasonParticipationViewQuery,
    private readonly seasonParticipants: SeasonParticipantsService,
    @Inject(MATCH_ACTIVE_VIEW_PORT)
    private readonly matchActiveView: MatchActiveViewPort,
  ) {}

  async getCurrentUserSeasonStatus({
    user,
    now,
  }: CurrentUserSeasonStatusInput): Promise<CurrentUserSeasonStatus> {
    const { campusOperated, seasonState, seasonContext } = await resolveCampusServiceState(
      this.prisma,
      this.seasonContext,
      user.campus,
      now,
    );
    const { participant, seasonProfile, selection } =
      await this.participationView.buildCurrentUserSeasonParticipationSegment({
        user,
        campusOperated,
        seasonState,
        seasonContext,
        now,
      });
    const activeMatch =
      participant && seasonContext
        ? await this.matchActiveView.getCurrentActiveMatchSummaryForParticipant(
            seasonContext,
            participant.id,
            now,
          )
        : null;
    const identityLockedBySeason = isIdentityLockedByRegistration({
      seasonState,
      participantRegistered: seasonProfile.registered,
    });

    const capabilities = buildCurrentUserCapabilities(
      buildCurrentUserCapabilityInput({
        campusOperated,
        seasonState,
        participant,
        registrationSnapshotExists: seasonProfile.registered,
        participantMatched: activeMatch !== null,
        seasonProfileComplete: participant
          ? this.seasonParticipants.validateSeasonProfileCompleteness(participant.profile).complete
          : false,
        selection: {
          dormitoryId: selection.dormitoryId,
          dormitorySelectionState: selection.state,
        },
        operatedDormitoryIds: seasonContext
          ? toOperatedDormitoryIdSet(seasonContext)
          : new Set<string>(),
        currentDormitoryCanMatch: seasonContext
          ? canCurrentDormitoryMatch(seasonContext, selection.dormitoryId, now)
          : false,
        // The nickname inputs change only the identity edit fields, which profiles builds itself.
        nicknameLockedBySeason: identityLockedBySeason,
        nicknameCooldownActive: false,
      }),
    );

    return {
      serviceState: { campusOperated, seasonState },
      seasonProfile,
      selection,
      activeMatch,
      identityLockedBySeason,
      capabilities: {
        canEnterRoommateSearch: capabilities.canEnterRoommateSearch,
        canCreateOrUpdateSeasonProfileDraft: capabilities.canCreateOrUpdateSeasonProfileDraft,
        canSelectDormitory: capabilities.canSelectDormitory,
        canFinalizeSeasonRegistration: capabilities.canFinalizeSeasonRegistration,
        canBookmark: capabilities.canBookmark,
        canRequestMatch: capabilities.canRequestMatch,
        canStartChat: capabilities.canStartChat,
      },
    };
  }
}

@Injectable()
export class CurrentUserSeasonStatusRegistration {
  constructor(registry: CurrentUserSeasonStatusRegistry, status: CurrentUserSeasonStatusQuery) {
    registry.register(status);
  }
}
