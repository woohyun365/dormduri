'use client';

import { RotateCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import logoMark from '@/screens/ui/brand/art/logo-mark.png';
import { BrandLogoDrawing } from '@/screens/ui/brand/BrandLogo';
import { paletteRootProps, type AuthPalette } from '@/screens/ui/form/authRoot';
import moveInDawn from '@/screens/ui/frame/art/move-in-dawn-tall.webp';
import { LogoBar } from '@/screens/ui/frame/LogoBar';
import { PictureCard, pictureCardPage } from '@/screens/ui/frame/PictureCard';
import { pageBackdrop } from '@/screens/ui/frame/pageBackdrop';
import { errorCopy, type ErrorScope } from '../model/errorCopy';

// The reload, the screen's one action: a brand pill with the turning-arrow mark rather than a plain square
// button (Owner 2026-12-12: "retry icon이나 그런 거 활용해서. 즉, 단순 border-radius 버튼말고", chosen "B 알약 채움").
const reloadButton =
  'inline-flex min-h-target-primary items-center justify-center gap-2 rounded-full bg-brand-solid px-6 text-body font-medium text-fg-on-brand depth-card focus-visible:focus-ring disabled:cursor-wait';

// The screen for a screen ('route', app/error.tsx) or the whole service ('global', app/global-error.tsx) that
// could not load: the logo home on top, then in the middle the picture card, the arrival screen's dawn picture
// framed over the title, two lines saying the trouble may pass and asking for a reload, and the reload (Owner
// 2026-12-12 on the exception screens: "Arrival 처럼 더 디자인을 다듬기를 원해", then the arrival screen's structure
// and picture, one reload and home by the logo). A button keeps the way on where a pull to reload is missing
// (a home-screen app, some in-app browsers, a computer) and for keyboard and screen reader use. Once pressed
// the mark turns and a screen reader hears it while the page reloads. The page and the card follow the OS color
// setting. It names no error detail. Focus moves to the title so a screen reader starts there. The route files
// record the error and the reload (src/observability) and reload the page; this view only draws and calls
// back. The code of this screen loads with every page, for each of the two route files, so the frame pieces are
// imported by file, the logo link home is a plain anchor and the two pictures are the files themselves: no next/link,
// next/image or getImageProps code, and no image server to ask while the service is failing.
export function ErrorScreen({
  scope,
  onReload,
  palette = 'auto',
}: {
  scope: ErrorScope;
  onReload: () => void;
  palette?: AuthPalette;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [reloading, setReloading] = useState(false);
  const titleId = `${scope}-error-title`;
  const { className, ...root } = paletteRootProps(palette);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  function reload() {
    setReloading(true);
    onReload();
  }

  return (
    <div {...root} className={`${className} ${pageBackdrop} flex min-h-svh flex-col`}>
      <LogoBar logo={<BrandLogoDrawing mark={{ src: logoMark.src }} />} />
      <main className={pictureCardPage}>
        <PictureCard picture={{ src: moveInDawn.src }}>
          <div role="alert" aria-labelledby={titleId} className="flex flex-col items-center gap-3">
            <h1
              ref={headingRef}
              id={titleId}
              tabIndex={-1}
              className="text-title-1 font-bold text-balance break-keep outline-none"
            >
              {errorCopy[scope].title}
            </h1>
            <p className="text-body whitespace-pre-line text-fg-muted break-keep">
              {errorCopy.description}
            </p>
          </div>
          <div className="mt-3 flex justify-center">
            <button
              type="button"
              onClick={reload}
              disabled={reloading}
              aria-busy={reloading ? 'true' : undefined}
              className={reloadButton}
            >
              <RotateCw
                aria-hidden="true"
                className={`size-4 ${reloading ? 'motion-safe:animate-spin' : ''}`}
              />
              {errorCopy.reloadLabel}
            </button>
          </div>
          <p role="status" className="sr-only">
            {reloading ? errorCopy.reloadingMessage : ''}
          </p>
        </PictureCard>
      </main>
    </div>
  );
}
