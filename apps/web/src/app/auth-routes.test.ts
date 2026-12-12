import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// The auth routes on the new screen layer (fe.comp.route-entry-import-guard): `/login`, `/signup`, `/password-reset`
// and `/account` hand the page to a controller in src/auth (the auth boundary test keeps that pair), and the route
// files and the auth controller reach the screens only through a feature's public entry (@/screens/auth,
// @/screens/account) or @/screens/ui. The screens lint blocks deep imports only inside src/screens, so this test reads
// the files outside it.
const webSrc = path.join(process.cwd(), 'src');
const nonProduct = /(?:^|\/)(?:__tests__|__stories__|stories)\/|\.(?:test|spec|stories)\.tsx?$/;

function productFiles(directory: string): string[] {
  return readdirSync(path.join(webSrc, directory), { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
    .map((entry) =>
      path.relative(webSrc, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'),
    )
    .filter((file) => !nonProduct.test(file))
    .sort();
}

function screensImports(file: string): string[] {
  const source = readFileSync(path.join(webSrc, file), 'utf8');
  return [
    ...source.matchAll(/(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)['"]([^'"]*screens[^'"]*)['"]/g),
  ].map(([, specifier]) => specifier ?? '');
}

const publicEntry = /^@\/screens\/(?:[a-z-]+|ui\/.+)$/;

describe('auth routes on the new screen layer', () => {
  it('finds deep, relative and public imports of the screens', () => {
    const sample = (specifier: string) => publicEntry.test(specifier);
    expect(sample('@/screens/auth')).toBe(true);
    expect(sample('@/screens/ui/form')).toBe(true);
    expect(sample('@/screens/auth/components/LoginScreen')).toBe(false);
    expect(sample('../../screens/auth')).toBe(false);
  });

  it('hands every auth route to its controller and loads the auth font in its layout', () => {
    const route = (file: string) => readFileSync(path.join(webSrc, 'app', file), 'utf8');

    expect(route('login/page.tsx')).toContain("from '@/auth/flows/login/LoginPageClient'");
    expect(route('signup/page.tsx')).toContain("from '@/auth/flows/signup/SignupPageClient'");
    expect(route('password-reset/page.tsx')).toContain(
      "from '@/auth/flows/password-reset/PasswordResetPageClient'",
    );
    expect(route('account/page.tsx')).toContain(
      "from '@/auth/flows/account-arrival/AccountArrivalPageClient'",
    );
    for (const layout of [
      'login/layout.tsx',
      'signup/layout.tsx',
      'password-reset/layout.tsx',
      'account/layout.tsx',
    ]) {
      expect([layout, route(layout)]).toEqual([
        layout,
        expect.stringContaining("import '@/styles/authFont';"),
      ]);
    }
  });

  it('imports the screens only through a public entry from the auth routes and the auth controller', () => {
    const files = [
      ...productFiles('app/login'),
      ...productFiles('app/signup'),
      ...productFiles('app/password-reset'),
      ...productFiles('app/account'),
      ...productFiles('auth'),
    ];
    // Positive control: the controllers that draw the new screens are read.
    expect(files).toEqual(
      expect.arrayContaining([
        'auth/flows/login/LoginPageClient.tsx',
        'auth/flows/signup/SignupPageClient.tsx',
        'auth/flows/password-reset/PasswordResetPageClient.tsx',
        'auth/flows/account-arrival/AccountArrivalPageClient.tsx',
        'auth/hooks/useRedirectIfAuthenticated.ts',
      ]),
    );
    const imports = files.flatMap((file) =>
      screensImports(file).map((specifier) => ({ file, specifier })),
    );
    expect(imports.map(({ file }) => file)).toEqual(
      expect.arrayContaining([
        'auth/flows/login/LoginPageClient.tsx',
        'auth/flows/signup/SignupPageClient.tsx',
        'auth/flows/password-reset/PasswordResetPageClient.tsx',
        'auth/flows/account-arrival/AccountArrivalPageClient.tsx',
      ]),
    );
    expect(imports.filter(({ specifier }) => !publicEntry.test(specifier))).toEqual([]);
  });
});
