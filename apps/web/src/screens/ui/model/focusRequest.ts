/**
 * The part of a form the controller wants the focus on: a field that failed a check, the box with a submit's result.
 * `id` grows with every request, so the same part can be asked for twice in a row.
 */
export interface FocusRequest<Target extends string> {
  readonly target: Target;
  readonly id: number;
}
