import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// A poor connection has one notice and one way of asking again (fe.state.quiet-retry): the root layout draws the notice for
// every page, a page reads through usePageRead, and no page has a loop or a notice of its own.
const webSrc = join(process.cwd(), 'src');
const aside = /(?:^|\/)__(?:stories|tests)__\/|\.test\.tsx?$/;
const files = readdirSync(webSrc, { recursive: true, encoding: 'utf8' })
  .map((file) => relative(webSrc, join(webSrc, file)).replaceAll('\\', '/'))
  .filter((file) => /\.tsx?$/.test(file) && !aside.test(file));
const users = (what: RegExp) =>
  files.filter((file) => what.test(readFileSync(join(webSrc, file), 'utf8'))).sort();
const importOf = (module: string) => new RegExp(`from '(?:@/|[./]+/)(?:[^']+/)?${module}'`);

describe('the quiet retry', () => {
  it('has its notice in the root layout alone', () => {
    expect(users(importOf('ConnectionWatch'))).toEqual(['app/layout.tsx']);
    expect(users(/from '@\/screens\/ui\/connection'/)).toEqual(['connection/ConnectionWatch.tsx']);
  });

  it('runs for reads and the session check alone', () => {
    expect(users(importOf('untilConnected'))).toEqual([
      'auth/api/session-check.ts',
      'connection/ConnectionWatch.tsx',
      'connection/readUntilReached.ts',
    ]);
    expect(users(importOf('readUntilReached'))).toEqual([
      'auth/flows/reconsent/ReconsentPageClient.tsx',
      'hooks/usePageRead.ts',
    ]);
  });
});
