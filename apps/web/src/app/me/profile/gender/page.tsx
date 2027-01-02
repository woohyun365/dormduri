import type { Metadata } from 'next';
import BasicsCorrectionPageClient from '@/settings/BasicsCorrectionPageClient';

export const metadata: Metadata = { title: '성별 정정' };

export default function GenderCorrectionPage() {
  return <BasicsCorrectionPageClient field="gender" />;
}
