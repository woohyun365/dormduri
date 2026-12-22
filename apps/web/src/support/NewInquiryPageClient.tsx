'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useAuthSession, useFocusRequests, useSignedInPage } from '@/auth/hooks';
import { useUnreadNotifications } from '@/notifications/hooks/useNotificationFeed';
import {
  formatWaitEnd,
  inquiryFormPath,
  InquiryFormScreen,
  mapInquiryRefusal,
  readInquiryAddress,
  toCreateRequest,
  type AddressQuery,
  type FilledInquiry,
  type InquirySubmit,
} from '@/screens/support';
import { inquiryPath } from '@/screens/ui/model/servicePaths';
import { useSendAway } from '@/settings/hooks/useMember';
import { GatedPage } from '@/settings/SignedInGate';
import { supportApi } from './api/supportApi';
import { dropCarriedInquiry, readCarriedInquiry } from './carriedInquiry';

// The writing page's controller (/support/inquiries/new), an appeal included. What the address says (the kind, the
// appeal's record, the question opened last) comes back with the member after a login or a reconsent. A sent inquiry's
// own page takes this page's place in the history, so going back does not open a form already sent. An answer a closed
// inquiry refused fills the form once.
export default function NewInquiryPageClient({ query }: { query: AddressQuery }) {
  const address = readInquiryAddress(query);
  const path = inquiryFormPath(address);
  const { replace } = useRouter();
  const page = useSignedInPage(useAuthSession(), { path });
  const unreadCount = useUnreadNotifications(page.signedIn);
  const sendAway = useSendAway(path);
  const [submit, setSubmit] = useState<InquirySubmit>({ status: 'idle' });
  const { focus, askFocus } = useFocusRequests<'result'>();
  const [carried] = useState(readCarriedInquiry);
  useEffect(dropCarriedInquiry, []);

  function fail(failure: InquirySubmit) {
    setSubmit(failure);
    askFocus('result');
  }

  async function handleSubmit(values: FilledInquiry) {
    setSubmit({ status: 'pending' });
    const answer = await supportApi.create(toCreateRequest(values, address)).catch(() => null);
    if (!answer) fail({ status: 'network' });
    else if (answer.ok) replace(`${inquiryPath(answer.data.ticket.id)}?sent=1` as Route);
    else if (!sendAway(answer)) {
      const failure = mapInquiryRefusal(answer);
      fail(
        failure.kind === 'limited'
          ? { status: 'limited', until: formatWaitEnd(failure.retryAt, new Date()) }
          : { status: failure.kind },
      );
    }
  }

  return (
    <GatedPage page={page}>
      <InquiryFormScreen
        key={path}
        address={address}
        initial={carried}
        unreadCount={unreadCount}
        submit={submit}
        focus={focus}
        onSubmit={(values) => void handleSubmit(values)}
      />
    </GatedPage>
  );
}
