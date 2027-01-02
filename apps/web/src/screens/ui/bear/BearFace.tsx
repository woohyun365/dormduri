import type { StaticImageData } from 'next/image';
import type { BearName } from '../model/bears';
import beanie from './art/beanie.webp';
import glasses from './art/glasses.webp';
import headphones from './art/headphones.webp';
import hoodie from './art/hoodie.webp';
import leaf from './art/leaf.webp';
import mug from './art/mug.webp';
import nightcap from './art/nightcap.webp';
import panda from './art/panda.webp';
import plain from './art/plain.webp';

const faces: Readonly<Record<BearName, { picture: StaticImageData; ground: string }>> = {
  plain: { picture: plain, ground: 'bg-mark-report' },
  headphones: { picture: headphones, ground: 'bg-mark-inquiry' },
  nightcap: { picture: nightcap, ground: 'bg-mark-profile' },
  glasses: { picture: glasses, ground: 'bg-mark-positive' },
  mug: { picture: mug, ground: 'bg-mark-measure' },
  leaf: { picture: leaf, ground: 'bg-mark-positive' },
  panda: { picture: panda, ground: 'bg-mark-inquiry' },
  beanie: { picture: beanie, ground: 'bg-mark-report' },
  hoodie: { picture: hoodie, ground: 'bg-mark-positive' },
};

// The face of a member's bear in a circle, as large as `className` says. It is an ornament beside the name it stands for, so
// a screen reader hears nothing of it; where it is chosen, the choice has the name.
export function BearFace({ bear, className }: { bear: BearName; className: string }) {
  const { picture, ground } = faces[bear];
  return (
    <span className={`bear-face ${ground} ${className}`}>
      {/* A few KB, and drawn with the words beside it (fe.ds.picture-with-words). */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={picture.src} alt="" decoding="sync" className="size-full" />
    </span>
  );
}
