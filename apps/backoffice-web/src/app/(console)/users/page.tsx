import { MemberSearchScreen } from '@/screens/users/MemberSearchScreen';
import { hasPermission, requireFullSession } from '@/server/session';
import { Forbidden } from '@/ui/Forbidden';

export default async function MemberSearchPage() {
  const { session } = await requireFullSession();
  if (!hasPermission(session, 'admin:user:read')) {
    return <Forbidden title="회원 찾기" />;
  }
  return (
    <MemberSearchScreen
      canEndSessions={hasPermission(session, 'admin:user:session-end')}
      canGrantAcademicChange={hasPermission(session, 'admin:user:academic-grant')}
      canDecideSanctions={hasPermission(session, 'admin:sanction:decide')}
      canDecideAppeals={hasPermission(session, 'admin:appeal:decide')}
      canEnforceNickname={hasPermission(session, 'admin:user:nickname-enforce')}
    />
  );
}
