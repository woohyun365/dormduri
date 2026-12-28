import { FileText, UserX, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { tallQuietButton } from '@/screens/ui/controls';
import { Bar, LoadStatus, Skeleton, Spot, useFirstReading, WordsBar } from '@/screens/ui/feedback';
import type { AuthPalette } from '@/screens/ui/form';
import { ServicePage } from '@/screens/ui/frame';
import { PlainList, PlainRow } from '@/screens/ui/list';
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

/** How many the member blocked: those of the list's first page, and whether it goes on. */
export type BlockedCount = { readonly count: number; readonly more: boolean };

const icons: Readonly<Record<MeRow['key'], LucideIcon>> = { blocks: UserX, request: FileText };

// The member's own hub (/me) the bar's person icon opens before the gear (Owner 2026-12-16), without boxes (Owner
// 2026-12-28): the member with the one way in to the profile, then the pages with no other way in (meRows). On a phone the
// member's name stands for the page's title, which a screen reader still hears. Only the member waits for the read; after
// one that failed the way to the profile stands there alone. The number of blocks is left out until it is read and when it
// cannot be, as its row leads there without it.
export function MeScreen({
  me,
  blocked = null,
  unreadCount = 0,
  onRetry,
  palette = 'auto',
}: {
  me: LoadState<MeSummary>;
  blocked?: BlockedCount | null;
  unreadCount?: number;
  onRetry?: () => void;
  palette?: AuthPalette;
}) {
  const first = useFirstReading(me.status === 'loading');
  const values: Partial<Record<MeRow['key'], string>> = {
    blocks: blocked && blocked.count > 0 ? meCopy.blocked(blocked.count, blocked.more) : undefined,
  };
  return (
    <ServicePage
      layout="column"
      homeHref={AUTH_ARRIVAL_PATH}
      palette={palette}
      barActions={<ActivityBarLinks unreadCount={unreadCount} current="me" />}
      title={<span className="max-md:sr-only">{meCopy.title}</span>}
    >
      <LoadStatus status={phaseOf(me)} copy={meCopy.load} onRetry={onRetry} />
      {me.status === 'ready' ? (
        <Member me={me.value} />
      ) : first ? (
        <MemberSkeleton />
      ) : (
        <ProfileLink />
      )}
      <div className="border-t border-stroke-subtle pt-4">
        <PlainList>
          {meRows.map(({ key, label, href, note }) => {
            const Icon = icons[key];
            return (
              <PlainRow
                key={key}
                href={serviceRoute(href)}
                label={
                  <span className="flex items-center gap-3.5">
                    <Icon aria-hidden="true" className="size-5.5 shrink-0 text-fg-muted" />
                    <span>
                      {label}
                      {note ? <span className="sr-only">. {note}</span> : null}
                    </span>
                  </span>
                }
                value={values[key]}
                valueTone="quiet"
              />
            );
          })}
        </PlainList>
      </div>
    </ServicePage>
  );
}

const member = 'flex flex-col gap-5 pb-1 sm:flex-row sm:items-center sm:justify-between';
const face = 'size-18 shrink-0';

function ProfileLink() {
  return (
    <Link href={mePaths.profile} className={`${tallQuietButton} shrink-0`}>
      {meCopy.profileLink}
    </Link>
  );
}

function MemberSkeleton() {
  return (
    <Skeleton className={member}>
      <span className="flex items-center gap-5">
        <Spot className={face} />
        <span className="flex flex-col gap-0.5">
          <span className="text-title-2">
            <Bar className="w-32" />
          </span>
          <span className="text-body-sm">
            <Bar className="w-24" />
          </span>
        </span>
      </span>
      <span className={tallQuietButton}>
        <WordsBar of={meCopy.profileLink} />
      </span>
    </Skeleton>
  );
}

function Member({ me }: { me: MeSummary }) {
  return (
    <div className={member}>
      <div className="flex min-w-0 items-center gap-5">
        <span
          aria-hidden="true"
          className={`${face} flex items-center justify-center rounded-full bg-brand-weak text-title-1 font-bold text-fg-brand`}
        >
          {me.nickname.slice(0, 1)}
        </span>
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="text-title-2 font-bold break-all">{me.nickname}</p>
          <p className="text-body-sm text-fg-muted">
            {me.campus} · {me.college}
          </p>
        </div>
      </div>
      <ProfileLink />
    </div>
  );
}
