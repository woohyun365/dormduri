// @vitest-environment node
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The mark in the style sheet is the Owner's picture made small (scripts/build-brand-mark.mjs), not a picture of its own:
// a new original without a new sheet, or the other way round, fails here. The encoder may write other bytes on another
// machine, so what is drawn is compared.
const require = createRequire(import.meta.url);
/** What this file uses of the sharp that next brings; it is no dependency of its own, so its types are not here. */
type Sharp = (picture: Buffer | string) => {
  metadata(): Promise<Record<string, unknown>>;
  resize(width: number, height: number): ReturnType<Sharp>;
  flatten(options: { background: string }): ReturnType<Sharp>;
  raw(): ReturnType<Sharp>;
  toBuffer(): Promise<Buffer>;
};
const sharp = createRequire(require.resolve('next/package.json'))('sharp') as Sharp;
const art = join(import.meta.dirname, '../screens/ui/brand/art');
const sheet = readFileSync(join(import.meta.dirname, 'brandMark.generated.css'), 'utf8');
const inSheet = /url\('data:image\/webp;base64,([^']+)'\)/.exec(sheet)?.[1] ?? '';

/** How far apart two pictures are drawn on white, a color of a pixel on average (0 to 255). */
async function apart(one: Buffer | string, other: Buffer | string) {
  const drawn = (picture: Buffer | string) =>
    sharp(picture).resize(120, 120).flatten({ background: '#fff' }).raw().toBuffer();
  const [a, b] = await Promise.all([drawn(one), drawn(other)]);
  return a.reduce((sum, value, at) => sum + Math.abs(value - (b[at] ?? 0)), 0) / a.length;
}

describe('the brand mark of the style sheet', () => {
  it('is the color original made small enough to come with every page', async () => {
    const mark = Buffer.from(inSheet, 'base64');
    // 40px, the largest the logo is drawn, on a screen of three pixels a point.
    expect(await sharp(mark).metadata()).toMatchObject({ width: 120, height: 120, hasAlpha: true });
    expect(mark.length).toBeLessThan(6_000);
    expect(await apart(mark, join(art, 'logo-mark.png'))).toBeLessThan(10);
  });

  // A browser leaves backgrounds out of a printed page unless it is told not to, and the logo's words would stand alone.
  it('is printed with the words', () => {
    const marks = sheet.split('@utility ').slice(1);
    expect(marks).toHaveLength(2);
    for (const mark of marks) expect(mark).toContain('print-color-adjust: exact;');
  });

  it('would not pass for another picture', async () => {
    const mark = Buffer.from(inSheet, 'base64');
    expect(await apart(mark, join(art, 'logo-mark-white.png'))).toBeGreaterThan(30);
  });
});
