/** What a pointer's press says of itself; Safari tells no size for a mouse, and an old browser none of it. */
type Press = Pick<PointerEvent, 'pointerType' | 'width' | 'height' | 'pressure'>;
/** What the click after it says. `pointerType` and `mozInputSource` (Firefox) are told by some browsers only. */
type PressClick = { detail: number; pointerType?: string; mozInputSource?: number };

/**
 * Whether a click came from a hand: a mouse, a pen or a finger on the screen. The arrow keys and a screen reader click
 * too, and each browser marks theirs in its own way: a click of no press (`detail` 0), of no pointer, or of an unknown
 * source in Firefox, whose screen reader clicks are whole presses otherwise. A double tap of a screen reader on a phone
 * is a press of a pointer with no size, or in Android of a mouse of one point that presses nothing.
 */
export function isHandPress(down: Press | null, click: PressClick): boolean {
  if (click.detail === 0 || click.pointerType === '' || click.mozInputSource === 0) return false;
  if (!down) return true;
  if (down.width === 0 && down.height === 0) return false;
  const onePoint = down.pointerType === 'mouse' && down.width === 1 && down.height === 1;
  return !(onePoint && down.pressure === 0 && /android/i.test(navigator.userAgent));
}
