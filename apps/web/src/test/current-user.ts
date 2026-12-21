import type { CurrentUserResponse } from '@repo/shared/current-user';

/** A signed-in member's own values as GET /api/users/me answers them; each part can be given its own values. */
export function makeCurrentUser({
  user,
  displayIdentity,
  academicIdentity,
  capabilities,
}: {
  user?: Partial<CurrentUserResponse['user']>;
  displayIdentity?: Partial<CurrentUserResponse['displayIdentity']>;
  academicIdentity?: Partial<CurrentUserResponse['academicIdentity']>;
  capabilities?: Partial<CurrentUserResponse['capabilities']>;
} = {}): CurrentUserResponse {
  return {
    user: {
      id: 'user-1',
      email: 'member@example.com',
      nickname: '곰두리',
      gender: 'F',
      campus: 'CHUNCHEON',
      ...user,
    },
    displayIdentity: {
      userId: 'user-1',
      nickname: '곰두리',
      nicknameSource: 'USER_DISPLAY_IDENTITY',
      nicknameChangedAt: null,
      ...displayIdentity,
    },
    academicIdentity: { collegeCode: 'CHUNCHEON_IT', birthYear: 2004, ...academicIdentity },
    seasonProfile: {
      hasCurrentSeason: false,
      hasParticipantRow: false,
      intent: null,
      registered: false,
      profileExists: false,
      profileState: 'NONE',
      completion: {
        profileCompletionRequired: false,
        dormitorySelectionRequired: false,
        registrationUnavailable: true,
        registrationUnavailableReasons: ['NO_CURRENT_SEASON'],
      },
      draftWritable: false,
      canSelectDormitory: false,
      canFinalizeRegistration: false,
    },
    selection: { state: 'UNASSIGNED', dormitoryId: null, source: 'SEASON_PARTICIPANT' },
    match: { hasActiveMatch: false, activeMatch: null },
    capabilities: {
      canEnterRoommateSearch: false,
      canCreateOrUpdateSeasonProfileDraft: false,
      canSelectDormitory: false,
      canFinalizeSeasonRegistration: false,
      canEditDisplayIdentity: true,
      displayIdentityEditUnavailableReasons: [],
      canEditAcademicIdentity: true,
      academicIdentityEditUnavailableReasons: [],
      canBookmark: false,
      canRequestMatch: false,
      canStartChat: false,
      ...capabilities,
    },
    onboarding: { dismissedNotices: [] },
    serviceState: { campusOperated: true, seasonState: null },
  };
}
