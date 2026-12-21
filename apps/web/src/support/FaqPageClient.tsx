'use client';

import type { SupportTicketCategory } from '@repo/shared/support';
import { FaqScreen } from '@/screens/support';
import { faqQuestionPath, servicePaths } from '@/screens/ui/model/servicePaths';
import { readAs } from '@/settings/hooks/useMember';
import { supportApi } from './api/supportApi';
import { useSupportRead } from './hooks/useSupportRead';
import { useSupportViewer } from './hooks/useSupportViewer';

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
  const { viewer } = useSupportViewer(
    openId === null ? servicePaths.faq : faqQuestionPath(openId),
    mayBeSignedIn,
  );
  const faqs = useSupportRead(supportApi.faqs);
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
