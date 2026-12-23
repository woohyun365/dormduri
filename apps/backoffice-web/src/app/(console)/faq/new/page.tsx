import { NewFaqScreen } from '@/screens/faq/NewFaqScreen';
import { hasPermission, requireFullSession } from '@/server/session';
import { Forbidden } from '@/ui/Forbidden';

export default async function NewFaqPage() {
  const { session } = await requireFullSession();
  if (!hasPermission(session, 'admin:faq:edit')) {
    return <Forbidden title="새 FAQ" />;
  }
  return <NewFaqScreen />;
}
