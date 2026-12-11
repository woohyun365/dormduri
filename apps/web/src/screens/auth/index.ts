// Public entry of the auth screens. The auth routes, the auth controller (src/auth: hooks, page clients) and
// e2e import only this file.
export { AUTH_ARRIVAL_PATH } from './model/arrival';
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
