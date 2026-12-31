import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { LoadStatus, useFirstReading } from '@/screens/ui/feedback';
import type { AuthPalette } from '@/screens/ui/form';
import { ServicePage } from '@/screens/ui/frame';
import { PlainSection } from '@/screens/ui/list';
import { phaseOf, type LoadState } from '@/screens/ui/model/loadState';
import { ActivityBarLinks, crumbs } from '@/screens/ui/nav';
import { profileSections, type ProfileAccount } from '../model/profileRows';
import { profileCopy } from '../model/settingsCopy';
import { SettingsRows } from './SettingsItem';

// The member's own profile (/me/profile, Owner 2026-12-16: under the member's hub): the account-level values, the ones
// the member can change as the way to change them and the others locked, with the reason a press away (Owner 2026-12-29).
// Its two groups are blank while the values are read, each row as high as it will be. After a read that failed the rows
// are there without them.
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
      layout="column"
      homeHref={AUTH_ARRIVAL_PATH}
      palette={palette}
      back={[crumbs.me]}
      barActions={<ActivityBarLinks unreadCount={unreadCount} current="me" />}
      title={profileCopy.title}
    >
      <LoadStatus rowsStand status={phaseOf(account)} copy={profileCopy.load} onRetry={onRetry} />
      <div className="lg:pt-2">
        {profileSections(values).map((section) => (
          <PlainSection
            key={section.key}
            id={`profile-${section.key}`}
            title={section.heading}
            titleHidden={section.key === 'display'}
          >
            <SettingsRows rows={section.rows} first={first} />
          </PlainSection>
        ))}
      </div>
    </ServicePage>
  );
}
