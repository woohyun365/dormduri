import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// The help center's routes on the new screen layer (fe.comp.route-entry-import-guard): `/support`, `/support/faq`,
// `/support/faq/[id]`, `/support/inquiries`, `/support/inquiries/new` and `/support/inquiries/[id]`. The route files and
// their controllers (src/support) reach the screens only through a public entry or @/screens/ui. The screens lint blocks
// deep imports only inside src/screens, so this test reads the files outside it.
const webSrc = path.join(process.cwd(), 'src');
const nonProduct = /\.(?:test|spec|stories)\.tsx?$/;
const publicEntry = /^@\/screens\/(?:support|account|auth|ui\/.+)$/;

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
  'app/support/page.tsx': '@/support/SupportHomePageClient',
  'app/support/faq/page.tsx': '@/support/SupportHomePageClient',
  'app/support/faq/[id]/page.tsx': '@/support/SupportHomePageClient',
  'app/support/inquiries/page.tsx': '@/screens/support',
  'app/support/inquiries/new/page.tsx': '@/support/NewInquiryPageClient',
  'app/support/inquiries/[id]/page.tsx': '@/support/InquiryDetailPageClient',
};
/** The list stays while the member goes from one inquiry to another, so its controller stands in the layout. */
const listLayout = [
  ['app/support/inquiries/layout.tsx', '@/support/InquiriesLayout'],
  ['support/InquiriesLayout.tsx', './InquiriesPageClient'],
] as const;
const signedInControllers = [
  'support/InquiriesPageClient.tsx',
  'support/InquiryDetailPageClient.tsx',
  'support/NewInquiryPageClient.tsx',
];

describe('help center routes on the new screen layer', () => {
  it('finds deep, relative and public imports of the screens', () => {
    expect(publicEntry.test('@/screens/support')).toBe(true);
    expect(publicEntry.test('@/screens/ui/model/loadState')).toBe(true);
    expect(publicEntry.test('@/screens/support/components/SupportHomeScreen')).toBe(false);
    expect(publicEntry.test('../../screens/support')).toBe(false);
  });

  it('gives every page its controller', () => {
    const files = productFiles('app/support');
    expect(files.filter((file) => file.endsWith('page.tsx')).sort()).toEqual(
      Object.keys(pages).sort(),
    );
    for (const [file, controller] of [...Object.entries(pages), ...listLayout]) {
      expect([file, source(file)]).toEqual([file, expect.stringContaining(`from '${controller}'`)]);
    }
  });

  // The home and its questions open without a login (Owner OUX-Q13), so their controller has no gate.
  it('puts the member pages, and only those, behind the signed-in gate', () => {
    const gated = productFiles('support').filter((file) => source(file).includes('<GatedPage'));
    expect(gated).toEqual(signedInControllers);
  });

  it('loads the auth font in the layout', () => {
    expect(source('app/support/layout.tsx')).toContain("import '@/styles/authFont';");
  });

  it('imports the screens only through a public entry', () => {
    const files = [...productFiles('app/support'), ...productFiles('support')];
    const imports = files.flatMap((file) =>
      screensImports(file).map((specifier) => ({ file, specifier })),
    );
    // Positive control: the controllers that draw the screens are read.
    expect(imports).toContainEqual({
      file: 'support/SupportHomePageClient.tsx',
      specifier: '@/screens/support',
    });
    expect(imports.filter(({ specifier }) => !publicEntry.test(specifier))).toEqual([]);
  });
});
