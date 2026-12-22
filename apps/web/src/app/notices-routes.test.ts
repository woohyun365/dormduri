import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// The notice routes on the new screen layer (fe.comp.route-entry-import-guard): `/notices` and `/notices/[noticeId]`. The
// route files and their controllers (src/notices) reach the screens only through a public entry or @/screens/ui. The
// screens lint blocks deep imports only inside src/screens, so this test reads the files outside it.
const webSrc = path.join(process.cwd(), 'src');
const nonProduct = /(?:^|\/)test-support\/|\.(?:test|spec|stories)\.tsx?$/;
const publicEntry = /^@\/screens\/(?:notices|account|auth|ui\/.+)$/;

function productFiles(directory: string): string[] {
  return readdirSync(path.join(webSrc, directory), { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
    .map((entry) =>
      path.relative(webSrc, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'),
    )
    .filter((file) => !nonProduct.test(file))
    .sort();
}

const source = (file: string) => readFileSync(path.join(webSrc, file), 'utf8');

function screensImports(file: string): string[] {
  return [
    ...source(file).matchAll(
      /(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)['"]([^'"]*screens[^'"]*)['"]/g,
    ),
  ].map(([, specifier]) => specifier ?? '');
}

const pages: Readonly<Record<string, string>> = {
  'app/notices/page.tsx': '@/notices/NoticesPageClient',
  'app/notices/[noticeId]/page.tsx': '@/notices/NoticeDetailPageClient',
};
// The layouts whose pages stand the notice band; /me, /settings and /notifications need a login, the other two may be open.
const bandLayouts: Readonly<Record<string, string>> = {
  'app/notices/layout.tsx': '<ServiceNotices member={await mayBeSignedIn()}>',
  'app/support/layout.tsx': '<ServiceNotices member={await mayBeSignedIn()}>',
  'app/me/layout.tsx': '<ServiceNotices member>',
  'app/settings/layout.tsx': '<ServiceNotices member>',
  'app/notifications/layout.tsx': '<ServiceNotices member>',
};

describe('notice routes on the new screen layer', () => {
  it('finds deep, relative and public imports of the screens', () => {
    expect(publicEntry.test('@/screens/notices')).toBe(true);
    expect(publicEntry.test('@/screens/ui/model/loadState')).toBe(true);
    expect(publicEntry.test('@/screens/notices/components/NoticeBand')).toBe(false);
    expect(publicEntry.test('../../screens/notices')).toBe(false);
  });

  it('gives every page its controller', () => {
    const files = productFiles('app/notices');
    expect(files.filter((file) => file.endsWith('page.tsx')).sort()).toEqual(
      Object.keys(pages).sort(),
    );
    for (const [file, controller] of Object.entries(pages)) {
      expect([file, source(file)]).toEqual([file, expect.stringContaining(`from '${controller}'`)]);
    }
  });

  // The notices open without a login (Owner OUX-Q13), so no controller sends a visitor away.
  it('puts no page behind the signed-in gate', () => {
    expect(productFiles('notices').filter((file) => source(file).includes('<GatedPage'))).toEqual(
      [],
    );
  });

  it('stands the band in the layouts of the service pages', () => {
    for (const [file, provider] of Object.entries(bandLayouts)) {
      expect([file, source(file)]).toEqual([file, expect.stringContaining(provider)]);
    }
  });

  it('loads the auth font in the layout', () => {
    expect(source('app/notices/layout.tsx')).toContain("import '@/styles/authFont';");
  });

  it('imports the screens only through a public entry', () => {
    const files = [...productFiles('app/notices'), ...productFiles('notices')];
    const imports = files.flatMap((file) =>
      screensImports(file).map((specifier) => ({ file, specifier })),
    );
    // Positive control: the controllers that draw the screens are read.
    expect(imports).toContainEqual({
      file: 'notices/NoticesPageClient.tsx',
      specifier: '@/screens/notices',
    });
    expect(imports.filter(({ specifier }) => !publicEntry.test(specifier))).toEqual([]);
  });
});
