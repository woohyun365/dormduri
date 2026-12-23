// The page root of the auth, account, settings, member and help center screens: the palette follows the browser or OS
// color scheme (data-palette="auto"), native controls (select, scrollbar) follow it too, and the text is the auth font
// (font-auth, loaded by the layouts of their routes through styles/authFont.ts). The frames put it on
// their root; a story passes 'dark' or 'light' to show one palette whatever the OS asks. Every text below inherits
// the Korean wrapping: no break inside a word, and no last line of one short word (a title sets text-balance).
export type AuthPalette = 'auto' | 'dark' | 'light';

const colorScheme: Record<AuthPalette, string> = {
  auto: 'scheme-light-dark',
  dark: 'scheme-dark',
  light: 'scheme-light',
};

export function authRootProps(palette: AuthPalette = 'auto') {
  return {
    'data-palette': palette,
    className: `${colorScheme[palette]} bg-layer-basement font-auth break-keep text-fg-neutral text-pretty`,
  } as const;
}

// The same palette context for a page root that keeps the body font: the exception screens (not found, a
// screen or the service that could not load) follow the OS setting like the auth screens (Owner 2026-12-12) but
// do not take the auth font (Owner 2026-12-09 keeps the not-found screen's font).
export function paletteRootProps(palette: AuthPalette = 'auto') {
  return {
    'data-palette': palette,
    className: `${colorScheme[palette]} bg-layer-basement font-body break-keep text-fg-neutral text-pretty`,
  } as const;
}
