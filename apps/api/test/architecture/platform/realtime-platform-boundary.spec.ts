import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

import { importedPaths, readManifest } from '../contexts/context-graph.support.js';

const apiRoot = process.cwd();
const srcRoot = join(apiRoot, 'src');
const realtimeRoot = join(srcRoot, 'platform/realtime');
const productDomainRoots = [
  'matching/chat',
  'matching/matches',
  'engagement/notifications',
  'user/auth',
];
const allowedOutsideRoots = ['platform', 'platform/config'];

function listProductionSources(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return listProductionSources(path);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts') ? [path] : [];
  });
}

const manifest = readManifest(apiRoot);

// Static, side-effect and dynamic imports of app files, relative and `#` ones alike.
function readAppImports(path: string, source = readFileSync(path, 'utf8')): string[] {
  return importedPaths(manifest, relative(apiRoot, path), source).map((target) =>
    relative('src', target),
  );
}

// The platform folder also holds modules of their own; an import of one is not an import of platform itself.
function outsideRoot(target: string): string {
  return /^platform\/(?:background-jobs|config|health)(?=\/)|^[^/]+/u.exec(target)![0];
}

describe('realtime platform boundary', () => {
  const sources = listProductionSources(realtimeRoot);
  const outsideImports = sources.flatMap((path) =>
    readAppImports(path)
      .filter((target) => !target.startsWith('platform/realtime/'))
      .map((target) => ({ from: relative(srcRoot, path), target })),
  );

  it('reads production sources from the realtime platform tree', () => {
    expect(sources.length).toBeGreaterThan(0);
    expect(outsideImports.length).toBeGreaterThan(0);
  });

  it.each([
    "import { ChatModule } from '#matching/chat/chat.module.js';",
    "import { ChatModule } from '../../matching/chat/chat.module.js';",
  ])('sees an import of a product domain in either form: %s', (source) => {
    expect(readAppImports(join(realtimeRoot, 'realtime.module.ts'), source)).toEqual([
      'matching/chat/chat.module.js',
    ]);
  });

  it('keeps realtime platform code independent from product domains', () => {
    const domainImports = outsideImports.filter(({ target }) =>
      productDomainRoots.some((root) => target === root || target.startsWith(`${root}/`)),
    );

    expect(domainImports).toEqual([]);
  });

  it('limits realtime platform dependencies outside its tree to config and platform', () => {
    const outsideRoots = [
      ...new Set(outsideImports.map(({ target }) => outsideRoot(target))),
    ].sort();

    expect(outsideRoots).toEqual(allowedOutsideRoots);
  });
});
