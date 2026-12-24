import { moderationTermListResponseSchema } from '@repo/shared/backoffice';
import { readTermAddress } from '@/screens/moderation/term-address';
import { TermsScreen } from '@/screens/moderation/TermsScreen';
import { readBackoffice } from '@/server/backoffice-read';
import { flatSearchParams, pageCursorOf, toSearchParams } from '@/server/page-query';
import { hasPermission, requireFullSession } from '@/server/session';
import { Forbidden } from '@/ui/Forbidden';

export default async function ModerationTermsPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { session } = await requireFullSession();
  if (!hasPermission(session, 'admin:moderation:term-write')) {
    return <Forbidden title="금칙어 사전" />;
  }
  const query = flatSearchParams(await searchParams);
  const address = readTermAddress(query);
  const terms = await readBackoffice(
    '/moderation/terms',
    moderationTermListResponseSchema,
    toSearchParams({ ...address, ...pageCursorOf(query) }),
  );
  if (terms.kind === 'forbidden') {
    return <Forbidden title="금칙어 사전" />;
  }
  return <TermsScreen list={terms.data} address={address} />;
}
