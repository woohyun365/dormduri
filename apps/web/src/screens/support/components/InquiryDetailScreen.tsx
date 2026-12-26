'use client';

import { Lock, SearchX, ShieldAlert } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { primaryButton, secondaryButton } from '@/screens/ui/controls/buttons';
import { UpLink } from '@/screens/ui/controls/UpLink';
import {
  Bar,
  EmptyState,
  LoadStatus,
  Skeleton,
  StatusBadge,
  useFirstReading,
  WordsBar,
} from '@/screens/ui/feedback';
import { Callout, FormMessage, Switch, TextAreaField, type AuthPalette } from '@/screens/ui/form';
import { useFocusRequest } from '@/screens/ui/form/focus';
import { PageSection } from '@/screens/ui/frame';
import { BlankRow, ItemList, ItemRow, ListPane } from '@/screens/ui/list';
import type { FocusRequest } from '@/screens/ui/model/focusRequest';
import { isReading, type LoadState } from '@/screens/ui/model/loadState';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { ActivityPage, crumbs, serviceRoute, type RestrictedBar } from '@/screens/ui/nav';
import { inquiryLimits } from '../model/inquiryForm';
import {
  appealCategoryLabels,
  inquiriesCopy,
  inquiryDetailCopy,
  supportCategoryLabels,
  supportStatusLabels,
} from '../model/supportCopy';
import {
  inquiryTone,
  type AppealedRead,
  type InquiryDetail,
  type InquiryMessage,
  type InquiryPage,
} from '../model/supportRows';
import { AppealDecisionNotice } from './AppealDecisionNotice';
import { InquiryRows } from './InquiryRows';

/** Sending an answer: not sent, running, or failed (what was written stays). */
export type ReplySubmit = 'idle' | 'pending' | 'failed';

/** Turning the mailed copy of answers on or off: as it is, being saved, or failed (it stays as it was). */
export type MailChange = 'idle' | 'pending' | 'failed';

/** The inquiry's read, or none to show: deleted or not the member's own (the same answer for both). */
export type InquiryRead = LoadState<InquiryDetail> | { readonly status: 'missing' };

/** Where a member goes on from a closed withdrawal request: a restricted one asks again, any other withdraws alone. */
export type WithdrawalWay = { readonly kind: 'request' | 'delete'; readonly path: string };

/** Where the focus goes after an action whose control went away or failed. */
export type InquiryFocusTarget = 'replyResult' | 'lastMessage' | 'closed';

// One inquiry (/support/inquiries/[id]), where a notification of an answer opens: its kind, state and day on top,
// the messages in order (the member's on the brand's weak color), and the way to answer while it is open. An appeal
// names what it is about with the way to that record, and the sent line says when its result comes. An inquiry the
// operators asked about says so above the answer box; a closed one keeps the box's place locked and leads to a new inquiry (Owner 2026-12-22). An
// answer an inquiry refused because it had just been closed stays in its box, and the button carries it into a new
// inquiry (Owner 2026-12-21). Until it is closed the member turns the mailed copy of the answers on and off. An inquiry
// the member cannot see reads as not found, never as someone else's. From 2xl the member's inquiries stand beside it
// with this inquiry's row marked (Owner OUX-Q16).
export function InquiryDetailScreen({
  inquiry,
  appealed = null,
  list,
  unreadCount,
  restricted,
  justSent = false,
  reply = 'idle',
  replyLimitedUntil = null,
  unsentReply = null,
  mail = 'idle',
  focus = null,
  withdrawal,
  onReply,
  onCarryOn,
  onMailChange,
  onRetry,
  palette = 'auto',
}: {
  inquiry: InquiryRead;
  /** The record an appeal is about; without it the appeal says only its kind. */
  appealed?: AppealedRead;
  /** The member's inquiries' first page, for the list beside the inquiry from 2xl. */
  list?: LoadState<InquiryPage>;
  unreadCount: number;
  /** The bar of a suspended or banned member, whose page keeps to the restriction's frame. */
  restricted?: RestrictedBar;
  /** Opened right after writing it: the sent line stands on top. */
  justSent?: boolean;
  reply?: ReplySubmit;
  /** When the member may answer again, after a failed answer that was one too many. */
  replyLimitedUntil?: string | null;
  /** An answer the inquiry refused because it had just been closed: it stays in the box, to go on in a new inquiry. */
  unsentReply?: string | null;
  mail?: MailChange;
  focus?: FocusRequest<InquiryFocusTarget> | null;
  /** Set for a withdrawal request, whose refused answer goes on there and not in a new inquiry. */
  withdrawal?: WithdrawalWay;
  onReply?: (body: string) => void;
  /**
   * Goes on with the refused answer in a new inquiry; none where no new one can take it (a measure takes one appeal, and
   * a suspended or banned member writes only some kinds).
   */
  onCarryOn?: (body: string) => void;
  onMailChange?: (on: boolean) => void;
  onRetry?: () => void;
  palette?: AuthPalette;
}) {
  const copy = inquiryDetailCopy;
  const replyResult = useRef<HTMLDivElement>(null);
  const lastMessage = useRef<HTMLLIElement>(null);
  const closed = useRef<HTMLTextAreaElement>(null);
  useFocusRequest(focus, { replyResult, lastMessage, closed });
  const detail = inquiry.status === 'ready' ? inquiry.value : null;
  const first = useFirstReading(isReading(inquiry.status));
  const title = inquiry.status === 'missing' ? copy.missing.title : (detail?.subject ?? copy.title);
  return (
    <ActivityPage
      current="support"
      viewer={{ signedIn: true, unreadCount, restricted }}
      homeHref={AUTH_ARRIVAL_PATH}
      back={[crumbs.support, { href: serviceRoute(servicePaths.inquiries), label: copy.back }]}
      palette={palette}
      listPane={
        list ? (
          <ListPane
            title={inquiriesCopy.title}
            href={serviceRoute(servicePaths.inquiries)}
            list={list}
          >
            {(page) => (
              <InquiryRows rows={page.rows} label={inquiriesCopy.title} currentId={detail?.id} />
            )}
          </ListPane>
        ) : undefined
      }
      title={title}
      reading={first}
      description={
        detail ? (
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge tone={inquiryTone(detail.status)}>
              {supportStatusLabels[detail.status]}
            </StatusBadge>
            <span>
              {supportCategoryLabels[detail.category]}
              {detail.appealCategory ? ` · ${appealCategoryLabels[detail.appealCategory]}` : ''}
              {` · ${copy.created(detail.createdAt)}`}
            </span>
          </span>
        ) : undefined
      }
    >
      <LoadStatus
        status={inquiry.status}
        copy={copy.load}
        missing={copy.missing.title}
        onRetry={onRetry}
      >
        <ThreadSkeleton />
      </LoadStatus>
      {inquiry.status === 'missing' ? (
        <EmptyState
          icon={SearchX}
          title={copy.missing.title}
          description={copy.missing.detail}
          action={
            <UpLink href={serviceRoute(servicePaths.inquiries)} className={secondaryButton}>
              {copy.missing.action}
            </UpLink>
          }
        />
      ) : inquiry.status === 'ready' ? (
        <>
          {justSent && inquiry.value.status === 'OPEN' ? (
            <Callout
              tone="positive"
              role="status"
              title={
                restricted
                  ? copy.restrictedSent[inquiry.value.category === 'APPEAL' ? 'appeal' : 'inquiry']
                  : inquiry.value.category === 'APPEAL'
                    ? copy.appealSent
                    : copy.sent
              }
            />
          ) : null}
          {inquiry.value.decision ? (
            <AppealDecisionNotice outcome={inquiry.value.decision} inThread />
          ) : null}
          <AppealOfPart inquiry={inquiry.value} record={appealed} />
          <PageSection title={copy.thread}>
            <ol className="flex flex-col gap-3">
              {inquiry.value.messages.map((message, index, all) => (
                <Message
                  key={message.id}
                  message={message}
                  itemRef={index === all.length - 1 ? lastMessage : undefined}
                />
              ))}
            </ol>
          </PageSection>
          {inquiry.value.status !== 'CLOSED' ? (
            <>
              <Reply
                key={inquiry.value.messages.length}
                waiting={inquiry.value.status === 'WAITING_USER'}
                reply={reply}
                limitedUntil={replyLimitedUntil}
                resultRef={replyResult}
                onReply={onReply}
              />
              <MailPart on={inquiry.value.emailReplyConsent} mail={mail} onChange={onMailChange} />
            </>
          ) : unsentReply !== null ? (
            <UnsentReply
              unsent={unsentReply}
              areaRef={closed}
              withdrawal={withdrawal}
              onCarryOn={onCarryOn}
            />
          ) : (
            <LockedReply canWriteNew={!restricted} />
          )}
        </>
      ) : null}
    </ActivityPage>
  );
}

// What an appeal is about: the record with the way to its page, or only the appeal's kind when the record cannot be read.
// The box is blank as a whole while the record is read, the kind it already knows included (fe.ds.loading-skeleton).
function AppealOfPart({
  inquiry: { appealOf, appealCategory },
  record,
}: {
  inquiry: InquiryDetail;
  record: AppealedRead;
}) {
  if (!appealOf || !appealCategory) return null;
  const label = inquiryDetailCopy.appealOf[appealOf];
  const kind = appealCategoryLabels[appealCategory];
  const reading = typeof record === 'string';
  return (
    <PageSection title={label}>
      <LoadStatus
        side
        status={reading ? record : record ? 'ready' : 'unavailable'}
        copy={inquiryDetailCopy.appealLoad[appealOf]}
      >
        <Skeleton>
          <ItemList>
            <BlankRow icon title={<Bar className="w-40" />} description={<WordsBar of={kind} />} />
          </ItemList>
        </Skeleton>
      </LoadStatus>
      {reading ? null : (
        <ItemList label={label}>
          {record ? (
            <ItemRow
              href={serviceRoute(record.path)}
              icon={ShieldAlert}
              title={record.title}
              description={kind}
            />
          ) : (
            <ItemRow icon={ShieldAlert} title={kind} />
          )}
        </ItemList>
      )}
    </PageSection>
  );
}

// The thread's name over the boxes of the inquiry and one answer, while they are read.
function ThreadSkeleton() {
  return (
    <PageSection title={inquiryDetailCopy.thread}>
      <Skeleton className="flex flex-col gap-3">
        {['sm:ml-10', 'sm:mr-10'].map((side) => (
          <div
            key={side}
            className={`flex flex-col gap-1.5 rounded-panel border border-stroke-subtle bg-layer-default p-4 ${side}`}
          >
            <span className="text-label">
              <Bar className="w-20" />
            </span>
            <span className="text-body-sm">
              <Bar className="w-full" />
              <Bar className="w-48" />
            </span>
          </div>
        ))}
      </Skeleton>
    </PageSection>
  );
}

function Message({
  message,
  itemRef,
}: {
  message: InquiryMessage;
  /** The last message takes the focus after the member's answer joined the thread. */
  itemRef?: RefObject<HTMLLIElement | null>;
}) {
  const mine = message.sender === 'USER';
  return (
    <li
      ref={itemRef}
      tabIndex={itemRef ? -1 : undefined}
      className={`flex flex-col gap-1.5 rounded-panel border p-4 focus:outline-none ${
        mine
          ? 'border-brand-stroke bg-brand-weak sm:ml-10'
          : 'border-stroke-subtle bg-layer-default sm:mr-10'
      }`}
    >
      <p className="flex items-center justify-between gap-3 text-label text-fg-muted">
        <span className="font-medium text-fg-neutral">
          {inquiryDetailCopy.sender[message.sender]}
        </span>
        <span>{message.at}</span>
      </p>
      <p className="text-body-sm break-words whitespace-pre-line">{message.body}</p>
    </li>
  );
}

// The answer box under the thread. A missing answer says so under the box and keeps the focus there.
function Reply({
  waiting,
  reply,
  limitedUntil,
  resultRef,
  onReply,
}: {
  waiting: boolean;
  reply: ReplySubmit;
  limitedUntil: string | null;
  resultRef: RefObject<HTMLDivElement | null>;
  onReply?: (body: string) => void;
}) {
  const copy = inquiryDetailCopy;
  const [body, setBody] = useState('');
  const [missing, setMissing] = useState(false);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const pending = reply === 'pending';
  useEffect(() => {
    if (missing) areaRef.current?.focus();
  }, [missing]);
  return (
    <PageSection title={copy.reply}>
      {waiting ? (
        <Callout tone="caution" title={copy.waitingUser.title} detail={copy.waitingUser.detail} />
      ) : null}
      {reply === 'failed' ? (
        <FormMessage
          focusRef={resultRef}
          detail={limitedUntil ? copy.replyLimited.detail(limitedUntil) : copy.replyFailed.detail}
        >
          {limitedUntil ? copy.replyLimited.title : copy.replyFailed.title}
        </FormMessage>
      ) : null}
      <form
        noValidate
        aria-busy={pending ? 'true' : undefined}
        onSubmit={(event) => {
          event.preventDefault();
          if (pending) return;
          if (body.trim().length === 0) {
            setMissing(true);
            areaRef.current?.focus();
            return;
          }
          onReply?.(body.trim());
        }}
        className="flex flex-col gap-3"
      >
        <TextAreaField
          label={copy.reply}
          labelHidden
          value={body}
          onChange={(value) => {
            setBody(value);
            setMissing(false);
          }}
          rows={4}
          maxLength={inquiryLimits.body}
          placeholder={copy.replyPlaceholder}
          error={missing ? copy.replyMissing : undefined}
          areaRef={areaRef}
        />
        <div className="w-full sm:w-auto sm:self-end">
          <button
            type="submit"
            aria-disabled={pending ? 'true' : undefined}
            className={`${primaryButton} px-6`}
          >
            {pending ? copy.replySending : copy.replySend}
          </button>
        </div>
      </form>
    </PageSection>
  );
}

// The answer box's place in a closed inquiry: a lower gray box with a lock that says why nothing can be written, and the
// way to a new inquiry under it, which a suspended or banned member takes from the restriction's page instead.
function LockedReply({ canWriteNew }: { canWriteNew: boolean }) {
  const copy = inquiryDetailCopy;
  return (
    <PageSection title={copy.reply}>
      <p className="flex min-h-22 items-center justify-center gap-2 rounded-control bg-stroke-subtle px-3 text-body text-fg-muted">
        <Lock aria-hidden="true" className="size-4 shrink-0" />
        {copy.closed.reason}
      </p>
      {canWriteNew ? (
        <Link
          href={serviceRoute(servicePaths.newInquiry)}
          className={`${secondaryButton} sm:self-end`}
        >
          {copy.closed.action}
        </Link>
      ) : null}
    </PageSection>
  );
}

// The answer box of an inquiry closed while the member was writing: what they wrote stays and can still be changed, the
// reason stands under it, and the button goes on with it in a new inquiry where one can take it. From a withdrawal
// request the way leads to the withdrawal instead: an inquiry written by hand does not ask for one, and the request takes
// no words of the member's, so the reason says that they stay behind.
function UnsentReply({
  unsent,
  areaRef,
  withdrawal,
  onCarryOn,
}: {
  unsent: string;
  /** The box takes the focus, so its reason is read with it. */
  areaRef: RefObject<HTMLTextAreaElement | null>;
  withdrawal?: WithdrawalWay;
  onCarryOn?: (body: string) => void;
}) {
  const copy = inquiryDetailCopy;
  const again = withdrawal && copy.unsentWithdrawal[withdrawal.kind];
  const [body, setBody] = useState(unsent);
  return (
    <PageSection title={copy.reply}>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          onCarryOn?.(body.trim());
        }}
        className="flex flex-col gap-3"
      >
        <TextAreaField
          label={copy.reply}
          labelHidden
          value={body}
          onChange={setBody}
          rows={4}
          maxLength={inquiryLimits.body}
          error={(again ?? copy.unsent).reason}
          areaRef={areaRef}
        />
        {withdrawal && again ? (
          <Link
            href={serviceRoute(withdrawal.path)}
            className={`${primaryButton} w-full px-6 sm:w-auto sm:self-end`}
          >
            {again.action}
          </Link>
        ) : onCarryOn ? (
          <div className="w-full sm:w-auto sm:self-end">
            <button type="submit" className={`${primaryButton} px-6`}>
              {copy.unsent.action}
            </button>
          </div>
        ) : null}
      </form>
    </PageSection>
  );
}

// Whether the answers are also mailed. The switch shows the side asked for while it is saved and goes back when that
// failed; it stays in its place, so it keeps the focus and the reason is read as an alert.
function MailPart({
  on,
  mail,
  onChange,
}: {
  on: boolean;
  mail: MailChange;
  onChange?: (on: boolean) => void;
}) {
  const copy = inquiryDetailCopy.mail;
  const pending = mail === 'pending';
  return (
    <div className="flex flex-col gap-2 border-t border-stroke-subtle pt-2">
      <Switch
        label={copy.title}
        checked={pending ? !on : on}
        onChange={onChange}
        pending={pending}
      />
      {mail === 'failed' ? (
        <FormMessage detail={copy.failed.detail}>{copy.failed.title}</FormMessage>
      ) : null}
    </div>
  );
}
