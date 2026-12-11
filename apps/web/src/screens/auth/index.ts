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
export { formatRemainingTime, type RemainingTime } from './model/remainingTime';
