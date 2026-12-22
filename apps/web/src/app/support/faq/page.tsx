import type { Metadata } from 'next';
import { readCategory, type AddressQuery } from '@/screens/support';
import FaqPageClient from '@/support/FaqPageClient';
import { mayBeSignedIn } from '@/support/server/mayBeSignedIn';

export const metadata: Metadata = {
  title: '자주 묻는 질문',
  description: '돔두리 자주 묻는 질문',
};

export default async function FaqPage({ searchParams }: { searchParams: Promise<AddressQuery> }) {
  const category = readCategory(await searchParams);
  return <FaqPageClient category={category} mayBeSignedIn={await mayBeSignedIn()} />;
}
