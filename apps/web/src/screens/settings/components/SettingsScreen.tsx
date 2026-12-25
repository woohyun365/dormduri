import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { secondaryButton } from '@/screens/ui/controls';
import { LoadStatus } from '@/screens/ui/feedback';
import { FormMessage, type AuthPalette } from '@/screens/ui/form';
import { ServicePage } from '@/screens/ui/frame';
import { ItemList } from '@/screens/ui/list';
import { isReading, type LoadState } from '@/screens/ui/model/loadState';
import { ActivityBarLinks } from '@/screens/ui/nav';
import { settingsCopy } from '../model/settingsCopy';
import { settingsSections, type SettingsAccount } from '../model/settingsRows';
import { SettingsItem, SettingsSectionHeading } from './SettingsItem';

export type LogoutState = 'idle' | 'pending' | 'failed';

// The settings hub (/settings) the bar's gear opens (Owner 2026-12-16), one column as narrow as the account card at every
// width: the account pages' rows that left the arrival card, the legal documents and the service's
// information as sections of one list (the profile, the blocks and the data request are the member's
// hub's), and logging out at the end. Every row opens its page whether or not the member's values have been read: while they
// are, the rows keep their places, and a read that failed says so above the sections and leaves them out.
export function SettingsScreen({
  account,
  unreadCount = 0,
  logout = 'idle',
  onLogout,
  onRetry,
  palette = 'auto',
}: {
  account: LoadState<SettingsAccount>;
  unreadCount?: number;
  logout?: LogoutState;
  onLogout?: () => void;
  onRetry?: () => void;
  palette?: AuthPalette;
}) {
  const ready = account.status === 'ready' ? account.value : null;
  const pending = logout === 'pending';
  return (
    <ServicePage
      layout="single"
      homeHref={AUTH_ARRIVAL_PATH}
      palette={palette}
      barActions={<ActivityBarLinks unreadCount={unreadCount} current="settings" />}
      title={settingsCopy.title}
    >
      <LoadStatus status={account.status} copy={settingsCopy.load} onRetry={onRetry} />
      {settingsSections(isReading(account.status) ? 'reading' : ready).map((section) => (
        <section
          key={section.key}
          aria-labelledby={`settings-${section.key}`}
          className="flex flex-col gap-2"
        >
          <SettingsSectionHeading id={`settings-${section.key}`}>
            {section.heading}
          </SettingsSectionHeading>
          <ItemList>
            {section.rows.map((row) => (
              <SettingsItem key={row.key} row={row} />
            ))}
          </ItemList>
        </section>
      ))}
      <div className="flex flex-col gap-3 pt-2">
        {logout === 'failed' ? <FormMessage>{settingsCopy.logoutFailed}</FormMessage> : null}
        <button
          type="button"
          onClick={pending ? undefined : onLogout}
          aria-disabled={pending ? 'true' : undefined}
          className={`${secondaryButton} w-full`}
        >
          {settingsCopy.logout}
        </button>
        <p role="status" className="sr-only">
          {pending ? settingsCopy.loggingOut : ''}
        </p>
      </div>
    </ServicePage>
  );
}
