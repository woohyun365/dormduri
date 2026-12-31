// A link standing on its own line under a form (find password): the brand color, underlined on hover, at least
// the minimum target. A link inside a sentence uses the shared inlineLink instead (@/screens/ui/controls).
export const textLink =
  'inline-flex min-h-target-min items-center font-semibold text-fg-brand underline-offset-4 hover:underline focus-visible:focus-ring';

// The same link beside another, in one row under the form (find password, help center): neutral, so that the
// way to sign up under it stands out.
export const quietTextLink =
  'inline-flex min-h-target-min items-center font-medium text-fg-muted underline-offset-4 hover:underline focus-visible:focus-ring';
