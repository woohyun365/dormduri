import type { Metadata } from 'next';
import FaqPageClient from '@/support/FaqPageClient';
import { mayBeSignedIn } from '@/support/server/mayBeSignedIn';

export const metadata: Metadata = {
  title: '자주 묻는 질문',
  description: '돔두리 자주 묻는 질문',
};

export default async function FaqQuestionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <FaqPageClient openId={id} mayBeSignedIn={await mayBeSignedIn()} />;
}
