import { getImageProps } from 'next/image';
import type { ReactNode } from 'react';
import moveInDawn from './art/move-in-dawn-tall.webp';

// The picture of the arrival and exception screens: two bears moving into a dorm room at dawn, made by the Owner
// with ChatGPT image generation on 2026-12-12 ("Cozy Dawn Dorm Move-In", 941×1672, Owner 2026-12-12), an original
// bear with no school mascot, name or colors. The file is a webp copy (quality 80) of the Owner's PNG original.

// A card with the picture framed on top and the screen's words under it (Owner 2026-12-12: "C 액자로 하고", the
// framed picture chosen over a picture strip and a whole-card backdrop). The card follows the OS color setting;
// the picture is painted dark, so its frame nests the dark palette in both palettes ("그림은 dark mode에 매우
// 적합해") and shows its bottom, where the bears and the boxes are. The words sit on the card's own surface, so
// they never depend on the picture. The picture is drawn from getImageProps and a plain img on purpose: the
// not-found screen ships its client parts with every page and the error screens load with every route, and the
// next/image component would add its code to every page there (measured 2026-11-17, #913).
export function PictureCard({ children }: { children: ReactNode }) {
  const { props: picture } = getImageProps({
    src: moveInDawn,
    alt: '',
    sizes: '(min-width: 480px) 416px, 100vw',
  });
  return (
    <section className="w-full max-w-110 rounded-sheet border border-stroke-subtle bg-layer-default p-3 depth-window">
      <div
        data-palette="dark"
        className="relative h-60 overflow-hidden rounded-panel border border-stroke-subtle bg-layer-basement scheme-dark"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- getImageProps gives the optimized src and srcset; the Next image docs pass them to a plain img. */}
        <img
          {...picture}
          alt=""
          className="absolute inset-0 size-full object-cover object-bottom"
        />
      </div>
      <div className="flex flex-col items-center gap-3 px-4 pt-7 pb-5 text-center">{children}</div>
    </section>
  );
}

/** The page around a `PictureCard`: the card in the middle of what is left under the bar. */
export const pictureCardPage = 'flex flex-1 items-center justify-center px-gutter py-8';
