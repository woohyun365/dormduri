'use client';

import { useState } from 'react';
import { useFocusRequests } from '@/auth/hooks';
import {
  SignupAcademicStep,
  firstAcademicError,
  validateSignupAcademic,
  withCampus,
  type SignupAcademicErrors,
  type SignupAcademicField,
} from '@/screens/auth/signup';
import type { SignupFlow } from '../hooks/useSignupFlow';

// Step 4: checks the school fields and sends the signup. A refusal of a field here shows at the field; one of an
// earlier step's field opens that step (the flow).
export function AcademicStep({ flow }: { flow: SignupFlow }) {
  const { account, changeAccount, isSubmitting } = flow;
  const [currentYear] = useState(() => new Date().getFullYear());
  const [errors, setErrors] = useState<SignupAcademicErrors>({});
  const { focus, askFocus } = useFocusRequests<SignupAcademicField | 'result'>();

  const clearError = (...fields: SignupAcademicField[]) =>
    setErrors((current) => {
      const next = { ...current };
      for (const field of fields) delete next[field];
      return next;
    });

  const showErrors = (next: SignupAcademicErrors) => {
    setErrors(next);
    const first = firstAcademicError(next);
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
    <SignupAcademicStep
      values={account}
      errors={errors}
      currentYear={currentYear}
      result={flow.submitResult}
      submitting={isSubmitting}
      focus={focus}
      onCampusChange={(campus) => {
        clearError('campus', 'collegeCode');
        changeAccount(withCampus(account, campus));
      }}
      onGenderChange={(gender) => {
        clearError('gender');
        changeAccount({ gender });
      }}
      onCollegeChange={(collegeCode) => {
        clearError('collegeCode');
        changeAccount({ collegeCode });
      }}
      onBirthYearChange={(birthYear) => {
        clearError('birthYear');
        changeAccount({ birthYear });
      }}
      onSubmit={() => void submit()}
      onBack={flow.goBack}
      arrived={flow.state.hasMoved}
    />
  );
}
