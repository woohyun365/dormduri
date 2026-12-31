import type { ReactNode } from 'react';
import { authRootProps, type AuthPalette } from '@/screens/ui/form';
import { DocumentBackground, ServiceBar } from '@/screens/ui/frame';
import { AUTH_ARRIVAL_PATH } from '../model/arrival';

// A. One column with no card on white (Owner 2026-12-28): the screens met by someone already in the service on the way in
// (reconsent). The bar is the service pages' own, so the logo stands where it will stand after, and holds no other way:
// every icon leads to a page the gate would turn back. The member is signed in, so the logo goes to the arrival screen;
// while consent is owed its gate brings them back here.
export function AuthColumnFrame({
  children,
  palette = 'auto',
}: {
  children: ReactNode;
  palette?: AuthPalette;
}) {
  const { className, ...root } = authRootProps(palette, 'plain');
  return (
    <div {...root} className={`${className} flex min-h-svh flex-col`}>
      <ServiceBar homeHref={AUTH_ARRIVAL_PATH} />
      <div className="flex-1 px-gutter py-7 lg:px-10 lg:py-14">
        <main className="mx-auto flex w-full max-w-110 flex-col gap-6">{children}</main>
      </div>
      <DocumentBackground />
    </div>
  );
}
