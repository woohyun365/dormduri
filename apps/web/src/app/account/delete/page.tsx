import type { Metadata } from 'next';
import AccountDeletePageClient from '@/auth/flows/account-delete/AccountDeletePageClient';

export const metadata: Metadata = { title: '탈퇴하기' };

export default function AccountDeletePage() {
  return <AccountDeletePageClient />;
}
