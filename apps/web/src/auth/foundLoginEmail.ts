// The login address the email finding showed, on its way to the login form (Owner 2026-12-29). It lives in the memory of
// the document alone, from the press of '로그인하기' until the login page takes it: never in an address, the visit history,
// a cookie or a storage, so a reload starts with an empty field. Only that press writes it, so the server never holds one.
let onItsWay = '';

export function sendFoundLoginEmail(loginEmail: string) {
  onItsWay = loginEmail;
}

/** Empty when nothing is on its way. */
export function foundLoginEmail(): string {
  return onItsWay;
}

export function forgetFoundLoginEmail() {
  onItsWay = '';
}
