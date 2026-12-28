import type { MouseEventHandler, ReactNode } from 'react';
import { authRootProps, type AuthPalette } from '@/screens/ui/form';
import { DocumentBackground, HomeLink } from '@/screens/ui/frame';
import { ArtPanel } from './ArtPanel';
import { AuthServiceFooter } from './AuthServiceFooter';

// H. The login, signup, find-email and password-reset screens (Owner 2026-12-09). From lg (a PC, a tablet on its side) the
// form column on the left and the picture panel on the right; from md (a tablet held upright) one column
// card with no picture; on a phone held upright the bare column on the page color, the logo on top.
// Height decides with width:
// - the card needs a screen at least 600px tall, so a phone on its side (844×390) keeps the bare column;
// - from lg on a screen under 800px tall (a tablet on its side, 1024×768) the column's margins tighten a
//   step, so the login screens' terms line under a failure or the lock stays in the first screen.
// Height has no breakpoint token, so the branches are at-rule variants (src/screens/README.md, lint limits).
// `notice` puts the independent-service notice and legal links under the column (login and signup). On a phone the
// column ends in small centered links as well, so there they stand at the foot of the screen under a rule (Owner
// 2026-12-21).
export function AuthSplitFrame({
  children,
  notice = false,
  noticeLinksInNewTab = false,
  onHomeClick,
  palette = 'auto',
}: {
  /** The screen's column (FormColumn). */
  children: ReactNode;
  notice?: boolean;
  /** The legal links open a new tab, so what was typed here stays (signup). */
  noticeLinksInNewTab?: boolean;
  /** Runs before the logo is followed home (signup asks before leaving). */
  onHomeClick?: MouseEventHandler<HTMLAnchorElement>;
  palette?: AuthPalette;
}) {
  const { className, ...root } = authRootProps(palette);
  return (
    <div {...root} className={`${className} min-h-svh lg:grid lg:grid-cols-2 lg:bg-layer-default`}>
      <div
        data-notice-column=""
        className="flex min-h-svh flex-col items-center px-gutter py-8 md:max-lg:[@media(min-height:37.5rem)]:justify-center md:max-lg:[@media(min-height:37.5rem)]:py-section lg:px-10 lg:[@media(max-height:49.99rem)]:py-6"
      >
        <header className="mb-8 flex w-full max-w-110 justify-center lg:[@media(max-height:49.99rem)]:mb-6">
          <HomeLink href="/" onClick={onHomeClick} />
        </header>
        <main className="flex w-full max-w-110 flex-col gap-6 md:max-lg:[@media(min-height:37.5rem)]:rounded-sheet md:max-lg:[@media(min-height:37.5rem)]:border md:max-lg:[@media(min-height:37.5rem)]:border-stroke-subtle md:max-lg:[@media(min-height:37.5rem)]:bg-layer-default md:max-lg:[@media(min-height:37.5rem)]:p-10 md:max-lg:[@media(min-height:37.5rem)]:depth-card lg:flex-1 lg:justify-center">
          {children}
        </main>
        {notice ? (
          <footer
            data-notice-floor=""
            className="mt-auto w-full max-w-110 pt-8 md:max-lg:[@media(min-height:37.5rem)]:mt-0 lg:[@media(max-height:49.99rem)]:pt-6"
          >
            <div className="border-t border-stroke-subtle pt-4 md:max-lg:[@media(min-height:37.5rem)]:border-t-0 md:max-lg:[@media(min-height:37.5rem)]:pt-0 lg:border-t-0 lg:pt-0">
              <AuthServiceFooter linksInNewTab={noticeLinksInNewTab} />
            </div>
          </footer>
        ) : null}
      </div>
      <ArtPanel />
      <DocumentBackground />
    </div>
  );
}
