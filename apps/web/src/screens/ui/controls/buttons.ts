// The looks of the buttons, from the quietest: text that underlines on hover, a grey face for what stands beside a page's
// one action, and the brand's or the danger's face for that action. No button has an edge of its own (Owner 2026-12-29);
// a transparent one shows where forced colors take the face away.
export const quietButton =
  'inline-flex min-h-target-primary items-center rounded-control px-3 text-body-sm font-semibold underline-offset-4 hover:underline focus-visible:focus-ring';

const quietFace =
  'inline-flex shrink-0 items-center justify-center gap-2 border border-transparent bg-control-fill text-fg-neutral focus-visible:focus-ring disabled:text-fg-muted aria-disabled:text-fg-muted';
// Another way on beside the primary action, or the one way on of a page with nothing on it.
export const secondaryButton = `${quietFace} min-h-target-primary rounded-panel px-4.5 text-body-sm font-semibold`;

// Reading again what could not be read: the page's one action, but no larger than its words.
export const smallPrimaryButton =
  'inline-flex min-h-target-primary shrink-0 items-center justify-center rounded-panel bg-brand-solid px-5 text-body-sm font-semibold text-fg-on-brand focus-visible:focus-ring';

// An action of a page that cannot be undone (asking to leave while restricted). A question over the screen has its own look
// for it (tallDangerButton).
export const dangerButton =
  'inline-flex min-h-control w-full items-center justify-center gap-2 rounded-control bg-danger-solid px-4 text-body font-medium text-fg-on-danger focus-visible:focus-ring disabled:bg-stroke-subtle disabled:text-fg-quiet aria-disabled:bg-stroke-subtle aria-disabled:text-fg-quiet';

// The taller looks of the member and auth pages, whose parts stand without boxes (Owner 2026-12-28): the page's one action,
// one that cannot be undone, and a grey one for an action the page is not about (logging out) or the other answer beside
// one of them. Their corners are one radius on every page (Owner 2026-12-30). A button that holds only while its own
// request runs uses aria-disabled instead of disabled, so it keeps the keyboard focus.
const tall =
  'inline-flex min-h-control items-center justify-center gap-2 rounded-action px-6 text-body font-bold focus-visible:focus-ring disabled:text-fg-quiet aria-disabled:text-fg-quiet';
const tallOff = 'disabled:bg-stroke-subtle aria-disabled:bg-stroke-subtle';
export const tallPrimaryButton = `${tall} ${tallOff} w-full bg-brand-solid text-fg-on-brand`;
export const tallDangerButton = `${tall} ${tallOff} w-full bg-danger-solid text-fg-on-danger`;
export const tallQuietButton = `${tall} border border-transparent bg-control-fill text-fg-neutral`;

// A link inside a sentence: underlined so it is told from the words around it without color.
export const inlineLink =
  'font-semibold text-fg-brand underline underline-offset-4 focus-visible:focus-ring';
