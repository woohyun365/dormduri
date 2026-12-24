import type { Metadata } from 'next';
import RecoveryEmailPageClient from '@/settings/RecoveryEmailPageClient';

export const metadata: Metadata = { title: '복구 이메일' };

export default function RecoveryEmailPage() {
  return <RecoveryEmailPageClient />;
}
