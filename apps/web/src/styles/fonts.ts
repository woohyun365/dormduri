import { preload } from 'react-dom';
// The font of the new screen layer: Noto Sans KR, self-hosted from ./fonts (SIL OFL 1.1, a LICENSE.txt in each font
// folder; source and how to make the files again: ./fonts/README.md). Neither the build nor Storybook asks an outside
// font address (fontSources.test.ts). The stylesheet splits the font by unicode-range, so a page fetches only the files
// its text uses, and holds a fallback face with the font's metrics, so the text keeps its place when the font arrives.
import './fonts/noto-sans-kr/noto-sans-kr.css';

// --font-body in tokens/semantic.tokens.json reads the variable this class sets.
export const fontVariablesClassName = 'noto-sans-kr-variable';

// The address the stylesheet's latin face has too, so the browser uses the preloaded file and does not fetch it twice.
const latinFile = new URL('./fonts/noto-sans-kr/woff2/NotoSansKR.latin.woff2', import.meta.url);

/** The root layout calls this while it renders. Only the latin file is preloaded; the Korean ones wait for their text. */
export function preloadLatinFont() {
  preload(latinFile.href, { as: 'font', type: 'font/woff2', crossOrigin: 'anonymous' });
}
