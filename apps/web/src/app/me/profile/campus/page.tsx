import type { Metadata } from 'next';
import BasicsCorrectionPageClient from '@/settings/BasicsCorrectionPageClient';

export const metadata: Metadata = { title: '캠퍼스 정정' };

export default function CampusCorrectionPage() {
  return <BasicsCorrectionPageClient field="campus" />;
}
