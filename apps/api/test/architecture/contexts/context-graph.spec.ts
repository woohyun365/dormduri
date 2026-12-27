import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  type ContextManifest,
  type ImportEdge,
  compareWithBaseline,
  contextSpecifier,
  judgeContextGraph,
  judgeFileImports,
  misplacedPublicEntries,
  misplacedSpecifiers,
  packageImports,
  readBaseline,
  readContextGraph,
  readImports,
  readManifest,
  readSpecifiers,
  shrinkBaseline,
  staleManifestEntries,
  unnameableFiles,
} from '@repo/eslint-config/context-graph';

const apiRoot = process.cwd();
const BASELINE_COMMAND = 'pnpm --dir apps/api context:baseline';
// Parsing every src/ and test/ file takes about a second alone and longer on a busy runner.
const GRAPH_TIMEOUT_MS = 30_000;

const report = (rule: string, fix: string, lines: readonly string[]) =>
  `${rule}\n${lines.join('\n')}\n고치는 방법: ${fix} (apps/api/README.md 9절)`;

describe('context graph of apps/api', { timeout: GRAPH_TIMEOUT_MS }, () => {
  const manifest = readManifest(apiRoot);
  const graph = readContextGraph(apiRoot, manifest);
  const findings = judgeContextGraph(manifest, graph);

  it('resolves every import inside the app to a file', () => {
    expect(
      graph.unresolved,
      report(
        '파일로 풀리지 않는 import입니다.',
        '있는 파일을 가리키게 고칩니다.',
        graph.unresolved,
      ),
    ).toEqual([]);
  });

  it('places every src file in one context, composition root or entry file', () => {
    expect(
      findings.unowned,
      report(
        '어느 context에도 속하지 않는 src 파일입니다.',
        '있는 module 폴더 안에 두거나, 새 최상위 module이면 context-manifest.json의 그 context modules에 한 줄을 더합니다.',
        findings.unowned,
      ),
    ).toEqual([]);
  });

  it('keeps imports of higher layers and non-public files to the baseline, and nothing else', () => {
    const { added, fixed } = compareWithBaseline(findings, readBaseline(apiRoot));

    expect(
      added,
      report(
        '새 위반입니다. upward는 위 층 import, nonPublic은 다른 context의 공개 entry 밖 import입니다.',
        '아래 context가 정한 port를 위 context가 구현하게 하거나 공개 entry를 거칩니다. 기준선에 더하지 않습니다.',
        added,
      ),
    ).toEqual([]);
    expect(
      fixed,
      report(
        '고친 위반이 기준선에 남아 있습니다.',
        `${BASELINE_COMMAND}를 실행하고 줄어든 파일을 commit합니다. 파일을 옮겼으면 그 줄의 경로만 고칩니다.`,
        fixed,
      ),
    ).toEqual([]);
  });

  it('follows the narrower restrictions of the manifest', () => {
    expect(
      findings.restricted,
      report(
        'context-manifest.json restrictions 위반입니다.',
        '줄 끝 문장이 가리키는 port나 owner로 바꿉니다. 기준선에는 적지 않습니다.',
        findings.restricted,
      ),
    ).toEqual([]);
  });

  it('writes imports between contexts as # specifiers and imports inside one context as relative paths', () => {
    const misplaced = graph.files.flatMap((file) =>
      misplacedSpecifiers(apiRoot, manifest, file, readFileSync(join(apiRoot, file), 'utf8')).map(
        ({ specifier, expected }) => `${file}: ${specifier} -> ${expected}`,
      ),
    );

    expect(
      misplaced,
      report(
        '적는 방법이 다른 import입니다.',
        'pnpm --dir apps/api context:specifiers가 고쳐 씁니다.',
        misplaced,
      ),
    ).toEqual([]);
  });

  it('shows a finding on the import itself, for the lint rule', () => {
    const text = [
      "import type { PrismaService } from '../../../platform/database/prisma.service.js';",
      "import type { ChatModule } from '#matching/chat/chat.module.js';",
      "import type { Missing } from '#platform/database/no-such-file.js';",
      "import type { AuthModule } from '../auth.module.js';",
    ].join('\n');
    const found = judgeFileImports(
      apiRoot,
      manifest,
      { upward: [], nonPublic: [] },
      'src/user/auth/sessions/example.ts',
      text,
    ).map(({ start, message }) => [text.slice(0, start).split('\n').length, message]);

    expect(found).toEqual([
      [1, "'#platform/database/prisma.service.js'로 적습니다."],
      [2, 'upward: user/auth/sessions/example.ts -> matching/chat/chat.module.ts'],
      [3, '파일로 풀리지 않습니다: #platform/database/no-such-file.js'],
    ]);
  });

  it('declares the package imports the manifest stands for', () => {
    const packageJson = JSON.parse(readFileSync(join(apiRoot, 'package.json'), 'utf8')) as {
      imports?: Record<string, unknown>;
    };

    expect(
      packageJson.imports,
      report(
        'package.json의 imports가 manifest와 다릅니다.',
        'pnpm --dir apps/api context:specifiers가 고쳐 씁니다.',
        [],
      ),
    ).toEqual(packageImports(manifest));
  });

  it('gives every file a # specifier of its own', () => {
    const unnameable = unnameableFiles(manifest, graph.files);

    expect(
      unnameable,
      report(
        '다른 module의 # 이름과 겹쳐 import로 가리킬 수 없는 파일입니다.',
        'context와 이름이 같은 module 아래 폴더에는 그 context의 다른 module 이름을 쓰지 않습니다.',
        unnameable,
      ),
    ).toEqual([]);
  });

  it('names only paths that exist in the manifest', () => {
    const stale = staleManifestEntries(manifest, graph);

    expect(
      stale,
      report(
        '가리키는 파일이나 이름이 없는 manifest 항목입니다.',
        '옮긴 경로나 바뀐 이름으로 고치거나 지웁니다. absent 항목이면 돌아온 것을 지웁니다.',
        stale,
      ),
    ).toEqual([]);
  });

  it('starts every public entry with a module of its context', () => {
    const misplaced = misplacedPublicEntries(manifest);

    expect(
      misplaced,
      report(
        '그 context의 module 이름으로 시작하지 않는 공개 entry입니다.',
        'modules의 이름으로 시작하는 glob으로 적습니다.',
        misplaced,
      ),
    ).toEqual([]);
  });
});

describe('context graph judgement', () => {
  const manifest: ContextManifest = {
    contexts: [
      { name: 'base', modules: { kernel: 'kernel' }, public: ['kernel/open/**'] },
      {
        name: 'middle',
        modules: { owner: 'owner', reader: 'middle/reader' },
        public: ['reader/index.ts'],
      },
      { name: 'top', modules: { feature: 'feature' }, public: [] },
    ],
    entryFiles: ['main.ts'],
    compositionRoots: ['app.module.ts', 'kernel/composition/**'],
    restrictions: [
      { id: 'order', from: ['owner/**'], to: ['reader/**'], message: 'owner stays below reader.' },
      {
        id: 'port',
        from: ['**'],
        except: ['owner/**'],
        to: ['kernel/open/vault/**'],
        allow: ['kernel/open/vault/contract.ts'],
        message: 'Only owner opens the vault.',
      },
      {
        id: 'name',
        from: ['feature/**'],
        to: ['reader/**'],
        names: ['secret*'],
        message: 'feature does not read secrets.',
      },
      {
        id: 'closed',
        fromContext: 'middle',
        except: ['reader/**'],
        to: ['owner/internal/**'],
        message: 'Modules of middle stay out of owner internals.',
      },
    ],
    testSupport: { key: '#api-test/', roots: ['test/integration/_support/', 'test/support/'] },
    specifierRule: false,
  };
  const edge = (source: string, target: string, names: string[] = ['value']): ImportEdge => ({
    source: `src/${source}`,
    target: `src/${target}`,
    names,
  });
  const judge = (...edges: ImportEdge[]) => judgeContextGraph(manifest, { files: [], edges });

  it('reports a src file outside every context and leaves test files out', () => {
    const files = [
      'src/main.ts',
      'src/app.module.ts',
      'src/kernel/open/clock.ts',
      'src/middle/reader/index.ts',
      'src/middle/stray.ts',
      'src/stray.ts',
      'test/stray.spec.ts',
    ];

    expect(judgeContextGraph(manifest, { files, edges: [] }).unowned).toEqual([
      'middle/stray.ts',
      'stray.ts',
    ]);
  });

  it('reports an import of a higher layer, also of its public entry', () => {
    const { upward, nonPublic } = judge(
      edge('kernel/open/clock.ts', 'middle/reader/index.ts'),
      edge('owner/owner.ts', 'app.module.ts'),
      edge('feature/feature.ts', 'middle/reader/index.ts'),
      edge('middle/reader/index.ts', 'owner/owner.ts'),
    );

    expect(upward).toEqual([
      'kernel/open/clock.ts -> middle/reader/index.ts',
      'owner/owner.ts -> app.module.ts',
    ]);
    expect(nonPublic).toEqual([]);
  });

  it('reports an import of another context past its public entries', () => {
    const { upward, nonPublic } = judge(
      edge('feature/feature.ts', 'owner/owner.ts'),
      edge('feature/feature.ts', 'middle/reader/index.ts'),
      edge('feature/feature.ts', 'feature/part.ts'),
    );

    expect(upward).toEqual([]);
    expect(nonPublic).toEqual(['feature/feature.ts -> owner/owner.ts']);
  });

  it('lets composition roots and entry files assemble every context but not pass a restriction', () => {
    const { upward, nonPublic, restricted } = judge(
      edge('main.ts', 'app.module.ts'),
      edge('app.module.ts', 'owner/owner.ts'),
      edge('kernel/composition/registry.ts', 'feature/feature.ts'),
      edge('app.module.ts', 'kernel/open/vault/vault.ts'),
    );

    expect([...upward, ...nonPublic]).toEqual([]);
    expect(restricted).toEqual([
      'app.module.ts -> kernel/open/vault/vault.ts (port: Only owner opens the vault.)',
    ]);
  });

  it('reports the module order inside one context', () => {
    expect(
      judge(
        edge('owner/owner.ts', 'middle/reader/index.ts'),
        edge('middle/reader/index.ts', 'owner/owner.ts'),
      ).restricted,
    ).toEqual(['owner/owner.ts -> middle/reader/index.ts (order: owner stays below reader.)']);
  });

  it('reports a source outside the allowed list and keeps the allowed target open', () => {
    expect(
      judge(
        edge('feature/feature.ts', 'kernel/open/vault/vault.ts'),
        edge('feature/feature.ts', 'kernel/open/vault/contract.ts'),
        edge('owner/owner.ts', 'kernel/open/vault/vault.ts'),
      ).restricted,
    ).toEqual([
      'feature/feature.ts -> kernel/open/vault/vault.ts (port: Only owner opens the vault.)',
    ]);
  });

  it('reports a restricted name, also when every name is imported', () => {
    const line =
      'feature/feature.ts -> middle/reader/index.ts (name: feature does not read secrets.)';
    const named = (names: string[]) =>
      judge(edge('feature/feature.ts', 'middle/reader/index.ts', names)).restricted;

    expect(named(['secretValue'])).toEqual([line]);
    expect(named(['*'])).toEqual([line]);
    expect(named(['value'])).toEqual([]);
    expect(named([])).toEqual([]);
  });

  it('applies a context restriction to a module added to that context later', () => {
    const [base, middle, top] = manifest.contexts;
    const extended = {
      ...manifest,
      contexts: [base!, { ...middle!, modules: { ...middle!.modules, added: 'added' } }, top!],
    };
    const edges = [
      edge('added/added.ts', 'owner/internal/store.ts'),
      edge('middle/reader/index.ts', 'owner/internal/store.ts'),
    ];

    expect(judgeContextGraph(extended, { files: [], edges }).restricted).toEqual([
      'added/added.ts -> owner/internal/store.ts (closed: Modules of middle stay out of owner internals.)',
    ]);
  });

  it('keeps a module added to a context out of the reach of a listed source', () => {
    const [base, middle, top] = manifest.contexts;
    const extended: ContextManifest = {
      ...manifest,
      contexts: [base!, { ...middle!, modules: { ...middle!.modules, added: 'added' } }, top!],
      restrictions: [
        {
          id: 'above',
          from: ['owner/**'],
          toContext: 'middle',
          allow: ['owner/**', 'reader/**'],
          message: 'Modules added later sit above owner.',
        },
      ],
    };
    const edges = [
      edge('owner/owner.ts', 'added/added.ts'),
      edge('owner/owner.ts', 'middle/reader/index.ts'),
      edge('middle/reader/index.ts', 'added/added.ts'),
    ];

    expect(judgeContextGraph(extended, { files: [], edges }).restricted).toEqual([
      'owner/owner.ts -> added/added.ts (above: Modules added later sit above owner.)',
    ]);
  });

  it('reports a public entry that does not start with a module of its context', () => {
    const [base, middle, top] = manifest.contexts;
    const wide = { ...middle!, public: ['reader/index.ts', '*/*.module.ts', 'feature/index.ts'] };

    expect(misplacedPublicEntries(manifest)).toEqual([]);
    expect(misplacedPublicEntries({ ...manifest, contexts: [base!, wide, top!] })).toEqual([
      '*/*.module.ts',
      'feature/index.ts',
    ]);
  });

  it('reads imports, re-exports, literal dynamic imports and import types with their original names', () => {
    const text = [
      "import main, { a as b } from './named.js';",
      "import * as all from './all.js';",
      "import './side-effect.js';",
      "export { c as d } from './re-export.js';",
      "export * from './re-export-all.js';",
      "const lazy = import('./dynamic.js');",
      "type T = import('./type.js').T;",
      'const computed = import(name);',
      "const text = './not-an-import.js';",
    ].join('\n');

    expect(readImports('sample.ts', text)).toEqual([
      { specifier: './named.js', names: ['default', 'a'] },
      { specifier: './all.js', names: ['*'] },
      { specifier: './side-effect.js', names: [] },
      { specifier: './re-export.js', names: ['c'] },
      { specifier: './re-export-all.js', names: ['*'] },
      { specifier: './dynamic.js', names: [] },
      { specifier: './type.js', names: [] },
    ]);
  });

  it('reads the module argument of a mock as a specifier but not as an import', () => {
    const text =
      "vi.mock('./mocked.js', () => ({}));\nawait vi.importActual<object>('./actual.js');";

    expect(readImports('sample.spec.ts', text)).toEqual([]);
    expect(
      readSpecifiers('sample.spec.ts', text).map(({ start, end }) => text.slice(start, end)),
    ).toEqual(["'./mocked.js'", "'./actual.js'"]);
  });

  it('reads a path kept in a variable as a specifier text, once and in text order', () => {
    const text = [
      "const path = '../src/owner/b.js';",
      'const lazy = import(path);',
      "await vi.importActual<typeof import('./type.js')>('./actual.js');",
      "const other = ['../data.json', '#fff', './folder/', '@scope/package/file.js'];",
    ].join('\n');

    expect(readImports('sample.ts', text)).toEqual([{ specifier: './type.js', names: [] }]);
    expect(
      readSpecifiers('sample.ts', text).map(({ specifier, kind }) => [specifier, kind]),
    ).toEqual([
      ['../src/owner/b.js', 'text'],
      ['./type.js', 'import'],
      ['./actual.js', 'mock'],
    ]);
  });

  it('writes a path kept in a variable like an import, and leaves one that names no file', () => {
    const text = [
      "const path = '../../../../src/matching/chat/chat.module.js';",
      "const sample = './no-such-file.js';",
    ].join('\n');

    expect(
      misplacedSpecifiers(
        apiRoot,
        readManifest(apiRoot),
        'test/integration/matching/chat/a.ts',
        text,
      ).map(({ expected }) => expected),
    ).toEqual(['#matching/chat/chat.module.js']);
  });

  it('reports a file whose specifier names another module', () => {
    const shell = { name: 'shell', modules: { shell: 'shell', config: 'config' }, public: [] };
    const files = ['src/shell/config/a.ts', 'src/shell/http/a.ts', 'src/config/a.ts'];

    expect(unnameableFiles({ ...manifest, contexts: [shell] }, files)).toEqual([
      'src/shell/config/a.ts',
    ]);
  });

  it.each([
    ['another context', 'src/feature/a.ts', 'src/owner/b.ts', '#middle/owner/b.js'],
    [
      'a module kept in another directory',
      'src/feature/a.ts',
      'src/middle/reader/deep/b.ts',
      '#middle/reader/deep/b.js',
    ],
    ['a module named after its context', 'src/feature/a.ts', 'src/old-shell/b.ts', '#shell/b.js'],
    ['a context from the app layer', 'src/app.module.ts', 'src/feature/b.ts', '#top/feature/b.js'],
    [
      'a context from a test',
      'test/integration/a.spec.ts',
      'src/feature/b.ts',
      '#top/feature/b.js',
    ],
    [
      'test support from a test',
      'test/integration/a.spec.ts',
      'test/support/b.ts',
      '#api-test/support/b.js',
    ],
    ['the same context', 'src/owner/a.ts', 'src/middle/reader/b.ts', undefined],
    ['the app layer', 'src/feature/a.ts', 'src/app.module.ts', undefined],
    ['test support from test support', 'test/support/a.ts', 'test/support/b.ts', undefined],
  ])('writes an import of %s', (_, source, target, expected) => {
    const shell = { name: 'shell', modules: { shell: 'old-shell' }, public: [] };

    expect(
      contextSpecifier({ ...manifest, contexts: [...manifest.contexts, shell] }, source, target),
    ).toBe(expected);
  });

  it('reports manifest entries that name no file, and restricted names nobody imports', () => {
    const files = [
      'src/main.ts',
      'src/app.module.ts',
      'src/kernel/composition/registry.ts',
      'src/kernel/open/vault/contract.ts',
      'src/owner/owner.ts',
      'src/owner/internal/store.ts',
      'src/middle/reader/index.ts',
      'src/feature/feature.ts',
    ];

    const edges = [edge('middle/reader/index.ts', 'middle/reader/secret.ts', ['secretValue'])];
    const without = (path: string) => files.filter((file) => file !== path);

    expect(staleManifestEntries(manifest, { files, edges })).toEqual([]);
    expect(
      staleManifestEntries(manifest, { files: without('src/middle/reader/index.ts'), edges }),
    ).toEqual(['reader/**', 'reader/index.ts']);
    expect(
      staleManifestEntries(manifest, { files: without('src/owner/internal/store.ts'), edges }),
    ).toEqual(['owner/internal/**']);
    expect(staleManifestEntries(manifest, { files, edges: [] })).toEqual(['name: secret*']);
  });

  it('reports a restriction that names a context the manifest does not have', () => {
    const renamed: ContextManifest = {
      ...manifest,
      restrictions: [
        { id: 'from', fromContext: 'centre', to: ['owner/**'], message: 'gone' },
        { id: 'to', from: ['owner/**'], toContext: 'summit', message: 'gone' },
        { id: 'kept', fromContext: 'middle', toContext: 'top', message: 'kept' },
      ],
    };
    const files = [
      'src/main.ts',
      'src/app.module.ts',
      'src/kernel/composition/registry.ts',
      'src/kernel/open/clock.ts',
      'src/owner/owner.ts',
      'src/middle/reader/index.ts',
      'src/feature/feature.ts',
    ];

    expect(staleManifestEntries(renamed, { files, edges: [] })).toEqual([
      'from: context centre',
      'to: context summit',
    ]);
  });

  it('reports a restriction marked absent once its target is there', () => {
    const [order, port, name, closed] = manifest.restrictions;
    const absent = {
      ...manifest,
      restrictions: [
        order!,
        port!,
        { ...name!, absent: true },
        { ...closed!, to: ['owner/gone/**'], absent: true },
      ],
    };
    const files = [
      'src/main.ts',
      'src/app.module.ts',
      'src/kernel/composition/registry.ts',
      'src/kernel/open/vault/contract.ts',
      'src/owner/owner.ts',
      'src/middle/reader/index.ts',
      'src/feature/feature.ts',
    ];

    expect(staleManifestEntries(absent, { files, edges: [] })).toEqual([]);
    expect(
      staleManifestEntries(absent, {
        files: [...files, 'src/owner/gone/again.ts'],
        edges: [edge('middle/reader/index.ts', 'middle/reader/secret.ts', ['secretValue'])],
      }),
    ).toEqual(['name: secret* (absent)', 'closed: owner/gone/** (absent)']);
  });

  describe.each([
    ['listed after it', { shell: 'shell', probe: 'shell/probe' }],
    ['listed before it', { probe: 'shell/probe', shell: 'shell' }],
  ])('with a module inside the directory of another one, %s', (_, modules) => {
    const nested: ContextManifest = {
      ...manifest,
      contexts: [
        { name: 'shell', modules, public: ['shell/**', 'probe/index.ts'] },
        manifest.contexts[2]!,
      ],
      restrictions: [
        { id: 'order', from: ['shell/**'], to: ['probe/**'], message: 'shell stays below probe.' },
      ],
    };

    it('gives a file to the deepest module, and a glob only the files of its own module', () => {
      const { nonPublic, restricted } = judgeContextGraph(nested, {
        files: [],
        edges: [
          edge('feature/feature.ts', 'shell/http/a.ts'),
          edge('feature/feature.ts', 'shell/probe/index.ts'),
          edge('feature/feature.ts', 'shell/probe/store.ts'),
          edge('shell/http/a.ts', 'shell/probe/store.ts'),
          edge('shell/probe/index.ts', 'shell/probe/store.ts'),
          edge('shell/probe/index.ts', 'shell/http/a.ts'),
        ],
      });

      expect(nonPublic).toEqual(['feature/feature.ts -> shell/probe/store.ts']);
      expect(restricted).toEqual([
        'shell/http/a.ts -> shell/probe/store.ts (order: shell stays below probe.)',
      ]);
    });

    it('needs one package import for the whole context', () => {
      const keys = Object.keys(packageImports({ ...nested, specifierRule: true })!);

      expect(keys).toEqual(['#shell/*.js', '#top/feature/*.js', '#api-test/*.js']);
    });
  });

  it('builds one package import per module once the specifier rule is on', () => {
    expect(packageImports(manifest)).toBeUndefined();
    expect(packageImports({ ...manifest, specifierRule: true })).toMatchObject({
      '#middle/reader/*.js': {
        'dormduri-source': './src/middle/reader/*.ts',
        default: './dist/middle/reader/*.js',
      },
      '#api-test/*.js': { 'dormduri-source': './test/*.ts' },
    });
  });

  it('removes fixed baseline lines and refuses to take a new one', () => {
    const baseline = { upward: ['a -> b', 'c -> d'], nonPublic: ['e -> f'] };

    expect(compareWithBaseline({ upward: ['a -> b', 'g -> h'], nonPublic: [] }, baseline)).toEqual({
      added: ['upward: g -> h'],
      fixed: ['upward: c -> d', 'nonPublic: e -> f'],
    });
    expect(shrinkBaseline({ upward: ['a -> b'], nonPublic: ['e -> f'] }, baseline)).toEqual({
      upward: ['a -> b'],
      nonPublic: ['e -> f'],
    });
    expect(
      shrinkBaseline({ upward: ['a -> b', 'g -> h'], nonPublic: [] }, baseline),
    ).toBeUndefined();
  });
});
