import { AccountFrame, accountMenuCopy } from '@/screens/account';
import type { AuthPalette } from '@/screens/ui/form';
import { PlainList, PlainRow } from '@/screens/ui/list';
import { serviceRoute } from '@/screens/ui/nav';
import { aboutCopy, settingsCopy } from '../model/settingsCopy';

/** One open source package the built service carries, read from the build's license list. */
export type LicenseEntry = {
  readonly name: string;
  readonly version: string;
  readonly license: string;
};

// The service's information (/settings/about, Owner 2026-12-28): the version the build carries and the open source
// packages in it, each with its version and license. From lg the settings have no list of their own, so the legal
// documents' rows stand here and the title is the menu's name for the page; below lg they are in the hub's list.
export function AboutScreen({
  version,
  licenses,
  unreadCount,
  palette = 'auto',
}: {
  version: string;
  licenses: readonly LicenseEntry[];
  unreadCount?: number;
  palette?: AuthPalette;
}) {
  return (
    <AccountFrame
      current="about"
      title={
        <>
          <span className="lg:hidden">{aboutCopy.title}</span>
          <span className="hidden lg:inline">{accountMenuCopy.about}</span>
        </>
      }
      unreadCount={unreadCount}
      palette={palette}
    >
      <div>
        <div className="hidden lg:block">
          <PlainList>
            <PlainRow label={settingsCopy.rows.terms} href={serviceRoute('/terms')} />
            <PlainRow label={settingsCopy.rows.privacy} href={serviceRoute('/privacy')} />
          </PlainList>
        </div>
        <PlainList>
          <PlainRow label={aboutCopy.version} value={version} valueTone="quiet" />
        </PlainList>
      </div>
      <section aria-labelledby="licenses" className="border-t border-stroke-subtle pt-6">
        <h2 id="licenses" className="pb-1 text-title-3 font-bold">
          {aboutCopy.licenses}
        </h2>
        <PlainList>
          {licenses.map((entry) => (
            <PlainRow
              key={`${entry.name}@${entry.version}`}
              dense
              label={entry.name}
              value={aboutCopy.license(entry.version, entry.license)}
              valueTone="quiet"
            />
          ))}
        </PlainList>
      </section>
    </AccountFrame>
  );
}
