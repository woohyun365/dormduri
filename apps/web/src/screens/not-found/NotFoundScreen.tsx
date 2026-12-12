import { getImageProps } from 'next/image';
import { BackButton, controlButton } from '@/screens/ui/controls';
import { paletteRootProps, type AuthPalette } from '@/screens/ui/form/authRoot';
import { exceptionPicture } from '@/screens/ui/frame/exceptionPicture';
import { LogoBar } from '@/screens/ui/frame/LogoBar';
import { PictureCard, pictureCardImage, pictureCardPage } from '@/screens/ui/frame/PictureCard';
import { notFoundCopy } from './model/notFoundCopy';

// The screen for an address this site does not have (app/not-found.tsx): the logo home on top, then in the
// middle the exception screens' picture card with the title, one line on what happened, home and back on the
// picture (Owner C5-HF2 on the exception screens: "Arrival 처럼 더 디자인을 다듬기를 원해", following the OS color setting).
// The page follows the OS setting (data-palette auto; a story passes 'dark' or 'light'); the card is the dark
// picture surface in both. The words keep the body font (plan CR-Q4: the not-found screen's font does not
// change). The response stays 404 and Next adds noindex. Home is `/` for everyone (Owner 2026-11-17). The links home are plain anchors and the pictures are
// drawn from getImageProps on purpose: the root not-found file ships its client parts with every page, and
// next/link or the next/image component would add their code to every page there (measured 2026-11-17, #913).
// For the same reason the frame pieces are imported by file, not through the frame entry that holds next/link.
export function NotFoundScreen({ palette = 'auto' }: { palette?: AuthPalette } = {}) {
  const { className, ...root } = paletteRootProps(palette);
  const { props: picture } = getImageProps({
    src: exceptionPicture,
    alt: '',
    sizes: '(min-width: 480px) 440px, 100vw',
  });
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
          <h1 className="text-title-1 font-bold text-balance break-keep">{notFoundCopy.title}</h1>
          <p className="text-body text-fg-muted break-keep">{notFoundCopy.description}</p>
          <div className="mt-3 flex flex-wrap items-center justify-center gap-3">
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a plain link keeps next/link out of every page (see above). */}
            <a href="/" className={controlButton}>
              {notFoundCopy.homeLabel}
            </a>
            <BackButton label={notFoundCopy.backLabel} />
          </div>
        </PictureCard>
      </main>
    </div>
  );
}
