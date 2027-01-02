import { Injectable } from '@nestjs/common';
import { formatKstDate, toDateColumn } from '#platform/time/kst-date.js';
import {
  UnregisteredParticipationRegistry,
  type UnregisteredParticipationPort,
} from '#user/profiles/ports/unregistered-participation.port.js';

type FollowGender = UnregisteredParticipationPort['followGender'];

/**
 * A participation is made with the gender the member has then, before any registration. When the member corrects the gender,
 * a participation of a season that has not ended and was never registered takes the new one, and its building is picked anew
 * (docs/policies/profile-model.md PM-R172). One that was registered, and a past season, keep what they were made with.
 */
export const followGenderTx: FollowGender = async (tx, { userId, gender, now }) => {
  await tx.seasonParticipant.updateMany({
    where: {
      userId,
      registeredAt: null,
      genderSnapshot: { not: gender },
      season: { seasonEndDate: { gte: toDateColumn(formatKstDate(now)) } },
    },
    data: {
      genderSnapshot: gender,
      dormitoryId: null,
      dormitorySelectionState: 'NOT_SELECTED',
    },
  });
};

@Injectable()
export class UnregisteredParticipationWriter implements UnregisteredParticipationPort {
  followGender = followGenderTx;
}

@Injectable()
export class UnregisteredParticipationRegistration {
  constructor(
    registry: UnregisteredParticipationRegistry,
    writer: UnregisteredParticipationWriter,
  ) {
    registry.register(writer);
  }
}
