'use client';

import { getImageProps } from 'next/image';
import { useEffect, useRef } from 'react';
import { controlButton, quietButton } from '@/screens/ui/controls/buttons';
import { paletteRootProps, type AuthPalette } from '@/screens/ui/form/authRoot';
import { exceptionPicture } from '@/screens/ui/frame/exceptionPicture';
import { LogoBar } from '@/screens/ui/frame/LogoBar';
import { PictureCard, pictureCardImage, pictureCardPage } from '@/screens/ui/frame/PictureCard';
import { errorCopy, type ErrorScope } from '../model/errorCopy';

// The screen for a screen ('route', app/error.tsx) or the whole service ('global', app/global-error.tsx) that
// could not load: the logo home on top, then in the middle the exception screens' picture card with the title,
// one line on what to do, the retry and home (Owner C5-HF2 on the exception screens: "Arrival 처럼 더 디자인을 다듬기를 원해",
// following the OS color setting). It names no error detail: what the member typed and the error stay
// off the screen. Focus moves to the title so a screen reader starts there. The route files record the error
// and the retry (src/observability); this view only draws and calls back. The error screens load with every
// route, so the frame pieces are imported by file, the link home is a plain anchor and the picture is drawn
// from getImageProps (no next/link or next/image component code, as for the not-found screen).
export function ErrorScreen({
  scope,
  recovering = false,
  onRecover,
  palette = 'auto',
}: {
  scope: ErrorScope;
  /** The retry is on its way (route only): the button rests and a screen reader hears it. */
  recovering?: boolean;
  onRecover: () => void;
  palette?: AuthPalette;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const copy = errorCopy[scope];
  const titleId = `${scope}-error-title`;
  const { className, ...root } = paletteRootProps(palette);
  const { props: picture } = getImageProps({
    src: exceptionPicture,
    alt: '',
    sizes: '(min-width: 480px) 440px, 100vw',
  });

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <div {...root} className={`${className} flex min-h-screen flex-col`}>
      <LogoBar />
      <main className={pictureCardPage}>
        <PictureCard
          picture={
            // eslint-disable-next-line @next/next/no-img-element -- getImageProps gives the optimized src and srcset; the Next image docs pass them to a plain img.
            <img {...picture} alt="" className={pictureCardImage} />
          }
        >
          <div role="alert" aria-labelledby={titleId} className="flex flex-col items-center gap-3">
            <h1
              ref={headingRef}
              id={titleId}
              tabIndex={-1}
              className="text-title-1 font-bold text-balance break-keep outline-none"
            >
              {copy.title}
            </h1>
            <p className="text-body text-fg-muted break-keep">{copy.description}</p>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onRecover}
              disabled={recovering}
              className={`${controlButton} disabled:cursor-wait disabled:text-fg-muted`}
            >
              {recovering ? copy.recoveringLabel : copy.actionLabel}
            </button>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a plain link keeps next/link out of every route (see above). */}
            <a href="/" className={quietButton}>
              {errorCopy.homeLabel}
            </a>
          </div>
          {scope === 'route' ? (
            <span aria-live="polite" className="sr-only">
              {recovering ? copy.liveMessage : ''}
            </span>
          ) : null}
        </PictureCard>
      </main>
    </div>
  );
}
