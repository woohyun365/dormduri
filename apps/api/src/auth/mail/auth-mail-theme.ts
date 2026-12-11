// The token values the mail HTML uses. Mail HTML cannot read CSS variables, so the renderer takes
// resolved values. They are the Web light palette and type, radius and spacing tokens
// (apps/web/src/styles/tokens/tokens.generated.css, `@theme` with `[data-palette='light']`); the
// mail uses the light palette only. test/architecture/domains/auth-mail-theme-tokens.spec.ts compares
// every value with that file and fails when a token changes until this copy follows it.

export type AuthMailColors = {
  layerBasement: string;
  layerDefault: string;
  fgNeutral: string;
  fgMuted: string;
  fgBrand: string;
  fgOnBrand: string;
  brandSolid: string;
  brandWeak: string;
  strokeSubtle: string;
};

export type AuthMailTypeStep = { size: number; lineHeight: number; weight: number };

export type AuthMailTheme = {
  light: AuthMailColors;
  type: {
    display: AuthMailTypeStep;
    title: AuthMailTypeStep;
    titleSmall: AuthMailTypeStep;
    body: AuthMailTypeStep;
    bodySmall: AuthMailTypeStep;
    label: AuthMailTypeStep;
  };
  radius: { panel: number; control: number };
  /** The primary action target height (target-primary), px. */
  targetPrimary: number;
  /** The spacing unit (--spacing), px; spacing is a multiple of it. */
  space: number;
  /** The body font stack without the web font's own variable (a mail loads no web font). */
  fontFamily: string;
};

// Sizes are the token rem values at 16px; line heights are size × the token ratio. Title steps are
// bold as on the screens; body steps are regular.
export const AUTH_MAIL_THEME: AuthMailTheme = {
  light: {
    layerBasement: '#f5f6fb',
    layerDefault: '#ffffff',
    fgNeutral: '#10131f',
    fgMuted: '#474c5e',
    fgBrand: '#4353ff',
    fgOnBrand: '#ffffff',
    brandSolid: '#4353ff',
    brandWeak: '#eaecff',
    strokeSubtle: '#e1e4ee',
  },
  type: {
    display: { size: 32, lineHeight: 40, weight: 700 },
    title: { size: 24, lineHeight: 32.4, weight: 700 },
    titleSmall: { size: 20, lineHeight: 28, weight: 700 },
    body: { size: 16, lineHeight: 25.6, weight: 400 },
    bodySmall: { size: 14, lineHeight: 21, weight: 400 },
    label: { size: 13, lineHeight: 19.5, weight: 400 },
  },
  radius: { panel: 12, control: 8 },
  targetPrimary: 44,
  space: 4,
  fontFamily: "'Noto Sans KR', 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif",
};

export function px(value: number): string {
  return `${Math.round(value * 100) / 100}px`;
}

export function typeStyle(step: AuthMailTypeStep): string {
  return `font-size:${px(step.size)};line-height:${px(step.lineHeight)};font-weight:${step.weight};`;
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
