import { readdirSync, readFileSync } from 'node:fs';
import { join, posix, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// Pretendard (font-auth) is for the auth, restriction, account, settings, member, help center, notice, notification and
// legal document screens only: the landing and 404 keep font-body and must never request a Pretendard file. Product code reaches the
// stylesheet only through styles/authFont.ts, and only the layouts of those screens' routes import that module. Stories,
// docs and tests may import it to draw those screens.
const webSrc = join(process.cwd(), 'src');
const fontModule = 'styles/authFont';
const fontStylesheet = 'styles/fonts/pretendard/pretendardvariable-dynamic-subset.css';
const productImporterPattern =
  /^app\/(?:login|signup|password-reset|find-email|reconsent|restricted|account|settings|me|support|notices|notifications|privacy|terms)(?:\/.+)?\/layout\.tsx$/;
const nonProductPattern = /(?:^|\/)__(?:stories|tests)__\/|\.(?:stories|test|spec)\.tsx?$|\.mdx$/;
const sourceExtensions = /\.(?:ts|tsx|mdx|css)$/;

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return sourceExtensions.test(entry.name) ? [path] : [];
  });
}

// Every module a file imports, as a path under src without its script extension.
function importTargets(source: string, fromFile: string): string[] {
  const specifiers = [
    ...source.matchAll(/(?:\bfrom\s+|(?<!@)\bimport\s*\(\s*|(?<!@)\bimport\s+)['"]([^'"]+)['"]/g),
    ...source.matchAll(/@import\s+(?:url\(\s*)?['"]?([^'")\s;]+)/g),
  ].map((match) => match[1] ?? '');
  return specifiers.flatMap((specifier) => {
    let target: string;
    if (specifier.startsWith('@/')) target = specifier.slice(2);
    else if (specifier.startsWith('.'))
      target = posix.join(posix.dirname(fromFile), specifier.replaceAll('\\', '/'));
    else return [];
    return [target.replace(/(?:\/index)?\.(?:ts|tsx)$/, '')];
  });
}

const importers = sourceFiles(webSrc).flatMap((path) => {
  const file = relative(webSrc, path).split('\\').join('/');
  // The import statements in this file are samples for importTargets.
  if (file === 'styles/authFont.imports.test.ts') return [];
  const targets = importTargets(readFileSync(path, 'utf8'), file);
  return targets.map((target) => ({ file, target }));
});

describe('auth font imports', () => {
  it('finds the module through the alias, a relative path, a dynamic import and a CSS import', () => {
    expect(importTargets("import '@/styles/authFont';", 'app/login/layout.tsx')).toEqual([
      fontModule,
    ]);
    expect(importTargets("import '../../authFont';", 'styles/tokens/__stories__/X.mdx')).toEqual([
      fontModule,
    ]);
    expect(importTargets("await import('../styles/authFont.ts');", 'app/x.ts')).toEqual([
      fontModule,
    ]);
    expect(
      importTargets(
        "@import './fonts/pretendard/pretendardvariable-dynamic-subset.css';",
        'styles/a.css',
      ),
    ).toEqual([fontStylesheet]);
  });

  it('is imported in product code only by the layouts of the routes that draw in it', () => {
    const fontImporters = importers
      .filter(({ target }) => target === fontModule)
      .map(({ file }) => file);
    // Positive control: the token docs import it for the auth font sample.
    expect(fontImporters).toContain('styles/tokens/__stories__/Typography.mdx');
    const product = fontImporters.filter((file) => !nonProductPattern.test(file));
    expect(product.filter((file) => !productImporterPattern.test(file))).toEqual([]);
  });

  it('is imported by the layout of every route whose screen draws in it', () => {
    const fontImporters = importers
      .filter(({ target }) => target === fontModule)
      .map(({ file }) => file);
    expect(fontImporters).toEqual(
      expect.arrayContaining([
        'app/login/layout.tsx',
        'app/signup/layout.tsx',
        'app/password-reset/layout.tsx',
        'app/find-email/layout.tsx',
        'app/reconsent/layout.tsx',
        'app/account/layout.tsx',
        'app/settings/layout.tsx',
        'app/me/layout.tsx',
        'app/support/layout.tsx',
        'app/notices/layout.tsx',
        'app/notifications/layout.tsx',
        'app/privacy/layout.tsx',
        'app/terms/layout.tsx',
      ]),
    );
  });

  it('is the only file that imports the Pretendard stylesheet', () => {
    expect(
      importers.filter(({ target }) => target === fontStylesheet).map(({ file }) => file),
    ).toEqual(['styles/authFont.ts']);
  });
});
