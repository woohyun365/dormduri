import type { Metadata } from 'next';
import RestrictedPageClient from '@/safety/RestrictedPageClient';

export const metadata: Metadata = { title: '정지 안내' };

export default function RestrictedPage() {
  return <RestrictedPageClient />;
}
