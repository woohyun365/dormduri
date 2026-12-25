'use client';

import { ChevronDown, UserX } from 'lucide-react';
import { useId, useRef, type Ref } from 'react';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { dangerButton, secondaryButton } from '@/screens/ui/controls/buttons';
import { Bar, EmptyState, LoadStatus, Skeleton } from '@/screens/ui/feedback';
import { Callout, FormMessage, type AuthPalette } from '@/screens/ui/form';
import { useFocusRequest } from '@/screens/ui/form/focus';
import type { FocusRequest } from '@/screens/ui/model/focusRequest';
import type { LoadState } from '@/screens/ui/model/loadState';
import { ActivityPage, crumbs } from '@/screens/ui/nav';
import { blocksCopy } from '../model/safetyCopy';
import type { BlockPage, BlockRow, MoreRead } from '../model/safetyRows';
import { MoreRows } from './MoreRows';

const card = 'rounded-panel border border-stroke-subtle bg-layer-default';
const cardTop = 'flex items-center gap-3 px-4 py-3.5';
const cardIcon =
  'flex size-8 shrink-0 items-center justify-center rounded-full border border-stroke-subtle bg-layer-basement';

/** What the last unblock left to say, over the list. */
export type BlocksNotice =
  { readonly kind: 'unblocked'; readonly name: string } | { readonly kind: 'failed' | 'network' };

// The block list (/account/blocks), a list the member keeps managing (Owner OUX-Q6), twenty at a time with more under
// it. Each block is a card of its own (Owner OUX-Q18): its name and day, and pressing it opens the card on when it was
// blocked and the reason the member left, then a part of its own asking whether to unblock, which says what comes
// back and what does not (docs/policies/matching-lifecycle.md 사용자 차단). One card is open at a time. The result
// stands over the list and the unblocked card leaves it. A member who can no longer be seen keeps a card without a name.
export function BlocksScreen({
  blocks,
  unreadCount,
  opened = null,
  ending = null,
  notice = null,
  focus = null,
  more = 'idle',
  onOpen,
  onClose,
  onConfirm,
  onMore,
  onRetry,
  palette = 'auto',
}: {
  blocks: LoadState<BlockPage>;
  unreadCount: number;
  /** The block whose card is open, with its question. */
  opened?: string | null;
  /** The block whose unblocking runs. */
  ending?: string | null;
  notice?: BlocksNotice | null;
  focus?: FocusRequest<'notice'> | null;
  more?: MoreRead;
  onOpen?: (id: string) => void;
  onClose?: () => void;
  onConfirm?: (id: string) => void;
  onMore?: () => void;
  onRetry?: () => void;
  palette?: AuthPalette;
}) {
  const noticeRef = useRef<HTMLDivElement>(null);
  useFocusRequest(focus, { notice: noticeRef });
  return (
    <ActivityPage
      current="blocks"
      viewer={{ signedIn: true, unreadCount }}
      homeHref={AUTH_ARRIVAL_PATH}
      palette={palette}
      back={[crumbs.me]}
      title={blocksCopy.title}
      description={blocksCopy.description}
    >
      <LoadStatus status={blocks.status} copy={blocksCopy.load} onRetry={onRetry}>
        <CardsSkeleton />
      </LoadStatus>
      {blocks.status !== 'ready' ? null : (
        <>
          {notice ? <Notice notice={notice} focusRef={noticeRef} /> : null}
          {blocks.value.rows.length === 0 && !blocks.value.hasMore ? (
            <EmptyState
              icon={UserX}
              title={blocksCopy.empty.title}
              description={blocksCopy.empty.detail}
            />
          ) : (
            <MoreRows hasMore={blocks.value.hasMore} more={more} copy={blocksCopy} onMore={onMore}>
              <ul aria-label={blocksCopy.listName} className="flex flex-col gap-3">
                {blocks.value.rows.map((row) => (
                  <BlockCard
                    key={row.id}
                    row={row}
                    open={opened === row.id}
                    ending={ending === row.id}
                    waiting={ending !== null && ending !== row.id}
                    onToggle={() => (opened === row.id ? onClose?.() : onOpen?.(row.id))}
                    onCancel={() => onClose?.()}
                    onConfirm={() => onConfirm?.(row.id)}
                  />
                ))}
              </ul>
            </MoreRows>
          )}
        </>
      )}
    </ActivityPage>
  );
}

/** The closed cards' places while the list is read. */
function CardsSkeleton() {
  return (
    <Skeleton className="flex flex-col gap-3">
      {['w-24', 'w-32', 'w-20'].map((name) => (
        <div key={name} className={`${card} ${cardTop}`}>
          <span className={cardIcon}>
            <UserX className="size-4 text-fg-muted" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="text-body-sm">
              <Bar className={name} />
            </span>
            <span className="text-label">
              <Bar className="w-28" />
            </span>
          </span>
          <ChevronDown className="size-4 shrink-0 text-fg-muted" />
        </div>
      ))}
    </Skeleton>
  );
}

function Notice({ notice, focusRef }: { notice: BlocksNotice; focusRef: Ref<HTMLDivElement> }) {
  if (notice.kind === 'unblocked') {
    return (
      <Callout
        tone="positive"
        role="status"
        focusRef={focusRef}
        title={blocksCopy.unblocked(notice.name)}
      />
    );
  }
  const failed = notice.kind === 'network' ? blocksCopy.unblockNetwork : blocksCopy.unblockFailed;
  return (
    <FormMessage focusRef={focusRef} detail={failed.detail}>
      {failed.title}
    </FormMessage>
  );
}

// One block's card. Its top is a disclosure button (the focus stays on it when it opens); closing the card from 취소
// brings the focus back to it. While the unblocking runs, 취소 and 차단 해제 take no second press but keep the focus;
// while another card's runs, this one's 차단 해제 waits and says why.
function BlockCard({
  row,
  open,
  ending,
  waiting,
  onToggle,
  onCancel,
  onConfirm,
}: {
  row: BlockRow;
  open: boolean;
  ending: boolean;
  waiting: boolean;
  onToggle: () => void;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const id = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const name = row.displayName ?? blocksCopy.unknown;
  return (
    <li className={card}>
      <button
        ref={toggleRef}
        type="button"
        aria-expanded={open}
        aria-controls={`${id}-detail`}
        onClick={onToggle}
        className={`${cardTop} w-full rounded-panel text-left focus-visible:focus-ring`}
      >
        <span className={cardIcon}>
          <UserX aria-hidden="true" className="size-4 text-fg-muted" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-body-sm font-medium text-fg-neutral">{name}</span>
          <span className="text-label text-fg-muted">{blocksCopy.blockedAt(row.blockedAt)}</span>
        </span>
        <ChevronDown
          aria-hidden="true"
          className={`size-4 shrink-0 text-fg-muted transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open ? (
        <div
          id={`${id}-detail`}
          className="flex flex-col gap-4 border-t border-stroke-subtle px-4 pt-4 pb-4"
        >
          <dl className="flex flex-col gap-3 text-body-sm">
            <div className="flex flex-col gap-0.5">
              <dt className="text-label text-fg-muted">{blocksCopy.blockedOn}</dt>
              <dd>{row.blockedAt}</dd>
            </div>
            <div className="flex flex-col gap-0.5">
              <dt className="text-label text-fg-muted">{blocksCopy.reason}</dt>
              <dd className={`break-keep ${row.note ? '' : 'text-fg-muted'}`}>
                {row.note ?? blocksCopy.noReason}
              </dd>
            </div>
          </dl>
          <div
            role="group"
            aria-labelledby={`${id}-question`}
            className="flex flex-col gap-3 rounded-control border border-stroke-subtle bg-layer-basement p-4 text-body-sm"
          >
            <div className="flex flex-col gap-1">
              <p id={`${id}-question`} className="font-medium">
                {blocksCopy.confirmTitle}
              </p>
              <p className="text-fg-muted break-keep">{blocksCopy.confirmBody}</p>
              {waiting ? (
                <p id={`${id}-waiting`} className="break-keep">
                  {blocksCopy.waiting}
                </p>
              ) : null}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={
                  ending
                    ? undefined
                    : () => {
                        toggleRef.current?.focus();
                        onCancel();
                      }
                }
                aria-disabled={ending ? 'true' : undefined}
                className={`${secondaryButton} flex-1`}
              >
                {blocksCopy.cancel}
              </button>
              <button
                type="button"
                onClick={ending || waiting ? undefined : onConfirm}
                aria-disabled={ending || waiting ? 'true' : undefined}
                aria-describedby={waiting ? `${id}-waiting` : undefined}
                className={`${dangerButton} flex-1`}
              >
                {ending ? blocksCopy.unblocking : blocksCopy.unblock}
                <span className="sr-only">: {name}</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </li>
  );
}
