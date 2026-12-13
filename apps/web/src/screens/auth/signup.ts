// Public entry of the signup screens (see ./index.ts).
export { SignupAcademicStep } from './components/signup/SignupAcademicStep';
export { SignupCompleteStep } from './components/signup/SignupCompleteStep';
export {
  SignupConsentStep,
  type SignupLegalDocuments,
} from './components/signup/SignupConsentStep';
export {
  SignupCredentialsStep,
  type SignupCredentialsField,
} from './components/signup/SignupCredentialsStep';
export { SignupEmailStep } from './components/signup/SignupEmailStep';
export { SignupExitDialog } from './components/signup/SignupExitDialog';
export { SignupFrame } from './components/signup/SignupFrame';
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
export { signupCredentialsCopy, signupEmailCopy } from './model/signupCopy';
export { mapSignupFailure, type SignupFailure } from './model/signupFailure';
export { initialSignupFlowState, signupFlowReducer } from './model/signupFlow';
export {
  INITIAL_SIGNUP_NICKNAME_VALIDATION_STATE,
  type SignupNicknameValidationState,
} from './model/signupNicknameValidation';
export { createSignupRequest } from './model/signupRequest';
