// The confirmation field's check, shared by the three screens that set a password (signup, password reset, password
// change): the two entries must be the same code points. Moved from the auth controller boundary, where field checks
// and their words do not belong (Owner 2026-12-14, PR-C4 visual review).
export function validatePasswordConfirm(password: string, confirm: string): string {
  if (password !== confirm) return '비밀번호가 일치하지 않습니다.';
  return '';
}
