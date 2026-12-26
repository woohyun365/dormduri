import type { AcademicIdentityEditUnavailableReason } from '@repo/account-contract';
import { profileCopy } from './settingsCopy';
import { monthDay, type SettingsRow } from './settingsRows';
import { mePaths } from './settingsPaths';

/** Whether the nickname can change now (PM-R12 season lock, PM-R21 once in 30 days); `until` is a YYYY-MM-DD day. */
export type NicknameLock =
  | { readonly kind: 'open' }
  | { readonly kind: 'cooldown'; readonly until: string }
  | { readonly kind: 'season' };

export function nicknameNote(lock: NicknameLock): string {
  const notes = profileCopy.notes;
  if (lock.kind === 'season') return notes.nicknameSeason;
  if (lock.kind === 'cooldown') return notes.nicknameCooldown(monthDay(lock.until));
  return notes.nicknameOpen;
}

/** A birth year as the pages word it. */
export function birthYearText(year: number): string {
  return profileCopy.birthYear(year);
}

/**
 * Why an academic value cannot change by the member now. The read names the season lock only; the others come as the
 * refusal of a save (Owner 2026-12-21), and a read that names them early shows them on the row.
 */
export type AcademicEditBlock = AcademicIdentityEditUnavailableReason;

/** The account-level profile (PM-R1~R5) as the page shows it; the route turns codes into the catalog's names. */
export type ProfileAccount = {
  readonly nickname: string;
  readonly nicknameLock: NicknameLock;
  readonly campus: string;
  readonly gender: string;
  readonly college: string;
  readonly birthYear: number;
  /** null: the member can correct it now. */
  readonly collegeBlock: AcademicEditBlock | null;
  readonly birthYearBlock: AcademicEditBlock | null;
};

export type ProfileSection = {
  readonly key: 'display' | 'academic';
  readonly heading: string;
  readonly rows: readonly SettingsRow[];
};

function blockNote(block: AcademicEditBlock): string {
  const notes = profileCopy.notes;
  if (block === 'CURRENT_SEASON_REGISTRATION_LOCK') return notes.registrationLock;
  if (block === 'BIRTH_YEAR_LOCKED_AFTER_REGISTRATION') return notes.birthYearLocked;
  if (block === 'COLLEGE_CHANGE_ALLOWANCE_EXHAUSTED') return notes.collegeExhausted;
  return notes.cycleUnavailable;
}

// The page's sections: the name others see (the nickname, its own page), then the school and basic values. Campus
// changes only on the operator's side (PM-R32) and gender has no page to change it, so both point to the help center;
// college and birth year open their correction page while the
// policy allows it (PM-R50~R54) and otherwise say why not. The season profile is not here (Owner 2026-12-16). While the
// account is read the values and what depends on them are null, and after that failed (null) they are left out: the
// rows open their pages, which say themselves why a value cannot change.
export function profileSections(
  account: ProfileAccount | 'reading' | null,
): readonly ProfileSection[] {
  const { rows, sections, notes } = profileCopy;
  const member = account === 'reading' ? null : account;
  const read = <T>(draw: (values: ProfileAccount) => T): T | null | undefined =>
    member ? draw(member) : account === null ? undefined : null;
  return [
    {
      key: 'display',
      heading: sections.display,
      rows: [
        {
          key: 'nickname',
          label: rows.nickname,
          href: mePaths.nickname,
          value: read((values) => values.nickname),
          note: read((values) => nicknameNote(values.nicknameLock)),
          usualNote: notes.nicknameOpen,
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
          note: notes.askSupport,
        },
        {
          key: 'gender',
          label: rows.gender,
          value: read((values) => values.gender),
          note: notes.askSupport,
        },
        {
          key: 'college',
          label: rows.college,
          href: member?.collegeBlock ? undefined : mePaths.college,
          value: read((values) => values.college),
          note: read(({ collegeBlock }) =>
            collegeBlock ? blockNote(collegeBlock) : notes.collegeOpen,
          ),
          usualNote: notes.collegeOpen,
        },
        {
          key: 'birthYear',
          label: rows.birthYear,
          href: member?.birthYearBlock ? undefined : mePaths.birthYear,
          value: read((values) => birthYearText(values.birthYear)),
          note: read(({ birthYearBlock }) =>
            birthYearBlock ? blockNote(birthYearBlock) : notes.birthYearOpen,
          ),
          usualNote: notes.birthYearOpen,
        },
      ],
    },
  ];
}
