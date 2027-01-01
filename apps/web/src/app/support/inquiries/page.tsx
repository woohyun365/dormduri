import type { Metadata } from 'next';
import { InquiryUnchosen } from '@/screens/support';

export const metadata: Metadata = { title: '내 문의' };

/** The list itself is the layout's, which stays while an inquiry of it is opened. */
export default function InquiriesPage() {
  return <InquiryUnchosen />;
}
