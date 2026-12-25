import type { Metadata } from 'next';
import WithdrawalRequestPageClient from '@/safety/WithdrawalRequestPageClient';

export const metadata: Metadata = { title: '탈퇴 요청' };

export default function WithdrawalRequestPage() {
  return <WithdrawalRequestPageClient />;
}
