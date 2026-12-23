import type { Metadata } from 'next';
import FindEmailPageClient from '@/auth/flows/find-email/FindEmailPageClient';

export const metadata: Metadata = {
  title: '이메일 찾기',
  description: '등록한 복구 이메일로 인증해 돔두리 로그인 이메일을 찾습니다.',
};

export default function FindEmailPage() {
  return <FindEmailPageClient />;
}
