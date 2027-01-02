'use client';

import type { Route } from 'next';
import { useCallback, useRef, type ReactNode } from 'react';
import { authRootProps, type AuthPalette } from '../form';
import { DocumentBackground } from './DocumentBackground';
import { PageTitleFocus } from './pageTitle';
import { pageTitleText } from './pageTitleText';
import { PageTrail, type Crumb } from './PageTrail';
import { PaneTitleScope } from './PaneTitle';
import { ServiceBar, serviceBarWidth } from './ServiceBar';
import { useStandingNotice } from './standingNotice';
import { useKeyboardRoom } from './useKeyboardRoom';

/** What the address opens: the list alone, or one of it that is a talk (it holds its frame at every width) or a record. */
export type PaneOpen = 'list' | 'talk' | 'record';

const roots: Record<'flows' | 'holds' | 'holdsBeside', string> = {
  flows: 'min-h-svh',
  holds: 'holds-window',
  holdsBeside: 'min-h-svh lg:holds-window',
};

/**
 * What stands beside the list, where the list is alone. It keeps a place at the top of the page, with no size: Next.js moves a
 * page to its top by the place of what the address changed, and finds none in a part with no box at all.
 */
const unseen =
  'invisible absolute inset-x-0 top-0 h-0 overflow-clip panes:visible panes:static panes:h-auto panes:overflow-visible';

// A list and what it opens (Owner 2027-01-01). From lg they stand side by side under the list's name and its menu, as wide as
// the bar, and the page is as tall as the window: each scrolls in itself (`panes` and `holds-window` in utilities.css). Below
// that the address shows one of them, as two pages. It is one tree at every width and for both addresses, so the list keeps
// its rows and its place while another row is opened, and what is written in a pane stays when the window changes.
// - `alone`: nothing can be chosen yet (the list is read, could not be read or is empty), so the list's place is the page's.
// - `single`: one narrow column without the list (a suspended or banned member's page).
export function PanesPage({
  open,
  alone = false,
  single = false,
  menu,
  barActions,
  homeHref,
  trail,
  title,
  description,
  progress,
  list,
  action,
  palette = 'auto',
  children,
}: {
  open: PaneOpen;
  alone?: boolean;
  single?: boolean;
  /** The help center's menu, at the right end of the title's line from lg. */
  menu?: ReactNode;
  barActions?: ReactNode;
  homeHref: Route;
  /** The pages above the list's, for a page without the menu. */
  trail?: readonly Crumb[];
  /** The list's name: the page's title while nothing of it is open. */
  title: string;
  /** A line about the page for a screen reader. */
  description?: string;
  /** What is told over the page (a logout that failed). */
  progress?: ReactNode;
  list: ReactNode;
  /** The list's one action, held at the bottom of a phone (BottomAction). */
  action?: ReactNode;
  palette?: AuthPalette;
  /** What is open, in a frame of its own (RecordPane, TalkFrame), or what says that nothing is. */
  children?: ReactNode;
}) {
  const { className, ...root } = authRootProps(palette, 'plain');
  const page = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLElement>(null);
  const name = useRef<HTMLParagraphElement & HTMLHeadingElement>(null);
  const focusTitle = useCallback(() => main.current?.querySelector('h1')?.focus(), []);
  const focusName = useCallback(() => name.current?.focus(), []);
  const standing = useStandingNotice();
  const opened = open !== 'list';
  const holds = open === 'talk' ? 'holds' : single || alone ? 'flows' : 'holdsBeside';
  const Name = opened ? 'p' : 'h1';
  useKeyboardRoom(page, open === 'talk');
  return (
    <div ref={page} {...root} className={`${className} group/page flex flex-col ${roots[holds]}`}>
      <div className="contents group-data-low/page:hidden">
        <ServiceBar actions={barActions} homeHref={homeHref} />
        {/* A band that is closed takes the keyboard to the title, as the page's own parts do. */}
        <PageTitleFocus value={focusTitle}>{standing?.(serviceBarWidth)}</PageTitleFocus>
      </div>
      <div
        className={`flex min-h-0 flex-1 flex-col lg:px-10 lg:pt-10 lg:pb-6 ${open === 'talk' ? 'md:px-gutter md:py-6' : 'px-gutter py-7'}`}
      >
        <div
          className={`relative mx-auto flex min-h-0 w-full flex-1 flex-col gap-4 ${
            single ? 'md:max-w-110' : 'md:max-w-reading lg:max-w-246'
          }`}
        >
          {menu ? (
            <div
              className={`-mt-3 lg:absolute lg:top-px lg:right-0 lg:mt-0 ${opened ? 'max-lg:hidden' : ''}`}
            >
              {menu}
            </div>
          ) : null}
          {trail && !opened ? <PageTrail trail={trail} /> : null}
          <main ref={main} className="flex min-h-0 flex-1 flex-col gap-6 lg:gap-5.5">
            {progress}
            {single && opened ? null : (
              <div
                className={`flex flex-col gap-2 ${menu ? 'lg:pr-80' : ''} ${opened ? 'max-lg:hidden' : ''}`}
              >
                <Name
                  ref={name}
                  tabIndex={-1}
                  className={`min-w-0 text-balance break-words focus:outline-none ${pageTitleText}`}
                >
                  {title}
                </Name>
                {description ? <p className="sr-only">{description}</p> : null}
              </div>
            )}
            <div
              className={`flex min-h-0 flex-1 flex-col ${single || alone ? '' : '@container/panes'}`}
            >
              <div className="flex min-h-0 flex-1 flex-col panes:flex-row panes:gap-7">
                {single && opened ? null : (
                  <PageTitleFocus value={focusName}>
                    {/* relative: what is drawn for screen readers only stays in its scroll. The room at its sides is for the
                        focus ring of a row, and between the panes for the shadow of a list opened in it (Select). A
                        column, so the list's own action can stand at its end (PickedAction). */}
                    <section
                      aria-label={title}
                      className={`min-w-0 ${
                        alone
                          ? ''
                          : 'relative flex flex-col *:shrink-0 lg:-mx-1 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:px-1 panes:-mr-6 panes:w-87 panes:shrink-0 panes:pr-6'
                      } ${opened ? 'hidden panes:flex' : ''}`}
                    >
                      {list}
                    </section>
                  </PageTitleFocus>
                )}
                <div
                  className={`flex min-h-0 min-w-0 flex-1 flex-col panes-low:self-start ${opened ? '' : unseen}`}
                >
                  <PaneTitleScope>{children}</PaneTitleScope>
                </div>
              </div>
            </div>
            {action}
          </main>
        </div>
      </div>
      <DocumentBackground />
    </div>
  );
}
