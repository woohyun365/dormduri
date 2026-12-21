import type { Metadata } from 'next';
import ProfilePageClient from '@/settings/ProfilePageClient';

export const metadata: Metadata = { title: '내 프로필' };

export default function ProfilePage() {
  return <ProfilePageClient />;
}
