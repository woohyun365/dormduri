import { memberFeedbackResponseSchema } from '@repo/shared/backoffice';
import { MemberFeedbackScreen } from '@/screens/member-feedback/MemberFeedbackScreen';
import { readBackoffice } from '@/server/backoffice-read';
import { hasPermission, requireFullSession } from '@/server/session';
import { Forbidden } from '@/ui/Forbidden';

export default async function MemberFeedbackPage() {
  const { session } = await requireFullSession();
  if (!hasPermission(session, 'admin:feedback:read')) return <Forbidden title="회원 의견" />;
  const feedback = await readBackoffice('/member-feedback', memberFeedbackResponseSchema);
  if (feedback.kind === 'forbidden') return <Forbidden title="회원 의견" />;
  return <MemberFeedbackScreen feedback={feedback.data} />;
}
