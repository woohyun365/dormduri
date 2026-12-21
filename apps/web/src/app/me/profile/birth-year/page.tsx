import type { Metadata } from 'next';
import CorrectionPageClient from '@/settings/CorrectionPageClient';

export const metadata: Metadata = { title: '출생연도 정정' };

export default function BirthYearCorrectionPage() {
  return <CorrectionPageClient field="birthYear" />;
}
