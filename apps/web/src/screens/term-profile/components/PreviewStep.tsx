'use client';

import { ChevronRight } from 'lucide-react';
import { useId, useState } from 'react';
import { tallPrimaryButton } from '@/screens/ui/controls';
import { ResultNote } from '@/screens/ui/form';
import { useArrivalTitle } from '@/screens/ui/form/focus';
import { QuestionDialog, useBackDismiss } from '@/screens/ui/overlay';
import type { DormitoryChoice, TermProfileAnswers } from '../model/answers';
import { previewCopy as copy, registrationCopy, roomName, type TermNames } from '../model/copy';
import type { ArrivalSide } from '../model/registration';
import { panel } from './looks';
import { ProfileCard, type ProfileMember } from './ProfileCard';
import { StepFoot, StepScreen } from './StepScreen';

/** What came of registering. `dormitoryGone`: the dormitory can no longer be registered, and is
 * not offered again. */
export type RegisterResult = 'registered' | 'dormitoryGone' | 'failed' | 'network';

// How others will see the member, before anything is registered. Registering asks once more by the dormitory's name, as it
// cannot be changed afterwards. What failed is said over the button it was asked with, and the answers stay.
export function PreviewStep({
  term,
  member,
  dormitory,
  answers,
  from,
  onOpenAnswers,
  onRegister,
  onDormitoryGone,
  onBack,
}: {
  term: TermNames;
  member: ProfileMember;
  /** Not there when it has left the list since it was picked. */
  dormitory: DormitoryChoice | undefined;
  answers: TermProfileAnswers;
  from: ArrivalSide;
  /** Opens the list of every answer. */
  onOpenAnswers: () => void;
  /** Registers the answers; the screen goes on by what came of it. */
  onRegister: () => Promise<RegisterResult>;
  onDormitoryGone: () => void;
  onBack: () => void;
}) {
  const titleRef = useArrivalTitle(from !== null);
  const resultId = useId();
  const [asking, setAsking] = useState<'no' | 'asked' | 'running'>('no');
  const [failed, setFailed] = useState<'failed' | 'network' | null>(null);
  const register = async () => {
    setAsking('running');
    const result = await onRegister().catch(() => 'failed' as const);
    setAsking('no');
    setFailed(result === 'failed' || result === 'network' ? result : null);
  };
  return (
    <StepScreen
      title={copy.title}
      titleRef={titleRef}
      place="past"
      back={{ label: registrationCopy.backOut, onClick: onBack }}
      from={from}
    >
      <div className="mt-4">
        <ProfileCard term={term} member={member} dormitory={dormitory} answers={answers} />
      </div>
      <div className={`mt-3.5 px-5 py-1.5 ${panel}`}>
        <button
          type="button"
          onClick={onOpenAnswers}
          className="flex min-h-14 w-full items-center gap-3 rounded-control py-2 text-left focus-visible:focus-ring"
        >
          <span className="min-w-0 flex-1 text-body font-medium">{copy.answers}</span>
          <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-fg-quiet" />
        </button>
      </div>
      <p className="mx-1 mt-3.5 text-body-sm text-fg-quiet">{copy.note}</p>
      <StepFoot>
        {failed ? (
          <div className="pb-2">
            <ResultNote
              id={resultId}
              tone="danger"
              title={copy[failed].title}
              detail={copy[failed].detail}
            />
          </div>
        ) : null}
        <button
          type="button"
          onClick={dormitory ? () => setAsking('asked') : onDormitoryGone}
          aria-describedby={failed ? resultId : undefined}
          className={tallPrimaryButton}
        >
          {copy.register}
        </button>
      </StepFoot>
      {asking === 'no' || !dormitory ? null : (
        <RegisterDialog
          term={term}
          dormitory={dormitory}
          running={asking === 'running'}
          onCancel={() => setAsking('no')}
          onConfirm={() => void register()}
        />
      )}
    </StepScreen>
  );
}

function RegisterDialog({
  term,
  dormitory,
  running,
  onCancel,
  onConfirm,
}: {
  term: TermNames;
  dormitory: DormitoryChoice;
  running: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const dismiss = () => (running ? undefined : onCancel());
  useBackDismiss(dismiss);
  return (
    <QuestionDialog
      title={copy.ask(roomName(dormitory))}
      description={copy.askNote(term)}
      cancel={copy.askCancel}
      confirm={copy.register}
      running={running ? copy.registering : null}
      onCancel={dismiss}
      onConfirm={onConfirm}
    />
  );
}
