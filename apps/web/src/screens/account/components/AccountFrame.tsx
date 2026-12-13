import type { MouseEventHandler, ReactNode } from 'react';
import { authRootProps, type AuthPalette } from '@/screens/ui/form';
import { cardFromMd, cardPageMargin, DocumentBackground, HomeLink } from '@/screens/ui/frame';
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
  const groupWidth = menu ? 'lg:w-176 lg:max-w-none' : '';
  return (
    <div {...root} className={`${className} min-h-svh`}>
      <AccountBar width={groupWidth} />
      <div className={`px-gutter lg:px-10 ${cardPageMargin}`}>
        <div className={`mx-auto flex w-full max-w-110 gap-10 ${groupWidth}`}>
          {menu ? <div className="hidden w-56 shrink-0 lg:block">{menu}</div> : null}
          <div className="flex w-full max-w-110 flex-col gap-4">
            {back ? (
              <div className={menu ? 'lg:hidden' : undefined}>
                <FrameBack />
              </div>
            ) : null}
            <main className={`flex flex-col gap-6 ${cardFromMd}`}>{children}</main>
          </div>
        </div>
      </div>
      <DocumentBackground />
    </div>
  );
}

// The bar on top of the account screens with the logo home, over the column's width (or the menu and card
// group's). The arrival screen and the screen after leaving keep the same bar over their picture card.
export function AccountBar({
  width = '',
  onHomeClick,
}: {
  width?: string;
  /** Runs before the logo's link is followed (the screen after leaving goes home with a full load instead). */
  onHomeClick?: MouseEventHandler<HTMLAnchorElement>;
}) {
  return (
    <header className="border-b border-stroke-subtle bg-layer-default px-gutter lg:px-10">
      <div className={`mx-auto flex h-14 w-full max-w-110 items-center ${width}`}>
        <HomeLink onClick={onHomeClick} />
      </div>
    </header>
  );
}
