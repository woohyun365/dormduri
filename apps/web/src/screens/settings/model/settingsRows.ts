import { accountPaths } from '../../ui/model/accountPaths';
import { settingsCopy } from './settingsCopy';
import { settingsPaths } from './settingsPaths';

/** The optional recovery address (GET /api/auth/recovery-email). */
export type RecoveryEmailState =
  { readonly kind: 'none' } | { readonly kind: 'registered'; readonly address: string };

/** What the hub reads about the member: the login address of GET /api/users/me and the recovery address. */
export type SettingsAccount = {
  readonly email: string;
  /** Its own read: its phase while it runs, left out after it failed. */
  readonly recoveryEmail?: RecoveryEmailState | 'loading' | 'slow';
};

export type SettingsRow = {
  readonly key: string;
  readonly label: string;
  /** A page the row opens; a row without one only shows its value. */
  readonly href?: string;
  /** The value now, read from the service; null keeps its place while it is read, absent without one. */
  readonly value?: string | null;
  /** A line about the row, or why it cannot change now; null while that is read. */
  readonly note?: string | null;
  /** The note most members have, whose room is kept while theirs is read. */
  readonly usualNote?: string;
  readonly tone?: 'danger';
};

/** Whether nothing of the row is still being read. */
export function isRead(row: SettingsRow): boolean {
  return row.value !== null && row.note !== null;
}

export type SettingsSectionKey = keyof typeof settingsCopy.sections;

export type SettingsSection = {
  readonly key: SettingsSectionKey;
  readonly heading: string;
  readonly rows: readonly SettingsRow[];
};

// 'YYYY-MM-DD' as '12월 30일'.
export function monthDay(day: string): string {
  const [, month, date] = day.split('-').map(Number);
  return `${month}월 ${date}일`;
}

function recoveryEmailValue(state: SettingsAccount['recoveryEmail']): string | null | undefined {
  if (!state) return undefined;
  if (state === 'loading' || state === 'slow') return null;
  return state.kind === 'registered' ? state.address : settingsCopy.values.recoveryNone;
}

// The hub's sections in order (Owner 2026-12-16): what the member signs in with, then the legal documents, then the
// service's own information. `account` is null after the read failed: every row still opens its page.
export function settingsSections(
  account: SettingsAccount | 'reading' | null,
): readonly SettingsSection[] {
  const reading = account === 'reading';
  const member = reading ? null : account;
  const { rows, sections } = settingsCopy;
  return [
    {
      key: 'account',
      heading: sections.account,
      rows: [
        { key: 'email', label: rows.email, value: reading ? null : member?.email },
        { key: 'password', label: rows.password, href: accountPaths.password },
        {
          key: 'recoveryEmail',
          label: rows.recoveryEmail,
          href: settingsPaths.recoveryEmail,
          value: recoveryEmailValue(reading ? 'loading' : member?.recoveryEmail),
        },
        { key: 'devices', label: rows.devices, href: accountPaths.devices },
        { key: 'delete', label: rows.delete, href: accountPaths.delete, tone: 'danger' },
      ],
    },
    {
      key: 'legal',
      heading: sections.legal,
      rows: [
        { key: 'terms', label: rows.terms, href: '/terms' },
        { key: 'privacy', label: rows.privacy, href: '/privacy' },
      ],
    },
    {
      key: 'about',
      heading: sections.about,
      rows: [{ key: 'about', label: rows.about, href: settingsPaths.about }],
    },
  ];
}
