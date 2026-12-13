// The way out to leaving the service beside logging out on the reconsent screen: danger words and edge in the secondary
// button's size (Owner C-Q43 "빨간 글자·테두리"). A red fill would be the loudest control while '동의하고 계속' waits for
// the checks. Only the reconsent screen uses it; it moves to the shared controls when a second feature does (D-AS2).
export const dangerSecondaryButton =
  'inline-flex min-h-target-primary shrink-0 items-center justify-center gap-2 rounded-control border border-danger-stroke bg-layer-default px-4 text-body-sm font-medium text-fg-danger focus-visible:focus-ring';
