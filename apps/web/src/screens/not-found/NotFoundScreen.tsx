import { BrandLogo } from '@/screens/ui/brand';
import { paletteRootProps, type AuthPalette } from '@/screens/ui/form/authRoot';
import { LogoBar } from '@/screens/ui/frame/LogoBar';
import { moveInPicture } from '@/screens/ui/frame/moveInPicture';
import { pageBackdrop } from '@/screens/ui/frame/pageBackdrop';
import { pageTitleText } from '@/screens/ui/frame/pageTitleText';
import {
  PictureStage,
  pictureStageAction,
  pictureStagePage,
  stagePictureSizes,
} from '@/screens/ui/frame/PictureStage';
import { notFoundCopy } from './model/notFoundCopy';

// The screen for an address this site does not have (app/not-found.tsx): the logo home on top, then the arrival
// screen's dawn picture, wide, over the title, one line on what happened and the one way on, home (Owner 2026-12-28).
// The page follows the OS setting (data-palette auto; a story passes 'dark' or 'light'). The response stays 404 and Next
// adds noindex. Home is `/` for everyone (Owner 2026-11-17). The
// root not-found file ships its client parts with every page, so this screen has none: the links home are
// plain anchors, and the logo and the picture come from getImageProps on the server, where next/link or the
// next/image component would add their code to every page (measured 2026-11-17, #913). For the same reason the frame pieces are
// imported by file, not through the frame entry that holds next/link.
export function NotFoundScreen({ palette = 'auto' }: { palette?: AuthPalette } = {}) {
  const { className, ...root } = paletteRootProps(palette, 'plain');
  return (
    <div {...root} className={`${className} ${pageBackdrop} flex min-h-svh flex-col`}>
      <LogoBar logo={<BrandLogo />} />
      <main className={pictureStagePage}>
        <PictureStage picture={moveInPicture(stagePictureSizes)}>
          <h1 className={`${pageTitleText} text-balance break-keep`}>{notFoundCopy.title}</h1>
          <p className="text-body text-fg-muted break-keep">{notFoundCopy.description}</p>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- next/link would add its code to every page (above). */}
          <a href="/" className={pictureStageAction}>
            {notFoundCopy.home}
          </a>
        </PictureStage>
      </main>
    </div>
  );
}
