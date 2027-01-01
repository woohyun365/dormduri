import type { ReactNode } from 'react';
import { pictures, type PictureName } from './pictures';

// What a page with nothing on it says, in the middle: a picture, a line, more words, and what to press. The empty state and
// the failed read share it. The picture is drawn with the words, not after them (fe.ds.picture-with-words).
// `data-instead` tells a page whose list stands right of its title that this is in the list's place (frame/ServicePage.tsx).
export function NothingHere({
  picture,
  large = false,
  title,
  description,
  role,
  action,
}: {
  picture: PictureName;
  /** The unplugged picture: larger, and nearer to the words since it has room of its own under it. */
  large?: boolean;
  title: string;
  description?: ReactNode;
  role?: 'alert';
  action?: ReactNode;
}) {
  const side = large ? 92 : 84;
  return (
    <div
      data-instead=""
      className={`flex flex-col items-center ${large ? 'gap-5' : 'gap-6'} px-6 py-12 text-center break-keep`}
    >
      <div role={role} className="flex w-full flex-col items-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={pictures[picture].src}
          alt=""
          width={side}
          height={side}
          decoding="sync"
          className={large ? 'size-23' : 'size-21'}
        />
        <p className={`${large ? 'pt-3' : 'pt-5'} text-title-3 font-bold`}>{title}</p>
        {description ? (
          <p className="w-full max-w-80 pt-2 text-body-sm text-fg-quiet">{description}</p>
        ) : null}
      </div>
      {action}
    </div>
  );
}
