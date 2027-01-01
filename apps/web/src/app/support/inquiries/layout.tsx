import type { ReactNode } from 'react';
import InquiriesLayout from '@/support/InquiriesLayout';

export default function InquiriesAreaLayout({ children }: { children: ReactNode }) {
  return <InquiriesLayout>{children}</InquiriesLayout>;
}
