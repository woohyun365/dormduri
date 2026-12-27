'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type {
  AccountRestriction,
  AuthenticatedSessionUser,
  BrowserSessionResolution,
} from '@repo/account-contract';
import { authApi } from '@/auth/api';
import { beginPageCheck } from '@/auth/api/page-check';
import { onRestrictedRefusal } from '@/auth/api/restricted-refusal';
import { dropMemory, tellSession } from '@/auth/pageMemory';
import { useRestrictedMark } from './restrictedMark';

export const AUTH_SESSION_CHECK_TIMEOUT_MS = 3_000;

// The restriction the last answered check of this tab told, for the page that opens next. Only a check writes it, so it
// never holds anything on the server; a full load starts without it. `null` once a check said there is none, or once a
// login or a logout may have changed the member: the mark the server saw is then out of date.
let toldRestriction: AccountRestriction | null | undefined;

/**
 * 현재 auth session identity를 반환한다.
 *
 * `POST /api/auth/session/resolve` BFF → opaque cookie/session resolve 경로만 사용한다.
 * 반환값은 계정 identity(`AuthenticatedSessionUser`)로 제한하며, season profile/view model을 만들지 않는다.
 * `reconsentRequired`는 그 session이 재동의를 기다리는 동안만 true다(AU-R156). 화면은 그때 재동의 화면으로 보낸다.
 * `restriction`은 계정이 정지된 동안만 있다(AU-R164). 화면은 그때 재동의보다 먼저 정지 안내로 보낸다.
 * `lastRestriction`은 이 탭에서 마지막으로 답한 확인이 알린 정지다. 이번 확인이 답하기 전에도 있어 정지된 회원의 다음 화면이 처음부터
 * 정지 틀로 그려지게 할 뿐이고, 회원을 다른 화면으로 보내는 근거로 쓰지 않는다.
 * `expectsRestriction`은 이번 확인이 답하기 전에 정지 틀로 그릴지다. `lastRestriction`이 있거나, 이 탭에서 아직 답한 확인이 없고 server가
 * 정지 표시 cookie를 봤으면(`@/auth/RestrictedMark`) true다. 이것도 첫 화면의 틀만 고른다.
 *
 * `cancel`은 진행 중인 확인을 끊는다. 이 BFF 응답은 auth cookie를 갱신하거나 지우므로, 로그인·로그아웃처럼 cookie를
 * 바꾸는 요청을 보내기 전에 불러 늦게 온 확인 응답이 그 결과를 덮지 않게 한다. 끊은 확인은 상태를 바꾸지 않는다.
 * 그 요청 뒤에는 다른 회원의 탭일 수 있으므로 다음 화면에 넘길 정지와 이 탭이 기억한 화면 값도 지운다. 그 요청이 도는 동안에는 정지로 거부된 다른 요청도
 * 확인을 새로 시작하지 않고(`duringLoginChange`), 끝나면 다시 시작한다.
 *
 * 확인의 답은 이 탭이 기억한 화면 값의 주인을 정하고(`@/auth/pageMemory`), 확인이 도는 동안 회원이 누른 요청은 그 답을 기다린다
 * (`@/auth/api/page-check`). 화면을 어디로 보낼지는 기억이 아니라 이 답으로만 정한다.
 *
 * 화면을 열어 둔 사이 계정이 정지되면, 로그인한 요청이 정지로 거부될 때(`onRestrictedRefusal`) 확인을 한 번 더 한다. 그동안
 * 지금 답을 그대로 두고, 그 확인이 답하지 못해도 바꾸지 않아 화면과 적던 글이 남는다.
 */
export function useAuthSession() {
  const [resolution, setResolution] = useState<BrowserSessionResolution | null>(null);
  const [told, setTold] = useState(() => toldRestriction);
  const marked = useRestrictedMark();
  const [attempt, setAttempt] = useState(0);
  const stopCheckRef = useRef<() => void>(() => undefined);
  // False while a check runs, so calls refused together ask for one.
  const mayRecheckRef = useRef(false);

  const retry = useCallback(() => {
    setResolution(null);
    setAttempt((current) => current + 1);
  }, []);

  const cancel = useCallback(() => {
    toldRestriction = null;
    dropMemory();
    stopCheckRef.current();
    mayRecheckRef.current = true;
  }, []);

  const awaitsRestriction = resolution?.status === 'authenticated' && !resolution.restriction;
  useEffect(() => {
    if (!awaitsRestriction) return;
    return onRestrictedRefusal(() => {
      if (!mayRecheckRef.current) return;
      mayRecheckRef.current = false;
      setAttempt((current) => current + 1);
    });
  }, [awaitsRestriction]);

  // 화면을 그리는 때에 함께 시작한다. 그린 뒤에 시작하면 그사이 누른 요청이 이 확인을 기다리지 않는다.
  useLayoutEffect(() => {
    let cancelled = false;
    const endPageCheck = beginPageCheck();
    const abortController = new AbortController();
    const timeoutId = setTimeout(() => {
      abortController.abort();
    }, AUTH_SESSION_CHECK_TIMEOUT_MS);

    // Only a check behind a refused call finds an answer here: the first check and `retry` start without one.
    const setUnavailable = (result: BrowserSessionResolution) =>
      setResolution((current) => current ?? result);

    async function loadSession() {
      try {
        const result = await authApi.resolveSession(abortController.signal);
        if (cancelled) return;
        mayRecheckRef.current = true;
        if (result.status === 'unavailable') {
          setUnavailable(result);
          return;
        }
        tellSession(result);
        toldRestriction = (result.status === 'authenticated' && result.restriction) || null;
        setTold(toldRestriction);
        setResolution(result);
      } catch {
        if (cancelled) return;
        mayRecheckRef.current = true;
        setUnavailable({ status: 'unavailable', code: 'AUTH_SESSION_UNAVAILABLE' });
      } finally {
        clearTimeout(timeoutId);
        endPageCheck();
      }
    }

    void loadSession();

    const stopCheck = () => {
      cancelled = true;
      clearTimeout(timeoutId);
      abortController.abort();
      endPageCheck();
    };
    stopCheckRef.current = stopCheck;
    return stopCheck;
  }, [attempt]);

  const status = resolution?.status ?? 'loading';
  const user: AuthenticatedSessionUser | null =
    resolution?.status === 'authenticated' ? resolution.user : null;
  const restriction: AccountRestriction | undefined =
    resolution?.status === 'authenticated' ? resolution.restriction : undefined;

  return {
    user,
    status,
    reconsentRequired:
      resolution?.status === 'authenticated' && resolution.reconsentRequired === true,
    ...(restriction ? { restriction } : {}),
    ...(told ? { lastRestriction: told } : {}),
    ...((told === undefined ? marked : told !== null) ? { expectsRestriction: true as const } : {}),
    isLoading: status === 'loading',
    code: resolution?.status === 'unavailable' ? resolution.code : undefined,
    retry,
    cancel,
  };
}
