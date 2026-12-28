'use client';

import type { Route } from 'next';
import { useCallback, useRef, type ReactNode } from 'react';
import { BackButton } from '../controls';
import { Bar } from '../feedback/Skeleton';
import { authRootProps, type AuthPalette, type PageGround } from '../form';
import { activityCopy } from '../model/activityCopy';
import { DocumentBackground } from './DocumentBackground';
import { PageTitleFocus } from './pageTitle';
import { pageTitleText, recordTitleText } from './pageTitleText';
import { PageTrail, type Crumb } from './PageTrail';
import { ServiceBar, serviceBarWidth } from './ServiceBar';
import { useStandingNotice } from './standingNotice';

// The service pages' frames.
// - menu: the help center's menu over the title, and from lg on its line at the right end (Owner 2026-12-28). From lg the
//   page is as wide as the bar and its parts stand in the second column, right of the room the help center keeps for the
//   topics of its questions.
// - single: one narrow column, no menu, for a page someone not logged in opens
//   (the help center home, the notices).
// - reading: one column of the reading width, no menu, for a member's page that stands alone (the notifications) or under
//   another (an inquiry).
// - side: the settings' pages (Owner 2026-12-28): from lg their menu on the left and the page right of it, both inside the
//   bar's width, so the menu and the title stand still from page to page. Below lg there is no menu and the way up over
//   the title leads to the list of the same pages; from lg the menu is that way.
// - column: one column for rows of a name and its value (the member's profile, the restriction).
// - field: one narrow column for a page that changes one value (the nickname, the college).
// A detail page can give the list it belongs to (Owner OUX-Q16): from 2xl that list stands left of the page, with the open
// row marked, and the group grows by the list's width; below 2xl it is not drawn.
export type ServicePageLayout = 'menu' | 'single' | 'reading' | 'side' | 'column' | 'field';

const widths: Record<ServicePageLayout, string> = {
  menu: 'max-w-reading lg:max-w-246',
  single: 'max-w-110',
  reading: 'max-w-reading',
  side: 'max-w-reading lg:max-w-246 lg:gap-18',
  column: 'max-w-reading',
  field: 'max-w-120',
};

// The list (w-96) and the page column, with gap-10 between them. Only a page of these two layouts can be a detail page.
const withListWidths: Record<ServicePageLayout, string> = {
  menu: '',
  side: '',
  column: '',
  field: '',
  single: '2xl:max-w-216',
  reading: '2xl:max-w-266',
};

// A page of these layouts has no boxes, so it stands on white (Owner 2026-12-28); the others keep the grey under their cards.
const grounds: Partial<Record<ServicePageLayout, PageGround>> = {
  side: 'plain',
  column: 'plain',
  field: 'plain',
};

/** The pages above this one, over the title, or for a page with none an arrow before it, back in history. */
export type PageBack = boolean | readonly Crumb[];

export function ServicePage({
  layout,
  menu,
  barActions,
  homeHref,
  aboveBar,
  topNotice,
  back = false,
  eyebrow,
  title,
  titleSize = 'page',
  titleOnPhone = true,
  reading = false,
  description,
  headerAction,
  wide = false,
  listPane,
  palette = 'auto',
  ground = grounds[layout],
  children,
}: {
  layout: ServicePageLayout;
  /** The help center's menu in the menu layout, the settings' menu in the side layout. */
  menu?: ReactNode;
  barActions?: ReactNode;
  /** Where the logo goes; each frame names it, as HomeLink asks (#1294). */
  homeHref: Route;
  /**
   * A band over the bar, given the bar's width classes (the legal revision notice, as on the arrival screen). The
   * bands are functions, so the screen that gives one is a client component: a Server Component cannot pass a
   * function to this client frame.
   */
  aboveBar?: (width: string) => ReactNode;
  /**
   * A notice band under the bar, given the bar's width classes (a service notice, a maintenance); a function too.
   * Without one the page stands its layout's band (StandingNotice).
   */
  topNotice?: (width: string) => ReactNode;
  back?: PageBack;
  /** A short state over the title (a restriction's). */
  eyebrow?: ReactNode;
  title: ReactNode;
  /**
   * `record` is one step smaller, with the line under it, for a title someone wrote (an inquiry's subject) and not the
   * page's own name.
   */
  titleSize?: 'page' | 'record';
  /** Off where the page's first part names it on a phone (the member's own hub); a screen reader still hears it. */
  titleOnPhone?: boolean;
  /**
   * The title is still being read: a screen reader hears `title`, the name of the page's kind, and a bar stands for
   * the title and for the line under it.
   */
  reading?: boolean;
  description?: ReactNode;
  /** One action beside the title (mark all read, write an inquiry). */
  headerAction?: ReactNode;
  /**
   * In the menu layout: the page's parts take its whole width and hold their own left column (the help center's home).
   * Below lg the menu, which has the page's name marked over its parts, stands for the title.
   */
  wide?: boolean;
  /** The list a detail page belongs to, drawn from 2xl left of the page column (a ListPane). */
  listPane?: ReactNode;
  palette?: AuthPalette;
  /** Only for a page whose parts have no boxes in a layout whose other pages have them (the notifications). */
  ground?: PageGround;
  children: ReactNode;
}) {
  const { className, ...root } = authRootProps(palette, ground);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const focusTitle = useCallback(() => titleRef.current?.focus(), []);
  const standing = useStandingNotice();
  const withMenu = layout === 'menu' && menu !== undefined;
  const beside = layout === 'side';
  const width = listPane ? `${widths[layout]} ${withListWidths[layout]}` : widths[layout];
  return (
    <div {...root} className={`${className} flex min-h-svh flex-col`}>
      {aboveBar?.(serviceBarWidth)}
      <ServiceBar actions={barActions} homeHref={homeHref} />
      {/* A band that is closed takes the keyboard to the title, as the page's own parts do. */}
      <PageTitleFocus value={focusTitle}>
        {(topNotice ?? standing)?.(serviceBarWidth)}
      </PageTitleFocus>
      <div className="flex-1 px-gutter py-7 lg:px-10 lg:py-14">
        <div className={`mx-auto flex w-full gap-10 ${width}`}>
          {listPane ? <div className="hidden w-96 shrink-0 2xl:block">{listPane}</div> : null}
          {beside ? <div className="hidden w-50 shrink-0 lg:block">{menu}</div> : null}
          <div
            className={`relative flex min-w-0 flex-1 flex-col gap-4 ${beside ? 'lg:max-w-reading' : ''}`}
          >
            {withMenu ? (
              <div className="-mt-3 lg:absolute lg:top-px lg:right-0 lg:mt-0">{menu}</div>
            ) : null}
            {typeof back === 'object' ? (
              <div className={beside ? 'contents lg:hidden' : 'contents'}>
                <PageTrail trail={back} />
              </div>
            ) : null}
            <PageTitleFocus value={focusTitle}>
              <main className="flex flex-col gap-6">
                <div
                  className={`flex flex-wrap items-end justify-between gap-x-4 gap-y-3 ${withMenu ? 'lg:pr-80' : ''} ${withMenu && wide ? 'max-lg:sr-only' : ''} ${titleOnPhone ? '' : 'max-md:sr-only'}`}
                >
                  <div className="flex min-w-0 flex-col gap-1">
                    {eyebrow}
                    <div className="relative flex items-start">
                      {back === true ? (
                        <BackButton label={activityCopy.back} className="-mt-1 xl:-mt-0.5" />
                      ) : null}
                      <h1
                        ref={titleRef}
                        tabIndex={-1}
                        className={`min-w-0 text-balance break-words focus:outline-none ${
                          titleSize === 'record' ? recordTitleText : pageTitleText
                        }`}
                      >
                        {reading ? (
                          <>
                            <span className="sr-only">{title}</span>
                            <Bar className="w-56" />
                          </>
                        ) : (
                          title
                        )}
                      </h1>
                    </div>
                    {reading ? (
                      <div className={titleSize === 'record' ? 'text-body-sm' : 'text-body'}>
                        <Bar className="w-40" />
                      </div>
                    ) : description ? (
                      <p
                        className={`${titleSize === 'record' ? 'text-body-sm' : 'text-body'} text-fg-muted`}
                      >
                        {description}
                      </p>
                    ) : null}
                  </div>
                  {withMenu ? null : headerAction}
                </div>
                {/* One element with or without the menu, so the page's own parts stay when the menu comes or goes. */}
                <div
                  className={
                    withMenu ? `flex flex-col gap-6 ${wide ? '' : 'lg:pl-66'}` : 'contents'
                  }
                >
                  {withMenu && headerAction ? (
                    <div className="flex justify-end">{headerAction}</div>
                  ) : null}
                  {children}
                </div>
              </main>
            </PageTitleFocus>
          </div>
        </div>
      </div>
      <DocumentBackground />
    </div>
  );
}

/** A titled part of a page (a list with its heading and an optional link to all of it). */
export function PageSection({
  title,
  count,
  action,
  children,
}: {
  title: string;
  /** How many the part holds, beside its title. */
  count?: number;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-title-3 font-bold">
          {title}
          {count === undefined ? null : (
            <>
              {' '}
              <span className="text-fg-brand">{count}</span>
            </>
          )}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}
