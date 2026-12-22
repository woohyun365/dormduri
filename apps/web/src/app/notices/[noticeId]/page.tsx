import type { Metadata } from 'next';
import NoticeDetailPageClient from '@/notices/NoticeDetailPageClient';
import { mayBeSignedIn } from '@/support/server/mayBeSignedIn';

export const metadata: Metadata = { title: '공지사항' };

export default async function NoticePage({ params }: { params: Promise<{ noticeId: string }> }) {
  const { noticeId } = await params;
  return (
    <NoticeDetailPageClient key={noticeId} id={noticeId} mayBeSignedIn={await mayBeSignedIn()} />
  );
}
