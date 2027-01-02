import { ChevronLeft } from 'lucide-react';
import type { Route } from 'next';
import type { ReactNode } from 'react';
import { UpLink } from '../controls/UpLink';
import { shellCopy } from '../model/shellCopy';

// The bar of a page opened from a tab (Owner 2027-01-03): the way back, the page's title in the middle and, at the end, what
// the page does as a whole. On a phone it stands where the logo's bar is on a tab's first page; in a wide window, whose bar
// keeps the tabs, it is the first line of the page. `title` may be more than words (a face beside a name): then `start`
// puts it at the way back.
export function InsideBar({
  back,
  title,
  start = false,
  end,
}: {
  /** The page it was opened from. */
  back: Route;
  title: ReactNode;
  start?: boolean;
  end?: ReactNode;
}) {
  return (
    <div data-spacing="steady" className="inside-bar px-2">
      <div
        className={`mx-auto grid min-h-14 w-full max-w-140 items-center gap-1 ${start ? 'grid-cols-[auto_minmax(0,1fr)_auto]' : 'grid-cols-[minmax(--spacing(11),1fr)_minmax(0,auto)_minmax(--spacing(11),1fr)]'}`}
      >
        <UpLink
          href={back}
          className="inline-flex size-target-primary items-center justify-center rounded-control text-fg-muted focus-visible:focus-ring"
        >
          <ChevronLeft aria-hidden="true" className="size-6" />
          <span className="sr-only">{shellCopy.back}</span>
        </UpLink>
        <h1
          className={`min-w-0 text-body font-semibold wrap-anywhere ${start ? '' : 'text-center'}`}
        >
          {title}
        </h1>
        <div className="flex justify-end">{end}</div>
      </div>
    </div>
  );
}
