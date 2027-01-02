/**
 * The list beside a field shows five choices and half of the sixth, so a longer list shows that it goes on (Owner
 * 2026-12-14): the 1px edge and 6px inner space on top, five 44px choices with 2px after each, 20px of the sixth and
 * the 1px edge under it.
 */
export const LIST_MAX_HEIGHT = 258;

/** The space between the field and the list, and between the list and the window's edge. */
const LIST_MARGIN = 8;

export interface ListPlace {
  above: boolean;
  maxHeight: number;
}

/**
 * Where the list beside a field opens: under it, or above it when the list does not fit under it and there is more
 * room above, and no taller than the room on that side. What the page's bar covers of the window's top is no room.
 */
export function placeList({
  fieldTop,
  fieldBottom,
  viewportHeight,
  contentHeight,
  coveredTop = 0,
}: {
  fieldTop: number;
  fieldBottom: number;
  viewportHeight: number;
  contentHeight: number;
  coveredTop?: number;
}): ListPlace {
  const wanted = Math.min(contentHeight, LIST_MAX_HEIGHT);
  const below = viewportHeight - fieldBottom - LIST_MARGIN;
  const roomAbove = fieldTop - coveredTop - LIST_MARGIN;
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
