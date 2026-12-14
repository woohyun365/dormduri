import { BrandLogo } from '@/screens/ui/brand';
import { paletteRootProps, type AuthPalette } from '@/screens/ui/form/authRoot';
import { LogoBar } from '@/screens/ui/frame/LogoBar';
import { moveInPicture } from '@/screens/ui/frame/moveInPicture';
import { PictureCard, pictureCardPage } from '@/screens/ui/frame/PictureCard';
import { pageBackdrop } from '@/screens/ui/frame/pageBackdrop';
import { notFoundCopy } from './model/notFoundCopy';

// The screen for an address this site does not have (app/not-found.tsx): the logo home on top, then in the
// middle the picture card, the arrival screen's dawn picture framed over the title and one line on what
// happened (Owner 2026-12-12 on the exception screens: "Arrival 처럼 더 디자인을 다듬기를 원해", then the arrival
// screen's structure and picture). The card offers no buttons: the way on is the logo home or the browser's own
// back (Owner 2026-12-12: "'홈으로', '이전 화면으로' 버튼은 없애는건 어때? 로고로 이동시키거나 직접 이동하게"). The
// page and the card follow the OS setting (data-palette auto; a story passes 'dark' or 'light'); only the
// picture's frame is dark in both. The words keep the body font (Owner 2026-12-09: the not-found screen's font does
// not change). The response stays 404 and Next adds noindex. Home is `/` for everyone (Owner 2026-11-17). The
// root not-found file ships its client parts with every page, so this screen has none: the logo link home is a
// plain anchor, and the logo and the card's picture come from getImageProps on the server, where next/link or the
// next/image component would add their code to every page (measured 2026-11-17, #913). For the same reason the frame pieces are
// imported by file, not through the frame entry that holds next/link.
export function NotFoundScreen({ palette = 'auto' }: { palette?: AuthPalette } = {}) {
  const { className, ...root } = paletteRootProps(palette);
  return (
    <div {...root} className={`${className} ${pageBackdrop} flex min-h-svh flex-col`}>
      <LogoBar logo={<BrandLogo />} />
      <main className={pictureCardPage}>
        <PictureCard picture={moveInPicture()}>
          <h1 className="text-title-1 font-bold text-balance break-keep">{notFoundCopy.title}</h1>
          <p className="text-body whitespace-pre-line text-fg-muted break-keep">
            {notFoundCopy.description}
          </p>
        </PictureCard>
      </main>
    </div>
  );
}
