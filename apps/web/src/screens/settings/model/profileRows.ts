import type {
  AcademicIdentityEditUnavailableReason,
  ProfileBasicsEditBlock,
} from '@repo/account-contract';
import type { RowLock } from '../../ui/model/lockedRow';
import { profileCopy } from './settingsCopy';
import { monthDay, type SettingsRow } from './settingsRows';
import { mePaths } from './settingsPaths';

/** Whether the nickname can change now (PM-R12 season lock, PM-R21 once in 30 days); `until` is a YYYY-MM-DD day. */
export type NicknameLock =
  | { readonly kind: 'open' }
  | { readonly kind: 'cooldown'; readonly until: string }
  | { readonly kind: 'season' };

function nicknameLock(lock: NicknameLock): RowLock | undefined {
  const { locks } = profileCopy;
  if (lock.kind === 'season') return { reason: locks.season };
  if (lock.kind === 'cooldown') return { reason: locks.nicknameCooldown(monthDay(lock.until)) };
  return undefined;
}

/** A birth year as the pages word it. */
export function birthYearText(year: number): string {
  return profileCopy.birthYear(year);
}

/** Why the member cannot correct a value now, by the read or by the refusal of a save. */
export type CorrectionBlock = AcademicIdentityEditUnavailableReason | ProfileBasicsEditBlock;

/** The account-level profile (PM-R1~R5) as the page shows it; the route turns codes into the catalog's names. */
export type ProfileAccount = {
  readonly nickname: string;
  readonly nicknameLock: NicknameLock;
  readonly campus: string;
  readonly gender: string;
  readonly college: string;
  readonly birthYear: number;
  /** null: the member can correct it now. */
  readonly collegeBlock: CorrectionBlock | null;
  readonly birthYearBlock: CorrectionBlock | null;
  /** Left out while it is not read: the member has no chance to correct these two until the service says so. */
  readonly campusBlock?: CorrectionBlock | null;
  readonly genderBlock?: CorrectionBlock | null;
};

export type ProfileSection = {
  readonly key: 'display' | 'academic';
  readonly heading: string;
  readonly rows: readonly SettingsRow[];
};

function correctionLock(block: CorrectionBlock | null | undefined): RowLock | undefined {
  const { locks } = profileCopy;
  switch (block) {
    case 'CURRENT_SEASON_REGISTRATION_LOCK':
      return { reason: locks.season };
    case 'BIRTH_YEAR_LOCKED_AFTER_REGISTRATION':
    case 'OPERATOR_GRANT_REQUIRED':
      return { reason: locks.support, ask: true };
    case 'COLLEGE_CHANGE_ALLOWANCE_EXHAUSTED':
      return { reason: locks.collegeUsed, ask: true };
    case 'ACADEMIC_CORRECTION_CYCLE_UNAVAILABLE':
      return { reason: locks.noCycle };
    default:
      return undefined;
  }
}

/** A row opens its page, or says why the value cannot change. */
const wayOf = (href: string, lock: RowLock | undefined) => (lock ? { lock } : { href });

// The page's sections: the name others see (the nickname, its own page), then the school and basic values. The
// campus and the gender open their page only with a chance an operator opened (PM-R171), and say to ask for one until the
// service tells of it, also while it is read. The nickname, the college and the birth year open their page while the
// policy allows it (PM-R12, PM-R21, PM-R50~R54) and otherwise say why not (Owner 2026-12-29). The season profile is not
// here (Owner 2026-12-16). While the account is read the values are null, and after that failed (null) they are left out:
// the rows open their pages, which say themselves why a value cannot change.
export function profileSections(
  account: ProfileAccount | 'reading' | null,
): readonly ProfileSection[] {
  const { rows, sections } = profileCopy;
  const member = account === 'reading' ? null : account;
  const read = <T>(draw: (values: ProfileAccount) => T): T | null | undefined =>
    member ? draw(member) : account === null ? undefined : null;
  const basicsLock = (block: CorrectionBlock | null | undefined) =>
    correctionLock(block === undefined ? 'OPERATOR_GRANT_REQUIRED' : block);
  return [
    {
      key: 'display',
      heading: sections.display,
      rows: [
        {
          key: 'nickname',
          label: rows.nickname,
          value: read((values) => values.nickname),
          ...wayOf(mePaths.nickname, member ? nicknameLock(member.nicknameLock) : undefined),
        },
      ],
    },
    {
      key: 'academic',
      heading: sections.academic,
      rows: [
        {
          key: 'campus',
          label: rows.campus,
          value: read((values) => values.campus),
          ...wayOf(mePaths.campus, basicsLock(member?.campusBlock)),
        },
        {
          key: 'gender',
          label: rows.gender,
          value: read((values) => values.gender),
          ...wayOf(mePaths.gender, basicsLock(member?.genderBlock)),
        },
        {
          key: 'college',
          label: rows.college,
          value: read((values) => values.college),
          ...wayOf(mePaths.college, correctionLock(member?.collegeBlock)),
        },
        {
          key: 'birthYear',
          label: rows.birthYear,
          value: read((values) => birthYearText(values.birthYear)),
          ...wayOf(mePaths.birthYear, correctionLock(member?.birthYearBlock)),
        },
      ],
    },
  ];
}
