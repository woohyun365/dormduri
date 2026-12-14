import type { Campus, Gender } from '@repo/database/enums';
import { findMemberWithIdentities } from '../../members/context/member-context.reader.js';
import { seasonParticipantsErrors } from '../errors/season-participants.errors.js';
import type { DbClient, SeasonParticipantUseCaseDeps } from './season-participant-use-case.deps.js';

export type VerifiedSeasonActionUser = {
  id: string;
  campus: Campus;
  gender: Gender;
  emailVerifiedAt: Date | null;
  deletedAt: Date | null;
  displayIdentity: {
    userId: string;
    nickname: string;
    nicknameNormalized: string;
  } | null;
  academicIdentity: {
    userId: string;
    collegeCode: string;
    birthYear: number;
  } | null;
};

export async function getVerifiedUserForSeasonAction(
  deps: SeasonParticipantUseCaseDeps,
  userId: string,
  client: DbClient = deps.prisma,
): Promise<VerifiedSeasonActionUser> {
  const user = await findMemberWithIdentities(client, userId);

  if (!user || !user.emailVerifiedAt || user.deletedAt) {
    throw seasonParticipantsErrors.registrationNotAllowed();
  }

  return user;
}
