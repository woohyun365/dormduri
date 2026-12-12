// Public entry of the auth screens: the auth routes and the auth controller (src/auth: hooks, page clients)
// import only this file. e2e imports the model file whose words it checks, as for the legal screens.
export { LoginScreen, type LoginScreenProps } from './components/LoginScreen';
export { SessionRecoveryScreen } from './components/SessionRecoveryScreen';
export { AUTH_ARRIVAL_PATH } from './model/arrival';
export { sessionRecoveryCopy } from './model/frameCopy';
export { loginCopy } from './model/loginCopy';
export {
  hasLoginFieldErrors,
  INITIAL_LOGIN_FORM_VALUES,
  validateLoginForm,
  type LoginFieldErrors,
  type LoginFormValues,
  type LoginInvalidField,
  type LoginUiErrorState,
  type LoginUiStatus,
} from './model/loginForm';
export { LOGIN_RETURN_PATH_ROOTS, normalizeLoginRedirectTarget } from './model/loginRedirect';
export {
  LOGIN_NETWORK_ERROR_MESSAGE,
  LOGIN_SERVER_ERROR_MESSAGE,
  mapLoginResponseToErrorState,
  mapLoginThrownErrorToErrorState,
} from './model/loginResult';
export {
  mapLoginRouteStatus,
  type LoginRouteStatus,
  type LoginRouteStatusVariant,
} from './model/loginRouteStatus';
export {
  CODE_RESEND_WAIT_SECONDS,
  EMAIL_CODE_LENGTH,
  initialEmailCodeState,
  normalizeEmailCode,
  type EmailCodeFocusTarget,
  type EmailCodeState,
} from './model/emailCode';
export { emailCodeCopy } from './model/emailCodeCopy';
export type { FocusRequest } from './model/focusRequest';
export { requestCopy } from './model/requestCopy';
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
export { NewPasswordStep } from './components/passwordReset/NewPasswordStep';
export { PasswordResetCompleteStep } from './components/passwordReset/PasswordResetCompleteStep';
export { PasswordResetEmailStep } from './components/passwordReset/PasswordResetEmailStep';
export { PasswordResetFrame } from './components/passwordReset/PasswordResetFrame';
export type { NewPasswordField } from './components/NewPasswordFields';
export { mapPasswordResetFailure, type PasswordResetFailure } from './model/passwordResetFailure';
export {
  isSubmitFailure,
  type SubmitFailure,
  type SubmitResult,
  type SubmitWaitFailure,
} from './model/submitResult';
