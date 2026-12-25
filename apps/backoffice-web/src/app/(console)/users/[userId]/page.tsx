import { notFound } from 'next/navigation';
import {
  backofficeUserDetailResponseSchema,
  backofficeViewPurposeSchema,
} from '@repo/shared/backoffice';
import { MemberPurposeScreen } from '@/screens/users/MemberPurposeScreen';
import { MemberScreen } from '@/screens/users/MemberScreen';
import { readBackofficeTarget } from '@/server/backoffice-read';
import { flatSearchParams, isUuid } from '@/server/page-query';
import { hasPermission, requireFullSession } from '@/server/session';
import { Forbidden } from '@/ui/Forbidden';

export default async function MemberPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ userId: string }>;
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { session } = await requireFullSession();
  if (!hasPermission(session, 'admin:user:read')) {
    return <Forbidden title="회원" />;
  }
  const { userId } = await params;
  if (!isUuid(userId)) notFound();
  const query = flatSearchParams(await searchParams);
  const purpose = backofficeViewPurposeSchema.safeParse(query.purpose);
  // Without a purpose nothing is read: the operator says why first (operator-access.md OA-R12).
  if (!purpose.success) return <MemberPurposeScreen userId={userId} />;
  // Each read is recorded as a view of this member (OA-R12): read it once a page.
  const detail = await readBackofficeTarget(
    `/users/${userId}`,
    backofficeUserDetailResponseSchema,
    new URLSearchParams({ purpose: purpose.data }),
  );
  if (detail.kind === 'forbidden') {
    return <Forbidden title="회원" />;
  }
  const reviewItemId =
    purpose.data === 'NICKNAME_REVIEW' &&
    query.review !== undefined &&
    isUuid(query.review) &&
    hasPermission(session, 'admin:moderation:nickname-review')
      ? query.review
      : null;
  const readId = crypto.randomUUID();
  return (
    <MemberScreen
      key={readId}
      readId={readId}
      detail={detail.data}
      purpose={purpose.data}
      canEndSessions={hasPermission(session, 'admin:user:session-end')}
      canGrantAcademicChange={hasPermission(session, 'admin:user:academic-grant')}
      canDecideSanctions={hasPermission(session, 'admin:sanction:decide')}
      canDecideAppeals={hasPermission(session, 'admin:appeal:decide')}
      canEnforceNickname={hasPermission(session, 'admin:user:nickname-enforce')}
      reviewItemId={reviewItemId}
    />
  );
}
