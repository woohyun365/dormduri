/**
 * Days from the approval date (KST) to the earliest effective date of a revision (legal-basis LB-R10).
 *
 * Before the release (R) is declared, while the public address takes no signup or only accounts the operator invited
 * through the beta allowlist can sign up, there is no member to warn, so a revision can take effect the day after its
 * approval. Opening `/signup` to everyone (`AUTH_SIGNUP_MODE` `open` in the production compose) sets these to 7 and
 * 30: the ingress contract test of the user host fails until it does.
 */
export const LEGAL_NOTICE_DAYS = { GENERAL: 1, SIGNIFICANT: 1 } as const satisfies Record<
  'GENERAL' | 'SIGNIFICANT',
  number
>;
