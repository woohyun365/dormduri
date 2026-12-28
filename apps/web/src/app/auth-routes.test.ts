import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// The auth routes on the new screen layer (fe.comp.route-entry-import-guard): `/login`, `/signup`, `/password-reset`,
// `/find-email`, `/reconsent`, `/account` and `/account/{password,devices,delete}` hand the page to a controller in src/auth (the auth
// boundary test keeps that pair), and the route files and the auth controller reach the screens only through a
// feature's public entry (@/screens/auth and its flows', @/screens/account and its pages') or @/screens/ui. The screens
// lint blocks deep imports only inside src/screens, so this test reads the files outside it.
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

// The auth screens have one entry per flow beside the shared one, so a page loads the code of its own flow only.
const authFlowEntries = [
  'login',
  'signup',
  'password-reset',
  'find-email',
  'reconsent',
  'session-recovery',
] as const;
// The account screens likewise: the arrival screen in the shared entry, each account page in its own.
const accountPageEntries = ['password', 'devices', 'delete'] as const;
const publicEntry = new RegExp(
  `^@/screens/(?:[a-z-]+|auth/(?:${authFlowEntries.join('|')})|account/(?:${accountPageEntries.join('|')})|ui/.+)$`,
);

describe('auth routes on the new screen layer', () => {
  it('finds deep, relative and public imports of the screens', () => {
    const sample = (specifier: string) => publicEntry.test(specifier);
    expect(sample('@/screens/auth')).toBe(true);
    expect(sample('@/screens/auth/login')).toBe(true);
    expect(sample('@/screens/account/password')).toBe(true);
    expect(sample('@/screens/account/components/DevicesScreen')).toBe(false);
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
    expect(route('find-email/page.tsx')).toContain(
      "from '@/auth/flows/find-email/FindEmailPageClient'",
    );
    expect(route('reconsent/page.tsx')).toContain(
      "from '@/auth/flows/reconsent/ReconsentPageClient'",
    );
    expect(route('account/page.tsx')).toContain(
      "from '@/auth/flows/account-arrival/AccountArrivalPageClient'",
    );
    expect(route('account/password/page.tsx')).toContain(
      "from '@/auth/flows/account-password/AccountPasswordPageClient'",
    );
    expect(route('account/devices/page.tsx')).toContain(
      "from '@/auth/flows/account-devices/AccountDevicesPageClient'",
    );
    expect(route('account/delete/page.tsx')).toContain(
      "from '@/auth/flows/account-delete/AccountDeletePageClient'",
    );
    for (const layout of [
      'login/layout.tsx',
      'signup/layout.tsx',
      'password-reset/layout.tsx',
      'find-email/layout.tsx',
      'reconsent/layout.tsx',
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
      ...productFiles('app/find-email'),
      ...productFiles('app/reconsent'),
      ...productFiles('app/account'),
      ...productFiles('auth'),
    ];
    // Positive control: the controllers that draw the new screens are read.
    expect(files).toEqual(
      expect.arrayContaining([
        'auth/flows/login/LoginPageClient.tsx',
        'auth/flows/signup/SignupPageClient.tsx',
        'auth/flows/password-reset/PasswordResetPageClient.tsx',
        'auth/flows/find-email/FindEmailPageClient.tsx',
        'auth/flows/account-arrival/AccountArrivalPageClient.tsx',
        'auth/flows/reconsent/ReconsentPageClient.tsx',
        'auth/flows/account-password/AccountPasswordPageClient.tsx',
        'auth/flows/account-devices/AccountDevicesPageClient.tsx',
        'auth/flows/account-delete/AccountDeletePageClient.tsx',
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

  // What every auth page loads is the shared entry, the hooks and its own flow. A screen in the shared entry, or a flow
  // importing another flow's entry, would put that screen's code in the first scripts of every page (the login form
  // takes no input until they run).
  it('keeps the screens of one flow out of the code the other pages load', () => {
    const entry = (name: string) =>
      readFileSync(path.join(webSrc, 'screens', 'auth', `${name}.ts`), 'utf8');
    expect(entry('index')).not.toContain("from './components/");

    const flowOf: Readonly<Record<string, readonly string[]>> = {
      'auth/flows/login': ['login'],
      'auth/flows/signup': ['signup'],
      'auth/flows/password-reset': ['password-reset'],
      'auth/flows/find-email': ['find-email'],
      'auth/flows/account-arrival': ['session-recovery'],
      'auth/flows/reconsent': ['reconsent', 'session-recovery'],
      'auth/flows/account-password': ['session-recovery'],
      'auth/flows/account-devices': ['session-recovery'],
      'auth/flows/account-delete': ['session-recovery'],
      'auth/hooks': [],
    };
    const used = Object.keys(flowOf).map((directory) => [
      directory,
      [
        ...new Set(
          productFiles(directory)
            .flatMap(screensImports)
            .filter((specifier) => specifier.startsWith('@/screens/auth/'))
            .map((specifier) => specifier.slice('@/screens/auth/'.length)),
        ),
      ],
    ]);
    expect(Object.fromEntries(used)).toEqual(flowOf);
  });

  // Each account page imports its own account entry, so the arrival screen and the other account pages stay out of it.
  it('keeps the screens of one account page out of the code the other account pages load', () => {
    const index = readFileSync(path.join(webSrc, 'screens', 'account', 'index.ts'), 'utf8');
    // The shared entry draws only the arrival screen, and the frame and menu that every account page has.
    expect(index).toContain("from './components/ArrivalScreen'");
    expect(index).not.toMatch(
      /from '\.\/components\/(?!(?:ArrivalScreen|AccountFrame|AccountMenu)')/,
    );

    const pageOf: Readonly<Record<string, readonly string[]>> = {
      'auth/flows/account-arrival': [],
      'auth/flows/account-password': ['password'],
      'auth/flows/account-devices': ['devices'],
      'auth/flows/account-delete': ['delete'],
      'auth/flows/reconsent': [],
      'auth/hooks': [],
    };
    const used = Object.keys(pageOf).map((directory) => [
      directory,
      [
        ...new Set(
          productFiles(directory)
            .flatMap(screensImports)
            .filter((specifier) => specifier.startsWith('@/screens/account/'))
            .map((specifier) => specifier.slice('@/screens/account/'.length)),
        ),
      ],
    ]);
    expect(Object.fromEntries(used)).toEqual(pageOf);
  });
});
