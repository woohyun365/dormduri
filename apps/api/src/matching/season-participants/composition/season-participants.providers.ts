import type { Provider } from '@nestjs/common';
import {
  CHAT_THREAD_WITHDRAWAL_PORT,
  type ChatThreadWithdrawalPort,
} from '../../chat/application/ports/chat-thread-withdrawal.port.js';
import {
  DORMITORY_SELECTION_CATALOG_PORT,
  type DormitorySelectionCatalogPort,
} from '../../dormitories/selection-catalog/dormitory-selection-catalog.port.js';
import {
  MATCH_PARTICIPANT_WITHDRAWAL_PORT,
  type MatchParticipantWithdrawalPort,
} from '../../matches/application/ports/match-participant-withdrawal.port.js';
import { PrismaService } from '#platform/database/prisma.service.js';
import {
  SEASON_CONTEXT_PORT,
  type SeasonContextPort,
} from '../../seasons/ports/season-context.port.js';
import { AccountDeletionSeasonQuery } from '../account-deletion/account-deletion-season.query.js';
import { SeasonParticipantAccountDeletionRegistration } from '../account-deletion/account-deletion.registration.js';
import { CurrentSeasonParticipationViewQuery } from '../application/current-season-participation-view.query.js';
import {
  SEASON_PARTICIPANT_PUBLIC_TARGET_OWNER,
  SEASON_PARTICIPANT_SOURCE_OWNER,
  SEASON_PARTICIPANT_WRITE_OWNER,
} from '../application/season-participant-use-case.tokens.js';
import { createSeasonParticipantWriteOwner } from '../application/season-participant-write-owner.js';
import { SeasonParticipantsService } from '../application/season-participants.service.js';
import { CurrentSeasonParticipantContextGuard } from '../context/current-season-participant-context.guard.js';
import { CurrentSeasonParticipantContextResolver } from '../context/current-season-participant-context.resolver.js';
import {
  SeasonIdentityEditLock,
  SeasonIdentityEditLockRegistration,
} from '../identity-lock/season-identity-edit-lock.js';
import { BlockParticipationQuery } from '../participants/block-participation.query.js';
import { BLOCK_PARTICIPATION_PORT } from '../ports/block-participation.port.js';
import { createSeasonParticipantSourceOwner } from '../participants/season-participant-source.policy.js';
import {
  UnregisteredParticipationRegistration,
  UnregisteredParticipationWriter,
} from '../participants/unregistered-participation.writer.js';
import { createSeasonParticipantPublicTargetOwner } from '../public-targets/registration-snapshot.query.js';
import { SeasonProfileIntroModerationAdapter } from '../profile-draft/adapters/season-profile-intro-moderation.adapter.js';

export const SEASON_PARTICIPANTS_PROVIDERS: Provider[] = [
  SeasonParticipantsService,
  CurrentSeasonParticipationViewQuery,
  CurrentSeasonParticipantContextResolver,
  CurrentSeasonParticipantContextGuard,
  SeasonProfileIntroModerationAdapter,
  SeasonIdentityEditLock,
  SeasonIdentityEditLockRegistration,
  UnregisteredParticipationWriter,
  UnregisteredParticipationRegistration,
  AccountDeletionSeasonQuery,
  SeasonParticipantAccountDeletionRegistration,
  { provide: BLOCK_PARTICIPATION_PORT, useClass: BlockParticipationQuery },
  {
    provide: SEASON_PARTICIPANT_WRITE_OWNER,
    useFactory: (
      prisma: PrismaService,
      seasonContextPort: SeasonContextPort,
      dormitorySelectionCatalog: DormitorySelectionCatalogPort,
      chatThreadWithdrawal: ChatThreadWithdrawalPort,
      matchParticipantWithdrawal: MatchParticipantWithdrawalPort,
      seasonProfileIntroModeration: SeasonProfileIntroModerationAdapter,
    ) =>
      createSeasonParticipantWriteOwner({
        prisma,
        seasonsService: seasonContextPort,
        dormitorySelectionCatalog,
        chatThreadWithdrawal,
        matchParticipantWithdrawal,
        seasonProfileIntroModeration,
      }),
    inject: [
      PrismaService,
      SEASON_CONTEXT_PORT,
      DORMITORY_SELECTION_CATALOG_PORT,
      CHAT_THREAD_WITHDRAWAL_PORT,
      MATCH_PARTICIPANT_WITHDRAWAL_PORT,
      SeasonProfileIntroModerationAdapter,
    ],
  },
  {
    provide: SEASON_PARTICIPANT_PUBLIC_TARGET_OWNER,
    useFactory: (prisma: PrismaService) => createSeasonParticipantPublicTargetOwner(prisma),
    inject: [PrismaService],
  },
  {
    provide: SEASON_PARTICIPANT_SOURCE_OWNER,
    useFactory: createSeasonParticipantSourceOwner,
  },
];
