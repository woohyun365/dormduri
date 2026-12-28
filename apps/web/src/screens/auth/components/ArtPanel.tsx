import { getImageProps } from 'next/image';
import { serviceIntro } from '@/screens/ui/model/serviceIntro';
import rugNotebookTall from './art/rug-notebook-tall.webp';

/** What the picture's place holds below lg, where the panel is not drawn: nothing is fetched. */
const NO_PICTURE = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

// The split frame's picture panel (Owner 2026-12-09 "N2 러그 위 공책"): two bears on a rug with one
// notebook between them, made by the Owner with ChatGPT image generation on 2026-12-09 from the explore's
// prompt N2 (an original bear with no school mascot, name or colors; the text band left calm and the bears
// low), a webp copy of the Owner's 1122×1402 PNG original. Only the split frame draws it, so it stays in this
// feature.
// The picture is shown as painted, with no veil, on the dark palette in both palettes (Owner 2026-12-09): the
// panel nests data-palette="dark" inside the page's palette. The landing hero lines sit in the panel's
// vertical middle over the picture held to the bottom, so the bears stay in view whatever the panel's shape;
// from 2xl they take the landing's size and stand above the middle, clear of the bears (Owner 2026-12-12 on a
// large window: "문구가 너무 작아보여서"). The panel stays in view while the form column scrolls. Below lg the
// panel is not drawn and the picture is not fetched: only the source for lg and wider names it. From lg it is fetched at
// once and drawn with the words, not a frame after them (fe.ds.picture-with-words).
export function ArtPanel() {
  const { srcSet, sizes } = getImageProps({
    src: rugNotebookTall,
    alt: '',
    fill: true,
    sizes: '50vw',
  }).props;
  return (
    <aside
      data-palette="dark"
      className="sticky top-0 hidden h-screen flex-col justify-center self-start overflow-hidden bg-brand-weak p-10 text-fg-neutral lg:flex 2xl:pb-64"
    >
      <picture>
        <source media="(min-width: 64rem)" srcSet={srcSet} sizes={sizes} />
        <img
          src={NO_PICTURE}
          alt=""
          decoding="sync"
          fetchPriority="high"
          className="absolute inset-0 size-full object-cover object-bottom"
        />
      </picture>
      <div className="relative flex max-w-110 flex-col gap-4 2xl:max-w-160 2xl:gap-6">
        <p className="text-display-3 text-lift 2xl:text-display-1">
          {serviceIntro.title.lead}
          <br />
          <span className="text-fg-brand text-glow">{serviceIntro.title.accent}</span>
          {serviceIntro.title.rest}
        </p>
        <p className="text-body text-fg-muted 2xl:text-title-3">{serviceIntro.body}</p>
      </div>
    </aside>
  );
}
