// Public entry of the shared service logo: Landing and the existing page headers import only this file. The error
// screens, whose code loads with every page, import BrandLogoDrawing by file instead (no next/image code).
export { BrandLogo, type BrandLogoTone } from './BrandLogo';
export { brandName, type BrandLogoSize } from './BrandLogoDrawing';
