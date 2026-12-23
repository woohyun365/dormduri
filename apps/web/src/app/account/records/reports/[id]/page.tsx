import type { Metadata } from 'next';
import ReportDetailPageClient from '@/safety/ReportDetailPageClient';

export const metadata: Metadata = { title: '신고 내용' };

export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ReportDetailPageClient key={id} id={id} />;
}
