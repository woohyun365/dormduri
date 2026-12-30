import { nowhere, restingLook, type SceneLayout, type SceneLook } from '@/screens/ui/livingPicture';

// Where things are in the rug picture (art/rug-notebook-tall.webp), and what the page does to it.

export const rugLayout: SceneLayout = {
  size: [1122, 1402],
  unit: 0.85,
  lampLeft: [527, 1150],
  lampRight: [3400, -2600],
  moon: nowhere,
  earLeft: nowhere,
  earRight: nowhere,
  mug: [619, 1078],
  windowFrom: nowhere,
  windowTo: nowhere,
  floor: [1080, 1402],
  sides: [200, 950],
  headLeft: [430, 985],
  headRight: [612, 985],
  leavesLeft: [905, 265],
  leavesRight: [183, 985],
  center: [530, 1000],
  book: nowhere,
  eyes: [
    [422, 1040, 4.6, 5.5],
    [470.5, 1050.5, 4.4, 5.4],
    [573, 1038, 4.6, 5.6],
    [621, 1029, 4.6, 5.6],
  ],
};

/** The password field being typed in: its letters covered, or shown. */
export type PasswordInHand = 'covered' | 'shown' | null;

/** The field that has the focus, or whose own button has it, when it is one for a password. */
export function passwordInHand(focused: Element | null): PasswordInHand {
  const field =
    focused instanceof HTMLButtonElement ? focused.parentElement?.querySelector('input') : focused;
  if (!(field instanceof HTMLInputElement)) return null;
  if (field.type === 'password') return 'covered';
  return field.autocomplete.endsWith('-password') ? 'shown' : null;
}

/** Both bears look away from a password; one may look at letters that are shown. Morning comes with the last screen. */
export const rugLook = (password: PasswordInHand, finished: boolean): SceneLook => ({
  ...restingLook,
  scrim: 0,
  rise: finished ? 0.55 : 0,
  eyesLeft: password ? 1 : 0,
  eyesRight: password === 'covered' ? 1 : 0,
});

/**
 * The height the picture covers from the top of its place. The image may be held above its bottom edge
 * (object-position), where the drawing always stands on the bottom of what it covers.
 */
export function coveredHeight(picture: HTMLImageElement) {
  const { clientWidth, clientHeight, naturalWidth, naturalHeight } = picture;
  const drawn = Math.max(clientHeight, (clientWidth * naturalHeight) / naturalWidth);
  const held = Number.parseFloat(getComputedStyle(picture).objectPosition.split(' ')[1] ?? '');
  return clientHeight + (drawn - clientHeight) * (1 - (Number.isNaN(held) ? 100 : held) / 100);
}
