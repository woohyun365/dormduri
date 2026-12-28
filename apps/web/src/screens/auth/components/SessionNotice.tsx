import { sessionNoticeCopy } from '../model/frameCopy';

// What signup, password reset and the email finding say of the login state: for a screen reader, that a signed-in member is
// on the way out. A login state that is not known yet is no word of theirs: the form works meanwhile, and a poor connection
// has the one notice of every page (@/connection/ConnectionWatch.tsx).
export function SessionNotice({ redirecting }: { redirecting: boolean }) {
  return redirecting ? (
    <p role="status" className="sr-only">
      {sessionNoticeCopy.redirecting}
    </p>
  ) : null;
}
