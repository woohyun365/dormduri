import type { Route } from 'next';
import type { MouseEventHandler, ReactNode } from 'react';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { authRootProps, type AuthPalette } from '@/screens/ui/form';
import { cardShapeFromMd, DocumentBackground, HomeLink } from '@/screens/ui/frame';
import { FrameBack } from './FrameBack';

// K. The account screens as pages of the signed-in service (Owner 2026-12-09 "K 설정
// 두 열로 하되, Main 겉틀이 정해질 때 달라져야 할 듯해"): a bar on top with the logo, standing
// in for the signed-in header whose design belongs to the Main screens (the work that opens Main looks at the bar
// and the menu's place again). Under it the screen's card, frame A's (frameLayout). With an account menu, from lg the menu
// sits left of the card, the two as one centered 704px group, and below lg the menu is the page before, so the
// back control shows there instead.
export function AccountFrame({
  children,
  menu,
  back = false,
  palette = 'auto',
}: {
  /** The screen's column (FormColumn). */
  children: ReactNode;
  /** The account menu beside the card from lg. */
  menu?: ReactNode;
  /** The back control above the card (below lg when there is a menu). */
  back?: boolean;
  palette?: AuthPalette;
}) {
  const { className, ...root } = authRootProps(palette);
  const groupWidth = menu ? accountGroupWidth : '';
  return (
    <div {...root} className={`${className} min-h-svh`}>
      <AccountBar />
      <div className={`px-gutter lg:px-10 ${accountPageMargin}`}>
        <div className={`mx-auto flex w-full max-w-110 gap-10 ${groupWidth}`}>
          {menu ? <div className="hidden w-56 shrink-0 lg:block">{menu}</div> : null}
          <div className="flex w-full max-w-110 flex-col gap-4">
            {back ? (
              <div className={menu ? 'lg:hidden' : undefined}>
                <FrameBack />
              </div>
            ) : null}
            <main className={`flex flex-col gap-6 ${accountCard}`}>{children}</main>
          </div>
        </div>
      </div>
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

/**
 * The menu and card group's width from lg (w-56 menu, gap-10, the 440px card). The bar on top of every account
 * screen takes it too, and so does the arrival screen's revision band, so the logo stays where it is from the
 * arrival screen to the account pages (Owner 2026-12-14 visual review); below lg every screen is the 440px
 * column.
 */
export const accountGroupWidth = 'lg:w-176 lg:max-w-none';

// The bar on top of the account screens with the logo home (the arrival screen for a signed-in member), over the
// column's width and from lg over the menu and card group's. The arrival screen and the screen after leaving keep the
// same bar over their picture card, which stays in the middle.
export function AccountBar({
  homeHref = AUTH_ARRIVAL_PATH,
  onHomeClick,
}: {
  /** Where the logo goes; the screen after leaving, no longer signed in, names the landing. */
  homeHref?: Route;
  /** Runs before the logo's link is followed (the screen after leaving goes home with a full load instead). */
  onHomeClick?: MouseEventHandler<HTMLAnchorElement>;
}) {
  return (
    <header className="border-b border-stroke-subtle bg-layer-default px-gutter lg:px-10">
      <div className={`mx-auto flex h-14 w-full max-w-110 items-center ${accountGroupWidth}`}>
        <HomeLink href={homeHref} onClick={onHomeClick} />
      </div>
    </header>
  );
}
