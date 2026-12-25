'use client';

import type { BackofficeUserDetailResponse, BackofficeViewPurpose } from '@repo/shared/backoffice';
import { useRemovedBySessionEnd } from '@/client/session-end';
import { Notice } from '@/ui/Notice';
import { PageHeader } from '@/ui/PageHeader';
import { TextLink } from '@/ui/TextLink';
import { MemberDetail } from './MemberDetail';

/** 회원 하나, opened from a nickname review or by its address. The member goes away when the session ends. */
export function MemberScreen({
  readId,
  detail,
  purpose,
  canEndSessions,
  canGrantAcademicChange,
  canDecideSanctions,
  canDecideAppeals,
  canEnforceNickname,
  reviewItemId,
}: {
  /** One for each server read of the member: a read taken away stays away, a new one shows. */
  readonly readId: string;
  readonly detail: BackofficeUserDetailResponse;
  readonly purpose: BackofficeViewPurpose;
  readonly canEndSessions: boolean;
  readonly canGrantAcademicChange: boolean;
  readonly canDecideSanctions: boolean;
  readonly canDecideAppeals: boolean;
  readonly canEnforceNickname: boolean;
  readonly reviewItemId: string | null;
}) {
  const removed = useRemovedBySessionEnd(readId);
  return (
    <>
      <PageHeader
        title="회원"
        meta={
          reviewItemId ? (
            <TextLink href="/moderation/nickname-reviews">닉네임 검토로 돌아가기</TextLink>
          ) : (
            <TextLink href="/users">회원 찾기</TextLink>
          )
        }
      />
      {removed ? (
        <Notice tone="info" role="status">
          접속이 끝나 회원 정보를 지웠습니다. 다시 로그인한 뒤 여세요.
        </Notice>
      ) : (
        <MemberDetail
          detail={detail}
          purpose={purpose}
          canEndSessions={canEndSessions}
          canGrantAcademicChange={canGrantAcademicChange}
          canDecideSanctions={canDecideSanctions}
          canDecideAppeals={canDecideAppeals}
          canEnforceNickname={canEnforceNickname}
          reviewItemId={reviewItemId}
        />
      )}
    </>
  );
}
