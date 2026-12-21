import { accountPaths } from '../../ui/model/accountPaths';
import { settingsCopy } from './settingsCopy';
import { settingsPaths } from './settingsPaths';

/** What the hub reads about the member: the login address of GET /api/users/me. */
export type SettingsAccount = { readonly email: string };

export type SettingsRow = {
  readonly key: string;
  readonly label: string;
  /** A page the row opens; a row without one only shows its value. */
  readonly href?: string;
  /** The value now, read from the service; absent until the read gives it. */
  readonly value?: string;
  /** A line about the row that does not depend on the read, or why it cannot change now. */
  readonly note?: string;
  readonly tone?: 'danger';
};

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

// The hub's sections in order (Owner SET-Q10, SET-Q11): what the member signs in with, then the legal documents, then the
// service's own information. `account` is null while the read runs or after it failed: every row still opens its page.
export function settingsSections(account: SettingsAccount | null): readonly SettingsSection[] {
  const { rows, sections, values } = settingsCopy;
  return [
    {
      key: 'account',
      heading: sections.account,
      rows: [
        { key: 'email', label: rows.email, value: account?.email },
        { key: 'password', label: rows.password, href: accountPaths.password },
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
      rows: [
        { key: 'about', label: rows.about, href: settingsPaths.about, note: values.aboutNote },
      ],
    },
  ];
}
