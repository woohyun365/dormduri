// The one look of a line of tabs (Owner 2026-12-29), for tabs that show a panel and for links to the kinds of a list: words
// of the body's size 20px apart with nothing beside them, a line under them all and a stronger one under the one shown.
export const tabLine = 'flex flex-wrap gap-x-5 border-b border-stroke-subtle';

export const tabLook = (on: boolean) =>
  `-mb-px inline-flex min-h-target-primary items-center gap-2 border-b-2 text-body focus-visible:focus-ring ${
    on
      ? 'border-fg-neutral font-bold text-fg-neutral'
      : 'border-transparent font-medium text-fg-quiet hover:text-fg-neutral'
  }`;
