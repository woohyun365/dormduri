// How many entries back the page above is, or null when going there has to replace this entry instead. Only the pages
// the reader came down through may lie between: this same page (a window opened over it holds an entry of its own, a
// filter another) and the pages of the trail under the one asked for. Anything else before this page is where the
// reader came from, and going up must not jump over it (#1528).
export function stepsUp({
  entries,
  index,
  target,
  between = [],
}: {
  /** The addresses of the browser's entries of this site, null for one it does not name. */
  entries: readonly (string | null)[];
  /** The place of this page among them. */
  index: number;
  target: string;
  /** The pages of the trail between the target and this page. */
  between?: readonly string[];
}): number | null {
  const current = pathOf(entries[index]);
  if (current === null) return null;
  for (let at = index - 1; at >= 0; at -= 1) {
    const path = pathOf(entries[at]);
    if (path === target) return index - at;
    if (path === null || (path !== current && !between.includes(path))) return null;
  }
  return null;
}

function pathOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).pathname;
  } catch {
    return null;
  }
}
