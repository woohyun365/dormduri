import type { Metadata } from 'next';
import RecordsPageClient from '@/safety/RecordsPageClient';

export const metadata: Metadata = { title: '신고·제재 기록' };

export default function RecordsPage() {
  return <RecordsPageClient />;
}
