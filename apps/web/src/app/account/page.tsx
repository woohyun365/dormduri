import type { Metadata } from 'next';
import AccountArrivalPageClient from '@/auth/flows/account-arrival/AccountArrivalPageClient';

export const metadata: Metadata = { title: '계정' };

export default function AccountPage() {
  return <AccountArrivalPageClient />;
}
