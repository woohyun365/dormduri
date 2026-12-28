import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// The settings and member routes on the new screen layer (fe.comp.route-entry-import-guard): `/settings`,
// `/settings/recovery-email`, `/settings/about`, `/me`, `/me/profile`, `/me/nickname` and the two corrections. The
// route files and their controllers (src/settings) reach the screens only through a public entry or @/screens/ui. The
// screens lint blocks deep imports only inside src/screens, so this test reads the files outside it.
const webSrc = path.join(process.cwd(), 'src');
const nonProduct = /\.(?:test|spec|stories)\.tsx?$/;
const publicEntry = /^@\/screens\/(?:settings|account|auth|auth\/session-recovery|ui\/.+)$/;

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
  'app/settings/page.tsx': '@/settings/SettingsPageClient',
  'app/settings/recovery-email/page.tsx': '@/settings/RecoveryEmailPageClient',
  'app/settings/about/page.tsx': '@/settings/SignedInGate',
  'app/me/page.tsx': '@/settings/MePageClient',
  'app/me/profile/page.tsx': '@/settings/ProfilePageClient',
  'app/me/nickname/page.tsx': '@/settings/NicknamePageClient',
  'app/me/profile/college/page.tsx': '@/settings/CorrectionPageClient',
  'app/me/profile/birth-year/page.tsx': '@/settings/CorrectionPageClient',
};

// The licenses' old address: its list is on the service's information now (Owner 2026-12-28).
const moved = 'app/settings/about/licenses/page.tsx';

describe('settings and member routes on the new screen layer', () => {
  it('finds deep, relative and public imports of the screens', () => {
    expect(publicEntry.test('@/screens/settings')).toBe(true);
    expect(publicEntry.test('@/screens/ui/model/loadState')).toBe(true);
    expect(publicEntry.test('@/screens/settings/components/MeScreen')).toBe(false);
    expect(publicEntry.test('../../screens/settings')).toBe(false);
  });

  it('puts every page behind the signed-in gate of its controller', () => {
    const files = [...productFiles('app/settings'), ...productFiles('app/me')];
    expect(files.filter((file) => file.endsWith('/page.tsx')).sort()).toEqual(
      [...Object.keys(pages), moved].sort(),
    );
    for (const [file, controller] of Object.entries(pages)) {
      expect([file, source(file)]).toEqual([file, expect.stringContaining(`from '${controller}'`)]);
    }
  });

  it('sends the old address of the licenses to the page that holds them, and draws nothing there', () => {
    expect(source(moved)).toContain('redirect(settingsPaths.about)');
    expect(source(moved)).not.toContain('Screen');
  });

  it('loads the auth font in both layouts', () => {
    for (const file of ['app/settings/layout.tsx', 'app/me/layout.tsx']) {
      expect([file, source(file)]).toEqual([
        file,
        expect.stringContaining("import '@/styles/authFont';"),
      ]);
    }
  });

  it('imports the screens only through a public entry', () => {
    const files = [
      ...productFiles('app/settings'),
      ...productFiles('app/me'),
      ...productFiles('settings'),
    ];
    const imports = files.flatMap((file) =>
      screensImports(file).map((specifier) => ({ file, specifier })),
    );
    // Positive control: the controllers that draw the screens are read.
    expect(imports).toContainEqual({
      file: 'settings/SettingsPageClient.tsx',
      specifier: '@/screens/settings',
    });
    expect(imports.filter(({ specifier }) => !publicEntry.test(specifier))).toEqual([]);
  });
});
