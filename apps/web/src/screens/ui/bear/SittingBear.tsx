import type { StaticImageData } from 'next/image';
import type { BearName } from '../model/bears';
import beanie from './art/sitting-beanie.webp';
import glasses from './art/sitting-glasses.webp';
import headphones from './art/sitting-headphones.webp';
import hoodie from './art/sitting-hoodie.webp';
import leaf from './art/sitting-leaf.webp';
import mug from './art/sitting-mug.webp';
import nightcap from './art/sitting-nightcap.webp';
import panda from './art/sitting-panda.webp';
import plain from './art/sitting-plain.webp';

const bears: Readonly<Record<BearName, StaticImageData>> = {
  plain,
  headphones,
  nightcap,
  glasses,
  mug,
  leaf,
  panda,
  beanie,
  hoodie,
};

// The same bear sitting, with nothing behind it, as large as `className` says: for a picture of a room it sits in (Owner
// 2027-01-01). Every one is drawn to the same box and sits on its foot, so one place on the picture fits all nine. The words
// beside the picture say whose it is, and a screen reader hears nothing of it.
export function SittingBear({ bear, className }: { bear: BearName; className: string }) {
  const { src, width, height } = bears[bear];
  return (
    // A few KB, and drawn with the words beside it (fe.ds.picture-with-words).
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} width={width} height={height} alt="" decoding="sync" className={className} />
  );
}
