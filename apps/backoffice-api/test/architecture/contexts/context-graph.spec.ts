import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  judgeContextGraph,
  misplacedPublicEntries,
  misplacedSpecifiers,
  packageImports,
  readContextGraph,
  readManifest,
  staleManifestEntries,
  unnameableFiles,
} from '@repo/eslint-config/context-graph';
import { describe, expect, it } from 'vitest';

// The judgement itself is tested in apps/api/test/architecture/contexts/context-graph.spec.ts, which both apps share.
const appRoot = process.cwd();
const FIX = 'pnpm --dir apps/backoffice-api context:specifiers가 고쳐 씁니다.';

describe('context graph of apps/backoffice-api', { timeout: 30_000 }, () => {
  const manifest = readManifest(appRoot);
  const graph = readContextGraph(appRoot, manifest);
  const { unowned, upward, nonPublic, restricted } = judgeContextGraph(manifest, graph);
  const misplaced = graph.files.flatMap((file) =>
    misplacedSpecifiers(appRoot, manifest, file, readFileSync(join(appRoot, file), 'utf8')).map(
      ({ specifier, expected }) => `${file}: ${specifier} -> ${expected}`,
    ),
  );

  it.each([
    ['파일로 풀리지 않는 import', graph.unresolved],
    ['어느 context에도 속하지 않는 src 파일', unowned],
    ['위 층 import', upward],
    ['다른 context의 공개 entry 밖 import', nonPublic],
    ['restrictions 위반', restricted],
    [`적는 방법이 다른 import. ${FIX}`, misplaced],
    ['다른 module의 # 이름과 겹치는 파일', unnameableFiles(manifest, graph.files)],
    ['가리키는 것이 없는 manifest 항목', staleManifestEntries(manifest, graph)],
    ['그 context의 module 이름으로 시작하지 않는 공개 entry', misplacedPublicEntries(manifest)],
  ])('has none: %s', (rule, lines) => {
    expect(lines, `${rule}\n${lines.join('\n')}\n(apps/backoffice-api/README.md 2절)`).toEqual([]);
  });

  it('declares the package imports the manifest stands for', () => {
    const { imports } = JSON.parse(readFileSync(join(appRoot, 'package.json'), 'utf8')) as {
      imports?: Record<string, unknown>;
    };

    expect(imports, FIX).toEqual(packageImports(manifest));
  });
});
