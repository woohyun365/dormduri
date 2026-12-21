import type { Metadata } from 'next';
import InquiriesPageClient from '@/support/InquiriesPageClient';

export const metadata: Metadata = { title: '내 문의' };

export default function InquiriesPage() {
  return <InquiriesPageClient />;
}
