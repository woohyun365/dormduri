'use client';

import { parseDisplayIdentityNickname } from '@repo/account-contract';
import { useRef, useState } from 'react';
import { useFocusRequests } from '@/auth/hooks';
import { useUnreadNotifications } from '@/hooks/useUnreadNotifications';
import {
  mapNicknameSaveRefusal,
  mePaths,
  nextNicknameChange,
  nicknameCheckOutcome,
  nicknameLock,
  NicknameScreen,
  type NicknameCheck,
  type NicknameFocusTarget,
  type NicknameSubmit,
} from '@/screens/settings';
import { currentUserApi } from './api/currentUserApi';
import { readAs } from '@/hooks/usePageRead';
import { useMember } from './hooks/useMember';
import { GatedPage } from '@/components/GatedPage';

// The nickname change's controller (/me/nickname, Owner 2026-12-16). A nickname is asked of the service only in a form the
// shared rule accepts; an answer that comes back after the member typed again is dropped. '바꾸기' opens the question
// only for a nickname that passed. The save judges again: a nickname taken meanwhile goes back to the field, and one the
// 30 days or a season hold reads the member again, whose values say why and until when. A refusal at the field and a
// save that failed take the focus there.
export default function NicknamePageClient() {
  const { page, member, retry, setValues, sendAway } = useMember(mePaths.nickname);
  const unreadCount = useUnreadNotifications(page.signedIn);
  const [value, setValue] = useState('');
  const [check, setCheck] = useState<NicknameCheck>({ status: 'unchecked' });
  const [submit, setSubmit] = useState<NicknameSubmit>({ status: 'idle' });
  const { focus, askFocus } = useFocusRequests<NicknameFocusTarget>();
  const asked = useRef(0);

  function handleChange(next: string) {
    asked.current += 1;
    setValue(next);
    setSubmit({ status: 'idle' });
    setCheck((current) =>
      current.status === 'available' || current.status === 'edited'
        ? { status: 'edited' }
        : { status: 'unchecked' },
    );
  }

  async function handleCheck() {
    const parsed = parseDisplayIdentityNickname(value);
    if (!parsed.ok) {
      setCheck({ status: 'rejected', error: 'format' });
      askFocus('nickname');
      return;
    }
    const ask = (asked.current += 1);
    setValue(parsed.value);
    setSubmit({ status: 'idle' });
    setCheck({ status: 'checking' });
    const answer = await currentUserApi.checkNickname(parsed.value).catch(() => null);
    if (ask !== asked.current) return;
    if (answer?.ok) {
      const outcome = nicknameCheckOutcome(answer.data);
      setCheck(outcome);
      if (outcome.status === 'rejected') askFocus('nickname');
    } else if (!answer || !sendAway(answer)) setCheck({ status: 'failed' });
  }

  function handleSubmit() {
    if (check.status === 'available') {
      setSubmit({ status: 'confirming' });
      return;
    }
    if (check.status === 'checking') return;
    if (check.status !== 'rejected') setCheck({ status: 'required' });
    askFocus('nickname');
  }

  async function handleConfirm() {
    setSubmit({ status: 'saving' });
    const answer = await currentUserApi
      .update({ displayIdentity: { nickname: value } })
      .catch(() => null);
    if (answer?.ok) {
      const { currentUser } = answer.data;
      const changedAt = currentUser.displayIdentity.nicknameChangedAt ?? new Date().toISOString();
      setValues(currentUser);
      setSubmit({ status: 'saved', nextChange: nextNicknameChange(changedAt) });
      return;
    }
    if (answer && sendAway(answer)) return;
    const failure = answer ? mapNicknameSaveRefusal(answer) : ({ kind: 'failed' } as const);
    if (failure.kind === 'rejected') {
      setSubmit({ status: 'idle' });
      setCheck({ status: 'rejected', error: failure.error });
      askFocus('nickname');
    } else if (failure.kind === 'locked') await showLock();
    else fail();
  }

  function fail() {
    setSubmit({ status: 'failed' });
    askFocus('result');
  }

  async function showLock() {
    const answer = await currentUserApi.read().catch(() => null);
    if (answer?.ok) {
      setValues(answer.data);
      if (nicknameLock(answer.data).kind === 'open') fail();
      else setSubmit({ status: 'locked' });
    } else if (!answer || !sendAway(answer)) fail();
  }

  return (
    <GatedPage page={page}>
      <NicknameScreen
        member={readAs(member, (values) => ({
          nickname: values.displayIdentity.nickname,
          lock: nicknameLock(values),
        }))}
        unreadCount={unreadCount}
        value={value}
        check={check}
        submit={submit}
        focus={focus}
        onChange={handleChange}
        onCheck={() => void handleCheck()}
        onSubmit={handleSubmit}
        onConfirm={() => void handleConfirm()}
        onCancel={() => setSubmit({ status: 'idle' })}
        onRetry={retry}
      />
    </GatedPage>
  );
}
