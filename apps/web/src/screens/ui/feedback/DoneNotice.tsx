import type { AuthPalette } from '../form';
import check from './art/check.webp';

// The word that something is done (Owner 2026-12-29): a small pill at the top of the window, over the page, which does not
// move. It only says what the member just did; what they have to know next stands on the page. It stands outside the page's
// root, so it has the root's palette and font of its own. A press takes it away from what lies under it: that is for the
// pointer alone, as it takes no keyboard focus and is gone by itself. A screen reader hears `spoken` from its own line,
// which is on the page before its words come. Without motion it comes and goes at once.
export function DoneNotice({
  words,
  spoken,
  shown,
  onHold,
  onDismiss,
  palette = 'auto',
}: {
  words: string;
  spoken: string;
  shown: boolean;
  /** A mouse rests on it, or left it. */
  onHold: (held: boolean) => void;
  onDismiss: () => void;
  palette?: AuthPalette;
}) {
  return (
    <>
      <p role="status" className="sr-only">
        {spoken}
      </p>
      <div
        aria-hidden="true"
        data-palette={palette}
        data-shown={shown ? '' : undefined}
        data-spacing="steady"
        className="done-notice font-auth pointer-events-none fixed inset-x-0 top-0 z-60 flex justify-center px-gutter-safe print:hidden"
      >
        {/* The status line says it, and a press does nothing but take it away. */}
        {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
        <div
          onClick={onDismiss}
          onPointerEnter={(event) => event.pointerType === 'mouse' && onHold(true)}
          onPointerLeave={(event) => event.pointerType === 'mouse' && onHold(false)}
          className="pointer-events-auto flex max-w-full items-center gap-2 rounded-window bg-layer-floating py-3 pr-5 pl-3.5 text-body-sm font-semibold text-fg-neutral depth-notice forced-colors:border"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={check.src}
            alt=""
            width={24}
            height={24}
            decoding="sync"
            className="size-6 shrink-0"
          />
          <span className="min-w-0 break-keep wrap-anywhere">{words}</span>
        </div>
      </div>
    </>
  );
}
