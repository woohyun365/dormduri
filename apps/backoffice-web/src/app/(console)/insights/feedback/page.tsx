import {
  memberFeedbackNotesResponseSchema,
  memberFeedbackResponseSchema,
} from '@repo/shared/backoffice';
import { MemberFeedbackScreen } from '@/screens/member-feedback/MemberFeedbackScreen';
import { readBackoffice } from '@/server/backoffice-read';
import { hasPermission, requireFullSession } from '@/server/session';
import { Forbidden } from '@/ui/Forbidden';

export default async function MemberFeedbackPage() {
  const { session } = await requireFullSession();
  if (!hasPermission(session, 'admin:feedback:read')) return <Forbidden title="회원 의견" />;
  const [feedback, notes] = await Promise.all([
    readBackoffice('/member-feedback', memberFeedbackResponseSchema),
    hasPermission(session, 'admin:feedback:note-review')
      ? readBackoffice('/member-feedback/notes', memberFeedbackNotesResponseSchema)
      : null,
  ]);
  if (feedback.kind === 'forbidden') return <Forbidden title="회원 의견" />;
  return (
    <MemberFeedbackScreen
      feedback={feedback.data}
      notes={notes?.kind === 'ok' ? notes.data : null}
    />
  );
}
