'use client';

import { useCallback, type ReactNode, type RefObject } from 'react';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { authRootProps, type AuthPalette } from '@/screens/ui/form';
import {
  cardShapeFromMd,
  DocumentBackground,
  PageTitleFocus,
  PageTrail,
  ServiceBar,
  serviceBarWidth,
} from '@/screens/ui/frame';
import { useStandingNotice } from '@/screens/ui/frame/standingNotice';
import { ActivityBarLinks, crumbs } from '@/screens/ui/nav';

// K. The account screens as pages of the signed-in service (Owner 2026-12-09 "K 설정
// 두 열로 하되, Main 겉틀이 정해질 때 달라져야 할 듯해"): the service's bar on top, with the
// same logo and links at the same place as on every other signed-in page (the work that opens Main looks at the bar and
// the menu's place again). Under it the screen's card, frame A's (frameLayout). With an account menu, from lg the menu
// sits left of the card, the two as one centered 704px group, and below lg it is not drawn. The settings hub leads to
// every account page, so the way up over the card names it at every width.
export function AccountFrame({
  children,
  menu,
  back = false,
  titleRef,
  unreadCount,
  palette = 'auto',
}: {
  /** The screen's column (FormColumn). */
  children: ReactNode;
  /** The account menu beside the card from lg. */
  menu?: ReactNode;
  /** The way up to the settings hub over the card. */
  back?: boolean;
  /** The screen's title (FormColumn), for the parts of the page that send the keyboard to it. */
  titleRef?: RefObject<HTMLHeadingElement | null>;
  /** The unread notifications the bar's bell shows. */
  unreadCount?: number;
  palette?: AuthPalette;
}) {
  const { className, ...root } = authRootProps(palette);
  const focusTitle = useCallback(() => titleRef?.current?.focus(), [titleRef]);
  const standing = useStandingNotice();
  const groupWidth = menu ? accountGroupWidth : '';
  return (
    <div {...root} className={`${className} min-h-svh`}>
      <ServiceBar
        homeHref={AUTH_ARRIVAL_PATH}
        actions={<ActivityBarLinks unreadCount={unreadCount} current="settings" />}
      />
      <PageTitleFocus value={focusTitle}>
        {/* The band of a layout that stands one (the settings pages). */}
        {standing?.(serviceBarWidth)}
        <div className={`px-gutter lg:px-10 ${accountPageMargin}`}>
          <div className={`mx-auto flex w-full max-w-110 gap-10 ${groupWidth}`}>
            {menu ? <div className="hidden w-56 shrink-0 lg:block">{menu}</div> : null}
            <div className="flex w-full max-w-110 flex-col gap-4">
              {back ? <PageTrail trail={[crumbs.settings]} /> : null}
              <main className={`flex flex-col gap-6 ${accountCard}`}>{children}</main>
            </div>
          </div>
        </div>
      </PageTitleFocus>
      <DocumentBackground />
    </div>
  );
}

// The page and card of frame A (frameLayout: 32px of page around the bare column, 40px of page and of card inside
// where the card is drawn), except on a laptop's short screen: from lg on a screen 600 to 799px tall the page above
// the card and the card's inside keep 24px each, as the login screen's page does at that size, so the action at the
// end of the longest account screen (leaving, in the season, with its box) is on the first screen at 768px tall (Owner
// 2026-12-14 visual review); a screen under 768px tall still scrolls to it. Each height range sets its spacing
// once: of two height variants that both match, Tailwind decides which wins, not the order of this file.
const accountPageMargin =
  'py-8 md:max-lg:[@media(min-height:37.5rem)]:py-section lg:[@media(min-height:50rem)]:py-section lg:[@media(min-height:37.5rem)_and_(max-height:49.99rem)]:py-6';
const accountCard = `${cardShapeFromMd} md:max-lg:[@media(min-height:37.5rem)]:p-10 lg:[@media(min-height:50rem)]:p-10 lg:[@media(min-height:37.5rem)_and_(max-height:49.99rem)]:p-6`;

/** The menu and card group's width from lg (w-56 menu, gap-10, the 440px card); below lg the card is the 440px column. */
const accountGroupWidth = 'lg:w-176 lg:max-w-none';
