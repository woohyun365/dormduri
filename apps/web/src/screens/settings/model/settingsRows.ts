import { accountPaths } from '../../ui/model/accountPaths';
import { settingsCopy } from './settingsCopy';
import { settingsPaths } from './settingsPaths';

/** The optional recovery address (GET /api/auth/recovery-email). */
export type RecoveryEmailState =
  { readonly kind: 'none' } | { readonly kind: 'registered'; readonly address: string };

/** The devices the account is logged in on (GET /api/auth/sessions): how many, and the name of the one in use. */
export type SignedInDevices = { readonly count: number; readonly current?: string };

/** What the hub reads about the member: the login address of GET /api/users/me, the recovery address and the devices. */
export type SettingsAccount = {
  readonly email: string;
  /** Its own read: its phase while it runs, left out after it failed. */
  readonly recoveryEmail?: RecoveryEmailState | 'loading';
  /** The logins of the account, its own read as well. */
  readonly devices?: SignedInDevices | 'loading';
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

// 'YYYY-MM-DD' as '12월 30일'.
export function monthDay(day: string): string {
  const [, month, date] = day.split('-').map(Number);
  return `${month}월 ${date}일`;
}

function recoveryEmailValue(state: SettingsAccount['recoveryEmail']): string | null | undefined {
  if (!state) return undefined;
  if (state === 'loading') return null;
  return state.kind === 'registered' ? state.address : settingsCopy.values.recoveryNone;
}

function devicesValue(
  devices: SettingsAccount['devices'],
  value: (devices: SignedInDevices) => string | undefined,
): string | null | undefined {
  if (!devices) return undefined;
  return devices === 'loading' ? null : value(devices);
}

/** The device in use, beside the menu from lg; none when the list was not read or does not hold it. */
export function thisDeviceRows(account: SettingsAccount | 'reading' | null): SettingsRow[] {
  const value = devicesValue(
    account === 'reading' ? 'loading' : account?.devices,
    ({ current }) => current,
  );
  return value === undefined
    ? []
    : [{ key: 'thisDevice', label: settingsCopy.rows.thisDevice, value }];
}

// The hub's rows in order (Owner 2026-12-28): what the member signs in with, the pages of the account, then the legal
// documents and the service's own information, and leaving the service last. `account` is null after the read failed:
// every row still opens its page.
export function settingsRows(account: SettingsAccount | 'reading' | null) {
  const reading = account === 'reading';
  const member = reading ? null : account;
  const { rows } = settingsCopy;
  return {
    /** The values of the account itself, which stand beside the menu too. */
    values: [{ key: 'email', label: rows.email, value: reading ? null : member?.email }],
    pages: [
      { key: 'password', label: rows.password, href: accountPaths.password },
      {
        key: 'recoveryEmail',
        label: rows.recoveryEmail,
        href: accountPaths.recoveryEmail,
        value: recoveryEmailValue(reading ? 'loading' : member?.recoveryEmail),
      },
      {
        key: 'devices',
        label: rows.devices,
        href: accountPaths.devices,
        value: devicesValue(reading ? 'loading' : member?.devices, ({ count }) =>
          settingsCopy.values.devices(count),
        ),
      },
    ],
    info: [
      { key: 'terms', label: rows.terms, href: '/terms' },
      { key: 'privacy', label: rows.privacy, href: '/privacy' },
      { key: 'about', label: rows.about, href: settingsPaths.about },
    ],
    leave: [{ key: 'delete', label: rows.delete, href: accountPaths.delete, tone: 'danger' }],
  } satisfies Record<string, readonly SettingsRow[]>;
}
