/** The list beside a field shows about five choices at once. */
export const LIST_MAX_HEIGHT = 240;

/** The space between the field and the list, and between the list and the window's edge. */
const LIST_MARGIN = 8;

export interface ListPlace {
  above: boolean;
  maxHeight: number;
}

/**
 * Where the list beside a field opens: under it, or above it when the list does not fit under it and there is more
 * room above, and no taller than the room on that side.
 */
export function placeList({
  fieldTop,
  fieldBottom,
  viewportHeight,
  contentHeight,
}: {
  fieldTop: number;
  fieldBottom: number;
  viewportHeight: number;
  contentHeight: number;
}): ListPlace {
  const wanted = Math.min(contentHeight, LIST_MAX_HEIGHT);
  const below = viewportHeight - fieldBottom - LIST_MARGIN;
  const roomAbove = fieldTop - LIST_MARGIN;
  const above = below < wanted && roomAbove > below;
  return {
    above,
    maxHeight: Math.max(0, Math.floor(Math.min(LIST_MAX_HEIGHT, above ? roomAbove : below))),
  };
}

/** The choice a key moves to in a list of `count`, or null for a key that moves none. */
export function listKeyMove(key: string, active: number, count: number): number | null {
  switch (key) {
    case 'ArrowDown':
      return Math.min(active + 1, count - 1);
    case 'ArrowUp':
      return Math.max(active - 1, 0);
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}
