'use client';

import {
  isEnforcementAppealCategory,
  SUPPORT_ACCOUNT_WITHDRAWAL_REQUEST_ID,
  type SupportTicketDetailResponse,
  type SupportTicketResponse,
} from '@repo/shared/support';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useAuthSession, useFocusRequests, useRestrictedBar, useSignedInPage } from '@/auth/hooks';
import {
  formatWaitEnd,
  inquiryFormPath,
  InquiryDetailScreen,
  mapInquiryRefusal,
  toInquiryDetail,
  toInquiryRows,
  type InquiryFocusTarget,
  type MailChange,
  type ReplySubmit,
  type WithdrawalWay,
} from '@/screens/support';
import { useAppealedRecord } from '@/safety/hooks/useAppealedRecord';
import { accountPaths } from '@/screens/ui/model/accountPaths';
import { inquiryPath, servicePaths } from '@/screens/ui/model/servicePaths';
import { readAs, readRecordAs } from '@/hooks/usePageRead';
import { useSendAway } from '@/hooks/useSendAway';
import { GatedPage } from '@/components/GatedPage';
import { supportApi } from './api/supportApi';
import { carryInquiry } from './carriedInquiry';
import { useOpenInquiry } from './hooks/useOpenInquiry';

const closedNow = (read: SupportTicketDetailResponse): SupportTicketDetailResponse => ({
  ...read,
  ticket: { ...read.ticket, status: 'CLOSED' },
});

const canCarryOn = ({ category, appealCategory }: SupportTicketResponse, restricted: boolean) =>
  !isEnforcementAppealCategory(appealCategory) && (!restricted || category === 'PRIVACY_REQUEST');

// A withdrawal request says it is one, and only a suspended or banned member asks for one; a member whose restriction is
// over withdraws on the account's own page.
function withdrawalWay(
  { relatedEntityId }: SupportTicketResponse,
  restricted: boolean,
): WithdrawalWay | undefined {
  if (relatedEntityId !== SUPPORT_ACCOUNT_WITHDRAWAL_REQUEST_ID) return undefined;
  return restricted
    ? { kind: 'request', path: servicePaths.withdrawalRequest }
    : { kind: 'delete', path: accountPaths.delete };
}

// One inquiry's controller (/support/inquiries/[id]). An answer joins the thread as the service wrote it. An inquiry
// closed while the page was open refuses the answer, so the page reads it again and shows it closed, with what the
// member wrote still in the box; from there it goes on in a new inquiry of the same kind and subject, unless it is an
// appeal against a measure, which takes one only (IE-R9), or of a kind a suspended or banned member cannot write. A closed
// withdrawal request leads to the withdrawal instead (`withdrawalWay`). A not-found one
// (deleted, or another member's) reads as missing. An appeal's record is read beside it. While the page is open the
// operators' answers and the inquiry's state appear in their place (useOpenInquiry).
export default function InquiryDetailPageClient({
  id,
  justSent,
}: {
  id: string;
  justSent: boolean;
}) {
  const path = inquiryPath(id);
  const { push } = useRouter();
  const session = useAuthSession();
  const page = useSignedInPage(session, { path });
  const restricted = useRestrictedBar(session);
  const sendAway = useSendAway(path);
  const { inquiry, list, refreshAfterReply, unreadCount, announcement } = useOpenInquiry(id, {
    signedIn: page.signedIn,
    restricted: restricted !== undefined,
    onRefused: sendAway,
  });
  const { state, retry, change, show, whileSending } = inquiry;
  const ticket = state.status === 'ready' ? state.value.ticket : null;
  const appealed = useAppealedRecord(ticket);
  const [reply, setReply] = useState<ReplySubmit>('idle');
  const [replyLimitedUntil, setReplyLimitedUntil] = useState<string | null>(null);
  const [sentCount, setSentCount] = useState(0);
  const [mail, setMail] = useState<MailChange>('idle');
  const { focus, askFocus } = useFocusRequests<InquiryFocusTarget>();

  async function handleReply(body: string) {
    setReply('pending');
    const answer = await whileSending(() => supportApi.reply(id, { body }).catch(() => null));
    if (answer?.ok) {
      const { ticket, message } = answer.data;
      change(({ messages }) => ({ ticket, messages: [...messages, message] }));
      refreshAfterReply();
      setSentCount((count) => count + 1);
      setReply('idle');
      askFocus('lastMessage');
      return;
    }
    if (answer && sendAway(answer)) return;
    if (answer?.code === 'SUPPORT_TICKET_CLOSED') {
      const latest = await supportApi.inquiry(id).catch(() => null);
      if (latest?.ok) show(latest.data);
      else change(closedNow);
      setReply('idle');
      askFocus('closed');
      return;
    }
    const failure = answer && mapInquiryRefusal(answer);
    setReplyLimitedUntil(
      failure?.kind === 'limited' ? formatWaitEnd(failure.retryAt, new Date()) : null,
    );
    setReply('failed');
    askFocus('replyResult');
  }

  function carryOn(
    { category, appealCategory, relatedEntityId, subject }: SupportTicketResponse,
    body: string,
  ) {
    carryInquiry({ subject, body });
    push(inquiryFormPath({ category, appeal: appealCategory, related: relatedEntityId }) as Route);
  }

  // Only the mail choice is taken from the answer: what else changed comes with the next read.
  async function handleMailChange(on: boolean) {
    setMail('pending');
    const answer = await whileSending(() => supportApi.changeMail(id, on).catch(() => null));
    if (answer?.ok) {
      const { emailReplyConsent } = answer.data.ticket;
      change(({ ticket, ...rest }) => ({ ...rest, ticket: { ...ticket, emailReplyConsent } }));
    } else if (answer && sendAway(answer)) return;
    setMail(answer?.ok ? 'idle' : 'failed');
  }

  return (
    <GatedPage page={page}>
      <InquiryDetailScreen
        inquiry={readRecordAs(state, (detail) => toInquiryDetail(detail, new Date()))}
        appealed={appealed}
        list={
          list &&
          readAs(list, ({ items, pageInfo }) => ({
            rows: toInquiryRows(
              items.map((item) => (item.id === ticket?.id ? ticket : item)),
              new Date(),
            ),
            hasMore: pageInfo.nextCursor !== null,
          }))
        }
        unreadCount={unreadCount}
        restricted={restricted}
        justSent={justSent}
        reply={reply}
        replyLimitedUntil={replyLimitedUntil}
        sentCount={sentCount}
        announcement={announcement}
        mail={mail}
        focus={focus}
        withdrawal={ticket ? withdrawalWay(ticket, restricted !== undefined) : undefined}
        onReply={(body) => void handleReply(body)}
        onCarryOn={
          ticket && canCarryOn(ticket, restricted !== undefined)
            ? (body) => carryOn(ticket, body)
            : undefined
        }
        onMailChange={(on) => void handleMailChange(on)}
        onRetry={retry}
      />
    </GatedPage>
  );
}
