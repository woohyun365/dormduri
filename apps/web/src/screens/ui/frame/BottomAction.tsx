import type { ReactNode } from 'react';

// The one action of a page that asks one thing: on a phone it stands at the bottom of the screen, under the thumb, and from
// md or on a screen too short to spare the room it follows what it acts on. The page keeps its own room under it there,
// and the notice of a poor connection stands over it (`data-bottom-action`, styles/tokens/utilities.css).
export function BottomAction({ children }: { children: ReactNode }) {
  return (
    <div data-bottom-action="" className="max-md:[@media(min-height:37.5rem)]:h-section-desktop">
      <div className="flex flex-col max-md:[@media(min-height:37.5rem)]:fixed max-md:[@media(min-height:37.5rem)]:inset-x-0 max-md:[@media(min-height:37.5rem)]:bottom-0 max-md:[@media(min-height:37.5rem)]:z-10 max-md:[@media(min-height:37.5rem)]:bg-layer-plain max-md:[@media(min-height:37.5rem)]:px-gutter max-md:[@media(min-height:37.5rem)]:py-4">
        {children}
      </div>
    </div>
  );
}
