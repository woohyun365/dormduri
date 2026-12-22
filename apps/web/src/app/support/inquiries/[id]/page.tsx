import type { Metadata } from 'next';
import type { AddressQuery } from '@/screens/support';
import InquiryDetailPageClient from '@/support/InquiryDetailPageClient';

export const metadata: Metadata = { title: '문의 내용' };

export default async function InquiryPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<AddressQuery>;
}) {
  const [{ id }, { sent }] = await Promise.all([params, searchParams]);
  return <InquiryDetailPageClient key={id} id={id} justSent={sent === '1'} />;
}
