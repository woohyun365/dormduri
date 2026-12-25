// Public entry of what the auth screens share: values, no screen. The screens come from one entry per flow (./login,
// ./signup, ./password-reset, ./reconsent, ./session-recovery), so a page loads the code of its own flow only. The auth
// routes and the auth controller (src/auth: hooks, page clients) import only these files. e2e imports the model file
// whose words it checks, as for the legal screens.
export { AUTH_ARRIVAL_PATH } from './model/arrival';
export {
  CODE_RESEND_WAIT_SECONDS,
  EMAIL_CODE_LENGTH,
  initialEmailCodeState,
  normalizeEmailCode,
  type EmailCodeFocusTarget,
  type EmailCodeState,
} from '@/screens/ui/model/emailCode';
export { emailCodeCopy } from '@/screens/ui/model/emailCodeCopy';
export type { FocusRequest } from '@/screens/ui/model/focusRequest';
export { LOGIN_RETURN_PATH_ROOTS, loginPathFor } from './model/loginRedirect';
export { RECONSENT_PATH, reconsentPathFor } from './model/reconsent';
export { isOpenWhileRestricted, RESTRICTED_PATH, restrictedTargetFor } from './model/restricted';
export { requestCopy } from '@/screens/ui/model/requestCopy';
export {
  isSubmitFailure,
  type SubmitFailure,
  type SubmitResult,
  type SubmitWaitFailure,
} from '@/screens/ui/model/submitResult';
