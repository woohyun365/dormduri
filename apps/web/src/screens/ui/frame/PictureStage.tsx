import type { ComponentProps, ReactNode } from 'react';

// A wide picture with the screen's words and its one way on under it, in the middle of the page with no card around them
// (Owner 2026-12-28): the address this site does not have, and the end of leaving the service. The picture is painted
// dark, so what stands in its place until it is drawn is dark in both palettes, and it shows its bottom, where the bears
// and the boxes are. The screen passes `moveInPicture(stagePictureSizes)`. Nothing here is a client part or next/link,
// as the not-found screen loads with every page; it imports this file and not the frame entry.
export function PictureStage({
  picture,
  children,
}: {
  picture: ComponentProps<'img'>;
  children: ReactNode;
}) {
  return (
    <section className="flex w-full max-w-140 flex-col items-center gap-8 text-center">
      <div
        data-palette="dark"
        className="relative h-65 w-full overflow-hidden rounded-sheet bg-layer-basement scheme-dark md:h-85"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- the screen passes the optimized src and srcset of getImageProps. */}
        <img
          {...picture}
          alt=""
          decoding="sync"
          fetchPriority="high"
          className="absolute inset-0 size-full object-cover object-bottom"
        />
      </div>
      <div className="flex flex-col items-center gap-2">{children}</div>
    </section>
  );
}

/** The width the stage draws its picture at. */
export const stagePictureSizes = '(min-width: 600px) 560px, 100vw';

/** The page around a `PictureStage`. */
export const pictureStagePage = 'flex flex-1 justify-center px-gutter py-9 lg:py-16';

/** The way on under the words. */
export const pictureStageAction =
  'mt-5 inline-flex min-h-target-primary items-center justify-center rounded-panel bg-brand-solid px-6 text-body font-bold text-fg-on-brand focus-visible:focus-ring';
