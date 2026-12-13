// A submit (signup, a new password) that failed as a whole: what was typed stays and the button is for another try.
// `network` and `server` can be tried at once; `capacity` (503) and `throttled` (429) come with a wait.

export type SubmitWaitFailure = {
  readonly kind: 'capacity' | 'throttled';
  readonly retryAfterSeconds: number;
};
export type SubmitFailure = { readonly kind: 'network' | 'server' } | SubmitWaitFailure;

/** The failure as the screen shows it, with the seconds its wait has left. */
export interface SubmitResult {
  readonly kind: SubmitFailure['kind'];
  readonly waitSeconds: number;
}

export type SubmitResultCopy = Readonly<
  Record<SubmitFailure['kind'], { readonly title: string; readonly detail: string | null }>
>;

const SUBMIT_FAILURE_KINDS = new Set<string>([
  'network',
  'server',
  'capacity',
  'throttled',
] satisfies SubmitFailure['kind'][]);

/** A failure of the whole submit, not one that sends the member to a field or another step. */
export function isSubmitFailure(failure: { readonly kind: string }): failure is SubmitFailure {
  return SUBMIT_FAILURE_KINDS.has(failure.kind);
}

/** The wait a capacity or limit answer asks for; without one the failure is the plain server one. */
export function waitFailure(
  kind: SubmitWaitFailure['kind'],
  retryAfterSeconds: number | undefined,
): SubmitFailure {
  return retryAfterSeconds !== undefined && retryAfterSeconds > 0
    ? { kind, retryAfterSeconds: Math.ceil(retryAfterSeconds) }
    : { kind: 'server' };
}
