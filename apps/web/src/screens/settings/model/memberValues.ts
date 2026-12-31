import type { AuthSessionDevice, RecoveryEmailStatusResponse } from '@repo/account-contract';
import { getCollegeCatalog, type Campus, type CollegeCode } from '@repo/profile-contract';
import type { CurrentUserResponse } from '@repo/shared/current-user';
import { CAMPUS_NAMES, GENDER_OPTIONS } from '../../ui/model/academicOptions';
import type { AcademicEditBlock, NicknameLock, ProfileAccount } from './profileRows';
import type { SettingsAccount } from './settingsRows';

const NICKNAME_COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000;
const koreanDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** The Korean day (YYYY-MM-DD) a nickname changed at `changedAt` can change again (PM-R21: 30 days). */
export function nextNicknameChange(changedAt: string): string {
  return koreanDay.format(new Date(new Date(changedAt).getTime() + NICKNAME_COOLDOWN_MS));
}

/** The season lock first: it holds the nickname even after the 30 days passed. */
export function nicknameLock({
  capabilities,
  displayIdentity,
}: Pick<CurrentUserResponse, 'capabilities' | 'displayIdentity'>): NicknameLock {
  const reasons = capabilities.displayIdentityEditUnavailableReasons;
  if (reasons.includes('CURRENT_SEASON_REGISTRATION_LOCK')) return { kind: 'season' };
  if (reasons.includes('NICKNAME_COOLDOWN_ACTIVE') && displayIdentity.nicknameChangedAt) {
    return { kind: 'cooldown', until: nextNicknameChange(displayIdentity.nicknameChangedAt) };
  }
  return { kind: 'open' };
}

const collegeBlocks: readonly AcademicEditBlock[] = [
  'CURRENT_SEASON_REGISTRATION_LOCK',
  'COLLEGE_CHANGE_ALLOWANCE_EXHAUSTED',
  'ACADEMIC_CORRECTION_CYCLE_UNAVAILABLE',
];
const birthYearBlocks: readonly AcademicEditBlock[] = [
  'CURRENT_SEASON_REGISTRATION_LOCK',
  'BIRTH_YEAR_LOCKED_AFTER_REGISTRATION',
];

/** Why the member cannot correct the value now, as far as the read says; null when it names no reason for it. */
export function academicBlock(
  field: 'college' | 'birthYear',
  { capabilities }: Pick<CurrentUserResponse, 'capabilities'>,
): AcademicEditBlock | null {
  const reasons = capabilities.academicIdentityEditUnavailableReasons;
  const blocks = field === 'college' ? collegeBlocks : birthYearBlocks;
  return blocks.find((block) => reasons.includes(block)) ?? null;
}

/** The college's name; one no longer open to pick still has its name in the catalog. */
export function collegeName(campus: Campus, code: CollegeCode): string {
  return getCollegeCatalog(campus).find((college) => college.code === code)?.nameKo ?? code;
}

/** The hub's values; the recovery address and the devices come from their own reads, and are left out when those failed. */
export function toSettingsAccount(
  { user }: CurrentUserResponse,
  recovery?: RecoveryEmailStatusResponse | 'loading',
  devices?: readonly AuthSessionDevice[] | 'loading',
): SettingsAccount {
  return {
    email: user.email,
    ...(recovery ? { recoveryEmail: toRecoveryEmail(recovery) } : {}),
    ...(devices ? { devices: toDevices(devices) } : {}),
  };
}

function toRecoveryEmail(recovery: RecoveryEmailStatusResponse | 'loading') {
  if (recovery === 'loading') return recovery;
  return recovery.status === 'REGISTERED'
    ? ({ kind: 'registered', address: recovery.email } as const)
    : ({ kind: 'none' } as const);
}

function toDevices(devices: readonly AuthSessionDevice[] | 'loading') {
  if (devices === 'loading') return devices;
  return { count: devices.length, current: devices.find(({ current }) => current)?.deviceName };
}

export function toMeSummary({ user, displayIdentity, academicIdentity }: CurrentUserResponse) {
  return {
    nickname: displayIdentity.nickname,
    campus: CAMPUS_NAMES[user.campus],
    college: collegeName(user.campus, academicIdentity.collegeCode),
  };
}

export function toProfileAccount(member: CurrentUserResponse): ProfileAccount {
  const { gender } = member.user;
  return {
    ...toMeSummary(member),
    nicknameLock: nicknameLock(member),
    gender: GENDER_OPTIONS.find((option) => option.value === gender)?.label ?? gender,
    birthYear: member.academicIdentity.birthYear,
    collegeBlock: academicBlock('college', member),
    birthYearBlock: academicBlock('birthYear', member),
  };
}
