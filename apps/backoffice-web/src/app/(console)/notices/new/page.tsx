import { notFound } from 'next/navigation';
import { backofficeNoticeDetailResponseSchema } from '@repo/shared/backoffice';
import { NewNoticeScreen } from '@/screens/notices/NewNoticeScreen';
import { readBackofficeTarget } from '@/server/backoffice-read';
import { flatSearchParams, isUuid } from '@/server/page-query';
import { hasPermission, requireFullSession } from '@/server/session';
import { Forbidden } from '@/ui/Forbidden';

export default async function NewNoticePage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { session } = await requireFullSession();
  if (!hasPermission(session, 'admin:notice:edit')) {
    return <Forbidden title="새 공지" />;
  }
  // `from` names the notice whose text the new draft starts with.
  const { from } = flatSearchParams(await searchParams);
  if (from !== undefined && !isUuid(from)) notFound();
  const source = from
    ? await readBackofficeTarget(`/notices/${from}`, backofficeNoticeDetailResponseSchema)
    : null;
  if (source?.kind === 'forbidden') {
    return <Forbidden title="새 공지" />;
  }
  return <NewNoticeScreen key={from ?? 'blank'} source={source?.data.notice ?? null} />;
}
