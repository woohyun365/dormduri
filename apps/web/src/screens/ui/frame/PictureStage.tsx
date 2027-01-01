import type { ComponentProps, ReactNode } from 'react';

// A wide picture with the screen's words and its one way on under it, with no card around them (Owner 2026-12-28): the
// address this site does not have, the end of leaving the service, and a screen or the service that could not load (Owner
// 2026-12-30). The user host's static pages draw the same (infra/user-host/ingress/html): change them together. The picture
// is painted dark, so what stands in its place until it is drawn is dark in both palettes, and it shows its bottom, where
// the bears and the boxes are. The browser fetches it first and draws it with the words, not a frame after them
// (fe.ds.picture-with-words). The screen passes `moveInPicture(stagePictureSizes)`; the error screens, whose code loads with
// every page, pass the picture's file itself. Nothing here is a client part, next/link or next/image, as the not-found
// screen loads with every page too; both import this file and not the frame entry.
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
        {/* eslint-disable-next-line @next/next/no-img-element -- the screen passes the optimized src and srcset of getImageProps, or a file on purpose. */}
        <img
          {...picture}
          alt=""
          decoding="sync"
          fetchPriority="high"
          className="absolute inset-0 size-full object-cover object-bottom"
        />
      </div>
      <div className="flex w-full flex-col items-center gap-2 *:max-w-full">{children}</div>
    </section>
  );
}

/** The width the stage draws its picture at. */
export const stagePictureSizes = '(min-width: 600px) 560px, 100vw';

/**
 * The page around a `PictureStage`. On a phone it starts at the top; from md, where the picture and the title grow, what is
 * left under the bar goes two parts over it and three under it, a little above the middle (Owner 2026-12-30). A low window
 * keeps the space at the top and scrolls.
 */
export const pictureStagePage =
  'flex flex-1 flex-col items-center px-gutter py-9 md:before:grow-2 md:after:grow-3';

/** The way on under the words. */
export const pictureStageAction =
  'mt-5 inline-flex min-h-control items-center justify-center rounded-action bg-brand-solid px-6 text-body font-bold text-fg-on-brand focus-visible:focus-ring';
