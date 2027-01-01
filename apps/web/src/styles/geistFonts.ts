// Geist and Geist Mono, the fonts behind --font-sans and --font-mono (app/globals.css), self-hosted like the font of the
// new screen layer (./fonts.ts, ./fonts/README.md). No screen draws in them now, so they are not preloaded: the browser
// fetches a file only when text uses it.
import './fonts/geist/geist.css';
import './fonts/geist-mono/geist-mono.css';

export const geistVariablesClassName = 'geist-variable geist-mono-variable';
