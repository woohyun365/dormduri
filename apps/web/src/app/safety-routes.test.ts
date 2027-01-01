import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

// The safety pages' routes on the new screen layer (fe.comp.route-entry-import-guard): the record of reports and
// measures, one of each, the block list, and a suspended or banned member's own pages (/restricted). The screens lint
// blocks deep imports only inside src/screens, so this test reads the files outside it.
const redirect = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ redirect }));

const webSrc = path.join(process.cwd(), 'src');
const publicEntry = /^@\/screens\/(?:safety|support|account|auth|ui\/.+)$/;
const source = (file: string) => readFileSync(path.join(webSrc, file), 'utf8');

function productFiles(directory: string): string[] {
  return readdirSync(path.join(webSrc, directory), { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
    .map((entry) =>
      path.relative(webSrc, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'),
    )
    .filter((file) => !/\.(?:test|spec|stories)\.tsx?$/.test(file));
}
const importsOf = (file: string) =>
  [...source(file).matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)].map(([, specifier]) => specifier ?? '');

const controllers: Readonly<Record<string, string>> = {
  'app/account/records/reports/[id]/page.tsx': 'ReportDetailPageClient',
  'app/account/records/measures/[id]/page.tsx': 'MeasureDetailPageClient',
  'app/account/blocks/page.tsx': 'BlocksPageClient',
  'app/restricted/page.tsx': 'RestrictedPageClient',
  'app/restricted/withdrawal/page.tsx': 'WithdrawalRequestPageClient',
};

describe('the safety routes', () => {
  // The list stays while the member goes from one record to another, so its controller stands in the layout.
  it('draw the gated controller of the records in their layout', () => {
    expect(source('app/account/records/layout.tsx')).toContain("from '@/safety/RecordsLayout'");
    expect(source('safety/RecordsLayout.tsx')).toContain("from './RecordsPageClient'");
    expect(source('safety/RecordsPageClient.tsx')).toContain('<GatedPage');
  });

  it('draw a gated controller under the service notices', () => {
    for (const [file, controller] of Object.entries(controllers)) {
      expect([file, source(file)]).toEqual([
        file,
        expect.stringContaining(`from '@/safety/${controller}'`),
      ]);
      expect(source(`safety/${controller}.tsx`)).toContain('<GatedPage');
    }
    for (const directory of ['account/records', 'account/blocks', 'restricted']) {
      expect(source(`app/${directory}/layout.tsx`)).toContain('<ServiceNotices member>');
    }
  });

  it('send the address over one record to the record page', async () => {
    const pages = await Promise.all([
      import('./account/records/reports/page'),
      import('./account/records/measures/page'),
    ]);
    for (const { default: page } of pages) page();
    expect(redirect.mock.calls).toEqual([['/account/records'], ['/account/records']]);
  });

  it('reach the screens only through a public entry', () => {
    const imports = ['app/account/records', 'app/account/blocks', 'app/restricted', 'safety']
      .flatMap(productFiles)
      .flatMap(importsOf)
      .filter((specifier) => specifier.includes('screens'));
    expect(imports).toContain('@/screens/safety');
    expect(imports.filter((specifier) => !publicEntry.test(specifier))).toEqual([]);
  });
});
