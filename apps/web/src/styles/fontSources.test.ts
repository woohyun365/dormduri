import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// The fonts of this app are files in styles/fonts, so a build, a Storybook build and a page never wait for an outside
// font server. This test reads the text of the app's own code, styles, docs pages and settings: it finds the Google
// loader of next/font and the two Google Fonts hosts when they are written out, not an address put together at run time.
const web = process.cwd();
const fontsDirectory = join(web, 'src/styles/fonts');
const scanned = ['src', '.storybook', 'public', 'scripts', 'next.config.ts', 'postcss.config.mjs'];
const readExtensions = /\.(?:ts|tsx|mts|js|jsx|mjs|cjs|mdx|css|json|html|svg)$/;
const thisFile = 'src/styles/fontSources.test.ts';
const outsideFontPattern = /next\/font\/google|fonts\.(?:googleapis|gstatic)\.com/;

function filesUnder(path: string): string[] {
  if (statSync(path).isFile()) return [path];
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesUnder(join(path, entry.name)) : [join(path, entry.name)],
  );
}

const stylesheets = filesUnder(fontsDirectory).filter((path) => path.endsWith('.css'));
const fontFileUrls = (css: string) =>
  [...css.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)].map((match) => match[1] ?? '');

describe('font sources', () => {
  it('knows the Google loader and both Google Fonts hosts', () => {
    for (const sample of [
      "import { Geist } from 'next/font/google';",
      "@import url('https://fonts.googleapis.com/css2?family=Geist');",
      'src: url(https://fonts.gstatic.com/s/geist/v5/a.woff2)',
    ])
      expect(sample).toMatch(outsideFontPattern);
    expect("import localFont from 'next/font/local';").not.toMatch(outsideFontPattern);
  });

  it('are never Google Fonts in the code, styles and settings of the app', () => {
    const files = scanned
      .flatMap((path) => filesUnder(join(web, path)))
      .filter((path) => readExtensions.test(path))
      .map((path) => relative(web, path).split('\\').join('/'))
      .filter((file) => file !== thisFile);
    // Positive control: the places a font was loaded from before are read.
    expect(files).toEqual(
      expect.arrayContaining([
        'src/app/layout.tsx',
        'src/styles/fonts.ts',
        '.storybook/preview.tsx',
        'next.config.ts',
      ]),
    );
    expect(
      files.filter((file) => outsideFontPattern.test(readFileSync(join(web, file), 'utf8'))),
    ).toEqual([]);
  });

  it('are files of this repository, each beside its license', () => {
    expect(stylesheets.map((path) => relative(fontsDirectory, path)).sort()).toEqual([
      'geist-mono/geist-mono.css',
      'geist/geist.css',
      'noto-sans-kr/noto-sans-kr.css',
      'pretendard/pretendardvariable-dynamic-subset.css',
    ]);
    for (const path of stylesheets) {
      const folder = dirname(path);
      const named = fontFileUrls(readFileSync(path, 'utf8')).map((url) => join(folder, url));
      const present = filesUnder(folder).filter((file) => file.endsWith('.woff2'));
      // No face without its file, and no file without its face.
      expect(named.sort(), path).toEqual(present.sort());
      expect(existsSync(join(folder, 'LICENSE.txt')), path).toBe(true);
    }
  });
});
