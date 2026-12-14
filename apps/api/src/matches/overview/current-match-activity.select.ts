import type { Prisma } from '@repo/database/client';
import { matchRequestSummarySelect } from '../requests/persistence/match-request.select.js';
import { memberStateRelationSelect } from '../../members/relations/member-relation.fragments.js';

export const matchOverviewRequestSelect = {
  ...matchRequestSummarySelect,
  systemCancellationActiveMatchId: true,
  systemCancellationActiveMatch: {
    select: {
      participantAId: true,
      participantBId: true,
    },
  },
} as const satisfies Prisma.MatchRequestSelect;

export const currentActivityActiveMatchSelect = {
  id: true,
  participantAId: true,
  participantBId: true,
  status: true,
  startedAt: true,
  endedAt: true,
  endReason: true,
  createdFromRequestId: true,
  createdFromRequest: {
    select: {
      requesterParticipantId: true,
    },
  },
  participantA: {
    select: {
      user: memberStateRelationSelect,
      profile: { select: { nicknameSnapshot: true } },
    },
  },
  participantB: {
    select: {
      user: memberStateRelationSelect,
      profile: { select: { nicknameSnapshot: true } },
    },
  },
} as const satisfies Prisma.ActiveMatchSelect;

export type MatchOverviewRequestRecord = Prisma.MatchRequestGetPayload<{
  select: typeof matchOverviewRequestSelect;
}>;

export type CurrentActivityActiveMatchRecord = Prisma.ActiveMatchGetPayload<{
  select: typeof currentActivityActiveMatchSelect;
}>;
