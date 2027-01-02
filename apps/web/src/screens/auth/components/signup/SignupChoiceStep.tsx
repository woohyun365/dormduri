'use client';

import type { Campus } from '@repo/profile-contract';
import { useId, useRef, type ReactNode } from 'react';
import { tallPrimaryButton } from '@/screens/ui/controls';
import { useArrivalTitle, useFocusRequest } from '@/screens/ui/form/focus';
import type { FocusRequest } from '@/screens/ui/model/focusRequest';
import { campusNotOpen } from '../../model/bothEmailsCopy';
import { CAMPUS_OPTIONS } from '../../model/campusOptions';
import { flowMoveCopy } from '../../model/frameCopy';
import type { QuestionSide, QuestionTitle } from '../../model/question';
import { GENDER_OPTIONS } from '../../model/signupAcademic';
import { signupAcademicCopy, signupFlowCopy } from '../../model/signupCopy';
import {
  AuthQuestion,
  answerNote,
  questionAction,
  questionStack,
  type QuestionBack,
} from '../AuthQuestion';
import { ChoiceRows, type RowChoice } from '../ChoiceRows';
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
// A campus the operators gave no dates this term says that instead (`notOpen`).
export function SignupCampusStep({
  notOpen,
  onBack,
  ...props
}: SignupChoiceStepProps<Campus> & {
  /** The campuses where looking for a roommate does not open, and the term. Without it only Chuncheon is open. */
  notOpen?: { readonly term: 1 | 2; readonly campuses: readonly Campus[] };
}) {
  const copy = signupAcademicCopy;
  const picked = CAMPUS_OPTIONS.find((option) => option.value === props.value);
  const outside = (campus: Campus) =>
    notOpen ? notOpen.campuses.includes(campus) : campus !== 'CHUNCHEON';
  const note = (campus: string) =>
    notOpen ? campusNotOpen(campus, notOpen.term) : copy.outsideChuncheon(campus);
  return (
    <ChoiceStep
      {...props}
      title={copy.campusTitle}
      options={CAMPUS_OPTIONS}
      back={{ label: flowMoveCopy.previous, onClick: onBack }}
      staysOn={outside}
      note={picked && outside(picked.value) ? note(picked.label) : null}
    />
  );
}

// Step 4, the gender.
export function SignupGenderStep({ onBack, ...props }: SignupChoiceStepProps<'M' | 'F'>) {
  return (
    <ChoiceStep
      {...props}
      title={signupAcademicCopy.genderTitle}
      options={GENDER_OPTIONS}
      back={{ label: flowMoveCopy.previous, onClick: onBack }}
    />
  );
}

// A question answered by one press. What holds of every choice is said under them (`under`): of the campus and the gender,
// that they cannot be changed later.
export function ChoiceStep<Value extends string>({
  title,
  options,
  step = 'ACADEMIC_IDENTITY',
  under = signupAcademicCopy.fixed,
  back,
  staysOn,
  note = null,
  value,
  error,
  focus,
  onChange,
  onNext,
  from = null,
}: Omit<SignupChoiceStepProps<Value>, 'onBack'> & {
  title: QuestionTitle;
  options: readonly RowChoice<Value>[];
  step?: 'ACADEMIC_IDENTITY' | 'EMAIL_VERIFICATION';
  under?: ReactNode;
  back: QuestionBack;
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
      step={<SignupStepBar step={step} />}
      back={back}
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
            describedBy={`${id}-under`}
            options={options}
            value={value}
            onChange={onChange}
            onPress={(pressed) => {
              if (!staysOn?.(pressed)) onNext(pressed);
            }}
            error={error}
            firstRef={firstRef}
          />
          <p id={`${id}-under`} className="text-body-sm text-fg-quiet">
            {under}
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
