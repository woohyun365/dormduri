import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AUTH_MAIL_THEME,
  type AuthMailColors,
  type AuthMailTheme,
} from '../../../src/auth/mail/auth-mail-theme.js';

// The mail cannot read CSS variables, so AUTH_MAIL_THEME copies the Web token values. This test reads
// the generated token CSS and fails when a token the mail uses changes until the copy follows it.
const TOKEN_CSS = resolve(process.cwd(), '../../apps/web/src/styles/tokens/tokens.generated.css');
const ROOT_FONT_SIZE = 16;

const colorTokens = {
  layerBasement: '--color-layer-basement',
  layerDefault: '--color-layer-default',
  fgNeutral: '--color-fg-neutral',
  fgMuted: '--color-fg-muted',
  fgBrand: '--color-fg-brand',
  fgOnBrand: '--color-fg-on-brand',
  brandSolid: '--color-brand-solid',
  brandWeak: '--color-brand-weak',
  strokeSubtle: '--color-stroke-subtle',
} as const satisfies Record<keyof AuthMailColors, string>;

const typeTokens = {
  display: '--text-display-3',
  title: '--text-title-2',
  titleSmall: '--text-title-3',
  body: '--text-body',
  bodySmall: '--text-body-sm',
  label: '--text-label',
} as const satisfies Record<keyof AuthMailTheme['type'], string>;

// Each `<selector> {` block's custom properties; the light palette is `@theme` with the
// `[data-palette='light']` overrides.
function tokenBlock(css: string, selector: string): Record<string, string> {
  const start = css.indexOf(`\n${selector} {\n`);
  expect(start, `${selector} block`).toBeGreaterThanOrEqual(0);
  const body = css.slice(start, css.indexOf('\n}\n', start));
  return Object.fromEntries(
    [...body.matchAll(/^\s*(--[\w-]+):\s*([^;]+);$/gmu)].map((match): [string, string] => [
      match[1] ?? '',
      match[2] ?? '',
    ]),
  );
}

function remToPx(value: string | undefined): number {
  const match = /^([\d.]+)rem$/u.exec(value ?? '');
  expect(match, `${value} is a rem value`).not.toBeNull();
  return Number(match?.[1]) * ROOT_FONT_SIZE;
}

function fontFamilies(stack: string): string[] {
  return stack.split(',').map((name) => name.trim().replaceAll('"', "'"));
}

const css = readFileSync(TOKEN_CSS, 'utf8');
const theme = tokenBlock(css, '@theme');
const light = { ...theme, ...tokenBlock(css, "[data-palette='light']") };
const inline = tokenBlock(css, '@theme inline');

describe('AUTH_MAIL_THEME', () => {
  it.each(Object.entries(colorTokens))('%s is the light palette %s', (role, token) => {
    expect(light[token]).toMatch(/^#[0-9a-f]{6}$/u);
    expect(AUTH_MAIL_THEME.light[role as keyof AuthMailColors]).toBe(light[token]);
  });

  it.each(Object.entries(typeTokens))('%s size and line height are %s', (step, token) => {
    const size = remToPx(theme[token]);
    const ratio = Number(theme[`${token}--line-height`]);
    const mailStep = AUTH_MAIL_THEME.type[step as keyof AuthMailTheme['type']];

    expect(Number.isFinite(ratio) && ratio > 0).toBe(true);
    expect(mailStep.size).toBe(size);
    expect(mailStep.lineHeight).toBeCloseTo(size * ratio, 5);
  });

  it('display weight is the token weight; title steps are bold and body steps regular', () => {
    expect(AUTH_MAIL_THEME.type.display.weight).toBe(
      Number(theme['--text-display-3--font-weight']),
    );
    expect(AUTH_MAIL_THEME.type.title.weight).toBe(700);
    expect(AUTH_MAIL_THEME.type.titleSmall.weight).toBe(700);
    expect(AUTH_MAIL_THEME.type.body.weight).toBe(400);
    expect(AUTH_MAIL_THEME.type.bodySmall.weight).toBe(400);
    expect(AUTH_MAIL_THEME.type.label.weight).toBe(400);
  });

  it('radius, spacing and primary target height are the token values', () => {
    expect(AUTH_MAIL_THEME.radius.panel).toBe(remToPx(theme['--radius-panel']));
    expect(AUTH_MAIL_THEME.radius.control).toBe(remToPx(theme['--radius-control']));
    expect(AUTH_MAIL_THEME.space).toBe(remToPx(theme['--spacing']));
    expect(AUTH_MAIL_THEME.targetPrimary).toBe(remToPx(theme['--spacing-target-primary']));
  });

  it('font stack is the body stack with the named family in place of the web font variable', () => {
    const [webFont, ...webTail] = fontFamilies(inline['--font-body'] ?? '');
    const [mailFont, ...mailTail] = fontFamilies(AUTH_MAIL_THEME.fontFamily);

    expect(webFont).toBe('var(--font-noto-sans-kr)');
    expect(mailFont).toBe("'Noto Sans KR'");
    expect(mailTail).toEqual(webTail);
  });
});
