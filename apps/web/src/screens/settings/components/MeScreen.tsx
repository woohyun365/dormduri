import {
  Bell,
  ChevronRight,
  CircleHelp,
  FileText,
  Megaphone,
  ScrollText,
  UserX,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { Bar, LoadStatus } from '@/screens/ui/feedback';
import type { AuthPalette } from '@/screens/ui/form';
import { ServicePage } from '@/screens/ui/frame';
import { ItemList, ItemRow } from '@/screens/ui/list';
import { activityCopy } from '@/screens/ui/model/activityCopy';
import type { LoadState } from '@/screens/ui/model/loadState';
import { ActivityBarLinks, serviceRoute } from '@/screens/ui/nav';
import { meSections, openMeRows, type MeRowKey } from '../model/meRows';
import { meCopy } from '../model/settingsCopy';
import { mePaths } from '../model/settingsPaths';
import { SettingsSectionHeading } from './SettingsItem';

/** What the member's hub shows of them: the nickname and the account-level school values. */
export type MeSummary = {
  readonly nickname: string;
  readonly campus: string;
  readonly college: string;
};

const icons: Readonly<Record<MeRowKey, LucideIcon>> = {
  notifications: Bell,
  notices: Megaphone,
  support: CircleHelp,
  request: FileText,
  records: ScrollText,
  blocks: UserX,
};

// The member's own hub (/me) the bar's person icon opens before the gear (Owner 2026-12-16): the profile on top as the
// one way in to it, then the activity pages with the data request beside the help center, and the safety
// pages with the blocks (closer to the profile and the activity than to the settings). The notifications and
// the help center keep their bar icons too. Only the profile card waits for the read, with the places of its words;
// after a read that failed its status stands in the card's place and every row still opens its page.
export function MeScreen({
  me,
  rows = openMeRows,
  unreadCount = 0,
  onRetry,
  palette = 'auto',
}: {
  me: LoadState<MeSummary>;
  /** The rows whose pages are open. */
  rows?: readonly MeRowKey[];
  unreadCount?: number;
  onRetry?: () => void;
  palette?: AuthPalette;
}) {
  return (
    <ServicePage
      layout="single"
      homeHref={AUTH_ARRIVAL_PATH}
      palette={palette}
      barActions={<ActivityBarLinks unreadCount={unreadCount} current="me" />}
      title={meCopy.title}
    >
      <LoadStatus status={me.status} copy={meCopy.load} onRetry={onRetry} />
      {me.status === 'unavailable' ? null : (
        <ProfileCard me={me.status === 'ready' ? me.value : null} />
      )}
      {meSections(rows).map((section) => (
        <section
          key={section.key}
          aria-labelledby={`me-${section.key}`}
          className="flex flex-col gap-2"
        >
          <SettingsSectionHeading id={`me-${section.key}`}>
            {section.heading}
          </SettingsSectionHeading>
          <ItemList>
            {section.rows.map((row) => (
              <ItemRow
                key={row.key}
                href={serviceRoute(row.href)}
                icon={icons[row.key]}
                title={row.label}
                description={row.note}
                // Beside the name, not under it: the count comes later, and a line more would move the rows below.
                trailing={
                  row.key === 'notifications' && unreadCount > 0 ? (
                    <span className="text-label text-fg-muted">
                      {activityCopy.unread(unreadCount)}
                    </span>
                  ) : undefined
                }
              />
            ))}
          </ItemList>
        </section>
      ))}
    </ServicePage>
  );
}

// The card opens the profile from the start; the member's own words in it come with the read.
function ProfileCard({ me }: { me: MeSummary | null }) {
  return (
    <Link
      href={mePaths.profile}
      className="flex items-center gap-4 rounded-panel border border-stroke-subtle bg-layer-default p-4 focus-visible:focus-ring"
    >
      <span
        aria-hidden="true"
        className="flex size-14 shrink-0 items-center justify-center rounded-full bg-brand-weak text-title-3 font-bold text-fg-brand"
      >
        {me?.nickname.slice(0, 1)}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-title-3 font-bold break-all">
          {me ? me.nickname : <Bar className="w-28" />}
        </span>
        <span className="text-body-sm text-fg-muted">
          {me ? `${me.campus} · ${me.college}` : <Bar className="w-40" />}
        </span>
        <span className="text-body-sm font-medium text-fg-brand">{meCopy.profileLink}</span>
      </span>
      <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-fg-muted" />
    </Link>
  );
}
