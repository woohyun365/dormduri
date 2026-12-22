import type { Metadata } from 'next';
import type { AddressQuery } from '@/screens/support';
import NewInquiryPageClient from '@/support/NewInquiryPageClient';

export const metadata: Metadata = { title: '문의하기' };

export default async function NewInquiryPage({
  searchParams,
}: {
  searchParams: Promise<AddressQuery>;
}) {
  return <NewInquiryPageClient query={await searchParams} />;
}
