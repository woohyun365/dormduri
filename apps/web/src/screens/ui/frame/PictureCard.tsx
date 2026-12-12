import type { ReactNode } from 'react';

// A card of one upright picture with the screen's words on the picture's calm wall above the scene: the
// exception screens (Owner C5-HF2, centered with the words over the picture as "중앙 배치하고 그림 위에 문구가
// 드러나게" first asked of the arrival screen). The pictures are painted dark with the scene held low, so the
// card nests the dark palette in both palettes (as the auth picture panel does) and the page around it follows
// the OS setting. The card keeps the picture's 4:5 shape and grows when the words need more room; the picture
// stays held to the bottom so the scene is never cut. Each screen passes its own picture element with
// `pictureCardImage`, drawn by next/image or getImageProps as that screen's bundle needs.
export function PictureCard({ picture, children }: { picture: ReactNode; children: ReactNode }) {
  return (
    <section
      data-palette="dark"
      className="relative flex aspect-4/5 w-full max-w-110 flex-col items-center overflow-hidden rounded-sheet bg-brand-weak px-6 pt-10 pb-6 text-center text-fg-neutral scheme-dark sm:px-10 sm:pt-14"
    >
      {picture}
      {/* Where a narrow card puts the words over the lit window, the wall darkens from the top so the words keep
          their contrast on the worst pixel (token README: words over pictures); the scene below stays as painted. */}
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-3/5 bg-linear-to-b from-media-scrim/70 from-30% to-transparent"
      />
      <div className="relative flex w-full flex-col items-center gap-3">{children}</div>
    </section>
  );
}

/** The class of the picture element inside `PictureCard`: the whole card, held to the bottom. */
export const pictureCardImage = 'absolute inset-0 size-full object-cover object-bottom';

/** The page around a `PictureCard`: the card in the middle of what is left under the bar. */
export const pictureCardPage = 'flex flex-1 items-center justify-center px-gutter py-8';
