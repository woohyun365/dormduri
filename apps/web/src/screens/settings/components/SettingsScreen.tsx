import { AccountMenu } from '@/screens/account';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { LoadStatus, useFirstReading } from '@/screens/ui/feedback';
import { ResultNote, type AuthPalette } from '@/screens/ui/form';
import { ServicePage } from '@/screens/ui/frame';
import { PlainSection } from '@/screens/ui/list';
import { phaseOf, type LoadState } from '@/screens/ui/model/loadState';
import { ActivityBarLinks } from '@/screens/ui/nav';
import { settingsCopy } from '../model/settingsCopy';
import { settingsRows, thisDeviceRows, type SettingsAccount } from '../model/settingsRows';
import { SettingsRows } from './SettingsItem';

export type LogoutState = 'idle' | 'pending' | 'failed';

// The settings hub (/settings) the bar's gear opens (Owner 2026-12-28). Below lg it is the list of the settings' pages:
// the account's, the legal documents and the service's information, then logging out and leaving the service. From lg
// the settings' menu holds that list, and the page is the menu's first: the account's own values, the device in use and logging out,
// which is nowhere else in the settings. A group with the member's values is blank while they are read, and the others
// stand from the start; a read that failed says so above them, and every row still opens its page.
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
  // The reads fill one list, so it is read until all have answered.
  const status =
    ready?.recoveryEmail === 'loading' || ready?.devices === 'loading'
      ? 'loading'
      : phaseOf(account);
  const first = useFirstReading(status === 'loading');
  const pending = logout === 'pending';
  const shown = account.status === 'loading' ? 'reading' : ready;
  const rows = settingsRows(shown);
  const thisDevice = thisDeviceRows(shown);
  const read = [...rows.values, ...rows.pages, ...thisDevice];
  return (
    <ServicePage
      layout="side"
      menu={<AccountMenu current="account" />}
      homeHref={AUTH_ARRIVAL_PATH}
      palette={palette}
      barActions={<ActivityBarLinks unreadCount={unreadCount} current="settings" />}
      title={
        <>
          <span className="lg:hidden">{settingsCopy.title}</span>
          <span className="hidden lg:inline">{settingsCopy.menuTitle}</span>
        </>
      }
    >
      <LoadStatus rowsStand status={status} copy={settingsCopy.load} onRetry={onRetry} />
      <div>
        <PlainSection
          id="settings-account"
          title={settingsCopy.sections.account}
          titleHidden="beside-menu"
        >
          <SettingsRows rows={rows.values} readWith={read} first={first} valueTone="beside-menu" />
          {thisDevice.length > 0 ? (
            <div className="hidden lg:block">
              <SettingsRows rows={thisDevice} readWith={read} first={first} />
            </div>
          ) : null}
          <div className="lg:hidden">
            <SettingsRows rows={rows.pages} readWith={read} first={first} valueTone="quiet" />
          </div>
        </PlainSection>
        <div className="border-t border-stroke-subtle pt-6 pb-4 lg:hidden">
          <PlainSection id="settings-info" title={settingsCopy.sections.info}>
            <SettingsRows rows={rows.info} />
          </PlainSection>
        </div>
        <div className="flex flex-col border-t border-stroke-subtle pt-6">
          {logout === 'failed' ? (
            <div className="pb-3">
              <ResultNote
                tone="danger"
                title={settingsCopy.logoutFailed.title}
                detail={settingsCopy.logoutFailed.detail}
              />
            </div>
          ) : null}
          <button
            type="button"
            onClick={pending ? undefined : onLogout}
            aria-disabled={pending ? 'true' : undefined}
            className="flex min-h-15 items-center rounded-control text-left text-body font-medium focus-visible:focus-ring aria-disabled:text-fg-muted lg:min-h-target-primary lg:self-start lg:rounded-panel lg:border lg:border-transparent lg:bg-control-fill lg:px-6 lg:font-bold"
          >
            {settingsCopy.logout}
          </button>
          <p role="status" className="sr-only">
            {pending ? settingsCopy.loggingOut : ''}
          </p>
          <div className="lg:hidden">
            <SettingsRows rows={rows.leave} />
          </div>
        </div>
      </div>
    </ServicePage>
  );
}
