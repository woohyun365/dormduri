'use client';

import { useState } from 'react';
import { useFocusRequests } from '@/auth/hooks';
import {
  SignupCampusStep,
  SignupGenderStep,
  SignupSchoolStep,
  firstAcademicError,
  signupAcademicCopy,
  validateSignupAcademic,
  withCampus,
  type SignupAcademicErrors,
  type SignupAcademicField,
  type QuestionSide,
  type SignupSchoolField,
} from '@/screens/auth/signup';
import type { SignupFlow } from '../hooks/useSignupFlow';

type Question = 'campus' | 'gender' | 'school';

const questionOf: Readonly<Record<SignupAcademicField, Question>> = {
  campus: 'campus',
  gender: 'gender',
  collegeCode: 'school',
  birthYear: 'school',
};

// Step 4, three questions: the campus, the gender, then the college with the birth year, which sends the signup. A
// refusal of a field here opens its question; one of an earlier step's field opens that step (the flow).
export function AcademicStep({ flow }: { flow: SignupFlow }) {
  const [place, setPlace] = useState<{
    asks: Question;
    from: QuestionSide;
    errors: SignupAcademicErrors;
  }>({ asks: 'campus', from: flow.arrivedFrom, errors: {} });
  const go = (asks: Question, from: QuestionSide, errors: SignupAcademicErrors = {}) =>
    setPlace({ asks, from, errors });

  switch (place.asks) {
    case 'campus':
      return (
        <CampusQuestion
          flow={flow}
          from={place.from}
          refused={place.errors.campus}
          onNext={() => go('gender', 'next')}
          onBack={flow.goBack}
        />
      );
    case 'gender':
      return (
        <GenderQuestion
          flow={flow}
          from={place.from}
          refused={place.errors.gender}
          onNext={() => go('school', 'next')}
          onBack={() => go('campus', 'back')}
        />
      );
    case 'school':
      return (
        <SchoolQuestion
          flow={flow}
          from={place.from}
          onRefused={(field, errors) => go(questionOf[field], 'back', errors)}
          onBack={() => go('gender', 'back')}
        />
      );
  }
}

type QuestionProps = {
  flow: SignupFlow;
  from: QuestionSide;
  onBack: () => void;
};
type ChoiceQuestionProps = QuestionProps & {
  /** Why the service refused the picked value. */
  refused?: string;
  onNext: () => void;
};

/** A question of one choice: going on without one says so with the focus on the first choice. */
function useChoice(refused: string | undefined, missing: string) {
  const [error, setError] = useState(refused);
  const { focus, askFocus } = useFocusRequests<'choice'>(refused ? 'choice' : null);
  return {
    error,
    focus,
    clearError: () => setError(undefined),
    ask: () => {
      setError(missing);
      askFocus('choice');
    },
  };
}

function CampusQuestion({ flow, from, refused, onNext, onBack }: ChoiceQuestionProps) {
  const { account, changeAccount } = flow;
  const choice = useChoice(refused, signupAcademicCopy.campusRequired);
  return (
    <SignupCampusStep
      value={account.campus}
      error={choice.error}
      focus={choice.focus}
      onChange={(campus) => {
        choice.clearError();
        changeAccount(withCampus(account, campus));
      }}
      onNext={(campus) => (campus ? onNext() : choice.ask())}
      onBack={onBack}
      from={from}
    />
  );
}

function GenderQuestion({ flow, from, refused, onNext, onBack }: ChoiceQuestionProps) {
  const { account, changeAccount } = flow;
  const choice = useChoice(refused, signupAcademicCopy.genderRequired);
  return (
    <SignupGenderStep
      value={account.gender}
      error={choice.error}
      focus={choice.focus}
      onChange={(gender) => {
        choice.clearError();
        changeAccount({ gender });
      }}
      onNext={(gender) => (gender ? onNext() : choice.ask())}
      onBack={onBack}
      from={from}
    />
  );
}

function SchoolQuestion({
  flow,
  from,
  onRefused,
  onBack,
}: QuestionProps & {
  /** The field another question asks for was refused. */
  onRefused: (field: SignupAcademicField, errors: SignupAcademicErrors) => void;
}) {
  const { account, changeAccount, isSubmitting } = flow;
  const [currentYear] = useState(() => new Date().getFullYear());
  const [errors, setErrors] = useState<SignupAcademicErrors>({});
  const { focus, askFocus } = useFocusRequests<SignupSchoolField | 'result'>();

  const showErrors = (next: SignupAcademicErrors) => {
    const first = firstAcademicError(next);
    if (first === 'campus' || first === 'gender') {
      onRefused(first, next);
      return true;
    }
    setErrors(next);
    if (first) askFocus(first);
    return first !== null;
  };

  const submit = async () => {
    if (isSubmitting || showErrors(validateSignupAcademic(account, currentYear))) return;
    const failure = await flow.submit();
    if (!failure) return;
    if (failure.kind === 'field_error') showErrors(failure.fieldErrors);
    else askFocus('result');
  };

  return (
    <SignupSchoolStep
      values={account}
      errors={errors}
      currentYear={currentYear}
      result={flow.submitResult}
      submitting={isSubmitting}
      focus={focus}
      onCollegeChange={(collegeCode) => {
        setErrors((current) => ({ ...current, collegeCode: undefined }));
        changeAccount({ collegeCode });
      }}
      onBirthYearChange={(birthYear) => {
        setErrors((current) => ({ ...current, birthYear: undefined }));
        changeAccount({ birthYear });
      }}
      onSubmit={() => void submit()}
      onBack={onBack}
      from={from}
    />
  );
}
