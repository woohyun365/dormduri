'use client';

import type { SupportTicketCategory } from '@repo/shared/support';
import { CircleHelp } from 'lucide-react';
import { useState } from 'react';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { EmptyState, LoadStatus, useFirstReading } from '@/screens/ui/feedback';
import { Callout, type AuthPalette } from '@/screens/ui/form';
import type { LoadState } from '@/screens/ui/model/loadState';
import { ActivityPage, crumbs, type ActivityViewer } from '@/screens/ui/nav';
import { inquiryFormPath } from '../model/inquiryAddress';
import { faqCopy, supportCopy } from '../model/supportCopy';
import type { FaqEntry } from '../model/supportRows';
import { CategoryNav } from './CategoryNav';
import { FaqList, FaqSkeleton } from './FaqList';
import { WaysToWrite } from './WaysToWrite';

// The FAQ page (/support/faq?category=): the kinds as links with the one shown marked, the questions of that kind
// opening in place, and at the end the way to write when none answered (a member writes; someone not logged in logs
// in first or mails). It opens without a login (Owner OUX-Q13). A question's own address (/support/faq/[id], Owner
// OUX-Q28) opens this page of its kind with that question open and in view; a question no longer there says so above
// the list. Writing takes the kind and the id of the question opened last, else the kind shown.
export function FaqScreen({
  viewer,
  category = null,
  faqs,
  openId = null,
  onRetry,
  palette = 'auto',
}: {
  viewer: ActivityViewer;
  /** The kind in the address; none shows every kind, or the kind of the question in the address. */
  category?: SupportTicketCategory | null;
  faqs: LoadState<readonly FaqEntry[]>;
  /** The question in the address, open and in view. */
  openId?: string | null;
  onRetry?: () => void;
  palette?: AuthPalette;
}) {
  const held = useFirstReading(faqs.status);
  const all = faqs.status === 'ready' ? faqs.value : [];
  const addressed = all.find((item) => item.id === openId) ?? null;
  const kind = category ?? addressed?.category ?? null;
  const shown = all.filter((item) => kind === null || item.category === kind);
  const [picked, setPicked] = useState<FaqEntry | null>(null);
  const opened = picked ?? addressed;
  const write = inquiryFormPath({ category: opened?.category ?? kind, faq: opened?.id });
  const empty = kind === null ? supportCopy.faqEmpty : faqCopy.categoryEmpty;
  return (
    <ActivityPage
      current="support"
      viewer={viewer}
      homeHref={viewer.signedIn ? AUTH_ARRIVAL_PATH : '/'}
      back={[crumbs.support]}
      palette={palette}
      title={faqCopy.title}
    >
      <CategoryNav current={kind} withAll />
      <LoadStatus status={faqs.status} copy={supportCopy.faqLoad} onRetry={onRetry}>
        <FaqSkeleton rows={6} />
      </LoadStatus>
      {faqs.status !== 'ready' ? null : (
        <>
          {openId !== null && !addressed ? (
            <Callout
              tone="info"
              title={faqCopy.questionMissing.title}
              detail={faqCopy.questionMissing.detail}
            />
          ) : null}
          {shown.length === 0 ? (
            <EmptyState icon={CircleHelp} title={empty.title} description={empty.detail} />
          ) : (
            <FaqList items={shown} openId={openId} onOpen={setPicked} />
          )}
        </>
      )}
      {/* It stands under the questions, so it waits for them, but not for a read that runs long or runs again. */}
      {held || (viewer.signedIn && viewer.restricted) ? null : (
        <WaysToWrite form={{ href: write, signedIn: viewer.signedIn }} mail={!viewer.signedIn} />
      )}
    </ActivityPage>
  );
}
