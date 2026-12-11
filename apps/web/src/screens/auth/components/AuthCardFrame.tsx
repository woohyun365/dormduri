import type { ReactNode } from 'react';
import { authRootProps, type AuthPalette } from '@/screens/ui/form';
import { cardFromMd, cardPageCenter, cardPageMargin, HomeLink } from '@/screens/ui/frame';

// A. One column card at every width (Owner C-Q13, C-Q27; confirm-screens.md): the screens met by someone
// already in the service on the way in (reconsent). The bare column on an upright phone or a phone on its
// side, the card in the middle of the screen from md where the screen is at least 600px tall (frameLayout).
export function AuthCardFrame({
  children,
  palette = 'auto',
}: {
  /** The screen's column (FormColumn). */
  children: ReactNode;
  palette?: AuthPalette;
}) {
  const { className, ...root } = authRootProps(palette);
  return (
    <div
      {...root}
      className={`${className} flex min-h-screen flex-col items-center px-gutter ${cardPageMargin} ${cardPageCenter}`}
    >
      <header className="mb-8 flex w-full max-w-110 justify-center">
        <HomeLink />
      </header>
      <main className={`flex w-full max-w-110 flex-col gap-6 ${cardFromMd}`}>{children}</main>
    </div>
  );
}
