'use client';

import type { SupportTicketCategory } from '@repo/shared/support';
import { CircleHelp, SearchX } from 'lucide-react';
import { useState } from 'react';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { EmptyState, LoadStatus } from '@/screens/ui/feedback';
import { Callout, type AuthPalette } from '@/screens/ui/form';
import { phaseOf, type LoadState } from '@/screens/ui/model/loadState';
import { ActivityPage, type ActivityViewer } from '@/screens/ui/nav';
import { faqTopics, findFaqs } from '../model/faqTopics';
import { inquiryFormPath } from '../model/inquiryAddress';
import { faqCopy, supportCopy } from '../model/supportCopy';
import type { FaqEntry } from '../model/supportRows';
import { CategoryNav, CategorySelect } from './CategoryNav';
import { FaqList, FaqSkeleton } from './FaqList';
import { FaqSearch } from './FaqSearch';
import { WaysToWrite } from './WaysToWrite';

/** How many questions there usually are, all together and of one topic. */
const ALL_ROWS = 11;
const TOPIC_ROWS = 2;

const searchResult = (count: number) =>
  count > 0 ? faqCopy.found(count) : `${faqCopy.none.title}. ${faqCopy.none.detail}`;

// The help center (/support, /support/faq?category= and /support/faq/[id]), in the order of Toss' help center (Owner
// 2026-12-28): the search, the topics, the questions opening in place and, when none answered, the way to write. It opens
// without a login (Owner OUX-Q13). A question's own address (Owner OUX-Q28) opens its topic with that question open and in
// view; a question no longer there says so above the list. What is typed looks through every question, whatever the topic
// shown. Writing takes the topic and the id of the question opened last, else the topic shown.
export function SupportHomeScreen({
  viewer,
  category = null,
  faqs,
  openId = null,
  owesReconsent = false,
  onTopic,
  onRetry,
  palette = 'auto',
}: {
  viewer: ActivityViewer;
  /** The topic in the address; none shows every question, or the topic of the question in the address. */
  category?: SupportTicketCategory | null;
  faqs: LoadState<readonly FaqEntry[]>;
  /** The question in the address, open and in view. */
  openId?: string | null;
  /** A member the service does not answer until they reconsent, who can still write by mail. */
  owesReconsent?: boolean;
  /** Goes to the address of the topic picked from the list a narrow screen opens. */
  onTopic?: (path: string) => void;
  onRetry?: () => void;
  palette?: AuthPalette;
}) {
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<FaqEntry | null>(null);
  const all = faqs.status === 'ready' ? faqs.value : [];
  const addressed = all.find((item) => item.id === openId) ?? null;
  const searching = query.trim() !== '';
  const topic = searching ? null : (category ?? addressed?.category ?? null);
  const shown = searching
    ? findFaqs(all, query)
    : all.filter((item) => topic === null || item.category === topic);
  const opened = picked ?? addressed;
  const write = inquiryFormPath({ category: opened?.category ?? topic, faq: opened?.id });
  const topics = faqTopics(all, category);
  const empty = searching
    ? faqCopy.none
    : topic === null
      ? supportCopy.faqEmpty
      : faqCopy.categoryEmpty;
  return (
    <ActivityPage
      current="support"
      wide
      viewer={viewer}
      homeHref={viewer.signedIn ? AUTH_ARRIVAL_PATH : '/'}
      palette={palette}
      title={supportCopy.title}
      description={viewer.signedIn ? undefined : supportCopy.description}
      descriptionShown="never"
    >
      <div className="max-lg:-mt-2 lg:pt-1">
        <FaqSearch value={query} onChange={setQuery} />
      </div>
      <div className="flex flex-col lg:flex-row lg:gap-16 lg:pt-4">
        <CategoryNav topics={topics} current={topic} onLeave={() => setQuery('')} />
        <CategorySelect
          topics={topics}
          current={topic}
          onPick={(path) => {
            setQuery('');
            onTopic?.(path);
          }}
        />
        {/* The first question stands on the line of the first topic. */}
        <div className="flex min-w-0 flex-1 flex-col gap-7 lg:-mt-2.75">
          <LoadStatus status={phaseOf(faqs)} copy={supportCopy.faqLoad} onRetry={onRetry}>
            <FaqSkeleton rows={category === null && openId === null ? ALL_ROWS : TOPIC_ROWS} />
          </LoadStatus>
          {faqs.status !== 'ready' ? null : (
            <>
              {openId !== null && !addressed && !searching ? (
                <Callout
                  tone="info"
                  title={faqCopy.questionMissing.title}
                  detail={faqCopy.questionMissing.detail}
                />
              ) : null}
              {/* Always there, so what the search found, or that it found nothing, is a change to it and is read out. */}
              <p role="status" className="sr-only">
                {searching ? searchResult(shown.length) : ''}
              </p>
              {shown.length === 0 ? (
                <EmptyState
                  plain
                  icon={searching ? SearchX : CircleHelp}
                  title={empty.title}
                  description={empty.detail}
                />
              ) : (
                <FaqList items={shown} openId={openId} onOpen={setPicked} />
              )}
            </>
          )}
          {viewer.signedIn && viewer.restricted ? null : (
            <WaysToWrite
              href={write}
              signedIn={viewer.signedIn}
              mail={!viewer.signedIn || owesReconsent}
            />
          )}
        </div>
      </div>
    </ActivityPage>
  );
}
