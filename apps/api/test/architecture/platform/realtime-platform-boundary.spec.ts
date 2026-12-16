import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const apiRoot = process.cwd();
const srcRoot = join(apiRoot, 'src');
const realtimeRoot = join(srcRoot, 'realtime');
const productDomainRoots = ['chat', 'matches', 'notifications', 'auth'];
const allowedOutsideRoots = ['config', 'platform'];

function listProductionSources(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return listProductionSources(path);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts') ? [path] : [];
  });
}

function readRelativeImports(path: string): string[] {
  const source = readFileSync(path, 'utf8');
  // Static `from`, side-effect `import '...'` and dynamic `import('...')` specifiers.
  const specifiers = [
    ...source.matchAll(/(?:\bfrom\s+|\bimport\s+|\bimport\(\s*)['"](\.[^'"]+)['"]/gu),
  ].map((match) => match[1]!);
  return specifiers.map((specifier) => relative(srcRoot, resolve(dirname(path), specifier)));
}

describe('realtime platform boundary', () => {
  const sources = listProductionSources(realtimeRoot);
  const outsideImports = sources.flatMap((path) =>
    readRelativeImports(path)
      .filter((target) => !target.startsWith('realtime/'))
      .map((target) => ({ from: relative(srcRoot, path), target })),
  );

  it('reads production sources from the realtime platform tree', () => {
    expect(sources.length).toBeGreaterThan(0);
    expect(outsideImports.length).toBeGreaterThan(0);
  });

  it('keeps realtime platform code independent from product domains', () => {
    const domainImports = outsideImports.filter(({ target }) =>
      productDomainRoots.some((root) => target === root || target.startsWith(`${root}/`)),
    );

    expect(domainImports).toEqual([]);
  });

  it('limits realtime platform dependencies outside its tree to config and platform', () => {
    const outsideRoots = [
      ...new Set(outsideImports.map(({ target }) => target.split('/')[0])),
    ].sort();

    expect(outsideRoots).toEqual(allowedOutsideRoots);
  });
});
