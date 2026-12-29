'use client';

import { UserX } from 'lucide-react';
import { useRef, type Ref } from 'react';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { dangerButton, secondaryAnswer } from '@/screens/ui/controls';
import { EmptyState, LoadStatus, WaitingMark } from '@/screens/ui/feedback';
import { Callout, FormMessage, type AuthPalette } from '@/screens/ui/form';
import { useFocusRequest } from '@/screens/ui/form/focus';
import { MoreRows } from '@/screens/ui/list';
import type { FocusRequest } from '@/screens/ui/model/focusRequest';
import { phaseOf, type LoadState } from '@/screens/ui/model/loadState';
import { ActivityPage, crumbs } from '@/screens/ui/nav';
import { QuestionDialog } from '@/screens/ui/overlay';
import { blocksCopy } from '../model/safetyCopy';
import type { BlockPage, BlockRow, MoreRead } from '../model/safetyRows';

/** What the last unblock left to say, over the list. */
export type BlocksNotice =
  { readonly kind: 'unblocked'; readonly name: string } | { readonly kind: 'failed' | 'network' };

// The block list (/account/blocks), a list the member keeps managing (Owner OUX-Q6), twenty at a time with more under
// it. A row is the member's name and the day, and '차단 해제' at its end asks over the page (Owner 2026-12-28): what comes
// back and what does not (docs/policies/matching-lifecycle.md 사용자 차단), with the reason the member left when blocking.
// The result stands over the list and the unblocked row leaves it. A member who can no longer be seen keeps a row without
// a name.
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
  /** The block whose question is open. */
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
  const asked =
    blocks.status === 'ready' ? blocks.value.rows.find((row) => row.id === opened) : undefined;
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
      <LoadStatus status={phaseOf(blocks)} copy={blocksCopy.load} onRetry={onRetry}>
        <WaitingMark />
      </LoadStatus>
      {blocks.status !== 'ready' ? null : (
        <>
          {notice ? <Notice notice={notice} focusRef={noticeRef} /> : null}
          {blocks.value.rows.length === 0 && !blocks.value.hasMore ? (
            <EmptyState
              plain
              icon={UserX}
              title={blocksCopy.empty.title}
              description={blocksCopy.empty.detail}
            />
          ) : (
            <MoreRows hasMore={blocks.value.hasMore} more={more} copy={blocksCopy} onMore={onMore}>
              <ul aria-label={blocksCopy.listName} className="flex flex-col max-md:-mt-1">
                {blocks.value.rows.map((row) => (
                  <Block key={row.id} row={row} onAsk={() => onOpen?.(row.id)} />
                ))}
              </ul>
            </MoreRows>
          )}
        </>
      )}
      {asked ? (
        <Question
          row={asked}
          ending={ending === asked.id}
          onCancel={() => onClose?.()}
          onConfirm={() => onConfirm?.(asked.id)}
        />
      ) : null}
    </ActivityPage>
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

const nameOf = (row: BlockRow) => row.displayName ?? blocksCopy.unknown;

function Block({ row, onAsk }: { row: BlockRow; onAsk: () => void }) {
  return (
    <li className="flex items-center gap-4 border-b border-stroke-subtle py-3 last:border-b-0">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-body font-semibold wrap-anywhere">{nameOf(row)}</span>
        <span className="text-body-sm text-fg-quiet">
          {row.blockedAt}
          <span className="sr-only"> {blocksCopy.blocked}</span>
        </span>
      </span>
      <button
        type="button"
        onClick={onAsk}
        className="inline-flex min-h-target-primary shrink-0 items-center rounded-panel border border-transparent bg-control-fill px-4 text-body-sm font-semibold focus-visible:focus-ring"
      >
        {blocksCopy.unblock}
        <span className="sr-only">: {nameOf(row)}</span>
      </button>
    </li>
  );
}

// The question before a block is lifted. While that runs its answers take no press and keep the focus, and it stays open.
function Question({
  row,
  ending,
  onCancel,
  onConfirm,
}: {
  row: BlockRow;
  ending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  return (
    <QuestionDialog
      title={blocksCopy.confirmTitle}
      description={blocksCopy.confirmBody}
      onDismiss={ending ? () => undefined : onCancel}
      initialFocusRef={cancel}
      actions={
        <>
          <button
            ref={cancel}
            type="button"
            onClick={ending ? undefined : onCancel}
            aria-disabled={ending ? 'true' : undefined}
            className={`${secondaryAnswer} md:flex-1`}
          >
            {blocksCopy.cancel}
          </button>
          <button
            type="button"
            onClick={ending ? undefined : onConfirm}
            aria-disabled={ending ? 'true' : undefined}
            className={`${dangerButton} md:flex-1`}
          >
            {ending ? blocksCopy.unblocking : blocksCopy.unblock}
            <span className="sr-only">: {nameOf(row)}</span>
          </button>
        </>
      }
    >
      {row.note ? (
        <dl className="flex flex-col gap-0.5">
          <dt className="text-body-sm text-fg-quiet">{blocksCopy.reason}</dt>
          <dd className="text-body break-keep wrap-anywhere whitespace-pre-line">{row.note}</dd>
        </dl>
      ) : null}
    </QuestionDialog>
  );
}
