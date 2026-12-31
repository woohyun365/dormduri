// Public entry of the signup screens (see ./index.ts).
export { SignupCampusStep, SignupGenderStep } from './components/signup/SignupChoiceStep';
export { SignupCompleteStep } from './components/signup/SignupCompleteStep';
export {
  SignupConsentStep,
  type SignupLegalDocuments,
} from './components/signup/SignupConsentStep';
export { SignupEmailStep } from './components/signup/SignupEmailStep';
export { SignupExitDialog } from './components/signup/SignupExitDialog';
export { SignupFrame } from './components/signup/SignupFrame';
export { SignupNicknameStep } from './components/signup/SignupNicknameStep';
export { SignupPasswordStep } from './components/signup/SignupPasswordStep';
export { SignupSchoolStep, type SignupSchoolField } from './components/signup/SignupSchoolStep';
export type { NewPasswordField } from '@/screens/ui/form';
export type { QuestionSide } from './model/question';
export {
  firstAcademicError,
  validateSignupAcademic,
  withCampus,
  type SignupAcademicErrors,
  type SignupAcademicField,
} from './model/signupAcademic';
export { EMPTY_SIGNUP_ACCOUNT, type SignupAccountData } from './model/signupAccount';
export {
  EMPTY_SIGNUP_CONSENT,
  consentForDocuments,
  type SignupConsent,
  type SignupConsentChecks,
} from './model/signupConsent';
export { signupAcademicCopy, signupEmailCopy } from './model/signupCopy';
export { mapSignupFailure, nicknameRefusal, type SignupFailure } from './model/signupFailure';
export { initialSignupFlowState, signupFlowReducer } from './model/signupFlow';
export { signupStepNumber } from './model/signupSteps';
export {
  INITIAL_SIGNUP_NICKNAME_VALIDATION_STATE,
  type SignupNicknameValidationState,
} from './model/signupNicknameValidation';
export { createSignupRequest } from './model/signupRequest';
