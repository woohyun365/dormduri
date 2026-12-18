import type { ReactNode } from 'react';
import { authRootProps, type AuthPalette } from '@/screens/ui/form';
import {
  cardFromMd,
  cardPageCenter,
  cardPageMargin,
  DocumentBackground,
  HomeLink,
} from '@/screens/ui/frame';
import { AUTH_ARRIVAL_PATH } from '../model/arrival';

// A. One column card at every width (Owner 2026-12-09): the screens met by someone
// already in the service on the way in (reconsent). The bare column on an upright phone or a phone on its
// side, the card in the middle of the screen from md where the screen is at least 600px tall (frameLayout). The member
// is signed in, so the logo goes to the arrival screen; while consent is owed its gate brings them back here.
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
      className={`${className} flex min-h-svh flex-col items-center px-gutter ${cardPageMargin} ${cardPageCenter}`}
    >
      <header className="mb-8 flex w-full max-w-110 justify-center">
        <HomeLink href={AUTH_ARRIVAL_PATH} />
      </header>
      <main className={`flex w-full max-w-110 flex-col gap-6 ${cardFromMd}`}>{children}</main>
      <DocumentBackground />
    </div>
  );
}
