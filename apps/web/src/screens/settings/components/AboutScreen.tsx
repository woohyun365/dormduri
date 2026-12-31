import { AccountFrame, accountMenuCopy } from '@/screens/account';
import type { AuthPalette } from '@/screens/ui/form';
import { PlainList, PlainRow } from '@/screens/ui/list';
import { serviceRoute } from '@/screens/ui/nav';
import { aboutCopy, settingsCopy } from '../model/settingsCopy';

// The service's information (/settings/about, Owner 2026-12-28): the legal documents and the version the build carries
// (Owner 2026-12-31). From lg the title is the menu's name for the page.
export function AboutScreen({
  version,
  unreadCount,
  palette = 'auto',
}: {
  version: string;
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
      <PlainList>
        <PlainRow label={settingsCopy.rows.terms} href={serviceRoute('/terms')} />
        <PlainRow label={settingsCopy.rows.privacy} href={serviceRoute('/privacy')} />
        <PlainRow label={aboutCopy.version} value={version} valueTone="quiet" />
      </PlainList>
    </AccountFrame>
  );
}
