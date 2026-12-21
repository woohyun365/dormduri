'use client';

import { SearchX, ShieldAlert } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { primaryButton, secondaryButton } from '@/screens/ui/controls/buttons';
import { EmptyState, LoadStatus, StatusBadge } from '@/screens/ui/feedback';
import { Callout, FormMessage, TextAreaField, type AuthPalette } from '@/screens/ui/form';
import { useFocusRequest } from '@/screens/ui/form/focus';
import { PageSection } from '@/screens/ui/frame';
import { ItemList, ItemRow, ListPane } from '@/screens/ui/list';
import type { FocusRequest } from '@/screens/ui/model/focusRequest';
import type { LoadState } from '@/screens/ui/model/loadState';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { ActivityPage, serviceRoute } from '@/screens/ui/nav';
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
  type InquiryDetail,
  type InquiryMessage,
  type InquiryPage,
} from '../model/supportRows';
import { InquiryRows } from './InquiryRows';

/** Sending an answer: not sent, running, or failed (what was written stays). */
export type ReplySubmit = 'idle' | 'pending' | 'failed';

/** Turning the mailed copy of answers off: as it is, running, failed, or turned off just now. */
export type MailOff = 'idle' | 'pending' | 'failed' | 'done';

/** The inquiry's read, or none to show: deleted or not the member's own (the same answer for both). */
export type InquiryRead = LoadState<InquiryDetail> | { readonly status: 'missing' };

/** Where the focus goes after an action whose control went away or failed. */
export type InquiryFocusTarget = 'replyResult' | 'lastMessage' | 'closed' | 'mailResult';

// One inquiry (/support/inquiries/[id]), where a notification of an answer opens: its kind, state and day on top,
// the messages in order (the member's on the brand's weak color), and the way to answer while it is open. An appeal
// names what it is about, and the sent line says when its result comes. An inquiry the operators asked about says so
// above the answer box; a closed one has no box and leads to a new inquiry. An answer an inquiry refused because it had
// just been closed stays in its box, and the button carries it into a new inquiry (Owner 2026-12-21). While answers are
// also mailed, the member can turn that off, a closed inquiry included. An inquiry the member cannot see reads as not
// found, never as someone else's. From 2xl the member's inquiries stand beside it with this inquiry's row marked (Owner
// OUX-Q16).
export function InquiryDetailScreen({
  inquiry,
  list,
  unreadCount,
  justSent = false,
  reply = 'idle',
  unsentReply = null,
  mail = 'idle',
  focus = null,
  onReply,
  onCarryOn,
  onMailOff,
  onRetry,
  palette = 'auto',
}: {
  inquiry: InquiryRead;
  /** The member's inquiries' first page, for the list beside the inquiry from 2xl. */
  list?: LoadState<InquiryPage>;
  unreadCount: number;
  /** Opened right after writing it: the sent line stands on top. */
  justSent?: boolean;
  reply?: ReplySubmit;
  /** An answer the inquiry refused because it had just been closed: it stays in the box, to go on in a new inquiry. */
  unsentReply?: string | null;
  mail?: MailOff;
  focus?: FocusRequest<InquiryFocusTarget> | null;
  onReply?: (body: string) => void;
  /** Goes on with the refused answer in a new inquiry. */
  onCarryOn?: (body: string) => void;
  onMailOff?: () => void;
  onRetry?: () => void;
  palette?: AuthPalette;
}) {
  const copy = inquiryDetailCopy;
  const replyResult = useRef<HTMLDivElement>(null);
  const lastMessage = useRef<HTMLLIElement>(null);
  const closed = useRef<HTMLTextAreaElement>(null);
  const mailResult = useRef<HTMLDivElement>(null);
  useFocusRequest(focus, { replyResult, lastMessage, closed, mailResult });
  const detail = inquiry.status === 'ready' ? inquiry.value : null;
  const title = inquiry.status === 'missing' ? copy.missing.title : (detail?.subject ?? copy.title);
  return (
    <ActivityPage
      current="support"
      viewer={{ signedIn: true, unreadCount }}
      homeHref={AUTH_ARRIVAL_PATH}
      back={{ href: serviceRoute(servicePaths.inquiries), label: copy.back }}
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
      {inquiry.status === 'missing' ? (
        <EmptyState
          icon={SearchX}
          title={copy.missing.title}
          description={copy.missing.detail}
          action={
            <Link href={serviceRoute(servicePaths.inquiries)} className={secondaryButton}>
              {copy.missing.action}
            </Link>
          }
        />
      ) : inquiry.status !== 'ready' ? (
        <LoadStatus phase={inquiry.status} copy={copy.load} onRetry={onRetry} />
      ) : (
        <>
          {justSent && inquiry.value.status === 'OPEN' ? (
            <Callout
              tone="positive"
              role="status"
              title={inquiry.value.category === 'APPEAL' ? copy.appealSent : copy.sent}
            />
          ) : null}
          <AppealOfPart inquiry={inquiry.value} />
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
            <Reply
              key={inquiry.value.messages.length}
              waiting={inquiry.value.status === 'WAITING_USER'}
              reply={reply}
              resultRef={replyResult}
              onReply={onReply}
            />
          ) : unsentReply !== null ? (
            <UnsentReply unsent={unsentReply} areaRef={closed} onCarryOn={onCarryOn} />
          ) : (
            <Callout
              tone="info"
              title={copy.closed.title}
              detail={copy.closed.detail}
              action={
                <Link href={serviceRoute(servicePaths.newInquiry)} className={secondaryButton}>
                  {copy.closed.action}
                </Link>
              }
            />
          )}
          <MailPart
            on={inquiry.value.emailReplyConsent}
            mail={mail}
            resultRef={mailResult}
            onMailOff={onMailOff}
          />
        </>
      )}
    </ActivityPage>
  );
}

// What an appeal is about, by its kind. The record itself and the way to it come with the member's safety records.
function AppealOfPart({ inquiry: { appealOf, appealCategory } }: { inquiry: InquiryDetail }) {
  if (!appealOf || !appealCategory) return null;
  const label = inquiryDetailCopy.appealOf[appealOf];
  return (
    <PageSection title={label}>
      <ItemList label={label}>
        <ItemRow icon={ShieldAlert} title={appealCategoryLabels[appealCategory]} />
      </ItemList>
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
  resultRef,
  onReply,
}: {
  waiting: boolean;
  reply: ReplySubmit;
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
        <FormMessage focusRef={resultRef} detail={copy.replyFailed.detail}>
          {copy.replyFailed.title}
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

// The answer box of an inquiry closed while the member was writing: what they wrote stays and can still be changed, the
// reason stands under it, and the button goes on with it in a new inquiry.
function UnsentReply({
  unsent,
  areaRef,
  onCarryOn,
}: {
  unsent: string;
  /** The box takes the focus, so its reason is read with it. */
  areaRef: RefObject<HTMLTextAreaElement | null>;
  onCarryOn?: (body: string) => void;
}) {
  const copy = inquiryDetailCopy;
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
          error={copy.unsent.reason}
          areaRef={areaRef}
        />
        <div className="w-full sm:w-auto sm:self-end">
          <button type="submit" className={`${primaryButton} px-6`}>
            {copy.unsent.action}
          </button>
        </div>
      </form>
    </PageSection>
  );
}

// The mailed copy of the answers while it is on, and the way to turn it off. The button goes away once it is off, so
// the result takes the focus.
function MailPart({
  on,
  mail,
  resultRef,
  onMailOff,
}: {
  on: boolean;
  mail: MailOff;
  resultRef: RefObject<HTMLDivElement | null>;
  onMailOff?: () => void;
}) {
  const copy = inquiryDetailCopy.mail;
  if (!on) {
    return mail === 'done' ? (
      <Callout tone="positive" role="status" focusRef={resultRef} title={copy.done} />
    ) : null;
  }
  const pending = mail === 'pending';
  return (
    <div className="flex flex-col gap-3">
      {mail === 'failed' ? (
        <FormMessage focusRef={resultRef} detail={copy.failed.detail}>
          {copy.failed.title}
        </FormMessage>
      ) : null}
      <div className="flex items-center justify-between gap-4 rounded-panel border border-stroke-subtle bg-layer-default p-4">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-body-sm font-medium">{copy.title}</p>
          <p className="text-body-sm text-fg-muted">{copy.detail}</p>
        </div>
        <button
          type="button"
          aria-label={pending ? undefined : copy.offName}
          aria-disabled={pending ? 'true' : undefined}
          onClick={pending ? undefined : onMailOff}
          className={secondaryButton}
        >
          {pending ? copy.turningOff : copy.off}
        </button>
      </div>
    </div>
  );
}
