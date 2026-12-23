import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

// The page controllers of the service screens share their hooks through src/hooks and src/components, not through each
// other. What one feature owns for the others (the unread count, the notice record a logout stops) has its hook there
// too.
const webSrc = path.join(process.cwd(), 'src');
const features = ['notices', 'notifications', 'settings', 'support'];
const controllerFiles = features.flatMap((feature) =>
  readdirSync(path.join(webSrc, feature), { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
    .map((file) => path.join(feature, file)),
);

/** The files under src that the source imports, by an alias or a relative path, statically or not. */
function importedFrom(file: string, source: string): string[] {
  return [...source.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"]+)['"]/g)].flatMap(
    ([, specifier = '']) => {
      if (specifier.startsWith('@/')) return [specifier.slice(2)];
      if (specifier.startsWith('.')) return [path.join(path.dirname(file), specifier)];
      return [];
    },
  );
}

const crossesFeatures = (file: string, imported: string) => {
  const target = imported.split(path.sep)[0] ?? '';
  return features.includes(target) && target !== file.split(path.sep)[0];
};

it('reads aliased, relative and dynamic imports', () => {
  const source = [
    "import { a } from '@/support/hooks/a';",
    "import '../notices/b';",
    "const c = () => import('@/notifications/c');",
    "export { d } from './d';",
    "import { z } from 'zod';",
  ].join('\n');
  const imported = importedFrom('settings/Page.tsx', source);

  expect(imported).toEqual(['support/hooks/a', 'notices/b', 'notifications/c', 'settings/d']);
  expect(imported.filter((target) => crossesFeatures('settings/Page.tsx', target))).toEqual([
    'support/hooks/a',
    'notices/b',
    'notifications/c',
  ]);
});

it('keeps the page controllers out of each other', () => {
  expect(controllerFiles).toContain(path.join('settings', 'SettingsPageClient.tsx'));
  const crossing = controllerFiles.flatMap((file) =>
    importedFrom(file, readFileSync(path.join(webSrc, file), 'utf8'))
      .filter((imported) => crossesFeatures(file, imported))
      .map((imported) => `${file} -> ${imported}`),
  );
  expect(crossing).toEqual([]);
});
