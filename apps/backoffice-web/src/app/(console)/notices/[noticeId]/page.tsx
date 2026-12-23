import { notFound } from 'next/navigation';
import { backofficeNoticeDetailResponseSchema } from '@repo/shared/backoffice';
import { NoticeEditor } from '@/screens/notices/NoticeEditor';
import { readBackofficeTarget } from '@/server/backoffice-read';
import { isUuid } from '@/server/page-query';
import { hasPermission, requireFullSession } from '@/server/session';
import { Forbidden } from '@/ui/Forbidden';

export default async function NoticePage({
  params,
}: {
  readonly params: Promise<{ noticeId: string }>;
}) {
  const { session } = await requireFullSession();
  const canEdit = hasPermission(session, 'admin:notice:edit');
  const canPublish = hasPermission(session, 'admin:notice:publish');
  if (!canEdit && !canPublish) {
    return <Forbidden title="공지" />;
  }
  const { noticeId } = await params;
  if (!isUuid(noticeId)) notFound();
  const detail = await readBackofficeTarget(
    `/notices/${noticeId}`,
    backofficeNoticeDetailResponseSchema,
  );
  if (detail.kind === 'forbidden') {
    return <Forbidden title="공지" />;
  }
  return (
    <NoticeEditor
      key={detail.data.notice.id}
      notice={detail.data.notice}
      canEdit={canEdit}
      canPublish={canPublish}
      renderedAt={new Date().toISOString()}
    />
  );
}
