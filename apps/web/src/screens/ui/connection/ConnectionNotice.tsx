import type { CSSProperties, Ref } from 'react';
import type { AuthPalette } from '../form';
import { connectionCopy } from '../model/connectionCopy';

/** `retrying`: it is asked again behind the page; `offered`: that has gone on for long, so the member may ask; `asking`: they did. */
export type ConnectionPhase = 'retrying' | 'offered' | 'asking';

/** `lifted`: `over` px above the bottom of the window; `tight`: in the middle of the window, over what is there. */
type NoticePlace = {
  readonly lifted: boolean;
  readonly tight: boolean;
  readonly over?: number;
};

const words = {
  retrying: connectionCopy.retrying,
  offered: connectionCopy.offered,
  asking: connectionCopy.asking,
} as const;

// The one word of a page on a poor connection (#1605, Owner 2026-12-28): at the bottom of the screen, over the page, which
// neither moves nor changes under it, so it stands outside the page's root and has the root's palette and font of its own.
// `shown` off, it fades with its last words, takes no press and is gone for a screen reader. Where it stands is
// `place` (connection/useRoomUnderNotice.ts decides).
// A screen reader hears it from its own line, which is on the page before its words come. The button stays while it asks, so it
// keeps the keyboard's focus.
export function ConnectionNotice({
  phase,
  shown,
  onRetry,
  place = { lifted: false, tight: false },
  ref,
  palette = 'auto',
}: {
  phase: ConnectionPhase;
  shown: boolean;
  onRetry: () => void;
  place?: NoticePlace;
  ref?: Ref<HTMLDivElement>;
  palette?: AuthPalette;
}) {
  const asking = phase === 'asking';
  return (
    <>
      <p role="status" className="sr-only">
        {shown ? words[phase] : ''}
      </p>
      <div
        ref={ref}
        data-palette={palette}
        data-lifted={place.lifted ? '' : undefined}
        data-tight={place.tight ? '' : undefined}
        data-shown={shown ? '' : undefined}
        style={
          place.over === undefined
            ? undefined
            : ({ '--notice-over': `${place.over}px` } as CSSProperties)
        }
        className="notice font-auth pointer-events-none fixed inset-x-0 z-50 flex justify-center px-gutter-safe pb-safe-area print:hidden"
      >
        <div className="mb-6 flex min-h-target-primary max-w-full items-center gap-2.5 rounded-full bg-layer-notice focus-on-inverse px-4.5 py-2 text-body-sm font-medium text-fg-on-inverse depth-notice">
          {phase === 'offered' ? null : (
            <span aria-hidden="true" className="notice-ring size-4 shrink-0" />
          )}
          <span aria-hidden="true" className="break-keep">
            {words[phase]}
          </span>
          {phase === 'retrying' ? null : (
            <>
              <span aria-hidden="true" className="h-4 shrink-0 border-l border-current/25" />
              <button
                type="button"
                aria-disabled={asking ? 'true' : undefined}
                onClick={asking ? undefined : onRetry}
                className="pointer-events-auto -my-2 -mr-4.5 -ml-2.5 inline-flex min-h-target-primary shrink-0 items-center rounded-full pr-4.5 pl-3 font-bold focus-visible:focus-ring-inset aria-disabled:text-fg-on-inverse-muted"
              >
                {connectionCopy.retry}
              </button>
            </>
          )}
        </div>
      </div>
    </>
  );
}
