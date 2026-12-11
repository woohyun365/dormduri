// The page root of the auth and account screens (D-AS3): the palette follows the browser or OS color scheme
// (data-palette="auto"), native controls (select, scrollbar) follow it too, and the text is the auth font
// (font-auth, loaded by the auth and account route layouts through styles/authFont.ts). The frames put it on
// their root; a story passes 'dark' or 'light' to show one palette whatever the OS asks.
export type AuthPalette = 'auto' | 'dark' | 'light';

const colorScheme: Record<AuthPalette, string> = {
  auto: 'scheme-light-dark',
  dark: 'scheme-dark',
  light: 'scheme-light',
};

export function authRootProps(palette: AuthPalette = 'auto') {
  return {
    'data-palette': palette,
    className: `${colorScheme[palette]} bg-layer-basement font-auth break-keep text-fg-neutral`,
  } as const;
}
