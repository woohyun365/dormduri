import type { Metadata } from 'next';
import SupportHomePageClient from '@/support/SupportHomePageClient';
import { mayBeSignedIn } from '@/support/server/mayBeSignedIn';

export const metadata: Metadata = {
  title: '고객센터',
  description: '돔두리 자주 묻는 질문',
};

export default async function FaqQuestionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SupportHomePageClient openId={id} mayBeSignedIn={await mayBeSignedIn()} />;
}
