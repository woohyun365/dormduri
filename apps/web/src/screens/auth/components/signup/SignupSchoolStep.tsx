'use client';

import type { CollegeCode } from '@repo/profile-contract';
import { useId, useRef } from 'react';
import { tallPrimaryButton } from '@/screens/ui/controls';
import { Select } from '@/screens/ui/form';
import { useArrivalTitle, useFocusAfterResult, useFocusRequest } from '@/screens/ui/form/focus';
import { SubmitResultMessage } from '@/screens/ui/form/SubmitResultMessage';
import { WaitLabel } from '@/screens/ui/form/WaitLabel';
import type { FocusRequest } from '@/screens/ui/model/focusRequest';
import type { SubmitResult } from '@/screens/ui/model/submitResult';
import type { QuestionSide } from '../../model/question';
import { flowMoveCopy, pickerCopy } from '../../model/frameCopy';
import { birthYearOptions, collegeOptions } from '../../model/signupAcademic';
import type { SignupAccountData } from '../../model/signupAccount';
import { signupAcademicCopy, signupResultCopy } from '../../model/signupCopy';
import { AuthQuestion, questionAction, questionStack } from '../AuthQuestion';
import { SignupStepBar } from './SignupFrame';

export type SignupSchoolField = 'collegeCode' | 'birthYear';

export type SignupSchoolStepProps = {
  values: Pick<SignupAccountData, 'campus' | SignupSchoolField>;
  errors: Partial<Record<SignupSchoolField, string>>;
  /** The year the birth years are counted from. */
  currentYear: number;
  /** A submit that failed as a whole, with the seconds its wait has left. */
  result: SubmitResult | null;
  submitting: boolean;
  focus: FocusRequest<SignupSchoolField | 'result'> | null;
  onCollegeChange: (collegeCode: CollegeCode) => void;
  onBirthYearChange: (birthYear: number) => void;
  onSubmit: () => void;
  onBack: () => void;
  from?: QuestionSide;
};

// Step 4, the college and the birth year, then the signup itself. A failed signup keeps what was typed: a refused field
// shows its reason with the focus there, and a failure of the whole request stands over the button.
export function SignupSchoolStep({
  values,
  errors,
  currentYear,
  result,
  submitting,
  focus,
  onCollegeChange,
  onBirthYearChange,
  onSubmit,
  onBack,
  from = null,
}: SignupSchoolStepProps) {
  const copy = signupAcademicCopy;
  const titleRef = useArrivalTitle(from !== null);
  const collegeRef = useRef<HTMLButtonElement>(null);
  const birthYearRef = useRef<HTMLButtonElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  useFocusRequest(focus, {
    collegeCode: collegeRef,
    birthYear: birthYearRef,
    result: resultRef,
  });
  const resultId = useId();
  useFocusAfterResult(result !== null, submitting, submitRef);
  const holding = submitting || (result !== null && result.waitSeconds > 0);

  return (
    <AuthQuestion
      titleRef={titleRef}
      title={copy.schoolTitle}
      from={from}
      step={<SignupStepBar step="ACADEMIC_IDENTITY" />}
      back={{ label: flowMoveCopy.previous, onClick: onBack, disabled: submitting }}
      room="choices"
    >
      <form
        method="post"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!holding) onSubmit();
        }}
        aria-busy={submitting ? 'true' : undefined}
        className={questionStack}
      >
        <div className="flex flex-col">
          <Select
            look="row"
            labelHidden
            label={copy.collegeLabel}
            placeholder={values.campus ? copy.collegePlaceholder : copy.collegeNeedsCampus}
            windowTitle={pickerCopy.title(copy.collegeLabel)}
            closeLabel={pickerCopy.close}
            error={errors.collegeCode}
            options={collegeOptions(values.campus)}
            value={values.collegeCode}
            onChange={onCollegeChange}
            disabled={submitting || values.campus === null}
            fieldRef={collegeRef}
          />
          <Select
            look="row"
            labelHidden
            label={copy.birthYearLabel}
            placeholder={copy.birthYearPlaceholder}
            windowTitle={pickerCopy.title(copy.birthYearLabel)}
            closeLabel={pickerCopy.close}
            readHint={copy.birthYearHint}
            error={errors.birthYear}
            options={birthYearOptions(currentYear).map((year) => ({
              value: String(year),
              label: copy.birthYearOption(year),
            }))}
            value={values.birthYear === null ? null : String(values.birthYear)}
            onChange={(year) => onBirthYearChange(Number(year))}
            disabled={submitting}
            fieldRef={birthYearRef}
          />
        </div>
        <div {...questionAction}>
          {result ? (
            <SubmitResultMessage
              id={resultId}
              result={result}
              copy={signupResultCopy}
              focusRef={resultRef}
            />
          ) : null}
          <button
            ref={submitRef}
            type="submit"
            aria-disabled={holding ? 'true' : undefined}
            aria-describedby={result ? resultId : undefined}
            className={tallPrimaryButton}
          >
            {result?.kind === 'throttled' ? (
              <WaitLabel named label={copy.throttledSubmit} seconds={result.waitSeconds} />
            ) : (
              copy.submit
            )}
          </button>
        </div>
        <p role="status" className="sr-only">
          {submitting ? copy.submitting : ''}
        </p>
      </form>
    </AuthQuestion>
  );
}
