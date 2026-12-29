import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { LoadStatus, Skeleton, useFirstReading, WordsBar } from '@/screens/ui/feedback';
import type { AuthPalette } from '@/screens/ui/form';
import { ServicePage } from '@/screens/ui/frame';
import { PlainSection } from '@/screens/ui/list';
import { phaseOf, type LoadState } from '@/screens/ui/model/loadState';
import { ActivityBarLinks, crumbs } from '@/screens/ui/nav';
import { profileSections, type ProfileAccount } from '../model/profileRows';
import { profileCopy } from '../model/settingsCopy';
import { SettingsRows } from './SettingsItem';

// The member's own profile (/me/profile, Owner 2026-12-16: under the member's hub): the
// account-level values, the ones the member can change as the way to change them, and a line for the two the help
// center changes (Owner 2026-12-28). Its two groups are blank while the values are read, and
// so is that line, as how far down it stands depends on what the read says of the rows over it. After a read that failed
// the rows are there without them.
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
      <LoadStatus status={phaseOf(account)} copy={profileCopy.load} onRetry={onRetry} />
      <div>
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
      {values === 'reading' && first ? (
        <Skeleton className="text-body-sm">
          <WordsBar of={profileCopy.askSupport} />
        </Skeleton>
      ) : (
        <p className="text-body-sm text-fg-muted">{profileCopy.askSupport}</p>
      )}
    </ServicePage>
  );
}
