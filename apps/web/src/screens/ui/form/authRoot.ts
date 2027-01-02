// The page root of the auth, account, settings, member and help center screens: the palette follows the browser or OS
// color scheme (data-palette="auto"), native controls (select, scrollbar) follow it too, and the text is the auth font
// (font-auth, loaded by the layouts of their routes through styles/authFont.ts). The frames put it on
// their root; a story passes 'dark' or 'light' to show one palette whatever the OS asks. Every text below inherits
// the Korean wrapping: no break inside a word unless it is longer than its line, and no last line of one short word (a title
// sets text-balance). On a phone whose text is enlarged the words get the room (phone-fit in utilities.css).
export type AuthPalette = 'auto' | 'dark' | 'light';

const colorScheme: Record<AuthPalette, string> = {
  auto: 'scheme-light-dark',
  dark: 'scheme-dark',
  light: 'scheme-light',
};

/**
 * What a page stands on: the grey under cards and panels, white for a page whose parts have no boxes, or the ground of the
 * pages of the five tabs.
 */
export type PageGround = 'basement' | 'plain' | 'shell';

const grounds: Record<PageGround, string> = {
  basement: 'bg-layer-basement',
  plain: 'bg-layer-plain',
  shell: 'bg-layer-shell',
};

export function authRootProps(palette: AuthPalette = 'auto', ground: PageGround = 'basement') {
  return {
    'data-palette': palette,
    className: `${colorScheme[palette]} ${grounds[ground]} phone-fit font-auth break-keep wrap-break-word text-fg-neutral text-pretty`,
  } as const;
}

// The same palette context for a page root that keeps the body font: the exception screens (not found, a
// screen or the service that could not load) follow the OS setting like the auth screens (Owner 2026-12-12) but
// do not take the auth font (Owner 2026-12-09 keeps the not-found screen's font).
export function paletteRootProps(palette: AuthPalette = 'auto', ground: PageGround = 'basement') {
  return {
    'data-palette': palette,
    className: `${colorScheme[palette]} ${grounds[ground]} phone-fit font-body break-keep wrap-break-word text-fg-neutral text-pretty`,
  } as const;
}
