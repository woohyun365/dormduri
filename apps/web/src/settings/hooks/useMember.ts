'use client';

import type { CurrentUserResponse } from '@repo/shared/current-user';
import { useEffect, useState } from 'react';
import { useAuthSession, useSignedInPage } from '@/auth/hooks';
import { afterSkeleton } from '@/hooks/skeletonRest';
import { SLOW_READ_MS } from '@/hooks/usePageRead';
import { useSendAway } from '@/hooks/useSendAway';
import type { LoadState } from '@/screens/ui/model/loadState';
import { currentUserApi } from '../api/currentUserApi';

// The signed-in page gate and the member's own values, for the settings and member pages. The values are read once the
// gate's session check said signed in (that check renews the login cookie) and again on '다시 불러오기'. A read or a save
// whose session ended goes to the login and one the reconsent gate refused to the reconsent screen (`sendAway`), both
// coming back to `path`.
export function useMember(path: string) {
  const session = useAuthSession();
  const page = useSignedInPage(session, { path });
  const [attempt, setAttempt] = useState(0);
  const [member, setMember] = useState<LoadState<CurrentUserResponse>>({ status: 'loading' });
  const sendAway = useSendAway(path);

  const { signedIn } = page;
  useEffect(() => {
    if (!signedIn) return;
    const controller = new AbortController();
    const slow = setTimeout(
      () => setMember((current) => (current.status === 'loading' ? { status: 'slow' } : current)),
      SLOW_READ_MS,
    );
    currentUserApi
      .read(controller.signal)
      .then(
        (answer) =>
          afterSkeleton(() => {
            if (controller.signal.aborted) return;
            if (answer.ok) setMember({ status: 'ready', value: answer.data });
            else if (!sendAway(answer)) setMember({ status: 'unavailable' });
          }),
        () =>
          afterSkeleton(() => {
            if (!controller.signal.aborted) setMember({ status: 'unavailable' });
          }),
      )
      .finally(() => clearTimeout(slow));
    return () => {
      controller.abort();
      clearTimeout(slow);
    };
  }, [attempt, sendAway, signedIn]);

  const retry = () => {
    setMember({ status: 'loading' });
    setAttempt((current) => current + 1);
  };
  /** The values a save answered with. */
  const setValues = (value: CurrentUserResponse) => setMember({ status: 'ready', value });

  return { session, page, member, retry, setValues, sendAway };
}
