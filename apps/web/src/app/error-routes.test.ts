import { readFileSync } from 'node:fs';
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
});
