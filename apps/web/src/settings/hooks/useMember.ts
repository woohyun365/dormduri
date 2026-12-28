'use client';

import type { CurrentUserResponse } from '@repo/shared/current-user';
import { useAuthSession, useSignedInPage } from '@/auth/hooks';
import { usePageRead } from '@/hooks/usePageRead';
import { useSendAway } from '@/hooks/useSendAway';
import { currentUserApi } from '../api/currentUserApi';
import { memberKeep } from '../keptReads';

// The signed-in page gate and the member's own values, for the settings and member pages. The values are read once the
// gate's session check said signed in (that check renews the login cookie) and again on '다시 불러오기'; what another of
// these pages read shows until then. A read or a save whose session ended goes to the login and one the reconsent gate
// refused to the reconsent screen (`sendAway`), both coming back to `path`.
// With `when` off the read is cut and waits, as while the settings log out.
export function useMember(path: string, { when = true }: { when?: boolean } = {}) {
  const session = useAuthSession();
  const page = useSignedInPage(session, { path });
  const sendAway = useSendAway(path);
  const {
    state: member,
    retry,
    change,
  } = usePageRead(currentUserApi.read, {
    keep: memberKeep,
    when: page.signedIn && when,
    onRefused: sendAway,
  });
  /** The values a save answered with. */
  const setValues = (value: CurrentUserResponse) => change(() => value);

  return { session, page, member, retry, setValues, sendAway };
}
