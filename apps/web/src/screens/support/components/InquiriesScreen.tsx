'use client';

import Link from 'next/link';
import { useId, type ReactNode } from 'react';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { secondaryButton, tallPrimaryButton } from '@/screens/ui/controls/buttons';
import { EmptyState, LoadStatus, WaitingMark } from '@/screens/ui/feedback';
import type { AuthPalette } from '@/screens/ui/form';
import { BottomAction, NothingOpen, TitleFocus } from '@/screens/ui/frame';
import {
  MoreRows,
  PickButtons,
  PickedAction,
  PickedQuestion,
  SideListStatus,
  type Picking,
} from '@/screens/ui/list';
import { phaseOf, type LoadState } from '@/screens/ui/model/loadState';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { ListDetailPage, serviceRoute, type RestrictedBar } from '@/screens/ui/nav';
import { inquiriesCopy, supportCopy } from '../model/supportCopy';
import type { InquiryGroup, InquiryGroups, InquiryPage } from '../model/supportRows';
import { InquiryRows } from './InquiryRows';

/** Reading the next page: not asked, running, or failed (the button asks again). */
export type MoreRead = 'idle' | 'pending' | 'failed';

const newInquiry = serviceRoute(servicePaths.newInquiry);

// The member's inquiries (/support/inquiries): the open ones with their state, and under them the closed ones, which the
// member can pick and delete from the list (Owner 2027-01-01). Each group is newest first, twenty at a time and more under
// it (the list contract's cursor), and has no name while it has no rows. A row opens the inquiry (/support/inquiries/[id]),
// from lg beside the list, which stays as it is while one after another is opened (Owner 2027-01-01). The first row a next
// page brought takes the focus, as the button goes away with the last page. On a phone the way to write one stands under the
// thumb, and the button that deletes takes its place while rows are picked; from md it is on the help center's home, a menu
// away (Owner 2026-12-28).
export function InquiriesScreen({
  inquiries,
  openId,
  unreadCount,
  restricted,
  more = { active: 'idle', closed: 'idle' },
  onMore,
  onRetry,
  picking,
  palette = 'auto',
  children,
}: {
  inquiries: LoadState<InquiryGroups>;
  /** The inquiry the address opens. */
  openId?: string;
  unreadCount: number;
  /** The bar of a suspended or banned member, who writes only from the restriction's page. */
  restricted?: RestrictedBar;
  more?: Readonly<Record<InquiryGroup, MoreRead>>;
  onMore?: (group: InquiryGroup) => void;
  onRetry?: () => void;
  /** Deleting closed ones; a suspended or banned member's page has none. */
  picking?: Picking;
  palette?: AuthPalette;
  /** The open inquiry (InquiryDetailScreen), or InquiryUnchosen. */
  children?: ReactNode;
}) {
  const opened = openId !== undefined;
  const stands = ({ rows, hasMore }: InquiryPage) => rows.length > 0 || hasMore;
  const groups =
    inquiries.status === 'ready'
      ? (['active', 'closed'] as const).filter((group) => stands(inquiries.value[group]))
      : [];
  const empty = inquiries.status === 'ready' && groups.length === 0;
  const picks = restricted ? undefined : picking;
  const list = (
    <>
      {opened ? (
        <SideListStatus list={inquiries} />
      ) : (
        <LoadStatus status={phaseOf(inquiries)} copy={inquiriesCopy.load} onRetry={onRetry}>
          <WaitingMark />
        </LoadStatus>
      )}
      {inquiries.status !== 'ready' || (empty && opened) ? null : empty ? (
        <EmptyState
          picture="envelope"
          title={supportCopy.mineEmpty.title}
          description={supportCopy.mineEmpty.detail}
          action={
            restricted ? undefined : (
              <Link href={newInquiry} className={`${secondaryButton} max-md:hidden`}>
                {supportCopy.write}
              </Link>
            )
          }
        />
      ) : (
        <div className="flex flex-col gap-3.5 max-md:-mt-3">
          {groups.map((group) => {
            const { rows, hasMore } = inquiries.value[group];
            const closed = group === 'closed';
            return (
              <Group
                key={group}
                title={inquiriesCopy.groups[group]}
                actions={closed && picks && rows.length > 0 ? <PickButtons {...picks} /> : null}
              >
                <MoreRows
                  hasMore={hasMore}
                  more={more[group]}
                  copy={inquiriesCopy}
                  onMore={() => onMore?.(group)}
                >
                  <InquiryRows
                    rows={rows}
                    label={inquiriesCopy.groups[group]}
                    openId={openId}
                    closed={closed}
                    picking={closed ? picks : undefined}
                  />
                </MoreRows>
              </Group>
            );
          })}
        </div>
      )}
      {picks ? (
        <>
          <PickedAction
            picking={picks}
            unit="건"
            className="mt-auto max-md:mt-6 md:pt-3.5 md:pb-1 panes:pb-0"
          />
          <TitleFocus request={picks.removals || null} />
        </>
      ) : null}
    </>
  );
  return (
    <ListDetailPage
      current="inquiries"
      unreadCount={unreadCount}
      restricted={restricted}
      homeHref={AUTH_ARRIVAL_PATH}
      open={opened ? 'talk' : 'list'}
      alone={!opened && (inquiries.status !== 'ready' || empty)}
      palette={palette}
      title={inquiriesCopy.title}
      list={list}
      action={
        restricted ? null : (
          <>
            {opened || picks?.picked ? null : (
              <div className="md:hidden">
                <BottomAction>
                  <Link href={newInquiry} className={tallPrimaryButton}>
                    {supportCopy.write}
                  </Link>
                </BottomAction>
              </div>
            )}
            {/* Outside the list, which a window that becomes narrow hides beside an open inquiry. */}
            {picks ? <PickedQuestion {...picks} /> : null}
          </>
        )
      }
    >
      {children}
    </ListDetailPage>
  );
}

function Group({
  title,
  actions,
  children,
}: {
  title: string;
  actions: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <div className="flex min-h-target-primary flex-wrap items-center justify-between gap-x-5 panes:px-3">
        <h2 id={id} className="text-body-sm font-semibold text-fg-quiet">
          {title}
        </h2>
        {actions ? <div className="flex gap-5">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

/** Beside the list while no inquiry is open. */
export function InquiryUnchosen() {
  return <NothingOpen picture="envelope">{inquiriesCopy.unchosen}</NothingOpen>;
}
