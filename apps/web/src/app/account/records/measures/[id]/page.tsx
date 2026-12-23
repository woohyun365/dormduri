import type { Metadata } from 'next';
import MeasureDetailPageClient from '@/safety/MeasureDetailPageClient';

export const metadata: Metadata = { title: '조치 내용' };

export default async function MeasurePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <MeasureDetailPageClient key={id} id={id} />;
}
