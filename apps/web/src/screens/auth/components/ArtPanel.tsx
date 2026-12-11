import Image from 'next/image';
import { authBrandPanelCopy } from '../model/frameCopy';
import rugNotebookTall from './art/rug-notebook-tall.webp';

// The split frame's picture panel (C-explore r9, Owner C-Q38 "N2 러그 위 공책"): two bears on a rug with one
// notebook between them, made by the Owner with ChatGPT image generation on 2026-12-09 from the explore's
// prompt N2 (an original bear with no school mascot, name or colors; the text band left calm and the bears
// low), a webp copy of the Owner's 1122×1402 PNG original. Only the split frame draws it, so it stays in this
// feature (plan D-AS2).
// The picture is shown as painted, with no veil, on the dark palette in both palettes (Owner C-Q28, C-Q32): the
// panel nests data-palette="dark" inside the page's palette. The landing hero lines sit in the panel's
// vertical middle over the picture held to the bottom, so the bears stay in view whatever the panel's shape;
// the panel stays in view while the form column scrolls. Below lg the panel is not drawn and the browser does
// not fetch the lazy picture.
export function ArtPanel() {
  return (
    <aside
      data-palette="dark"
      className="sticky top-0 hidden h-screen flex-col justify-center self-start overflow-hidden bg-brand-weak p-10 text-fg-neutral lg:flex"
    >
      <Image
        src={rugNotebookTall}
        alt=""
        fill
        sizes="50vw"
        className="object-cover object-bottom"
      />
      <div className="relative flex max-w-110 flex-col gap-4">
        <p className="text-display-3">
          {authBrandPanelCopy.lead}
          <br />
          <span className="text-fg-brand">{authBrandPanelCopy.accent}</span>
          {authBrandPanelCopy.rest}
        </p>
        <p className="text-body text-fg-muted">{authBrandPanelCopy.body}</p>
      </div>
    </aside>
  );
}
