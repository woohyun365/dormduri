import type { Prisma } from '@repo/database/client';
import { lifestyleColumnSelect } from '../../../season-participants/lifestyle/lifestyle-persistence.mapper.js';
import { memberStateRelationSelect } from '../../../members/relations/member-relation.fragments.js';

export const matchRequestSummarySelect = {
  id: true,
  seasonId: true,
  requesterParticipantId: true,
  receiverParticipantId: true,
  status: true,
  note: true,
  noteHiddenAt: true,
  createdAt: true,
  expiresAt: true,
  terminalAt: true,
  acceptedAt: true,
  terminalReason: true,
  requesterParticipant: {
    select: {
      userId: true,
      registeredAt: true,
      dormitoryId: true,
      dormitorySelectionState: true,
      participationIntent: true,
      participantStatus: true,
      declinedAt: true,
      withdrawnAt: true,
      hiddenByAdminAt: true,
      deactivatedAt: true,
      user: memberStateRelationSelect,
      profile: {
        select: {
          nicknameSnapshot: true,
          intro: true,
          introHiddenAt: true,
          ...lifestyleColumnSelect,
        },
      },
    },
  },
  receiverParticipant: {
    select: {
      userId: true,
      registeredAt: true,
      dormitoryId: true,
      dormitorySelectionState: true,
      participationIntent: true,
      participantStatus: true,
      declinedAt: true,
      withdrawnAt: true,
      hiddenByAdminAt: true,
      deactivatedAt: true,
      user: memberStateRelationSelect,
      profile: {
        select: {
          nicknameSnapshot: true,
          intro: true,
          introHiddenAt: true,
          ...lifestyleColumnSelect,
        },
      },
    },
  },
} as const satisfies Prisma.MatchRequestSelect;

export type MatchRequestRecord = Prisma.MatchRequestGetPayload<{
  select: typeof matchRequestSummarySelect;
}>;
