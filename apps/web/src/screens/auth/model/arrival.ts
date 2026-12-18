// Where a signed-in member lands: after login, when a signed-in member opens the landing (src/proxy.ts), login, signup
// or password reset, and from the logo of the account and reconsent screens. Until the Main screen opens it is the account area's '준비 중' screen; the work that opens Main changes
// this one constant to '/main'.
export const AUTH_ARRIVAL_PATH = '/account';
