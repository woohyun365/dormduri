// The calm, square-cornered button looks (control radius, no brand fill) of the Legal screens. The main one has
// a neutral border; the quiet one is text that underlines on hover. The auth and account forms' looks follow
// (medium weight, control radius, at least the primary target).
export const controlButton =
  'inline-flex min-h-target-primary items-center rounded-control border border-stroke-neutral bg-layer-default px-4 text-body-sm font-medium hover:bg-brand-weak focus-visible:focus-ring';

export const quietButton =
  'inline-flex min-h-target-primary items-center rounded-control px-3 text-body-sm font-medium underline-offset-4 hover:underline focus-visible:focus-ring';

// The one action a form exists for (log in, continue, save). A button that holds only while its own request runs
// uses aria-disabled instead of disabled (this look and the next), so it keeps the keyboard focus.
export const primaryButton =
  'inline-flex min-h-target-primary w-full items-center justify-center gap-2 rounded-control bg-brand-solid px-4 text-body font-medium text-fg-on-brand focus-visible:focus-ring disabled:cursor-not-allowed disabled:bg-stroke-subtle disabled:text-fg-muted aria-disabled:cursor-not-allowed aria-disabled:bg-stroke-subtle aria-disabled:text-fg-muted';

// Another way on beside the primary action (sign up from login, log out).
export const secondaryButton =
  'inline-flex min-h-target-primary shrink-0 items-center justify-center gap-2 rounded-control border border-stroke-neutral bg-layer-default px-4 text-body-sm font-medium text-fg-neutral focus-visible:focus-ring disabled:cursor-not-allowed disabled:text-fg-muted aria-disabled:cursor-not-allowed aria-disabled:text-fg-muted';

// An action that cannot be undone (leaving the service, ending another device's login).
export const dangerButton =
  'inline-flex min-h-target-primary w-full items-center justify-center gap-2 rounded-control bg-danger-solid px-4 text-body font-medium text-fg-on-danger focus-visible:focus-ring disabled:cursor-not-allowed disabled:bg-stroke-subtle disabled:text-fg-muted aria-disabled:cursor-not-allowed aria-disabled:bg-stroke-subtle aria-disabled:text-fg-muted';

// A link inside a sentence: underlined so it is told from the words around it without color.
export const inlineLink =
  'font-medium text-fg-brand underline underline-offset-4 focus-visible:focus-ring';
