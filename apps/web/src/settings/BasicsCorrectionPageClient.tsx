'use client';

import type { CorrectProfileBasicsRequest } from '@repo/account-contract';
import type { Campus, CollegeCode, Gender } from '@repo/profile-contract';
import { useState } from 'react';
import { useFocusRequests } from '@/auth/hooks';
import { GatedPage } from '@/components/GatedPage';
import { sayDone } from '@/done/doneNotice';
import { usePageRead } from '@/hooks/usePageRead';
import { useUnreadNotifications } from '@/hooks/useUnreadNotifications';
import {
  correctionCopy,
  CorrectionScreen,
  genderName,
  mapCorrectionSaveRefusal,
  mePaths,
  type CorrectionCollege,
  type CorrectionError,
  type CorrectionFocusTarget,
  type CorrectionSubmit,
} from '@/screens/settings';
import {
  CAMPUS_NAMES,
  CAMPUS_OPTIONS,
  collegeOptions,
  GENDER_OPTIONS,
} from '@/screens/ui/model/academicOptions';
import { currentUserApi } from './api/currentUserApi';
import { useMember } from './hooks/useMember';
import { profileBasicsKeep } from './keptReads';

type Field = 'campus' | 'gender';

// The controller of the campus's and the gender's correction (/me/profile/campus, /me/profile/gender), which the member
// makes once with a chance an operator opened (PM-R171). Whether there is one is a read of its own beside the member's. A
// college belongs to one campus, so another campus is saved with one of its colleges. A refusal another try cannot change
// takes the form's place; the rest can be tried again, and a save whose answer was lost is safe to send again.
export default function BasicsCorrectionPageClient({ field }: { field: Field }) {
  const { page, member, retry, setValues, sendAway } = useMember(mePaths[field]);
  const basics = usePageRead(currentUserApi.readBasics, {
    keep: profileBasicsKeep,
    when: page.signedIn,
    onRefused: sendAway,
  });
  const unreadCount = useUnreadNotifications(page.signedIn);
  const [picked, setPicked] = useState<string | null>(null);
  const [college, setCollege] = useState<string | null>(null);
  const [error, setError] = useState<CorrectionError | undefined>();
  const [collegeError, setCollegeError] = useState<CorrectionCollege['error']>();
  const [submit, setSubmit] = useState<CorrectionSubmit>({ status: 'idle' });
  const { focus, askFocus } = useFocusRequests<CorrectionFocusTarget>();
  const now = member.status === 'ready' ? member.value.user[field] : null;
  const value = picked ?? now;
  const newCampus = field === 'campus' && value !== now ? (value as Campus) : null;

  function handleSubmit() {
    if (value === null || value === now) {
      setError('same');
      askFocus('value');
      return;
    }
    if (newCampus && !college) {
      setCollegeError('missing');
      askFocus('college');
      return;
    }
    setSubmit({ status: 'confirming' });
  }

  function fail() {
    setSubmit({ status: 'failed' });
    askFocus('result');
  }

  async function handleConfirm() {
    const correction: CorrectProfileBasicsRequest = newCampus
      ? { campus: newCampus, collegeCode: college as CollegeCode }
      : { gender: value as Gender };
    setSubmit({ status: 'saving' });
    const answer = await currentUserApi.correctBasics(correction).catch(() => null);
    if (answer?.ok) {
      setValues(answer.data);
      // The chance is used, so the profile's row is locked again before it is read anew.
      basics.change((state) => ({ ...state, [`${field}Block`]: 'OPERATOR_GRANT_REQUIRED' }));
      setSubmit({ status: 'saved' });
      sayDone(correctionCopy[field].saved);
      return;
    }
    if (answer && sendAway(answer)) return;
    const failure = answer
      ? mapCorrectionSaveRefusal(field, answer)
      : ({ kind: 'failed' } as const);
    if (failure.kind === 'blocked') setSubmit({ status: 'blocked', reason: failure.reason });
    else if (failure.kind === 'unavailable') {
      setSubmit({ status: 'idle' });
      setCollegeError('unavailable');
      askFocus('college');
    } else fail();
  }

  return (
    <GatedPage page={page}>
      <CorrectionScreen
        field={field}
        unreadCount={unreadCount}
        member={
          member.status !== 'ready'
            ? member
            : basics.state.status !== 'ready'
              ? basics.state
              : {
                  ...member,
                  value: {
                    current:
                      field === 'campus'
                        ? `${CAMPUS_NAMES[member.value.user.campus]}캠퍼스`
                        : genderName(member.value.user.gender),
                    block: basics.state.value[`${field}Block`],
                  },
                }
        }
        options={field === 'campus' ? CAMPUS_OPTIONS : GENDER_OPTIONS}
        value={value}
        error={error}
        college={
          newCampus
            ? {
                options: collegeOptions(newCampus),
                value: college,
                error: collegeError,
                onChange: (next) => {
                  setCollege(next);
                  setCollegeError(undefined);
                  setSubmit({ status: 'idle' });
                },
              }
            : undefined
        }
        submit={submit}
        focus={focus}
        onChange={(next) => {
          setPicked(next);
          setCollege(null);
          setError(undefined);
          setCollegeError(undefined);
          setSubmit({ status: 'idle' });
        }}
        onSubmit={handleSubmit}
        onConfirm={() => void handleConfirm()}
        onCancel={() => setSubmit({ status: 'idle' })}
        onRetry={() => {
          retry();
          basics.retry();
        }}
      />
    </GatedPage>
  );
}
