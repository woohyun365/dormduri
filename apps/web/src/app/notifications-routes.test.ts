import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// The notification inbox's route on the new screen layer (fe.comp.route-entry-import-guard), and what the root layout
// loads for it. The screens lint blocks deep imports only inside src/screens, so this test reads the files outside it.
const webSrc = path.join(process.cwd(), 'src');
const publicEntry = /^@\/screens\/(?:notifications|account|auth|auth\/session-recovery|ui\/.+)$/;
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

describe('the notification inbox route', () => {
  it('draws the gated controller in the auth font', () => {
    expect(source('app/notifications/page.tsx')).toContain(
      "from '@/notifications/NotificationsPageClient'",
    );
    expect(source('app/notifications/layout.tsx')).toContain("import '@/styles/authFont';");
    expect(source('notifications/NotificationsPageClient.tsx')).toContain('<GatedPage');
  });

  // A cookie or header read here would draw the inbox on the server for every member's every visit. What a suspended
  // member's first draw needs from a cookie is Proxy's (src/proxy.ts).
  it('reads nothing of the request, so the build draws it once', () => {
    const imports = productFiles('app/notifications').flatMap(importsOf);
    expect(imports).not.toContain('next/headers');
    expect(imports).not.toContain('@/auth/RestrictedMark');
  });

  it('reaches the screens only through a public entry', () => {
    const imports = [...productFiles('app/notifications'), ...productFiles('notifications')]
      .flatMap(importsOf)
      .filter((specifier) => specifier.includes('screens'));
    expect(imports).toContain('@/screens/notifications');
    expect(imports.filter((specifier) => !publicEntry.test(specifier))).toEqual([]);
  });

  // Every page of the app carries the root layout, the landing included, so the feed, its contract and the websocket
  // client come only with the dynamic import.
  it('keeps the feed, the window under the bell and the websocket client out of the root layout', () => {
    expect(importsOf('app/layout.tsx')).toContain('@/notifications/NotificationFeedProvider');
    const provider = 'notifications/NotificationFeedProvider.tsx';
    expect(importsOf(provider)).toEqual([
      'react',
      '@/screens/ui/nav/notificationWindow',
      './feed/notificationFeed',
    ]);
    expect(source(provider)).toContain("import('./NotificationWindow')");
    expect(importsOf('screens/ui/nav/notificationWindow.ts')).toEqual(['react']);
    expect(source(provider)).toContain(
      "import type { NotificationFeed } from './feed/notificationFeed'",
    );
    expect(source(provider)).toContain("import('./feed/notificationFeed')");
    const socketUsers = productFiles('.').filter((file) =>
      importsOf(file).includes('socket.io-client'),
    );
    expect(socketUsers).toEqual(['realtime/realtimeConnection.ts']);
  });
});
