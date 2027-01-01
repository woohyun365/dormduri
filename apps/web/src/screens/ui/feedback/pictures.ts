import bell from './art/bell.webp';
import blocked from './art/blocked.webp';
import document from './art/document.webp';
import envelope from './art/envelope.webp';
import lock from './art/lock.webp';
import magnifier from './art/magnifier.webp';
import megaphone from './art/megaphone.webp';
import shield from './art/shield.webp';
import tray from './art/tray.webp';
import unplugged from './art/unplugged.webp';

/** The pictures over the words of a page with nothing on it. `tray` is for whatever has none of its own. */
export const pictures = {
  bell,
  blocked,
  document,
  envelope,
  lock,
  magnifier,
  megaphone,
  shield,
  tray,
  unplugged,
};
export type PictureName = keyof typeof pictures;
