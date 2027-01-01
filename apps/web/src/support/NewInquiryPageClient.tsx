'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useAuthSession, useFocusRequests, useRestrictedBar, useSignedInPage } from '@/auth/hooks';
import { sayDone } from '@/done/doneNotice';
import { useUnreadNotifications } from '@/hooks/useUnreadNotifications';
import {
  inquiryFormPath,
  InquiryFormScreen,
  inquirySent,
  isAppealWithoutRecord,
  mapInquiryRefusal,
  readInquiryAddress,
  toCreateRequest,
  type AddressQuery,
  type FilledInquiry,
  type InquirySubmit,
} from '@/screens/support';
import { SUPPORT_TICKET_CATEGORY_RESTRICTED_CODE } from '@repo/shared/support';
import { safetyApi } from '@/safety/api/safetyApi';
import { inquiryPath, servicePaths } from '@/screens/ui/model/servicePaths';
import { useSendAway } from '@/hooks/useSendAway';
import { GatedPage } from '@/components/GatedPage';
import { supportApi } from './api/supportApi';
import { useSendLimit } from './hooks/useSendLimit';
import { dropCarriedInquiry, readCarriedInquiry } from './carriedInquiry';

// The writing page's controller (/support/inquiries/new), an appeal included. What the address says (the kind, the
// appeal's record, the question opened last) comes back with the member after a login or a reconsent. A sent inquiry's
// own page takes this page's place in the history, so going back does not open a form already sent. An answer a closed
// inquiry refused fills the form once. An appeal starts from the record it is about, so an address without one goes to
// the member's records (a suspended or banned member's restriction). A measure already appealed opens that appeal. Over the
// limit of inquiries the button is off until the time the service told (useSendLimit).
export default function NewInquiryPageClient({ query }: { query: AddressQuery }) {
  const address = readInquiryAddress(query);
  const path = inquiryFormPath(address);
  const { replace } = useRouter();
  const session = useAuthSession();
  const page = useSignedInPage(session, { path });
  const restricted = useRestrictedBar(session);
  const unreadCount = useUnreadNotifications(page.signedIn && !restricted);
  const sendAway = useSendAway(path);
  const [submit, setSubmit] = useState<InquirySubmit>({ status: 'idle' });
  const limit = useSendLimit();
  const { focus, askFocus } = useFocusRequests<'result'>();
  const [carried] = useState(readCarriedInquiry);
  useEffect(dropCarriedInquiry, []);

  const toRecords = page.signedIn && isAppealWithoutRecord(address);
  const records = restricted ? servicePaths.restricted : servicePaths.records;
  useEffect(() => {
    if (toRecords) replace(records as Route);
  }, [toRecords, records, replace]);

  function fail(failure: InquirySubmit) {
    setSubmit(failure);
    askFocus('result');
  }

  /** The appeal the measure already has, or null when it cannot be read. */
  async function writtenAppeal(): Promise<string | null> {
    if (address.related === null) return null;
    const measure = await safetyApi.measure(address.related).catch(() => null);
    return measure?.ok ? (measure.data.notice.appeal?.id ?? null) : null;
  }

  async function handleSubmit(values: FilledInquiry) {
    limit.clear();
    setSubmit({ status: 'pending' });
    const answer = await supportApi.create(toCreateRequest(values, address)).catch(() => null);
    if (!answer) fail({ status: 'network' });
    else if (answer.ok) {
      const { id, category } = answer.data.ticket;
      const { done, next } = inquirySent(category, restricted !== undefined);
      sayDone(done, next);
      replace(`${inquiryPath(id)}?sent=1` as Route);
    } else if (answer.code === SUPPORT_TICKET_CATEGORY_RESTRICTED_CODE) {
      // The account was suspended or banned after this page opened.
      replace(servicePaths.restricted as Route);
    } else if (!sendAway(answer)) {
      const failure = mapInquiryRefusal(answer);
      if (failure.kind === 'alreadyAppealed') {
        const appeal = await writtenAppeal();
        if (appeal !== null) {
          replace(inquiryPath(appeal) as Route);
          return;
        }
      }
      if (failure.kind === 'limited') {
        limit.begin(failure.retryAt);
        setSubmit({ status: 'idle' });
        askFocus('result');
      } else fail({ status: failure.kind });
    }
  }

  if (toRecords) return null;
  return (
    <GatedPage page={page}>
      <InquiryFormScreen
        key={path}
        address={address}
        initial={carried}
        unreadCount={unreadCount}
        restricted={restricted}
        submit={limit.limit && !limit.over ? { status: 'limited', ...limit.limit } : submit}
        focus={focus}
        onSubmit={(values) => void handleSubmit(values)}
      />
    </GatedPage>
  );
}
