// The document background of the exception screens' page root. The not-found screen ships with every page and has no
// client code; the error screens load with every page too and keep their code to what they need. So neither runs
// DocumentBackground's effect, and both paint the outside of the page with CSS alone. Where the browser paints
// outside the page (an overscroll, behind a phone browser's bars, the strip under a min-h-svh root while the bars
// are hidden), it uses the html and body background, which the app theme keeps white. Instead the root draws a fixed
// layer of its own background under everything, reaching one screen past the screen on every side, so whatever a
// bar or an overscroll uncovers keeps the root's color. The layer is the root's ::before (Tailwind's before: variant
// gives it its empty content), so it takes the root's palette (data-palette auto follows the OS setting with no
// code), and it takes no pointer events.
export const pageBackdrop =
  'before:pointer-events-none before:fixed before:-inset-full before:-z-10 before:bg-layer-basement';
