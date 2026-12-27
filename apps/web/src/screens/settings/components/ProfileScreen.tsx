import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { LoadStatus, useFirstReading } from '@/screens/ui/feedback';
import { Callout, type AuthPalette } from '@/screens/ui/form';
import { ServicePage } from '@/screens/ui/frame';
import { phaseOf, type LoadState } from '@/screens/ui/model/loadState';
import { ActivityBarLinks, crumbs } from '@/screens/ui/nav';
import { profileSections, type ProfileAccount } from '../model/profileRows';
import { profileCopy } from '../model/settingsCopy';
import { SettingsRows, SettingsSectionHeading } from './SettingsItem';

// The member's own profile (/me/profile, Owner 2026-12-16: under the member's hub): the
// account-level values, each with whether and how it changes, and a line saying the season profile
// is written on the season's screens, not here. Its two boxes are blank while the values are read;
// after a read that failed the rows are there without them.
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
  const reading = account.status === 'loading';
  const first = useFirstReading(reading);
  const values = account.status === 'ready' ? account.value : reading ? 'reading' : null;
  return (
    <ServicePage
      layout="single"
      homeHref={AUTH_ARRIVAL_PATH}
      palette={palette}
      back={[crumbs.me]}
      barActions={<ActivityBarLinks unreadCount={unreadCount} current="me" />}
      title={profileCopy.title}
    >
      <LoadStatus status={phaseOf(account)} copy={profileCopy.load} onRetry={onRetry} />
      {profileSections(values).map((section) => (
        <section
          key={section.key}
          aria-labelledby={`profile-${section.key}`}
          className="flex flex-col gap-2"
        >
          <SettingsSectionHeading id={`profile-${section.key}`}>
            {section.heading}
          </SettingsSectionHeading>
          <SettingsRows rows={section.rows} first={first} />
        </section>
      ))}
      <Callout tone="info" title={profileCopy.season} />
    </ServicePage>
  );
}
