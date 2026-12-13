'use client';

import type { Campus, CollegeCode } from '@repo/profile-contract';
import { useId, useRef } from 'react';
import { primaryButton } from '@/screens/ui/controls';
import { Callout } from '@/screens/ui/form';
import { FormColumn, formStack } from '@/screens/ui/frame';
import { CAMPUS_OPTIONS } from '../../model/campusOptions';
import type { FocusRequest } from '@/screens/ui/model/focusRequest';
import { pickerCopy } from '../../model/frameCopy';
import {
  GENDER_OPTIONS,
  birthYearOptions,
  collegeOptions,
  type SignupAcademicErrors,
  type SignupAcademicField,
} from '../../model/signupAcademic';
import type { SignupAccountData } from '../../model/signupAccount';
import { signupAcademicCopy, signupResultCopy } from '../../model/signupCopy';
import type { SubmitResult } from '@/screens/ui/model/submitResult';
import { AuthChoiceGroup } from '../AuthChoiceGroup';
import { AuthSelect } from '../AuthSelect';
import { useArrivalTitle, useFocusRequest } from '@/screens/ui/form/focus';
import { SubmitResultMessage } from '@/screens/ui/form/SubmitResultMessage';
import { WaitLabel } from '@/screens/ui/form/WaitLabel';
import { PreviousStep, SignupStepBar } from './SignupFrame';

export type SignupAcademicValues = Pick<
  SignupAccountData,
  'campus' | 'gender' | 'collegeCode' | 'birthYear'
>;

export type SignupAcademicStepProps = {
  values: SignupAcademicValues;
  errors: SignupAcademicErrors;
  /** The year the birth years are counted from. */
  currentYear: number;
  /** A submit that failed as a whole, with the seconds its wait has left. */
  result: SubmitResult | null;
  submitting: boolean;
  focus: FocusRequest<SignupAcademicField | 'result'> | null;
  onCampusChange: (campus: Campus) => void;
  onGenderChange: (gender: 'M' | 'F') => void;
  onCollegeChange: (collegeCode: CollegeCode) => void;
  onBirthYearChange: (birthYear: number) => void;
  onSubmit: () => void;
  onBack: () => void;
  arrived?: boolean;
};

// Step 4: campus, gender, college and birth year, then the signup itself. A failed signup keeps what was typed: a
// refused field shows its reason with the focus there, and a failure of the whole request stands over the button.
export function SignupAcademicStep({
  values,
  errors,
  currentYear,
  result,
  submitting,
  focus,
  onCampusChange,
  onGenderChange,
  onCollegeChange,
  onBirthYearChange,
  onSubmit,
  onBack,
  arrived = false,
}: SignupAcademicStepProps) {
  const copy = signupAcademicCopy;
  const titleRef = useArrivalTitle(arrived);
  const campusRef = useRef<HTMLInputElement>(null);
  const genderRef = useRef<HTMLInputElement>(null);
  const collegeRef = useRef<HTMLButtonElement>(null);
  const birthYearRef = useRef<HTMLButtonElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  useFocusRequest(focus, {
    campus: campusRef,
    gender: genderRef,
    collegeCode: collegeRef,
    birthYear: birthYearRef,
    result: resultRef,
  });
  const resultId = useId();
  const campus = CAMPUS_OPTIONS.find((option) => option.value === values.campus);
  const holding = submitting || (result !== null && result.waitSeconds > 0);

  return (
    <FormColumn
      titleRef={titleRef}
      title={copy.title}
      description={copy.description}
      step={<SignupStepBar step="ACADEMIC_IDENTITY" />}
      secondary={<PreviousStep onClick={onBack} disabled={submitting} />}
    >
      <form
        method="post"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!holding) onSubmit();
        }}
        aria-busy={submitting ? 'true' : undefined}
        className={formStack}
      >
        <p className="text-body-sm font-medium">{copy.fixed}</p>
        <AuthChoiceGroup
          label={copy.campusLabel}
          options={CAMPUS_OPTIONS}
          value={values.campus}
          onChange={onCampusChange}
          error={errors.campus}
          note={
            campus && campus.value !== 'CHUNCHEON' ? (
              <Callout tone="caution" title={copy.outsideChuncheon(campus.label)} />
            ) : null
          }
          disabled={submitting}
          firstRef={campusRef}
        />
        <AuthChoiceGroup
          label={copy.genderLabel}
          options={GENDER_OPTIONS}
          value={values.gender}
          onChange={onGenderChange}
          error={errors.gender}
          disabled={submitting}
          firstRef={genderRef}
        />
        <AuthSelect
          label={copy.collegeLabel}
          placeholder={values.campus ? copy.collegePlaceholder : copy.collegeNeedsCampus}
          sheetTitle={pickerCopy.title(copy.collegeLabel)}
          closeLabel={pickerCopy.close}
          hint={copy.collegeHint}
          error={errors.collegeCode}
          options={collegeOptions(values.campus)}
          value={values.collegeCode}
          onChange={onCollegeChange}
          disabled={submitting || values.campus === null}
          fieldRef={collegeRef}
        />
        <AuthSelect
          label={copy.birthYearLabel}
          placeholder={copy.birthYearPlaceholder}
          sheetTitle={pickerCopy.title(copy.birthYearLabel)}
          closeLabel={pickerCopy.close}
          hint={copy.birthYearHint}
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
        {result ? (
          <SubmitResultMessage
            id={resultId}
            result={result}
            copy={signupResultCopy}
            focusRef={resultRef}
          />
        ) : null}
        <button
          type="submit"
          aria-disabled={holding ? 'true' : undefined}
          aria-describedby={result ? resultId : undefined}
          className={primaryButton}
        >
          {result?.kind === 'throttled' ? (
            <WaitLabel named label={copy.throttledSubmit} seconds={result.waitSeconds} />
          ) : (
            copy.submit
          )}
        </button>
        <p role="status" className="sr-only">
          {submitting ? copy.submitting : ''}
        </p>
      </form>
    </FormColumn>
  );
}
