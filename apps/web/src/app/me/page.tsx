import type { Metadata } from 'next';
import MePageClient from '@/settings/MePageClient';

export const metadata: Metadata = { title: '내 정보' };

export default function MePage() {
  return <MePageClient />;
}
