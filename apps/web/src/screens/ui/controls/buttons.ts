// The calm, square-cornered button looks (control radius, no brand fill) of the Legal screens. The main one has
// a neutral border; the quiet one is text that underlines on hover. The auth and account forms' looks follow
// (medium weight, control radius, at least the primary target).
export const controlButton =
  'inline-flex min-h-target-primary items-center rounded-control border border-stroke-neutral bg-layer-default px-4 text-body-sm font-medium hover:bg-brand-weak focus-visible:focus-ring';

export const quietButton =
  'inline-flex min-h-target-primary items-center rounded-control px-3 text-body-sm font-semibold underline-offset-4 hover:underline focus-visible:focus-ring';

// The one action a form exists for (log in, continue, save). A button that holds only while its own request runs
// uses aria-disabled instead of disabled (this look and the next), so it keeps the keyboard focus.
export const primaryButton =
  'inline-flex min-h-control w-full items-center justify-center gap-2 rounded-control bg-brand-solid px-4 text-body font-medium text-fg-on-brand focus-visible:focus-ring disabled:bg-stroke-subtle disabled:text-fg-quiet aria-disabled:bg-stroke-subtle aria-disabled:text-fg-quiet';

const secondary =
  'inline-flex shrink-0 items-center justify-center gap-2 rounded-control border border-stroke-neutral bg-layer-default px-4 text-fg-neutral focus-visible:focus-ring disabled:text-fg-muted aria-disabled:text-fg-muted';
// Another way on beside the primary action (sign up from login, log out).
export const secondaryButton = `${secondary} min-h-target-primary text-body-sm font-semibold`;
// The other answer of a question ('취소'), as tall as the primary or danger button it stands with.
export const secondaryAnswer = `${secondary} min-h-control text-body font-medium`;

// An action that cannot be undone (leaving the service, ending another device's login).
export const dangerButton =
  'inline-flex min-h-control w-full items-center justify-center gap-2 rounded-control bg-danger-solid px-4 text-body font-medium text-fg-on-danger focus-visible:focus-ring disabled:bg-stroke-subtle disabled:text-fg-quiet aria-disabled:bg-stroke-subtle aria-disabled:text-fg-quiet';

// The taller looks of the member and auth pages, whose parts stand without boxes (Owner 2026-12-28): the page's one action,
// one that cannot be undone, and a grey one for an action the page is not about (logging out). Their corners are one
// radius on every page (Owner 2026-12-30).
const tall =
  'inline-flex min-h-control items-center justify-center gap-2 rounded-action px-6 text-body font-bold focus-visible:focus-ring disabled:text-fg-quiet aria-disabled:text-fg-quiet';
const tallOff = 'disabled:bg-stroke-subtle aria-disabled:bg-stroke-subtle';
export const tallPrimaryButton = `${tall} ${tallOff} w-full bg-brand-solid text-fg-on-brand`;
export const tallDangerButton = `${tall} ${tallOff} w-full bg-danger-solid text-fg-on-danger`;
export const tallQuietButton = `${tall} border border-transparent bg-control-fill text-fg-neutral`;

// A link inside a sentence: underlined so it is told from the words around it without color.
export const inlineLink =
  'font-semibold text-fg-brand underline underline-offset-4 focus-visible:focus-ring';
