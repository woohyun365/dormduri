import type { Metadata } from 'next';
import { mayBeSignedIn } from '@/support/server/mayBeSignedIn';
import SupportHomePageClient from '@/support/SupportHomePageClient';

export const metadata: Metadata = {
  title: '고객센터',
  description: '돔두리 자주 묻는 질문과 문의',
};

export default async function SupportPage() {
  return <SupportHomePageClient mayBeSignedIn={await mayBeSignedIn()} />;
}
