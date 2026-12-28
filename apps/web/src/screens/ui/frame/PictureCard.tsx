import type { ComponentProps, ReactNode } from 'react';

// A card with the picture framed on top and the screen's words under it (Owner 2026-12-12: "C 액자로 하고", the
// framed picture chosen over a picture strip and a whole-card backdrop). The card follows the OS color setting;
// the picture is painted dark, so its frame nests the dark palette in both palettes ("그림은 dark mode에 매우
// 적합해") and shows its bottom, where the bears and the boxes are. The words sit on the card's own surface, so
// they never depend on the picture. The screen passes the picture: `moveInPicture()` in the sizes it needs, or on
// the error screens, whose code loads with every page, the file itself (no next/image code). The browser fetches
// the picture first and draws it with the words, not a frame after them (fe.ds.picture-with-words).
export function PictureCard({
  picture,
  children,
}: {
  picture: ComponentProps<'img'>;
  children: ReactNode;
}) {
  return (
    <section className="w-full max-w-110 rounded-sheet border border-stroke-subtle bg-layer-default p-3 depth-window">
      <div
        data-palette="dark"
        className="relative h-60 overflow-hidden rounded-panel border border-stroke-subtle bg-layer-basement scheme-dark"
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
      <div className="flex flex-col items-center gap-3 px-4 pt-7 pb-5 text-center">{children}</div>
    </section>
  );
}

/** The page around a `PictureCard`: the card in the middle of what is left under the bar. */
export const pictureCardPage = 'flex flex-1 items-center justify-center px-gutter py-8';
