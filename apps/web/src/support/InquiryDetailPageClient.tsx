'use client';

import {
  isEnforcementAppealCategory,
  SUPPORT_ACCOUNT_WITHDRAWAL_REQUEST_ID,
  type SupportTicketDetailResponse,
  type SupportTicketResponse,
} from '@repo/shared/support';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useCallback, useState } from 'react';
import { useAuthSession, useFocusRequests, useRestrictedBar, useSignedInPage } from '@/auth/hooks';
import { useUnreadNotifications } from '@/hooks/useUnreadNotifications';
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
import { readAs, readRecordAs, usePageRead } from '@/hooks/usePageRead';
import { useSendAway } from '@/hooks/useSendAway';
import { GatedPage } from '@/components/GatedPage';
import { supportApi } from './api/supportApi';
import { carryInquiry } from './carriedInquiry';
import { useWideWindow } from '@/hooks/useWideWindow';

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
// (deleted, or another member's) reads as missing. An appeal's record is read beside it.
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
  const unreadCount = useUnreadNotifications(page.signedIn && !restricted);
  const sendAway = useSendAway(path);
  const read = useCallback((signal: AbortSignal) => supportApi.inquiry(id, signal), [id]);
  const { state, retry, change } = usePageRead(read, {
    when: page.signedIn,
    onRefused: sendAway,
  });
  const appealed = useAppealedRecord(state.status === 'ready' ? state.value.ticket : null);
  const wide = useWideWindow();
  const list = usePageRead(supportApi.inquiries, { when: page.signedIn && wide && !restricted });
  const [reply, setReply] = useState<ReplySubmit>('idle');
  const [replyLimitedUntil, setReplyLimitedUntil] = useState<string | null>(null);
  const [unsentReply, setUnsentReply] = useState<string | null>(null);
  const [mail, setMail] = useState<MailChange>('idle');
  const { focus, askFocus } = useFocusRequests<InquiryFocusTarget>();

  async function handleReply(body: string) {
    setReply('pending');
    const answer = await supportApi.reply(id, { body }).catch(() => null);
    if (answer?.ok) {
      const { ticket, message } = answer.data;
      change(({ messages }) => ({ ticket, messages: [...messages, message] }));
      setReply('idle');
      askFocus('lastMessage');
      return;
    }
    if (answer && sendAway(answer)) return;
    if (answer?.code === 'SUPPORT_TICKET_CLOSED') {
      const latest = await supportApi.inquiry(id).catch(() => null);
      change(latest?.ok ? () => latest.data : closedNow);
      setUnsentReply(body);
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

  // Only the mail choice is taken from the answer: were the inquiry closed meanwhile, the box being written in would go.
  async function handleMailChange(on: boolean) {
    setMail('pending');
    const answer = await supportApi.changeMail(id, on).catch(() => null);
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
          wide && !restricted
            ? readAs(list.state, ({ items, pageInfo }) => ({
                rows: toInquiryRows(items, new Date()),
                hasMore: pageInfo.nextCursor !== null,
              }))
            : undefined
        }
        unreadCount={unreadCount}
        restricted={restricted}
        justSent={justSent}
        reply={reply}
        replyLimitedUntil={replyLimitedUntil}
        unsentReply={unsentReply}
        mail={mail}
        focus={focus}
        withdrawal={
          state.status === 'ready'
            ? withdrawalWay(state.value.ticket, restricted !== undefined)
            : undefined
        }
        onReply={(body) => void handleReply(body)}
        onCarryOn={
          state.status === 'ready' && canCarryOn(state.value.ticket, restricted !== undefined)
            ? (body) => carryOn(state.value.ticket, body)
            : undefined
        }
        onMailChange={(on) => void handleMailChange(on)}
        onRetry={retry}
      />
    </GatedPage>
  );
}
