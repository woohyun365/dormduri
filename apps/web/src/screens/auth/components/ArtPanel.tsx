'use client';

import { getImageProps } from 'next/image';
import type { MouseEventHandler } from 'react';
import { HomeLink } from '@/screens/ui/frame';
import { PauseButton } from '@/screens/ui/livingPicture';
import { serviceIntro } from '@/screens/ui/model/serviceIntro';
import rugNotebookTall from './art/rug-notebook-tall.webp';
import { useLivingRug } from './useLivingRug';

/** What the picture's place holds where it is not drawn: nothing is fetched. */
const NO_PICTURE = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

// The split frame's picture (Owner 2026-12-09 "N2 러그 위 공책"): two bears on a rug with one
// notebook between them, made by the Owner with ChatGPT image generation on 2026-12-09 from the explore's
// prompt N2 (an original bear with no school mascot, name or colors; the text band left calm and the bears
// low), a webp copy of the Owner's 1122×1402 PNG original. Only the split frame draws it, so it stays in this
// feature.
// The picture is shown as painted, with no veil, on the dark palette in both palettes (Owner 2026-12-09): it
// nests data-palette="dark" inside the page's palette. From lg it is the page's right half: the landing hero lines sit
// a third of the way down (Owner 2026-12-28) over the picture held to the bottom, so the bears stay in view whatever its shape;
// from 2xl they take the landing's size and stand above the middle, clear of the bears (Owner 2026-12-12 on a
// large window: "문구가 너무 작아보여서"). It stays in view while the form column scrolls.
// Below lg it is a band over the screens that have it (`band`, Owner 2026-12-29), with the logo and without the lines; on
// the others it is not drawn and not fetched: only the source for lg and wider names it. Where it is drawn it is fetched
// at once and drawn with the words, not a frame after them (fe.ds.picture-with-words).
// Once the page stands a canvas over the image draws it alive (useLivingRug): the lamp, the steam, the eyes, closed while
// a password is typed. The button that stops it stands in the picture's corner, only while there is something to stop.
export function ArtPanel({
  band = false,
  finished = false,
  onHomeClick,
}: {
  band?: boolean;
  /** The last screen of a flow: morning light in the picture. */
  finished?: boolean;
  onHomeClick?: MouseEventHandler<HTMLAnchorElement>;
}) {
  const { pictureRef, canvasRef, living, paused, togglePaused } = useLivingRug(finished);
  const { srcSet, sizes } = getImageProps({
    src: rugNotebookTall,
    alt: '',
    fill: true,
    sizes: band ? '(min-width: 64rem) 50vw, 100vw' : '50vw',
  }).props;
  return (
    <aside
      data-palette="dark"
      className={`relative overflow-hidden bg-brand-weak text-fg-neutral lg:sticky lg:top-0 lg:order-last lg:flex lg:h-screen lg:max-h-none lg:flex-col lg:self-start lg:p-10 lg:before:flex-2 lg:after:flex-3 2xl:justify-center 2xl:pb-64 2xl:before:hidden 2xl:after:hidden ${band ? 'max-h-62 min-h-21 flex-999 md:max-h-96' : 'hidden'}`}
    >
      <picture>
        <source media={band ? undefined : '(min-width: 64rem)'} srcSet={srcSet} sizes={sizes} />
        <img
          ref={pictureRef}
          src={NO_PICTURE}
          alt=""
          decoding="sync"
          fetchPriority="high"
          className="absolute inset-0 size-full object-cover band-picture lg:object-bottom"
        />
      </picture>
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        data-drawn={living ? '' : undefined}
        className="absolute inset-0 size-full opacity-0 film-give-way data-drawn:opacity-100"
      />
      {band ? (
        <div className="relative flex justify-center px-gutter pt-4 low:justify-start lg:hidden">
          <HomeLink href="/" onClick={onHomeClick} />
        </div>
      ) : null}
      <div className="relative hidden max-w-110 flex-col gap-4 lg:flex 2xl:max-w-160 2xl:gap-6">
        <p className="text-display-3 text-lift 2xl:text-display-1">
          {serviceIntro.title.lead}
          <br />
          <span className="text-fg-brand text-glow">{serviceIntro.title.accent}</span>
          {serviceIntro.title.rest}
        </p>
        <p className="text-body text-fg-muted 2xl:text-title-3">{serviceIntro.body}</p>
      </div>
      {living ? (
        <PauseButton
          paused={paused}
          onToggle={togglePaused}
          className="absolute right-4 bottom-4 lg:right-6 lg:bottom-6"
        />
      ) : null}
    </aside>
  );
}
