import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { LetterItem, ScreenItem, ShapeItem, TargetItem } from '../../scripts/mockup/diff.mjs';
import {
  checkMockups,
  contrast,
  nearestColor,
  nearestLength,
  over,
  readTokens,
  requiredContrast,
} from '../../scripts/mockup/values.mjs';

const css = `@theme {
  --color-layer-plain: #ffffff;
  --color-fg-neutral: #10131f;
  --color-fg-placeholder: #5f6579;
  --color-fg-on-inverse-muted: #b4b9cc;
  --text-body: 1.0625rem;
  --text-body--line-height: 1.5;
  --text-title-2: 1.5rem;
  --radius-control: 0.5rem;
}
[data-palette='dark'] {
  --color-fg-neutral: #F2F3F8;
}
[data-palette='light'] {
  --color-fg-neutral: #10131f;
}
`;
const tokens = readTokens(css);

const noBox = { fill: 'none', radius: 0, height: 0, width: 0, border: 0, borderColor: 'none' };
const letters = (change: Partial<LetterItem> = {}): LetterItem => ({
  kind: 'text',
  text: '글',
  x: 0,
  y: 0,
  width: 100,
  height: 20,
  size: 17,
  weight: 400,
  color: '#10131f',
  behind: '#ffffff',
  box: noBox,
  ...change,
});
const shape = (kind: ShapeItem['kind'], color: string): ShapeItem => ({
  kind,
  text: '',
  x: 0,
  y: 0,
  width: 100,
  height: 1,
  color,
  strokeWidth: 0,
});
const target = (text: string, width: number, height: number): TargetItem => ({
  kind: 'target',
  text,
  x: 0,
  y: 0,
  width,
  height,
});
const check = (...items: ScreenItem[]) => checkMockups([{ name: 'ask', items }], tokens);
const values = (findings: { value: string }[]) => findings.map(({ value }) => value);

describe('token values', () => {
  it('reads colors, sizes and radii in px and leaves the paired line heights out', () => {
    expect(tokens.sizes).toEqual([
      { name: 'body', value: 17 },
      { name: 'title-2', value: 24 },
    ]);
    expect(tokens.radii).toEqual([{ name: 'control', value: 8 }]);
    expect(tokens.colors).toContainEqual({ name: 'fg-neutral', value: '#10131f' });
  });

  it('lays the dark values over the theme', () => {
    const { colors } = readTokens(css, 'dark');
    expect(colors).toContainEqual({ name: 'fg-neutral', value: '#f2f3f8' });
    expect(colors).toContainEqual({ name: 'layer-plain', value: '#ffffff' });
  });

  it('fails on another palette or a sheet without the blocks', () => {
    expect(() => readTokens(css, 'sepia')).toThrow(/palette/u);
    expect(() => readTokens('')).toThrow(/@theme/u);
  });

  it('reads the sheet the app is built with', () => {
    const sheet = readFileSync('src/styles/tokens/tokens.generated.css', 'utf8');
    for (const palette of ['light', 'dark']) {
      const read = readTokens(sheet, palette);
      for (const list of [read.colors, read.sizes, read.radii])
        expect(list.length).toBeGreaterThan(1);
      expect(read.sizes.every(({ value }) => value >= 10 && value <= 100)).toBe(true);
      expect(read.colors.every(({ value }) => /^#[0-9a-f]{6}$/u.test(value))).toBe(true);
    }
  });

  it('finds the closest value', () => {
    expect(nearestLength(tokens.sizes, 18).name).toBe('body');
    expect(nearestColor(tokens.colors, '#5f6678').name).toBe('fg-placeholder');
  });
});

describe('contrast', () => {
  it('follows the WCAG formula in either order', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
    expect(contrast('#ffffff', '#767676')).toBe(contrast('#767676', '#ffffff'));
  });

  it('asks 3 of large letters and 4.5 of the rest', () => {
    expect([
      requiredContrast(24, 400),
      requiredContrast(19, 700),
      requiredContrast(19, 600),
      requiredContrast(18, 700),
    ]).toEqual([3, 3, 4.5, 4.5]);
  });

  it('lays a see-through color over its background', () => {
    expect(over('#000000/0.50', '#ffffff')).toBe('#808080');
    expect(over('#10131f', '#ffffff')).toBe('#10131f');
  });
});

describe('mockup check', () => {
  it('has nothing to say about letters in token values', () => {
    expect(Object.values(check(letters())).flat()).toEqual([]);
  });

  it('names letters without contrast and the closest readable token, not the closest one', () => {
    const { contrast: found } = check(letters({ text: '날짜', color: '#a9afc2' }));
    expect(found).toHaveLength(1);
    expect(found[0]?.value).toContain('기준 4.5');
    expect(found[0]?.value).toContain('fg-placeholder');
    expect(found[0]?.examples).toEqual(['날짜']);
  });

  it('judges a see-through color by what is seen', () => {
    expect(check(letters({ color: '#10131f/0.30' })).contrast).toHaveLength(1);
    expect(check(letters({ color: '#10131f/0.90' })).contrast).toEqual([]);
  });

  it('says so when it cannot read the background', () => {
    const found = check(letters({ color: '#ffffff', behind: null }));
    expect(found.unmeasured).toHaveLength(1);
    expect(found.contrast).toEqual([]);
    expect(check(letters({ color: 'none' })).unmeasured).toHaveLength(1);
  });

  it('names sizes, colors and radii outside the tokens, a pill aside', () => {
    const box = { ...noBox, fill: '#ffffff', height: 54, width: 200 };
    const found = check(
      letters({ size: 18, color: '#14171f', box: { ...box, radius: 10 } }),
      letters({ box: { ...box, radius: 27 } }),
    );
    expect(values(found.sizes)).toEqual(['18px (가장 가까운 token: body 17px)']);
    expect(values(found.colors)).toEqual(['글자 #14171f (가장 가까운 token: fg-neutral #10131f)']);
    expect(values(found.radii)).toEqual(['10px']);
  });

  it('names fills, borders, icons, lines and the ground outside the tokens', () => {
    const box = { ...noBox, fill: '#123456', border: 1, borderColor: '#e6e8ef', height: 54 };
    const found = check(
      letters({ box }),
      shape('icon', '#111111'),
      shape('line', '#eeeeee/0.50'),
      shape('column', '#dddddd'),
      shape('ground', '#fafafa'),
      shape('line', '#5f6579'),
    );
    expect(values(found.colors).map((value) => value.split(' (')[0])).toEqual([
      '바탕 #123456',
      '테두리 #e6e8ef',
      '그림 #111111',
      '선 #eeeeee',
      '선 #dddddd',
      '화면 바탕 #fafafa',
    ]);
  });

  it('names a place to press that is too low or too narrow, filled or not', () => {
    const found = check(
      target('더보기', 60, 18),
      target('닫기', 16, 24),
      target('보내기', 200, 54),
    );
    expect(found.targets.map(({ value, examples }) => [value, ...examples])).toEqual([
      ['60×18px', '더보기'],
      ['16×24px', '닫기'],
    ]);
  });

  it('lists the same part in two values', () => {
    const box = { ...noBox, fill: '#4353ff', radius: 8, width: 200 };
    const found = check(
      letters({ box: { ...box, height: 48 } }),
      letters({ box: { ...box, height: 54 } }),
    );
    expect(found.parts).toHaveLength(2);
  });
});
