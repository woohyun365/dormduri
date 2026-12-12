import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// The error routes on the new screen layer (fe.comp.route-entry-import-guard): a screen (error.tsx) or the
// whole service (global-error.tsx) that could not load imports only the public entry of the error screens and
// renders that screen; the routes keep recording the error themselves (src/observability).
const read = (file: string) => readFileSync(path.join(process.cwd(), 'src', 'app', file), 'utf8');
const screenImports = (source: string) =>
  [...source.matchAll(/from\s+['"](@\/screens\/[^'"]*)['"]/g)].map(([, specifier]) => specifier);

describe('error route boundary', () => {
  it.each([
    ['error.tsx', 'route'],
    ['global-error.tsx', 'global'],
  ])('%s imports only the public entry of the error screens and draws its scope', (file, scope) => {
    const source = read(file);

    expect(screenImports(source)).toEqual(['@/screens/error']);
    expect(source).toMatch(new RegExp(`<ErrorScreen[^>]*scope="${scope}"`));
    expect(source).toContain('recordClientRuntimeError');
  });

  // The global error file replaces the root layout and does not get its styles (Next.js "Global Error"), so it
  // brings the global styles and font variables itself.
  it('brings the global styles and fonts to the global error document', () => {
    const source = read('global-error.tsx');

    expect(source).toContain("import './globals.css';");
    expect(source).toContain('fontVariablesClassName');
  });

  // Both files load with every page, each with its own copy of what it imports. next/link and next/image would add
  // their code to all of them (getImageProps alone 3.8KB gzip in each, measured 2026-12-12).
  it.each(['error.tsx', 'global-error.tsx'])(
    '%s reaches no module that brings next/link or next/image to every page',
    (file) => {
      expect(packagesReachedFrom(`app/${file}`)).not.toEqual(
        expect.arrayContaining([expect.stringMatching(/^next\/(?:link|image)$/)]),
      );
    },
  );

  it('finds next/image through the files a route imports', () => {
    // The not-found screen is drawn on the server, so it may use getImageProps.
    expect(packagesReachedFrom('app/not-found.tsx')).toContain('next/image');
  });
});

// The packages a file under src imports, itself or through the src files it imports. Type-only imports bring no code.
function packagesReachedFrom(entry: string): string[] {
  const src = path.join(process.cwd(), 'src');
  const packages = new Set<string>();
  const seen = new Set<string>();
  const queue = [path.join(src, entry)];
  for (let file = queue.pop(); file; file = queue.pop()) {
    if (seen.has(file)) continue;
    seen.add(file);
    const source = readFileSync(file, 'utf8');
    const statements = source.matchAll(
      /^(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/gm,
    );
    for (const [, specifier = ''] of statements) {
      const base = specifier.startsWith('@/')
        ? path.join(src, specifier.slice(2))
        : specifier.startsWith('.')
          ? path.join(path.dirname(file), specifier)
          : null;
      if (!base) {
        packages.add(specifier);
        continue;
      }
      const target = ['.ts', '.tsx', '/index.ts', '/index.tsx']
        .map((ending) => `${base}${ending}`)
        .find((candidate) => existsSync(candidate));
      if (target) queue.push(target);
    }
  }
  return [...packages];
}
