import type { Metadata } from 'next';
import CorrectionPageClient from '@/settings/CorrectionPageClient';

export const metadata: Metadata = { title: '단과대 정정' };

export default function CollegeCorrectionPage() {
  return <CorrectionPageClient field="college" />;
}
