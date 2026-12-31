'use client';

import type { CollegeCode } from '@repo/profile-contract';
import type { CurrentUserResponse } from '@repo/shared/current-user';
import { useState } from 'react';
import { useFocusRequests } from '@/auth/hooks';
import { sayDone } from '@/done/doneNotice';
import { useUnreadNotifications } from '@/hooks/useUnreadNotifications';
import {
  academicBlock,
  birthYearText,
  collegeName,
  correctionCopy,
  CorrectionScreen,
  mapCorrectionSaveRefusal,
  mePaths,
  type CorrectionError,
  type CorrectionFocusTarget,
  type CorrectionSubmit,
} from '@/screens/settings';
import { birthYearOptions, collegeOptions } from '@/screens/ui/model/academicOptions';
import { currentUserApi } from './api/currentUserApi';
import { readAs } from '@/hooks/usePageRead';
import { useMember } from './hooks/useMember';
import { GatedPage } from '@/components/GatedPage';

type Field = 'college' | 'birthYear';

const currentOf = (field: Field, { academicIdentity }: CurrentUserResponse) =>
  field === 'college' ? academicIdentity.collegeCode : String(academicIdentity.birthYear);

function optionsOf(field: Field, member: CurrentUserResponse) {
  return field === 'college'
    ? collegeOptions(member.user.campus)
    : birthYearOptions(new Date().getFullYear()).map((year) => ({
        value: String(year),
        label: birthYearText(year),
      }));
}

// The controller of the college's and the birth year's correction (/me/profile/college, /me/profile/birth-year). The
// save takes both values, so the member is read once more before it and the one not corrected goes as that read says:
// a page left open does not put back what another tab corrected. A refusal another try cannot change takes the form's
// place (Owner 2026-12-21); the rest can be tried again.
export default function CorrectionPageClient({ field }: { field: Field }) {
  const { page, member, retry, setValues, sendAway } = useMember(mePaths[field]);
  const unreadCount = useUnreadNotifications(page.signedIn);
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState<CorrectionError | undefined>();
  const [submit, setSubmit] = useState<CorrectionSubmit>({ status: 'idle' });
  const { focus, askFocus } = useFocusRequests<CorrectionFocusTarget>();
  const values = member.status === 'ready' ? member.value : null;
  const value = picked ?? (values && currentOf(field, values));

  function handleSubmit() {
    if (!values) return;
    const problem = value === currentOf(field, values) ? 'same' : undefined;
    setError(problem);
    setSubmit({ status: problem ? 'idle' : 'confirming' });
    if (problem) askFocus('value');
  }

  function fail() {
    setSubmit({ status: 'failed' });
    askFocus('result');
  }

  async function handleConfirm() {
    if (!value) return;
    setSubmit({ status: 'saving' });
    const latest = await currentUserApi.read().catch(() => null);
    if (!latest?.ok) {
      if (!latest || !sendAway(latest)) fail();
      return;
    }
    const { academicIdentity } = latest.data;
    const answer = await currentUserApi
      .update({
        academicIdentity:
          field === 'college'
            ? { ...academicIdentity, collegeCode: value as CollegeCode }
            : { ...academicIdentity, birthYear: Number(value) },
      })
      .catch(() => null);
    if (answer?.ok) {
      setValues(answer.data.currentUser);
      setSubmit({ status: 'saved' });
      sayDone(correctionCopy[field].saved);
      return;
    }
    if (answer && sendAway(answer)) return;
    setValues(latest.data);
    const failure = answer
      ? mapCorrectionSaveRefusal(field, answer)
      : ({ kind: 'failed' } as const);
    if (failure.kind === 'blocked') setSubmit({ status: 'blocked', reason: failure.reason });
    else if (failure.kind === 'unavailable') {
      setSubmit({ status: 'idle' });
      setError('unavailable');
      askFocus('value');
    } else fail();
  }

  return (
    <GatedPage page={page}>
      <CorrectionScreen
        field={field}
        unreadCount={unreadCount}
        member={readAs(member, (read) => ({
          current:
            field === 'college'
              ? collegeName(read.user.campus, read.academicIdentity.collegeCode)
              : birthYearText(read.academicIdentity.birthYear),
          block: academicBlock(field, read),
        }))}
        options={values ? optionsOf(field, values) : []}
        value={value}
        error={error}
        submit={submit}
        focus={focus}
        onChange={(next) => {
          setPicked(next);
          setError(undefined);
          setSubmit({ status: 'idle' });
        }}
        onSubmit={handleSubmit}
        onConfirm={() => void handleConfirm()}
        onCancel={() => setSubmit({ status: 'idle' })}
        onRetry={retry}
      />
    </GatedPage>
  );
}
