import type { MouseEventHandler, ReactNode } from 'react';
import { authRootProps, type AuthPalette } from '@/screens/ui/form';
import { DocumentBackground, HomeLink } from '@/screens/ui/frame';
import { ArtPanel } from './ArtPanel';
import { AuthServiceFooter } from './AuthServiceFooter';
import { BothEmailsProvider } from './bothEmails';

// H. The login, signup, find-email and password-reset screens (Owner 2026-12-09, one question to a screen 2026-12-28).
// From lg (a PC, a tablet on its side) the night room fills the window and the question stands on a panel that floats over
// its left side, one size from step to step (Owner 2027-01-02). Below lg one column on white with no card; the screens where
// a flow begins or ends for the member (`picture`: the login and the last screens of the signup and the password reset)
// have the picture as a band over it, with the logo on it and the column's round top over its foot. The band takes what
// height the column leaves, so on a low phone the picture gives way first and the button and the legal links stay in the
// first screen.
// The independent-service notice and the legal links stand at the foot of every screen. The column clips its sides: a
// question coming in from the side must not widen the page.
export function AuthSplitFrame({
  children,
  picture = false,
  finished = false,
  step,
  noticeLinksInNewTab = false,
  onHomeClick,
  palette = 'auto',
  bothEmails = false,
}: {
  /** The screen's question (AuthQuestion). */
  children: ReactNode;
  /** Below lg the picture stands over this screen; from lg it is always there. */
  picture?: boolean;
  /** The last screen of a flow: morning in the picture. */
  finished?: boolean;
  /** Where in its flow the page is: a new step moves the picture again. */
  step?: string;
  /** The legal links open a new tab, so what was typed here stays (signup). */
  noticeLinksInNewTab?: boolean;
  /** Runs before the logo is followed home (signup asks before leaving). */
  onHomeClick?: MouseEventHandler<HTMLAnchorElement>;
  palette?: AuthPalette;
  /** The screen speaks of two login addresses. */
  bothEmails?: boolean;
}) {
  const { className, ...root } = authRootProps(palette, 'plain');
  return (
    <BothEmailsProvider on={bothEmails}>
      <div {...root} className={`${className} flex min-h-svh flex-col lg:flow-root`}>
        <ArtPanel band={picture} finished={finished} step={step} onHomeClick={onHomeClick} />
        <div
          data-notice-column=""
          className={`relative flex shrink-0 grow basis-auto overflow-x-clip flex-col items-center px-gutter pb-3 airy:pb-5 lg:auth-panel lg:on-floating lg:px-10 lg:pt-8 ${picture ? 'bg-layer-plain pt-3 max-lg:airy:pt-4.5 max-lg:auth-panel-over-band' : 'pt-3.5'}`}
        >
          <header
            className={`h-8 items-center justify-center ${picture ? 'hidden lg:flex' : 'flex'}`}
          >
            <HomeLink href="/" onClick={onHomeClick} />
          </header>
          {children}
          <footer data-notice-floor="" className="mt-auto w-full max-w-105 pt-3 md:airy:pt-6">
            <AuthServiceFooter linksInNewTab={noticeLinksInNewTab} />
          </footer>
        </div>
        <DocumentBackground />
      </div>
    </BothEmailsProvider>
  );
}
