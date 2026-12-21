import type { Metadata } from 'next';
import NicknamePageClient from '@/settings/NicknamePageClient';

export const metadata: Metadata = { title: '닉네임 변경' };

export default function NicknamePage() {
  return <NicknamePageClient />;
}
