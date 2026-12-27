'use client';

import type { SupportTicketCategory } from '@repo/shared/support';
import { FaqScreen } from '@/screens/support';
import { faqQuestionPath, servicePaths } from '@/screens/ui/model/servicePaths';
import { readAs, usePageRead } from '@/hooks/usePageRead';
import { supportApi } from './api/supportApi';
import { faqsKeep } from './keptReads';
import { useOpenPageVisitor } from '@/hooks/useOpenPageVisitor';

/** The FAQ page's controller (/support/faq, and /support/faq/[id] with one question open). */
export default function FaqPageClient({
  category = null,
  openId = null,
  mayBeSignedIn,
}: {
  category?: SupportTicketCategory | null;
  openId?: string | null;
  mayBeSignedIn: boolean;
}) {
  const { viewer } = useOpenPageVisitor(
    openId === null ? servicePaths.faq : faqQuestionPath(openId),
    mayBeSignedIn,
  );
  const faqs = usePageRead(supportApi.faqs, { keep: faqsKeep });
  return (
    <FaqScreen
      viewer={viewer}
      category={category}
      openId={openId}
      faqs={readAs(faqs.state, ({ items }) => items)}
      onRetry={faqs.retry}
    />
  );
}
