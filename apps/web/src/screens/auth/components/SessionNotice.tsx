import { Callout } from '@/screens/ui/form';
import { sessionNoticeCopy } from '../model/frameCopy';

// What signup, password reset and the email finding say of the login state: one caution line when it could not be
// confirmed (the form under it works either way, Owner 2026-12-09), and, for a screen reader, that a signed-in member is
// on the way out.
export function SessionNotice({
  unavailable,
  redirecting,
}: {
  unavailable: boolean;
  redirecting: boolean;
}) {
  if (unavailable) {
    return <Callout tone="caution" role="status" title={sessionNoticeCopy.unavailable} />;
  }
  return redirecting ? (
    <p role="status" className="sr-only">
      {sessionNoticeCopy.redirecting}
    </p>
  ) : null;
}
