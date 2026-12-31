'use client';

import { ArrowUp, Lock } from 'lucide-react';
import Link from 'next/link';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { secondaryButton, tallPrimaryButton } from '@/screens/ui/controls/buttons';
import { UpLink } from '@/screens/ui/controls/UpLink';
import {
  Bar,
  EmptyState,
  LoadStatus,
  Skeleton,
  StatusWord,
  useFirstReading,
  WordsBar,
} from '@/screens/ui/feedback';
import { Callout, ResultNote, Switch, TextAreaField, type AuthPalette } from '@/screens/ui/form';
import { useFocusAfterResult, useFocusRequest } from '@/screens/ui/form/focus';
import { BlankPlainRow, ListPane, PlainList, PlainRow, useOpenAtLast } from '@/screens/ui/list';
import type { FocusRequest } from '@/screens/ui/model/focusRequest';
import { phaseOf, type LoadState } from '@/screens/ui/model/loadState';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { ActivityPage, crumbs, serviceRoute, type RestrictedBar } from '@/screens/ui/nav';
import { inquiryLimits } from '../model/inquiryForm';
import { inquirySent } from '../model/inquirySent';
import {
  appealCategoryLabels,
  inquiriesCopy,
  inquiryDetailCopy,
  inquiryFormCopy,
  supportCategoryLabels,
  supportStatusLabels,
} from '../model/supportCopy';
import {
  inquiryTone,
  type AppealedRead,
  type InquiryAnnouncement,
  type InquiryDetail,
  type InquiryMessage,
  type InquiryPage,
} from '../model/supportRows';
import { AppealDecisionNotice } from './AppealDecisionNotice';
import { InquiryRows } from './InquiryRows';
import { NewAnswerButton } from './NewAnswerButton';
import { WithdrawalCancelPart, type WithdrawalCancel } from './WithdrawalCancelPart';

/** Sending an answer: not sent, running, or failed (what was written stays). */
export type ReplySubmit = 'idle' | 'pending' | 'failed';

/** When the member may answer again; `held` keeps the button off until then. */
export type ReplyLimit = { readonly until: string; readonly held: boolean };

/** Turning the mailed copy of answers on or off: as it is, being saved, or failed (it stays as it was). */
export type MailChange = 'idle' | 'pending' | 'failed';

/** The inquiry's read, or none to show: deleted or not the member's own (the same answer for both). */
export type InquiryRead = LoadState<InquiryDetail> | { readonly status: 'missing' };

/** Where a member goes on from a closed withdrawal request: a restricted one asks again, any other withdraws alone. */
export type WithdrawalWay = { readonly kind: 'request' | 'delete'; readonly path: string };

/** Where the focus goes after an action whose control went away or failed. */
export type InquiryFocusTarget = 'replyResult' | 'lastMessage' | 'closed';

// One inquiry (/support/inquiries/[id]), where a notification of an answer opens: its subject, state, kind and time on
// top, its text under them with no box, and past a line the operators' answers and the member's follow-ups like a chat in the
// order they were written, and the way to write more while it is open (Owner 2026-12-26). An appeal names what it is
// about with the way to that record, and once it is sent a line says when its result comes. An inquiry the operators asked
// about says so above the answer box; a closed one keeps the box's place locked and leads to a new inquiry (Owner
// 2026-12-22). What the member was writing when the inquiry closed stays in its box, and the button carries it into a new
// inquiry (Owner 2026-12-21). Until it is closed the member turns the mailed copy of the answers on and
// off, and a withdrawal request can be taken back at the end of the page. An inquiry the member cannot see reads as not found, never as someone else's. From 2xl the member's inquiries
// stand beside it with this inquiry's row marked (Owner OUX-Q16). A long one opens at its last message (Owner 2026-12-30).
export function InquiryDetailScreen({
  inquiry,
  appealed = null,
  list,
  unreadCount,
  restricted,
  justSent = false,
  reply = 'idle',
  replyLimit = null,
  sentCount = 0,
  draft = '',
  announcement,
  mail = 'idle',
  focus = null,
  withdrawal,
  cancel,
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
  /** Opened right after writing it: what comes next stands on top. */
  justSent?: boolean;
  reply?: ReplySubmit;
  /** Set after a failed answer that was one too many. */
  replyLimit?: ReplyLimit | null;
  /** How many follow-ups were sent from this page: each takes its words out of the box, not what was written meanwhile. */
  sentCount?: number;
  /** What the box holds at first. */
  draft?: string;
  announcement?: InquiryAnnouncement;
  mail?: MailChange;
  focus?: FocusRequest<InquiryFocusTarget> | null;
  /** Set for a withdrawal request, which goes on there once it is closed and not in a new inquiry. */
  withdrawal?: WithdrawalWay;
  /** Set for an open withdrawal request, which the member can take back. */
  cancel?: WithdrawalCancel;
  onReply?: (body: string) => void;
  /**
   * Goes on with what was being written in a new inquiry; none where no new one can take it (a measure takes one appeal, and
   * a suspended or banned member writes only some kinds).
   */
  onCarryOn?: (body: string) => void;
  onMailChange?: (on: boolean) => void;
  onRetry?: () => void;
  palette?: AuthPalette;
}) {
  const copy = inquiryDetailCopy;
  const next =
    inquiry.status === 'ready'
      ? inquirySent(inquiry.value.category, restricted !== undefined).next
      : null;
  const replyResult = useRef<HTMLDivElement>(null);
  const lastMessage = useRef<HTMLLIElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const lock = useRef<HTMLParagraphElement>(null);
  const items = useRef(new Map<string, HTMLLIElement>());
  // After a follow-up joined them the focus goes to it, but stays in a box where the member already writes the next one.
  // An inquiry that closed with nothing after its text says so in the box's place, and the focus goes there.
  const afterSending = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    afterSending.current = box.current?.value.trim()
      ? box.current
      : (lastMessage.current ?? lock.current ?? box.current);
  });
  useFocusRequest(focus, { replyResult, lastMessage: afterSending, closed: box });
  const detail = inquiry.status === 'ready' ? inquiry.value : null;
  const sentNow = justSent && detail?.status === 'OPEN';
  // What comes next after sending and an appeal's decision stand at the top, so the page opens there.
  useOpenAtLast(detail?.id ?? null, lastMessage, sentNow || Boolean(detail?.decision));
  const first = useFirstReading(inquiry.status === 'loading');
  const title = inquiry.status === 'missing' ? copy.missing.title : (detail?.subject ?? copy.title);
  return (
    <ActivityPage
      current="inquiries"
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
      titleSize="record"
      reading={first}
      description={
        detail ? (
          <>
            <StatusWord tone={inquiryTone(detail.status)}>
              {supportStatusLabels[detail.status]}
            </StatusWord>
            {` · ${supportCategoryLabels[detail.category]}`}
            {detail.appealCategory ? ` · ${appealCategoryLabels[detail.appealCategory]}` : ''}
            {` · ${detail.createdAt}`}
          </>
        ) : undefined
      }
    >
      <p role="status" className="sr-only">
        {announcement ? <span key={announcement.id}>{announcement.text}</span> : null}
      </p>
      <LoadStatus
        status={phaseOf(inquiry)}
        copy={copy.load}
        missing={copy.missing.title}
        onRetry={onRetry}
      >
        <TextSkeleton />
      </LoadStatus>
      {inquiry.status === 'missing' ? (
        <EmptyState
          picture="document"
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
          {sentNow && next ? <p className="text-body-sm text-fg-quiet">{next}</p> : null}
          {inquiry.value.decision ? (
            <AppealDecisionNotice outcome={inquiry.value.decision} inThread />
          ) : null}
          <AppealOfPart inquiry={inquiry.value} record={appealed} />
          <Messages
            messages={inquiry.value.messages}
            afterRecord={inquiry.value.appealOf !== null}
            lastRef={lastMessage}
            items={items}
          />
          {announcement && announcement.answerIds.length > 0 ? (
            <NewAnswerButton answerIds={announcement.answerIds} items={items} />
          ) : null}
          <Reply
            line={inquiry.value.messages.length < 2}
            sentCount={sentCount}
            status={inquiry.value.status}
            draft={draft}
            reply={reply}
            limited={replyLimit}
            resultRef={replyResult}
            boxRef={box}
            lockRef={lock}
            canWriteNew={!restricted}
            withdrawal={withdrawal}
            onReply={onReply}
            onCarryOn={onCarryOn}
          />
          {inquiry.value.status !== 'CLOSED' ? (
            <MailPart on={inquiry.value.emailReplyConsent} mail={mail} onChange={onMailChange} />
          ) : null}
          {cancel ? <WithdrawalCancelPart cancel={cancel} /> : null}
        </>
      ) : null}
    </ActivityPage>
  );
}

// What an appeal is about: the record with the way to its page, or only the appeal's kind when the record cannot be read.
// The row is blank as a whole while the record is read, the kind it already knows included (fe.ds.loading-skeleton), but no
// longer than the read's first attempt: once that got no answer the kind shows, and the record when it comes.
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
  const blank = record === 'loading';
  const known = typeof record === 'string' ? null : record;
  return (
    <Part title={label} titleShown>
      <LoadStatus
        side
        status={typeof record === 'string' ? 'loading' : record ? 'ready' : 'unavailable'}
        copy={inquiryDetailCopy.appealLoad[appealOf]}
      >
        {blank ? (
          <Skeleton>
            <PlainList>
              <BlankPlainRow opens label={<Bar className="w-40" />} note={<WordsBar of={kind} />} />
            </PlainList>
          </Skeleton>
        ) : null}
      </LoadStatus>
      {blank ? null : (
        <PlainList label={label}>
          {known ? (
            <PlainRow href={serviceRoute(known.path)} label={known.title} note={kind} />
          ) : (
            <PlainRow label={kind} />
          )}
        </PlainList>
      )}
    </Part>
  );
}

// A part of the page, which has no boxes (Owner 2026-12-28). Its name is for a screen reader where the page's order says it
// to the eye, and a line parts it from the one before unless the two are one talk.
function Part({
  title,
  count,
  titleShown = false,
  line = false,
  apart = false,
  children,
}: {
  title: string;
  /** How many the part holds, after its name. */
  count?: number;
  titleShown?: boolean;
  line?: boolean;
  /** More room over it, for the box under the last answer (Owner 2026-12-29). */
  apart?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      className={`flex flex-col ${titleShown ? '' : 'gap-3'} ${line ? 'mt-1.5 border-t border-stroke-subtle pt-6' : ''} ${apart ? 'mt-4' : ''}`}
    >
      <h2 className={titleShown ? 'text-body-sm font-semibold text-fg-quiet' : 'sr-only'}>
        {count === undefined ? title : `${title} ${count}`}
      </h2>
      {children}
    </section>
  );
}

const text = 'text-body-lg break-words whitespace-pre-line';
// 40px to the eye in a target of 44.
const roundSend =
  'inline-flex size-target-primary items-center justify-center rounded-full border-2 border-transparent bg-brand-solid bg-clip-padding text-fg-on-brand focus-visible:focus-ring aria-disabled:bg-stroke-subtle aria-disabled:text-fg-muted';

// The inquiry's text while it is read. Whether anything came after it is not known yet.
function TextSkeleton() {
  return (
    <Part title={inquiryDetailCopy.text}>
      <Skeleton className={text}>
        <Bar className="w-full" />
        <Bar className="w-48" />
      </Skeleton>
    </Part>
  );
}

// The inquiry's text and, once there are any, the answers and follow-ups after it. The number counts the operators'
// answers only (support-communication.md SC-R8).
function Messages({
  messages: [first, ...later],
  afterRecord,
  lastRef,
  items,
}: {
  messages: readonly InquiryMessage[];
  /** The record an appeal is about stands over the text. */
  afterRecord: boolean;
  /** The last of them takes the focus after the member's follow-up joined it. */
  lastRef: RefObject<HTMLLIElement | null>;
  /** Each of them by its id, for the way to a new answer. */
  items: RefObject<Map<string, HTMLLIElement>>;
}) {
  const copy = inquiryDetailCopy;
  return (
    <>
      {first ? (
        <Part title={copy.text} line={afterRecord}>
          <p className={text}>{first.body}</p>
        </Part>
      ) : null}
      {later.length > 0 ? (
        <Part
          line
          title={copy.answers}
          count={later.filter(({ sender }) => sender === 'OPERATOR').length}
        >
          <ol className="flex flex-col gap-5.5">
            {later.map((message, index) => (
              <Message
                key={message.id}
                message={message}
                itemRef={(item) => {
                  if (item) items.current.set(message.id, item);
                  else items.current.delete(message.id);
                  if (index === later.length - 1) lastRef.current = item;
                }}
              />
            ))}
          </ol>
        </Part>
      ) : null}
    </>
  );
}

// One of them, as in a chat: the operators' on the left on a faint face, the member's on the right on a stronger gray, at
// most as wide as leaves the side clear (Owner 2026-12-26 PC9-Q49, 2026-12-28). Each has a border no one sees until forced
// colors take the fill away. Each can hold the focus: the member's own keeps it when an answer comes after it.
function Message({
  message,
  itemRef,
}: {
  message: InquiryMessage;
  itemRef: (item: HTMLLIElement | null) => void;
}) {
  const own = message.sender === 'USER';
  return (
    <li
      ref={itemRef}
      tabIndex={-1}
      className={`flex scroll-mt-4 flex-col gap-1.5 focus:outline-none ${own ? 'items-end' : 'items-start'}`}
    >
      <p className="flex flex-wrap gap-x-1.5 text-body-sm text-fg-quiet">
        <span
          className={`font-semibold ${message.sender === 'OPERATOR' ? 'text-fg-brand' : 'text-fg-neutral'}`}
        >
          {inquiryDetailCopy.sender[message.sender]}
        </span>
        <span>{message.at}</span>
      </p>
      <p
        className={`max-w-41/50 rounded-sheet border border-transparent px-4 py-2.5 text-body break-words whitespace-pre-line ${
          own ? 'rounded-tr-input bg-stroke-subtle' : 'rounded-tl-input bg-control-fill'
        }`}
      >
        {message.body}
      </p>
    </li>
  );
}

// The box for a follow-up, under the answers: one line at first that grows with what is written, with a round arrow inside
// it to send it, the same at every width (Owner 2026-12-29). Enter is a new line everywhere. A missing one says so under
// the box and keeps the focus there.
//
// When the inquiry closes under what the member is writing, the same box stays with their words, the focus and the place
// in them: the reason stands under it, and the button goes on in a new inquiry where one can take it. From a withdrawal
// request the way leads to the withdrawal instead: an inquiry written by hand does not ask for one, and the request takes
// no words of the member's, so the reason says that they stay behind. An empty box makes way for the lock, unless it holds
// the focus: the member is about to write, and the focus and their place on the page would go with it.
function Reply({
  line,
  sentCount,
  status,
  draft,
  reply,
  limited,
  resultRef,
  boxRef,
  lockRef,
  canWriteNew,
  withdrawal,
  onReply,
  onCarryOn,
}: {
  /** Nothing came after the inquiry's text, so a line parts the box from it. */
  line: boolean;
  sentCount: number;
  status: InquiryDetail['status'];
  draft: string;
  reply: ReplySubmit;
  limited: ReplyLimit | null;
  resultRef: RefObject<HTMLDivElement | null>;
  /** The box takes the focus when the inquiry refused what was sent, so the reason is read with it. */
  boxRef: RefObject<HTMLTextAreaElement | null>;
  /** What stands in the box's place once the inquiry is closed. */
  lockRef: RefObject<HTMLParagraphElement | null>;
  canWriteNew: boolean;
  withdrawal?: WithdrawalWay;
  onReply?: (body: string) => void;
  onCarryOn?: (body: string) => void;
}) {
  const copy = inquiryDetailCopy;
  const closed = status === 'CLOSED';
  const sendRef = useRef<HTMLButtonElement>(null);
  const resultId = useId();
  const [body, setBody] = useState(draft);
  const [missing, setMissing] = useState(false);
  const [focused, setFocused] = useState(false);
  const [wasClosed, setWasClosed] = useState(closed);
  const [keepsBox, setKeepsBox] = useState(draft !== '');
  const [sent, setSent] = useState({ count: sentCount, words: '' });
  if (sentCount !== sent.count) {
    setSent({ count: sentCount, words: '' });
    setBody(body.startsWith(sent.words) ? body.slice(sent.words.length).trimStart() : body);
  }
  if (closed !== wasClosed) {
    setWasClosed(closed);
    setKeepsBox(focused || body.trim() !== '');
  }
  useEffect(() => {
    if (missing) boxRef.current?.focus();
  }, [missing, boxRef]);
  const pending = reply === 'pending';
  const failed = !closed && reply === 'failed';
  const held = failed && limited !== null && limited.held;
  useFocusAfterResult(failed, pending, sendRef);
  if (closed && !keepsBox)
    return <LockedReply line={line} lockRef={lockRef} canWriteNew={canWriteNew} />;

  const again = withdrawal && copy.unsentWithdrawal[withdrawal.kind];
  // The box is still the active element when the whole window loses the focus.
  const noteFocus = () => setFocused(document.activeElement === boxRef.current);
  function handleSubmit() {
    if (closed) return onCarryOn?.(body.trim());
    if (pending) return;
    if (held) return resultRef.current?.focus();
    if (body.trim() !== '') {
      setSent({ count: sentCount, words: body });
      return onReply?.(body.trim());
    }
    setMissing(true);
    boxRef.current?.focus();
  }
  return (
    <Part title={copy.reply} line={line} apart={!line}>
      {status === 'WAITING_USER' ? (
        <Callout tone="caution" title={copy.waitingUser.title} detail={copy.waitingUser.detail} />
      ) : null}
      <form
        noValidate
        aria-busy={pending ? 'true' : undefined}
        onSubmit={(event) => {
          event.preventDefault();
          handleSubmit();
        }}
        onFocus={noteFocus}
        onBlur={noteFocus}
        className="flex flex-col gap-3"
      >
        {failed ? (
          <ResultNote
            id={resultId}
            tone={limited ? 'caution' : 'danger'}
            focusRef={resultRef}
            title={limited ? copy.replyLimited.title : copy.replyFailed.title}
            detail={limited ? copy.replyLimited.detail(limited.until) : copy.replyFailed.detail}
          />
        ) : null}
        <TextAreaField
          label={copy.reply}
          labelHidden
          value={body}
          onChange={(value) => {
            setBody(value);
            setMissing(false);
          }}
          maxLength={inquiryLimits.reply}
          placeholder={copy.replyPlaceholder}
          hint={
            body.length < inquiryLimits.reply * 0.9
              ? undefined
              : inquiryFormCopy.bodyHint(body.length, inquiryLimits.reply)
          }
          error={closed ? (again ?? copy.unsent).reason : missing ? copy.replyMissing : undefined}
          areaRef={boxRef}
          composer
          action={
            closed ? undefined : (
              <button
                ref={sendRef}
                type="submit"
                aria-disabled={pending || held ? 'true' : undefined}
                aria-describedby={failed ? resultId : undefined}
                className={roundSend}
              >
                <ArrowUp aria-hidden="true" className="size-5 shrink-0" />
                <span className="sr-only">{pending ? copy.replySending : copy.replySend}</span>
              </button>
            )
          }
        />
        {!closed ? null : withdrawal && again ? (
          <Link
            href={serviceRoute(withdrawal.path)}
            className={`${tallPrimaryButton} sm:w-auto sm:self-end`}
          >
            {again.action}
          </Link>
        ) : onCarryOn ? (
          <div className="w-full sm:w-auto sm:self-end">
            <button type="submit" className={tallPrimaryButton}>
              {copy.unsent.action}
            </button>
          </div>
        ) : null}
      </form>
    </Part>
  );
}

// The answer box's place in a closed inquiry: a gray box as low as the box it stands for, with a lock that says why nothing can be written, and the
// way to a new inquiry under it, which a suspended or banned member takes from the restriction's page instead.
function LockedReply({
  line,
  lockRef,
  canWriteNew,
}: {
  line: boolean;
  lockRef: RefObject<HTMLParagraphElement | null>;
  canWriteNew: boolean;
}) {
  const copy = inquiryDetailCopy;
  return (
    <Part title={copy.reply} line={line} apart={!line}>
      <p
        ref={lockRef}
        tabIndex={-1}
        className="flex min-h-control items-center justify-center gap-2 rounded-composer bg-stroke-subtle px-3 text-body text-fg-muted focus:outline-none"
      >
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
    </Part>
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
        <ResultNote tone="danger" title={copy.failed.title} detail={copy.failed.detail} />
      ) : null}
    </div>
  );
}
