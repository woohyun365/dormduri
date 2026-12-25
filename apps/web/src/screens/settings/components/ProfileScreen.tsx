import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { LoadStatus } from '@/screens/ui/feedback';
import { Callout, type AuthPalette } from '@/screens/ui/form';
import { ServicePage } from '@/screens/ui/frame';
import { ItemList } from '@/screens/ui/list';
import type { LoadState } from '@/screens/ui/model/loadState';
import { ActivityBarLinks, crumbs } from '@/screens/ui/nav';
import { profileSections, type ProfileAccount } from '../model/profileRows';
import { profileCopy } from '../model/settingsCopy';
import { SettingsItem, SettingsSectionHeading } from './SettingsItem';

// The member's own profile (/me/profile, Owner 2026-12-16: under the member's hub): the
// account-level values, each with whether and how it changes, and a line saying the season profile
// is written on the season's screens, not here.
export function ProfileScreen({
  account,
  unreadCount = 0,
  onRetry,
  palette = 'auto',
}: {
  account: LoadState<ProfileAccount>;
  unreadCount?: number;
  onRetry?: () => void;
  palette?: AuthPalette;
}) {
  return (
    <ServicePage
      layout="single"
      homeHref={AUTH_ARRIVAL_PATH}
      palette={palette}
      back={[crumbs.me]}
      barActions={<ActivityBarLinks unreadCount={unreadCount} current="me" />}
      title={profileCopy.title}
    >
      <LoadStatus status={account.status} copy={profileCopy.load} onRetry={onRetry} />
      {account.status === 'unavailable' ? null : (
        <>
          {profileSections(account.status === 'ready' ? account.value : null).map((section) => (
            <section
              key={section.key}
              aria-labelledby={`profile-${section.key}`}
              className="flex flex-col gap-2"
            >
              <SettingsSectionHeading id={`profile-${section.key}`}>
                {section.heading}
              </SettingsSectionHeading>
              <ItemList>
                {section.rows.map((row) => (
                  <SettingsItem key={row.key} row={row} />
                ))}
              </ItemList>
            </section>
          ))}
          {/* Under notes of a length only the read tells, so it waits for it, but not for one that runs long. */}
          {account.status === 'loading' ? null : <Callout tone="info" title={profileCopy.season} />}
        </>
      )}
    </ServicePage>
  );
}
