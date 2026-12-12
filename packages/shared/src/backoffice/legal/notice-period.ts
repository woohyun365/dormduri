/**
 * Days from the approval date (KST) to the earliest effective date of a revision (legal-basis LB-R10).
 *
 * While the public address takes no signup there is no member to warn, so a revision can take effect the day after its
 * approval. The change that opens `/signup` on the public ingress sets these to 7 and 30: the ingress contract test of
 * the user host fails until it does.
 */
export const LEGAL_NOTICE_DAYS = { GENERAL: 1, SIGNIFICANT: 1 } as const satisfies Record<
  'GENERAL' | 'SIGNIFICANT',
  number
>;
