'use client';

import { CircleHelp, Inbox } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { inlineLink, primaryButton } from '@/screens/ui/controls/buttons';
import { EmptyState, LoadAnnouncement, LoadStatus, useFirstReading } from '@/screens/ui/feedback';
import type { AuthPalette } from '@/screens/ui/form';
import { PageSection } from '@/screens/ui/frame';
import { ListSkeleton } from '@/screens/ui/list';
import type { LoadState } from '@/screens/ui/model/loadState';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { ActivityPage, serviceRoute, type ActivityViewer } from '@/screens/ui/nav';
import { inquiryFormPath } from '../model/inquiryAddress';
import { supportCopy } from '../model/supportCopy';
import type { FaqEntry, InquiryRow } from '../model/supportRows';
import { CategoryNav } from './CategoryNav';
import { FaqList, FaqSkeleton } from './FaqList';
import { InquiryRows } from './InquiryRows';
import { WaysToWrite } from './WaysToWrite';

/**
 * The home's two reads: the FAQ for everyone and a member's latest inquiries. Without the second (not logged in, or a
 * member the service does not answer until they reconsent) the public address stands in its place.
 */
export type SupportHomeReads = {
  readonly faqs: LoadState<readonly FaqEntry[]>;
  readonly inquiries?: LoadState<readonly InquiryRow[]>;
};

/** The questions the home shows; the rest are on the FAQ page. */
const HOME_FAQS = 5;

// The help center home (/support), as Zendesk and Intercom help centers open: the FAQ first with its kinds, then the
// way to write. It opens without a login and changes with it (Owner OUX-Q13): a member sees the write action and
// their latest inquiries with their state; someone not logged in sees the FAQ and, after it, the ways to write: log in
// first, or mail when they cannot. Writing starts with the question opened last.
export function SupportHomeScreen({
  viewer,
  reads,
  onRetryFaqs,
  onRetryInquiries,
  palette = 'auto',
}: {
  viewer: ActivityViewer;
  reads: SupportHomeReads;
  onRetryFaqs?: () => void;
  onRetryInquiries?: () => void;
  palette?: AuthPalette;
}) {
  const { faqs, inquiries } = reads;
  const held = useFirstReading(faqs.status);
  const [opened, setOpened] = useState<FaqEntry | null>(null);
  const write = inquiryFormPath({ category: opened?.category, faq: opened?.id });
  return (
    <ActivityPage
      current="support"
      viewer={viewer}
      homeHref={viewer.signedIn ? AUTH_ARRIVAL_PATH : '/'}
      palette={palette}
      title={supportCopy.title}
      description={viewer.signedIn ? undefined : supportCopy.description}
      headerAction={
        viewer.signedIn ? (
          <div className="w-full sm:w-auto">
            <Link href={serviceRoute(write)} className={`${primaryButton} px-6`}>
              {supportCopy.write}
            </Link>
          </div>
        ) : undefined
      }
    >
      <PageSection
        title={supportCopy.faq}
        action={<SectionLink href={servicePaths.faq}>{supportCopy.faqAll}</SectionLink>}
      >
        <CategoryNav />
        <LoadStatus status={faqs.status} copy={supportCopy.faqLoad} onRetry={onRetryFaqs}>
          <FaqSkeleton rows={HOME_FAQS} />
        </LoadStatus>
        {faqs.status !== 'ready' ? null : faqs.value.length === 0 ? (
          <EmptyState
            icon={CircleHelp}
            title={supportCopy.faqEmpty.title}
            description={supportCopy.faqEmpty.detail}
          />
        ) : (
          <FaqList items={faqs.value.slice(0, HOME_FAQS)} onOpen={setOpened} />
        )}
      </PageSection>
      {viewer.signedIn && inquiries ? (
        <Mine held={held} inquiries={inquiries} onRetry={onRetryInquiries} />
      ) : held ? null : (
        <WaysToWrite form={viewer.signedIn ? undefined : { href: write, signedIn: false }} mail />
      )}
    </ActivityPage>
  );
}

function SectionLink({ href, children }: { href: string; children: string }) {
  return (
    <Link
      href={serviceRoute(href)}
      className={`${inlineLink} inline-flex min-h-target-min items-center text-body-sm`}
    >
      {children}
    </Link>
  );
}

// The part stands under the questions, whose number and length only their read tells, so what is seen of it waits for
// them (`held`), but not for a read that runs long or runs again. The screen reader's line stays in one place through both.
function Mine({
  held,
  inquiries,
  onRetry,
}: {
  held: boolean;
  inquiries: LoadState<readonly InquiryRow[]>;
  onRetry?: () => void;
}) {
  const { mineLoad } = supportCopy;
  return (
    <>
      <LoadAnnouncement
        status={held ? 'loading' : inquiries.status}
        words={{ loading: mineLoad.loading.title, done: mineLoad.done }}
      />
      {held ? (
        <section className="flex flex-col">
          {/* Nothing moves for a screen reader, so it has the name from the start. */}
          <h2 className="sr-only">{supportCopy.mine}</h2>
          <ListSkeleton heading rows={3} meta trailing />
        </section>
      ) : (
        <MineSection inquiries={inquiries} onRetry={onRetry} />
      )}
    </>
  );
}

function MineSection({
  inquiries,
  onRetry,
}: {
  inquiries: LoadState<readonly InquiryRow[]>;
  onRetry?: () => void;
}) {
  const rows = inquiries.status === 'ready' ? inquiries.value : [];
  return (
    <PageSection
      title={supportCopy.mine}
      action={
        rows.length > 0 ? (
          <SectionLink href={servicePaths.inquiries}>{supportCopy.mineAll}</SectionLink>
        ) : undefined
      }
    >
      <LoadStatus silent status={inquiries.status} copy={supportCopy.mineLoad} onRetry={onRetry}>
        <ListSkeleton rows={3} meta trailing />
      </LoadStatus>
      {inquiries.status !== 'ready' ? null : rows.length === 0 ? (
        <EmptyState
          icon={Inbox}
          title={supportCopy.mineEmpty.title}
          description={supportCopy.mineEmpty.detail}
        />
      ) : (
        <InquiryRows rows={rows} label={supportCopy.mine} />
      )}
    </PageSection>
  );
}
