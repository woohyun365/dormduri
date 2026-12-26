import { RetentionLookupScreen } from '@/screens/retention/RetentionLookupScreen';
import { hasPermission, requireFullSession } from '@/server/session';
import { Forbidden } from '@/ui/Forbidden';

export default async function RetentionLookupPage() {
  const { session } = await requireFullSession();
  if (!hasPermission(session, 'admin:restricted:retained-vault-read')) {
    return <Forbidden title="대상 찾기" />;
  }
  return (
    <RetentionLookupScreen
      canExport={hasPermission(session, 'admin:restricted:retained-vault-export')}
      canHold={hasPermission(session, 'admin:restricted:retention-hold')}
    />
  );
}
