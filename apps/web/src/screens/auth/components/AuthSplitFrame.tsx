import type { ReactNode } from 'react';
import { authRootProps, type AuthPalette } from '@/screens/ui/form';
import { HomeLink } from '@/screens/ui/frame';
import { ArtPanel } from './ArtPanel';
import { AuthServiceFooter } from './AuthServiceFooter';

// H. The login, signup and password-reset screens and the login state that could not be confirmed (Owner
// C-Q19, revised by C-Q23, chosen in C-Q27; confirm-screens.md). From lg (a PC, a tablet on its side) the
// form column on the left and the picture panel on the right; from md (a tablet held upright) one column
// card with no picture (C-Q30); on a phone held upright the bare column on the page color, the logo on top.
// Height decides with width (C-explore r6, confirm-screens.md):
// - the card needs a screen at least 600px tall, so a phone on its side (844×390) keeps the bare column;
// - from lg on a screen under 800px tall (a tablet on its side, 1024×768) the column's margins tighten a
//   step, so the login screens' terms line under a failure or the lock stays in the first screen.
// Height has no breakpoint token, so the branches are at-rule variants (src/screens/README.md, lint limits).
// `notice` puts the independent-service notice and legal links under the column (login and signup).
export function AuthSplitFrame({
  children,
  notice = false,
  palette = 'auto',
}: {
  /** The screen's column (FormColumn). */
  children: ReactNode;
  notice?: boolean;
  palette?: AuthPalette;
}) {
  const { className, ...root } = authRootProps(palette);
  return (
    <div
      {...root}
      className={`${className} min-h-screen lg:grid lg:grid-cols-2 lg:bg-layer-default`}
    >
      <div className="flex min-h-screen flex-col items-center px-gutter py-8 md:max-lg:[@media(min-height:37.5rem)]:justify-center md:max-lg:[@media(min-height:37.5rem)]:py-section lg:px-10 lg:[@media(max-height:49.99rem)]:py-6">
        <header className="mb-8 flex w-full max-w-110 justify-center lg:[@media(max-height:49.99rem)]:mb-6">
          <HomeLink />
        </header>
        <main className="flex w-full max-w-110 flex-col gap-6 md:max-lg:[@media(min-height:37.5rem)]:rounded-sheet md:max-lg:[@media(min-height:37.5rem)]:border md:max-lg:[@media(min-height:37.5rem)]:border-stroke-subtle md:max-lg:[@media(min-height:37.5rem)]:bg-layer-default md:max-lg:[@media(min-height:37.5rem)]:p-10 md:max-lg:[@media(min-height:37.5rem)]:depth-card lg:flex-1 lg:justify-center">
          {children}
        </main>
        {notice ? (
          <footer className="mt-8 w-full max-w-110 lg:[@media(max-height:49.99rem)]:mt-6">
            <AuthServiceFooter />
          </footer>
        ) : null}
      </div>
      <ArtPanel />
    </div>
  );
}
