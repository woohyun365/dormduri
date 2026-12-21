'use client';

import { parseDisplayIdentityNickname } from '@repo/account-contract';
import { useRef, useState } from 'react';
import {
  mapNicknameSaveRefusal,
  mePaths,
  nextNicknameChange,
  nicknameCheckOutcome,
  nicknameLock,
  NicknameScreen,
  type NicknameCheck,
  type NicknameSubmit,
} from '@/screens/settings';
import { currentUserApi } from './api/currentUserApi';
import { readAs, useMember } from './hooks/useMember';
import { GatedPage } from './SignedInGate';

// The nickname change's controller (/me/nickname, Owner SET-Q12 1). A nickname is asked of the service only in a form the
// shared rule accepts; an answer that comes back after the member typed again is dropped. '바꾸기' opens the question
// only for a nickname that passed. The save judges again: a nickname taken meanwhile goes back to the field, and one the
// 30 days or a season hold reads the member again, whose values say why and until when.
export default function NicknamePageClient() {
  const { page, member, retry, setValues, sendAway } = useMember(mePaths.nickname);
  const [value, setValue] = useState('');
  const [check, setCheck] = useState<NicknameCheck>({ status: 'unchecked' });
  const [submit, setSubmit] = useState<NicknameSubmit>({ status: 'idle' });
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
      return;
    }
    const ask = (asked.current += 1);
    setValue(parsed.value);
    setSubmit({ status: 'idle' });
    setCheck({ status: 'checking' });
    const answer = await currentUserApi.checkNickname(parsed.value).catch(() => null);
    if (ask !== asked.current) return;
    if (answer?.ok) setCheck(nicknameCheckOutcome(answer.data));
    else if (!answer || !sendAway(answer)) setCheck({ status: 'failed' });
  }

  function handleSubmit() {
    if (check.status === 'available') setSubmit({ status: 'confirming' });
    else if (check.status !== 'checking' && check.status !== 'rejected') {
      setCheck({ status: 'required' });
    }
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
    } else if (failure.kind === 'locked') await showLock();
    else setSubmit({ status: 'failed' });
  }

  async function showLock() {
    const answer = await currentUserApi.read().catch(() => null);
    if (answer?.ok) {
      setValues(answer.data);
      setSubmit({ status: nicknameLock(answer.data).kind === 'open' ? 'failed' : 'locked' });
    } else if (!answer || !sendAway(answer)) setSubmit({ status: 'failed' });
  }

  return (
    <GatedPage page={page}>
      <NicknameScreen
        member={readAs(member, (values) => ({
          nickname: values.displayIdentity.nickname,
          lock: nicknameLock(values),
        }))}
        value={value}
        check={check}
        submit={submit}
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
