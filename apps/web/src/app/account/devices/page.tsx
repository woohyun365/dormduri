import type { Metadata } from 'next';
import AccountDevicesPageClient from '@/auth/flows/account-devices/AccountDevicesPageClient';

export const metadata: Metadata = { title: '로그인한 기기' };

export default function AccountDevicesPage() {
  return <AccountDevicesPageClient />;
}
