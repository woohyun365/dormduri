import { getImageProps } from 'next/image';
import logoMarkWhite from './art/logo-mark-white.png';
import logoMark from './art/logo-mark.png';
import { BrandLogoDrawing, type BrandLogoSize } from './BrandLogo';

// The bear-house mark: made by the Owner with ChatGPT image generation (GPT-6 High) on 2026-10-23 and
// 24, an original bear with no school mascot, name or colors. The files here are smaller copies of the
// Owner's originals. The white cut is for dark surfaces.
const logoMarks = { color: logoMark, white: logoMarkWhite };

export type BrandLogoTone = keyof typeof logoMarks;

// The drawn mark size in px for next/image; BrandLogoDrawing's classes set the same size in CSS.
const markPixels = { md: 28, lg: 40 } satisfies Record<BrandLogoSize, number>;

// The service logo (BrandLogoDrawing) with its mark in the sizes the screen needs; the public entry names it BrandLogo.
export function OptimizedBrandLogo({
  tone = 'color',
  size = 'md',
}: {
  tone?: BrandLogoTone;
  size?: BrandLogoSize;
}) {
  // The mark is a fixed small picture, so it is drawn from getImageProps (as ScenePicture draws the
  // landing pictures) instead of the client Image component. The root not-found screen shows this logo
  // and ships its client parts with every page; the Image component would add its code there.
  const { props: mark } = getImageProps({
    src: logoMarks[tone],
    alt: '',
    width: markPixels[size],
    height: markPixels[size],
  });
  return <BrandLogoDrawing mark={mark} size={size} />;
}
