'use client';

import type { SupportTicketCategory } from '@repo/shared/support';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { SupportHomeScreen } from '@/screens/support';
import { faqCategoryPath, faqQuestionPath } from '@/screens/ui/model/servicePaths';
import { serviceRoute } from '@/screens/ui/nav';
import { afterWindowReturn } from '@/screens/ui/overlay';
import { useOpenPageVisitor } from '@/hooks/useOpenPageVisitor';
import { readAs, usePageRead } from '@/hooks/usePageRead';
import { supportApi } from './api/supportApi';
import { faqsKeep } from './keptReads';

/** The help center's controller (/support, /support/faq?category= and /support/faq/[id] with that question open). */
export default function SupportHomePageClient({
  category = null,
  openId = null,
  mayBeSignedIn,
}: {
  category?: SupportTicketCategory | null;
  openId?: string | null;
  mayBeSignedIn: boolean;
}) {
  const { push } = useRouter();
  const { viewer, owesReconsent } = useOpenPageVisitor(
    openId === null ? faqCategoryPath(category) : faqQuestionPath(openId),
    mayBeSignedIn,
  );
  const faqs = usePageRead(supportApi.faqs, { keep: faqsKeep });
  // The list a topic is picked from on a phone closes with the pick and goes back over its own history entry.
  const [topic, setTopic] = useState<{ readonly path: string } | null>(null);
  useEffect(
    () => (topic ? afterWindowReturn(() => push(serviceRoute(topic.path))) : undefined),
    [topic, push],
  );
  return (
    <SupportHomeScreen
      viewer={viewer}
      category={category}
      openId={openId}
      faqs={readAs(faqs.state, ({ items }) => items)}
      owesReconsent={owesReconsent}
      onTopic={(path) => setTopic({ path })}
      onRetry={faqs.retry}
    />
  );
}
