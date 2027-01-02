'use client';

import { getImageProps } from 'next/image';
import type { MouseEventHandler } from 'react';
import { HomeLink } from '@/screens/ui/frame';
import { serviceIntro } from '@/screens/ui/model/serviceIntro';
import { bothEmailsIntro } from '../model/bothEmailsCopy';
import rugNotebookTall from './art/rug-notebook-tall.webp';
import { useBothEmails } from './bothEmails';
import { useLivingRug } from './useLivingRug';

/** What the picture's place holds where it is not drawn: nothing is fetched. */
const NO_PICTURE = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

// The split frame's picture (Owner 2026-12-09 "N2 러그 위 공책"): two bears on a rug with one
// notebook between them, made by the Owner with ChatGPT image generation on 2026-12-09 from the explore's
// prompt N2 (an original bear with no school mascot, name or colors; the text band left calm and the bears
// low), a webp copy of the Owner's 1122×1402 PNG original. Only the split frame draws it, so it stays in this
// feature.
// The picture is shown as painted, with no veil, on the dark palette in both palettes (Owner 2026-12-09): it
// nests data-palette="dark" inside the page's palette. From lg it stands behind the whole page (Owner 2027-01-02): the
// picture over the right seven tenths, held to the bottom so that the bears stay in view whatever its shape, and fading on
// its left into the dark the form's panel floats on. The landing hero lines stand at the top beside the panel, clear of the
// bears; from 2xl they take the landing's size (Owner 2026-12-12 on a large window: "문구가 너무 작아보여서"). It stays in
// view while the page scrolls.
// Below lg it is a band over the screens that have it (`band`, Owner 2026-12-29), with the logo and without the lines; on
// the others it is not drawn and not fetched: only the source for lg and wider names it. Where it is drawn it is fetched
// at once and drawn with the words, not a frame after them (fe.ds.picture-with-words).
// Once the page stands a canvas over the image draws it alive (useLivingRug): the lamp, the steam, the eyes, closed while
// a password is typed. It comes to rest by itself, so nothing stands on the picture to stop it.
export function ArtPanel({
  band = false,
  finished = false,
  step,
  onHomeClick,
}: {
  band?: boolean;
  /** The last screen of a flow: morning light in the picture. */
  finished?: boolean;
  /** Where in its flow the page is: a new step moves the picture again. */
  step?: string;
  onHomeClick?: MouseEventHandler<HTMLAnchorElement>;
}) {
  const { pictureRef, canvasRef, living } = useLivingRug(finished, step);
  const bothEmails = useBothEmails();
  const { srcSet, sizes } = getImageProps({
    src: rugNotebookTall,
    alt: '',
    fill: true,
    sizes: band ? '(min-width: 64rem) 70vw, 100vw' : '70vw',
  }).props;
  return (
    <aside
      data-palette="dark"
      className={`relative overflow-hidden bg-brand-weak text-fg-neutral lg:fixed lg:inset-0 lg:block lg:auth-night ${band ? 'min-h-21 flex-999 max-lg:auth-band' : 'hidden'}`}
    >
      <div className="absolute inset-0 lg:auth-night-picture">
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
      </div>
      {band ? (
        <div className="relative flex justify-center px-gutter pt-4 low:justify-start lg:hidden">
          <HomeLink href="/" tone="picture" onClick={onHomeClick} />
        </div>
      ) : null}
      <div className="absolute hidden max-w-130 flex-col gap-4 lg:flex lg:auth-night-words 2xl:max-w-180 2xl:gap-6">
        <p className="text-display-3 text-lift 2xl:text-display-1">
          {serviceIntro.title.lead}
          <br />
          <span className="text-fg-brand text-glow">{serviceIntro.title.accent}</span>
          {serviceIntro.title.rest}
        </p>
        <p className="text-body text-fg-muted 2xl:text-title-3">
          {bothEmails ? bothEmailsIntro : serviceIntro.body}
        </p>
      </div>
    </aside>
  );
}
