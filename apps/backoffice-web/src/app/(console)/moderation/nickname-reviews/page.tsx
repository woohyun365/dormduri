import {
  nicknameReviewListResponseSchema,
  nicknameReviewStatusSchema,
} from '@repo/shared/backoffice';
import { NicknameReviewsScreen } from '@/screens/moderation/NicknameReviewsScreen';
import { readBackoffice } from '@/server/backoffice-read';
import { flatSearchParams, pageCursorOf, toSearchParams } from '@/server/page-query';
import { hasPermission, requireFullSession } from '@/server/session';
import { Forbidden } from '@/ui/Forbidden';

export default async function NicknameReviewsPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { session } = await requireFullSession();
  if (!hasPermission(session, 'admin:moderation:nickname-review')) {
    return <Forbidden title="닉네임 검토" />;
  }
  const query = flatSearchParams(await searchParams);
  // A status the screen does not know opens the ones to review.
  const status = nicknameReviewStatusSchema.catch('OPEN').parse(query.status);
  const reviews = await readBackoffice(
    '/moderation/nickname-reviews',
    nicknameReviewListResponseSchema,
    toSearchParams({ status, ...pageCursorOf(query) }),
  );
  if (reviews.kind === 'forbidden') {
    return <Forbidden title="닉네임 검토" />;
  }
  return <NicknameReviewsScreen list={reviews.data} status={status} />;
}
