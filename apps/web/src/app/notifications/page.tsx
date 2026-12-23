import type { Metadata } from 'next';
import NotificationsPageClient from '@/notifications/NotificationsPageClient';

export const metadata: Metadata = { title: '알림' };

export default function NotificationsPage() {
  return <NotificationsPageClient />;
}
