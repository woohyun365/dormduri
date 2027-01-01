'use client';

import { useSelectedLayoutSegment } from 'next/navigation';
import type { ReactNode } from 'react';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import InquiriesPageClient from './InquiriesPageClient';

/** The last part of the address where an inquiry is written: a page of its own. */
const WRITING = servicePaths.newInquiry.split('/').at(-1);

// What stays while the member goes between the list of their inquiries and the inquiries in it (/support/inquiries): the list.
export default function InquiriesLayout({ children }: { children: ReactNode }) {
  const segment = useSelectedLayoutSegment();
  if (segment === WRITING) return children;
  return <InquiriesPageClient openId={segment ?? undefined}>{children}</InquiriesPageClient>;
}
