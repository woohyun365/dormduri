import type { Metadata } from 'next';
import AccountPasswordPageClient from '@/auth/flows/account-password/AccountPasswordPageClient';

export const metadata: Metadata = { title: '비밀번호 변경' };

export default function AccountPasswordPage() {
  return <AccountPasswordPageClient />;
}
