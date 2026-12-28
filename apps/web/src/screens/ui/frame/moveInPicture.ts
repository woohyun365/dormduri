import { getImageProps } from 'next/image';
import moveInDawn from './art/move-in-dawn-tall.webp';

// The picture of the arrival and exception screens: two bears moving into a dorm room at dawn, made by the Owner
// with ChatGPT image generation on 2026-12-12 ("Cozy Dawn Dorm Move-In", 941×1672, Owner 2026-12-12), an original
// bear with no school mascot, name or colors. The file is a webp copy (quality 80) of the Owner's PNG original.

/**
 * The picture in the sizes its place needs: a `PictureCard`'s, or the ones the screen gives. The error screens pass the file itself instead. It is
 * the largest paint of the first screen on every screen that shows it (arrival, after leaving, not found), so it is
 * fetched at once and first rather than when it comes into view (Owner 2026-12-13).
 */
export function moveInPicture(sizes = '(min-width: 480px) 416px, 100vw') {
  return getImageProps({
    src: moveInDawn,
    alt: '',
    sizes,
    loading: 'eager',
    fetchPriority: 'high',
  }).props;
}
