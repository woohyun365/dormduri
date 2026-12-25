import {
  backofficeAppealQueueQuerySchema,
  backofficeAppealQueueResponseSchema,
} from '@repo/shared/backoffice';
import { AppealsScreen } from '@/screens/appeals/AppealsScreen';
import { readBackoffice } from '@/server/backoffice-read';
import { flatSearchParams, toSearchParams } from '@/server/page-query';
import { hasPermission, requireFullSession } from '@/server/session';
import { Forbidden } from '@/ui/Forbidden';

const pageSchema = backofficeAppealQueueQuerySchema.pick({ cursor: true });

export default async function AppealsPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { session } = await requireFullSession();
  if (!hasPermission(session, 'admin:appeal:decide')) {
    return <Forbidden title="이의" />;
  }
  // An address the list does not know opens the first page.
  const address = pageSchema.safeParse(flatSearchParams(await searchParams));
  const appeals = await readBackoffice(
    '/appeals',
    backofficeAppealQueueResponseSchema,
    toSearchParams(address.success ? address.data : {}),
  );
  if (appeals.kind === 'forbidden') {
    return <Forbidden title="이의" />;
  }
  return (
    <AppealsScreen
      appeals={appeals.data.items}
      nextCursor={appeals.data.pageInfo.nextCursor}
      renderedAt={new Date().toISOString()}
    />
  );
}
