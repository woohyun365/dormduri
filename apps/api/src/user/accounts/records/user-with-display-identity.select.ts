import { SERVICE_INTRO_NOTICE_KEY } from '@repo/shared/current-user';

const userDisplayIdentitySelect = {
  userId: true,
  nickname: true,
  nicknameNormalized: true,
  nicknameChangedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

const userAcademicIdentitySelect = {
  userId: true,
  collegeCode: true,
  birthYear: true,
  createdAt: true,
  updatedAt: true,
} as const;

const userDismissedNoticeSelect = {
  noticeKey: true,
  dismissedAt: true,
} as const;

export function buildUserWithDisplayIdentitySelect() {
  return {
    id: true,
    email: true,
    emailVerifiedAt: true,
    deletedAt: true,
    profileBasics: {
      select: { gender: true, campus: true },
    },
    displayIdentity: {
      select: userDisplayIdentitySelect,
    },
    academicIdentity: {
      select: userAcademicIdentitySelect,
    },
    dismissedNotices: {
      where: { noticeKey: SERVICE_INTRO_NOTICE_KEY },
      take: 1,
      select: userDismissedNoticeSelect,
    },
  } as const;
}

export interface UserDisplayIdentityRecord {
  userId: string;
  nickname: string;
  nicknameNormalized: string;
  nicknameChangedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface UserAcademicIdentityRecord {
  userId: string;
  collegeCode: string;
  birthYear: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface UserDismissedNoticeRecord {
  noticeKey: string;
  dismissedAt: Date;
}

export interface UserWithDisplayIdentityQueryRecord {
  id: string;
  email: string;
  emailVerifiedAt: Date | null;
  deletedAt: Date | null;
  profileBasics: {
    gender: 'M' | 'F';
    campus: 'CHUNCHEON' | 'SAMCHEOK' | 'DOGYE';
  } | null;
  displayIdentity: UserDisplayIdentityRecord | null;
  academicIdentity: UserAcademicIdentityRecord | null;
  dismissedNotices: UserDismissedNoticeRecord[];
}

export interface UserWithDisplayIdentityRecord {
  id: string;
  email: string;
  emailVerifiedAt: Date | null;
  deletedAt: Date | null;
  gender: 'M' | 'F';
  campus: 'CHUNCHEON' | 'SAMCHEOK' | 'DOGYE';
  displayIdentity: UserDisplayIdentityRecord | null;
  academicIdentity: UserAcademicIdentityRecord | null;
  dismissedNotices: UserDismissedNoticeRecord[];
}

// Flattens the profile basics (profiles-owned table) into the account projection. Every account gets its profile
// basics in the transaction that creates it and loses them in the account deletion transaction, so a row without
// them (a withdrawn account) reads as missing.
export function mapUserWithDisplayIdentityProjection(
  user: UserWithDisplayIdentityQueryRecord,
): UserWithDisplayIdentityRecord | null {
  if (!user.profileBasics) {
    return null;
  }
  return {
    id: user.id,
    email: user.email,
    emailVerifiedAt: user.emailVerifiedAt,
    deletedAt: user.deletedAt,
    gender: user.profileBasics.gender,
    campus: user.profileBasics.campus,
    displayIdentity: user.displayIdentity,
    academicIdentity: user.academicIdentity,
    dismissedNotices: user.dismissedNotices,
  };
}
