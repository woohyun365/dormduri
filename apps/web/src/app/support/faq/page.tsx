import type { Metadata } from 'next';
import { readCategory, type AddressQuery } from '@/screens/support';
import SupportHomePageClient from '@/support/SupportHomePageClient';
import { mayBeSignedIn } from '@/support/server/mayBeSignedIn';

export const metadata: Metadata = {
  title: '고객센터',
  description: '돔두리 자주 묻는 질문',
};

export default async function FaqPage({ searchParams }: { searchParams: Promise<AddressQuery> }) {
  const category = readCategory(await searchParams);
  return <SupportHomePageClient category={category} mayBeSignedIn={await mayBeSignedIn()} />;
}
