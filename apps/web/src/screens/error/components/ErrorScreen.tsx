'use client';

import { RotateCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { BrandLogo } from '@/screens/ui/brand/BrandLogo';
import { paletteRootProps, type AuthPalette } from '@/screens/ui/form/authRoot';
import moveInDawn from '@/screens/ui/frame/art/move-in-dawn-tall.webp';
import { LogoBar } from '@/screens/ui/frame/LogoBar';
import { pageBackdrop } from '@/screens/ui/frame/pageBackdrop';
import { pageTitleText } from '@/screens/ui/frame/pageTitleText';
import {
  PictureStage,
  pictureStageAction,
  pictureStagePage,
} from '@/screens/ui/frame/PictureStage';
import { errorCopy, type ErrorScope } from '../model/errorCopy';

// The screen for a screen ('route', app/error.tsx) or the whole service ('global', app/global-error.tsx) that
// could not load, laid out as the not-found screen (Owner 2026-12-30, instead of the picture card and the round reload of
// 2026-12-12): the logo home on top, then the arrival screen's dawn picture, wide, over the title, one line saying the
// trouble may pass and asking for a reload, and the reload. A button keeps the way on where a pull to reload is missing
// (a home-screen app, some in-app browsers, a computer) and for keyboard and screen reader use. Once pressed
// the mark turns and a screen reader hears it while the page reloads. The page follows the OS color setting. It names
// no error detail. Focus moves to the title so a screen reader starts there. The route files
// record the error and the reload (src/observability) and reload the page; this view only draws and calls
// back. The code of this screen loads with every page, for each of the two route files, so the frame pieces are
// imported by file, the logo link home is a plain anchor, the style sheet holds the logo's mark and the picture is the file itself: no
// next/link, next/image or getImageProps code, and no image server to ask while the service is failing.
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
  const { className, ...root } = paletteRootProps(palette, 'plain');

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  function reload() {
    setReloading(true);
    onReload();
  }

  return (
    <div {...root} className={`${className} ${pageBackdrop} flex min-h-svh flex-col`}>
      <LogoBar logo={<BrandLogo />} />
      <main className={pictureStagePage}>
        <PictureStage picture={{ src: moveInDawn.src }}>
          <div role="alert" aria-labelledby={titleId} className="flex flex-col items-center gap-2">
            <h1
              ref={headingRef}
              id={titleId}
              tabIndex={-1}
              className={`${pageTitleText} text-balance break-keep outline-none`}
            >
              {errorCopy[scope].title}
            </h1>
            <p className="text-body text-fg-muted break-keep">{errorCopy.description}</p>
          </div>
          <button
            type="button"
            onClick={reload}
            disabled={reloading}
            aria-busy={reloading ? 'true' : undefined}
            className={`${pictureStageAction} gap-2`}
          >
            <RotateCw
              aria-hidden="true"
              strokeWidth={2.2}
              className={`size-5 ${reloading ? 'motion-safe:animate-spin' : ''}`}
            />
            {errorCopy.reloadLabel}
          </button>
          <p role="status" className="sr-only">
            {reloading ? errorCopy.reloadingMessage : ''}
          </p>
        </PictureStage>
      </main>
    </div>
  );
}
