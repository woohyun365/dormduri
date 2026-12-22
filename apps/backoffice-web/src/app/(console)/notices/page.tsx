import {
  backofficeNoticeListQuerySchema,
  backofficeNoticeListResponseSchema,
} from '@repo/shared/backoffice';
import { NoticesScreen } from '@/screens/notices/NoticesScreen';
import { readBackoffice } from '@/server/backoffice-read';
import { flatSearchParams, toSearchParams } from '@/server/page-query';
import { hasPermission, requireFullSession } from '@/server/session';
import { Forbidden } from '@/ui/Forbidden';

export default async function NoticesPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { session } = await requireFullSession();
  const canEdit = hasPermission(session, 'admin:notice:edit');
  if (!canEdit && !hasPermission(session, 'admin:notice:publish')) {
    return <Forbidden title="공지" />;
  }
  const parsed = backofficeNoticeListQuerySchema.safeParse(flatSearchParams(await searchParams));
  const query = parsed.success ? parsed.data : backofficeNoticeListQuerySchema.parse({});
  const notices = await readBackoffice(
    '/notices',
    backofficeNoticeListResponseSchema,
    toSearchParams(query),
  );
  if (notices.kind === 'forbidden') {
    return <Forbidden title="공지" />;
  }
  return (
    <NoticesScreen
      notices={notices.data.items}
      canEdit={canEdit}
      status={query.status ?? null}
      severity={query.severity ?? null}
      nextCursor={notices.data.pageInfo.nextCursor}
      renderedAt={new Date().toISOString()}
    />
  );
}
