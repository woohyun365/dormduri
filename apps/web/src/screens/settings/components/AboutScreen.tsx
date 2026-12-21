import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import type { AuthPalette } from '@/screens/ui/form';
import { ServicePage } from '@/screens/ui/frame';
import { ItemList } from '@/screens/ui/list';
import { ActivityBarLinks } from '@/screens/ui/nav';
import { aboutCopy, licensesCopy } from '../model/settingsCopy';
import { settingsPaths } from '../model/settingsPaths';
import { SettingsItem } from './SettingsItem';

/** One open source package the built service carries, read from the build's license list. */
export type LicenseEntry = {
  readonly name: string;
  readonly version: string;
  readonly license: string;
};

// The service's information (/settings/about): the version the build carries and the way to its open source licenses.
export function AboutScreen({
  version,
  unreadCount = 0,
  palette = 'auto',
}: {
  version: string;
  unreadCount?: number;
  palette?: AuthPalette;
}) {
  return (
    <ServicePage
      layout="single"
      homeHref={AUTH_ARRIVAL_PATH}
      palette={palette}
      back={{ href: settingsPaths.hub, label: aboutCopy.back }}
      barActions={<ActivityBarLinks unreadCount={unreadCount} current="settings" />}
      title={aboutCopy.title}
    >
      <ItemList>
        <SettingsItem row={{ key: 'version', label: aboutCopy.version, value: version }} />
        <SettingsItem
          row={{
            key: 'licenses',
            label: aboutCopy.licenses,
            href: settingsPaths.licenses,
            note: aboutCopy.licensesNote,
          }}
        />
      </ItemList>
    </ServicePage>
  );
}

// The open source licenses (/settings/about/licenses): each package with its version and license, from the build.
export function LicensesScreen({
  entries,
  unreadCount = 0,
  palette = 'auto',
}: {
  entries: readonly LicenseEntry[];
  unreadCount?: number;
  palette?: AuthPalette;
}) {
  return (
    <ServicePage
      layout="single"
      homeHref={AUTH_ARRIVAL_PATH}
      palette={palette}
      back={{ href: settingsPaths.about, label: licensesCopy.back }}
      barActions={<ActivityBarLinks unreadCount={unreadCount} current="settings" />}
      title={licensesCopy.title}
      description={licensesCopy.intro}
    >
      <ItemList>
        {entries.map((entry) => (
          <SettingsItem
            key={`${entry.name}@${entry.version}`}
            row={{
              key: `${entry.name}@${entry.version}`,
              label: entry.name,
              value: licensesCopy.entry(entry.version, entry.license),
            }}
          />
        ))}
      </ItemList>
    </ServicePage>
  );
}
