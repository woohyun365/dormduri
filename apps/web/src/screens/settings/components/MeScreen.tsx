import { ChevronRight, FileText, UserX, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { Bar, LoadStatus, Skeleton, Spot, useFirstReading, WordsBar } from '@/screens/ui/feedback';
import type { AuthPalette } from '@/screens/ui/form';
import { ServicePage } from '@/screens/ui/frame';
import { ItemList, ItemRow } from '@/screens/ui/list';
import { phaseOf, type LoadState } from '@/screens/ui/model/loadState';
import { ActivityBarLinks, serviceRoute } from '@/screens/ui/nav';
import { meRows, type MeRow } from '../model/meRows';
import { meCopy } from '../model/settingsCopy';
import { mePaths } from '../model/settingsPaths';

/** What the member's hub shows of them: the nickname and the account-level school values. */
export type MeSummary = {
  readonly nickname: string;
  readonly campus: string;
  readonly college: string;
};

const icons: Readonly<Record<MeRow['key'], LucideIcon>> = { blocks: UserX, request: FileText };

// The member's own hub (/me) the bar's person icon opens before the gear (Owner 2026-12-16): the profile on top as the
// one way in to it, then the pages with no other way in (meRows). Only the profile card waits for the read, blank as a
// whole; after a read that failed a row that opens the profile stands in its place.
export function MeScreen({
  me,
  unreadCount = 0,
  onRetry,
  palette = 'auto',
}: {
  me: LoadState<MeSummary>;
  unreadCount?: number;
  onRetry?: () => void;
  palette?: AuthPalette;
}) {
  const first = useFirstReading(me.status === 'loading');
  return (
    <ServicePage
      layout="single"
      homeHref={AUTH_ARRIVAL_PATH}
      palette={palette}
      barActions={<ActivityBarLinks unreadCount={unreadCount} current="me" />}
      title={meCopy.title}
    >
      <LoadStatus status={phaseOf(me)} copy={meCopy.load} onRetry={onRetry} />
      {me.status === 'ready' ? (
        <ProfileCard me={me.value} />
      ) : first ? (
        <ProfileCardSkeleton />
      ) : (
        <ItemList>
          <ItemRow href={serviceRoute(mePaths.profile)} title={meCopy.profileLink} />
        </ItemList>
      )}
      <ItemList>
        {meRows.map((row) => (
          <ItemRow
            key={row.key}
            href={serviceRoute(row.href)}
            icon={icons[row.key]}
            title={row.label}
            description={row.note}
          />
        ))}
      </ItemList>
    </ServicePage>
  );
}

const card =
  'flex items-center gap-4 rounded-panel border border-stroke-subtle bg-layer-default p-4';
const cardLines = 'flex min-w-0 flex-1 flex-col gap-1';

function ProfileCardSkeleton() {
  return (
    <Skeleton className={card}>
      <Spot className="size-14" />
      <span className={cardLines}>
        <span className="text-title-3">
          <Bar className="w-28" />
        </span>
        <span className="text-body-sm">
          <Bar className="w-40" />
        </span>
        <span className="text-body-sm">
          <WordsBar of={meCopy.profileLink} />
        </span>
      </span>
      <span className="size-4 shrink-0" />
    </Skeleton>
  );
}

function ProfileCard({ me }: { me: MeSummary }) {
  return (
    <Link href={mePaths.profile} className={`${card} focus-visible:focus-ring`}>
      <span
        aria-hidden="true"
        className="flex size-14 shrink-0 items-center justify-center rounded-full bg-brand-weak text-title-3 font-bold text-fg-brand"
      >
        {me.nickname.slice(0, 1)}
      </span>
      <span className={cardLines}>
        <span className="text-title-3 font-bold break-all">{me.nickname}</span>
        <span className="text-body-sm text-fg-muted">
          {me.campus} · {me.college}
        </span>
        <span className="text-body-sm font-medium text-fg-brand">{meCopy.profileLink}</span>
      </span>
      <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-fg-muted" />
    </Link>
  );
}
