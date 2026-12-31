import bell from './art/bell.webp';
import envelope from './art/envelope.webp';
import magnifier from './art/magnifier.webp';
import megaphone from './art/megaphone.webp';
import tray from './art/tray.webp';
import unplugged from './art/unplugged.webp';

/** The pictures over the words of a page with nothing on it. `tray` is for whatever has none of its own. */
export const pictures = { bell, envelope, magnifier, megaphone, tray, unplugged };
export type PictureName = keyof typeof pictures;
