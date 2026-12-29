'use client';

import type { Campus } from '@repo/profile-contract';
import { useId, useRef, type ReactNode } from 'react';
import { tallPrimaryButton } from '@/screens/ui/controls';
import type { Choice } from '@/screens/ui/form/ChoiceGroup';
import { useArrivalTitle, useFocusRequest } from '@/screens/ui/form/focus';
import type { FocusRequest } from '@/screens/ui/model/focusRequest';
import { CAMPUS_OPTIONS } from '../../model/campusOptions';
import { flowMoveCopy } from '../../model/frameCopy';
import type { QuestionSide, QuestionTitle } from '../../model/question';
import { GENDER_OPTIONS } from '../../model/signupAcademic';
import { signupAcademicCopy, signupFlowCopy } from '../../model/signupCopy';
import { AuthQuestion, answerNote, questionAction, questionStack } from '../AuthQuestion';
import { ChoiceRows } from '../ChoiceRows';
import { SignupStepBar } from './SignupFrame';

export type SignupChoiceStepProps<Value extends string> = {
  value: Value | null;
  error?: string;
  /** Asks for the focus on the first choice when none is picked. */
  focus: FocusRequest<'choice'> | null;
  onChange: (value: Value) => void;
  /** Goes on with the picked value: the one just pressed, or the one the button finds. */
  onNext: (value: Value | null) => void;
  onBack: () => void;
  from?: QuestionSide;
};

// Step 4, the campus. One outside Chuncheon can sign up and is not matched yet, so picking it stays to say so instead of
// going on (Owner 2026-12-29).
export function SignupCampusStep(props: SignupChoiceStepProps<Campus>) {
  const copy = signupAcademicCopy;
  const picked = CAMPUS_OPTIONS.find((option) => option.value === props.value);
  const outside = (campus: Campus | null) => campus !== null && campus !== 'CHUNCHEON';
  return (
    <ChoiceStep
      {...props}
      title={copy.campusTitle}
      options={CAMPUS_OPTIONS}
      staysOn={outside}
      note={picked && outside(picked.value) ? copy.outsideChuncheon(picked.label) : null}
    />
  );
}

// Step 4, the gender.
export function SignupGenderStep(props: SignupChoiceStepProps<'M' | 'F'>) {
  return <ChoiceStep {...props} title={signupAcademicCopy.genderTitle} options={GENDER_OPTIONS} />;
}

// A question answered by one press. What cannot be changed later is said under the choices.
function ChoiceStep<Value extends string>({
  title,
  options,
  staysOn,
  note = null,
  value,
  error,
  focus,
  onChange,
  onNext,
  onBack,
  from = null,
}: SignupChoiceStepProps<Value> & {
  title: QuestionTitle;
  options: readonly Choice<Value>[];
  /** The choices that wait for '다음' even when pressed. */
  staysOn?: (value: Value) => boolean;
  /** What the picked choice means for the member. */
  note?: ReactNode;
}) {
  const id = useId();
  const firstRef = useRef<HTMLInputElement>(null);
  const titleRef = useArrivalTitle(from !== null);
  useFocusRequest(focus, { choice: firstRef });
  return (
    <AuthQuestion
      titleRef={titleRef}
      titleId={`${id}-title`}
      title={title}
      from={from}
      step={<SignupStepBar step="ACADEMIC_IDENTITY" />}
      back={{ label: flowMoveCopy.previous, onClick: onBack }}
      room="choices"
    >
      <form
        method="post"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          onNext(value);
        }}
        className={questionStack}
      >
        <div className={answerNote}>
          <ChoiceRows
            labelledBy={`${id}-title`}
            describedBy={`${id}-fixed`}
            options={options}
            value={value}
            onChange={onChange}
            onPress={(pressed) => {
              if (!staysOn?.(pressed)) onNext(pressed);
            }}
            error={error}
            firstRef={firstRef}
          />
          <p id={`${id}-fixed`} className="text-body-sm text-fg-quiet">
            {signupAcademicCopy.fixed}
          </p>
          <p role="status" className={note ? 'text-body font-medium' : 'sr-only'}>
            {note}
          </p>
        </div>
        <div {...questionAction}>
          <button type="submit" className={tallPrimaryButton}>
            {signupFlowCopy.next}
          </button>
        </div>
      </form>
    </AuthQuestion>
  );
}
