import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import test from 'node:test';

import { blockMap } from '../../../agents/common/plan-impact-blocks.mjs';
import {
  expandLines,
  globMatch,
  main,
  runImpact,
  unicodeRegExp,
} from '../../../agents/common/plan-impact.mjs';

const repoRoot = resolve(import.meta.dirname, '../../../..');
const temporary = [];
test.after(() => temporary.forEach((path) => rmSync(path, { recursive: true, force: true })));

const BASE_FILES = {
  'docs/guide.md': '# Guide\n\nUse the Sol model here.\n\n## Details\n\nNothing else.\n',
  'scripts/tool.mjs':
    "// Tool\nimport { x } from './lib.mjs';\n\nexport function run() {\n  return 'Sol' + x;\n}\n\n// trailing note\n",
  'scripts/lib.mjs': 'export const x = 1;\n',
  'other/product.mjs': "export const label = 'Sol';\n",
};

const BASE_SPEC = {
  'impact.json': JSON.stringify({
    classes: ['A', 'B', 'NONE'],
    passiveClasses: ['NONE'],
    otherOwnerClasses: [],
    blockClasses: ['A', 'B'],
    universe: ['docs/**', 'scripts/**'],
    blockFiles: { extensions: ['mjs', 'md'], names: [] },
    importTargets: ['scripts/lib.mjs'],
    linkTargets: [],
  }),
  'patterns.tsv': 'model\t\\bSol\\b\n',
  'file-rules.tsv': '# glob\tclass\treason\nother/**\tNONE\tproduct wording\n',
  'rows/L1.tsv':
    'docs/guide.md:3\tA\tguide names the model\nscripts/tool.mjs:2\tB\timport of the target module\nscripts/tool.mjs:5\tA\treturn value\n',
  'contract-targets.tsv': 'docs/guide.md#Details\tB\tblocks\tdetails section\n',
  'consumers.tsv': '',
  'regression.tsv': '# Lane review\nscripts/tool.mjs\t5\tA\tcited line\n',
};

function writeTree(root, files, { crlf = false } = {}) {
  for (const [path, text] of Object.entries(files)) {
    const target = resolve(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, crlf ? text.replaceAll('\n', '\r\n') : text);
  }
}

function fixture({ files = {}, spec = {}, crlf = false } = {}) {
  const root = mkdtempSync(resolve(tmpdir(), 'plan-impact-'));
  temporary.push(root);
  const repo = resolve(root, 'repo');
  const specDirectory = resolve(root, 'spec');
  writeTree(repo, { ...BASE_FILES, ...files }, { crlf });
  writeTree(
    specDirectory,
    Object.fromEntries(Object.entries({ ...BASE_SPEC, ...spec }).filter(([, v]) => v !== null)),
    {
      crlf,
    },
  );
  execFileSync('git', ['init', '-q'], { cwd: repo });
  execFileSync('git', ['add', '-A'], { cwd: repo });
  return { repo, specDirectory, root };
}

function problems(options) {
  const { repo, specDirectory } = fixture(options);
  return runImpact({ root: repo, specDirectory }).problems;
}

test('a fully classified fixture passes every line, block and regression check', () => {
  const { repo, specDirectory } = fixture();
  const result = runImpact({ root: repo, specDirectory });
  assert.deepEqual(result.problems, []);
  assert.deepEqual(
    {
      keys: result.summary.scan.keys,
      patterns: result.summary.scan.patterns,
      imports: result.summary.scan.imports,
    },
    { keys: 4, patterns: 3, imports: 1 },
  );
  assert.deepEqual(result.summary.lines.sources, { scan: 4, semantic: 0, parent: 0 });
  assert.deepEqual(result.summary.blocks.perPr, {
    A: { blocks: 2, files: 2 },
    B: { blocks: 2, files: 2 },
  });
  assert.deepEqual(result.summary.regression, {
    covered: 1,
    notCovered: 0,
    errors: 0,
    sections: [{ title: 'Lane review', lines: 1, coveredByRowsAlone: 1 }],
  });
});

test('a scanned line without a row, rule or override is unclassified', () => {
  assert.deepEqual(
    problems({
      files: {
        'docs/guide.md':
          '# Guide\n\nUse the Sol model here.\n\nSol again.\n\n## Details\n\nNothing else.\n',
      },
    }).filter((p) => p.startsWith('UNCLASSIFIED')),
    ['UNCLASSIFIED docs/guide.md:5'],
  );
});

test('a row for a line the scan no longer finds is stale', () => {
  const rows = `${BASE_SPEC['rows/L1.tsv']}docs/guide.md:7\tA\told hit\n`;
  assert.deepEqual(problems({ spec: { 'rows/L1.tsv': rows } }), ['STALE docs/guide.md:7']);
});

test('a pattern without hits is reported as dead', () => {
  assert.deepEqual(
    problems({ spec: { 'patterns.tsv': `${BASE_SPEC['patterns.tsv']}retired\t\\bLuna\\b\n` } }),
    ['DEAD PATTERN retired'],
  );
});

test('an additional row that disagrees with a scanned class needs a Parent override', () => {
  const additional = { 'additional/L2.tsv': 'docs/guide.md:3\tB\tsemantic review says B\n' };
  assert.deepEqual(problems({ spec: additional }), [
    'ERROR unadjudicated conflict docs/guide.md:3: scan A vs additional B',
  ]);
  assert.deepEqual(
    problems({ spec: { ...additional, 'overrides.tsv': 'docs/guide.md:3\tA+B\tParent: both\n' } }),
    [],
  );
});

test('additional rows expand line ranges and add semantic rows for unscanned lines', () => {
  const { repo, specDirectory } = fixture({
    spec: { 'additional/L2.tsv': 'scripts/tool.mjs:4-5,6\tA\tfunction body\n' },
  });
  const result = runImpact({ root: repo, specDirectory });
  assert.deepEqual(result.problems, []);
  assert.deepEqual(
    result.lines.rows.filter((row) => row.source === 'semantic').map((row) => row.key),
    ['scripts/tool.mjs:4', 'scripts/tool.mjs:6'],
  );
});

test('an override must point at an existing line', () => {
  assert.deepEqual(problems({ spec: { 'overrides.tsv': 'docs/guide.md:99\tA\tno such line\n' } }), [
    'ERROR override points to no line: docs/guide.md:99',
  ]);
});

test('rows without three cells and additional keys without path:lines are malformed', () => {
  const rows = BASE_SPEC['rows/L1.tsv'];
  assert.deepEqual(problems({ spec: { 'rows/L1.tsv': `${rows}docs/guide.md:3\tA\n` } }), [
    'ERROR L1.tsv:4 malformed',
  ]);
  assert.deepEqual(problems({ spec: { 'rows/L1.tsv': `${rows}docs/guide.md:3\tA\tx\textra\n` } }), [
    'ERROR L1.tsv:4 malformed',
  ]);
  assert.deepEqual(problems({ spec: { 'additional/L2.tsv': 'docs/guide.md\tA\tno line\n' } }), [
    'ERROR L2.tsv:1 malformed',
  ]);
});

test('a row with an unknown class or an empty reason is rejected', () => {
  const rows = BASE_SPEC['rows/L1.tsv'].replace('\tB\timport of the target module', '\tZ\t ');
  assert.equal(problems({ spec: { 'rows/L1.tsv': rows } }).length, 1);
});

test('contract selectors must match a heading or a block', () => {
  assert.deepEqual(
    problems({ spec: { 'contract-targets.tsv': 'docs/guide.md#Missing\tB\tblocks\tgone\n' } }),
    ['ERROR heading not found: docs/guide.md#Missing'],
  );
  assert.deepEqual(
    problems({ spec: { 'contract-targets.tsv': 'scripts/tool.mjs:8\tB\tblocks\tcomment\n' } }),
    ['ERROR selector matches no block: scripts/tool.mjs:8'],
  );
  assert.deepEqual(
    problems({ spec: { 'contract-targets.tsv': 'scripts/gone.mjs\tB\tfile\tremoved\n' } }),
    ['ERROR contract path missing: scripts/gone.mjs'],
  );
  assert.deepEqual(
    problems({
      files: { 'docs/fenced.md': '# Fenced\n\n```sh\n# Comment\n```\n' },
      spec: { 'contract-targets.tsv': 'docs/fenced.md#Comment\tB\tblocks\tshell comment\n' },
    }),
    ['ERROR heading not found: docs/fenced.md#Comment'],
  );
});

test('a row on a non-blank line outside every block fails the block layer', () => {
  assert.deepEqual(
    problems({ spec: { 'additional/L2.tsv': 'scripts/tool.mjs:8\tA\ttrailing comment\n' } }),
    ['ERROR row outside blocks: scripts/tool.mjs:8'],
  );
});

test('an active row in a file outside the universe fails the block layer', () => {
  assert.deepEqual(
    problems({ spec: { 'overrides.tsv': 'other/product.mjs:1\tA\tactually affected\n' } }),
    ['ERROR active row outside universe: other/product.mjs:1'],
  );
});

test('a review-cited line outside a block with an expected class is not covered', () => {
  const regression = `${BASE_SPEC['regression.tsv']}docs/guide.md\t7\tA\tdetails should be A\n`;
  assert.deepEqual(problems({ spec: { 'regression.tsv': regression } }), [
    'NOT COVERED docs/guide.md:7 expected A',
  ]);
});

test('consumer patterns flag blocks outside their subjects, and @exports reads file targets', () => {
  const { repo, specDirectory } = fixture({
    files: {
      'scripts/agents/mod.mjs': 'export function helper() {}\n',
      'docs/use.md': '# Use\n\nCall helper().\n',
    },
    spec: {
      'contract-targets.tsv': `${BASE_SPEC['contract-targets.tsv']}scripts/agents/mod.mjs\tB\tfile\tmodule disposition\n`,
      'consumers.tsv': '@exports:B\tB\t\tcallers of the module\n',
    },
  });
  const result = runImpact({ root: repo, specDirectory });
  assert.deepEqual(result.problems, []);
  assert.ok(
    result.blocks.flagged.some((b) => b.path === 'docs/use.md' && b.sources.has('consumer')),
  );
  assert.ok(!result.blocks.flagged.some((b) => b.path === 'scripts/agents/mod.mjs'));
});

test('@exports covers file targets anywhere unless a path prefix narrows it, and needs exported names', () => {
  const spec = (consumer, target = 'scripts/lib.mjs') => ({
    'contract-targets.tsv': `${BASE_SPEC['contract-targets.tsv']}${target}\tB\tfile\tmodule disposition\n`,
    'consumers.tsv': `${consumer}\tB\t\tcallers of the module\n`,
  });
  const { repo, specDirectory } = fixture({ spec: spec('@exports:B') });
  const result = runImpact({ root: repo, specDirectory });
  assert.deepEqual(result.problems, []);
  assert.deepEqual(
    result.blocks.flagged
      .filter((b) => b.sources.has('consumer'))
      .map((b) => `${b.path}:${b.start}-${b.end}`),
    ['scripts/tool.mjs:1-2', 'scripts/tool.mjs:3-6'],
  );
  assert.deepEqual(problems({ spec: spec('@exports:B:scripts/agents/') }), [
    'ERROR consumer @exports:B:scripts/agents/ found no exported names',
  ]);
  assert.deepEqual(problems({ spec: spec('@exports:B', 'docs/guide.md') }), [
    'ERROR consumer @exports:B found no exported names',
  ]);
});

test('a scanned line inside an additional range still needs its own row', () => {
  const rows = BASE_SPEC['rows/L1.tsv'].replace('scripts/tool.mjs:5\tA\treturn value\n', '');
  assert.deepEqual(
    problems({
      spec: {
        'rows/L1.tsv': rows,
        'additional/L2.tsv': 'scripts/tool.mjs:4-6\tA\tfunction body\n',
        'regression.tsv': '',
      },
    }),
    ['UNCLASSIFIED scripts/tool.mjs:5'],
  );
});

test('an additional row must point at an existing line', () => {
  assert.deepEqual(
    problems({ spec: { 'additional/L2.tsv': 'scripts/tool.mjs:50\tA\tpast end\n' } }),
    ['ERROR additional row points to no line: scripts/tool.mjs:50'],
  );
  assert.deepEqual(
    problems({ spec: { 'additional/L2.tsv': 'scripts/gone.mjs:1\tNONE\tremoved file\n' } }),
    ['ERROR additional row points to no line: scripts/gone.mjs:1'],
  );
  // docs/guide.md has 7 lines and a final newline: line 8 is the block map's end, line 9 does not exist.
  assert.deepEqual(problems({ spec: { 'additional/L2.tsv': 'docs/guide.md:9\tA\tafter end\n' } }), [
    'ERROR additional row points to no line: docs/guide.md:9',
  ]);
  assert.deepEqual(
    problems({ spec: { 'additional/L2.tsv': 'docs/guide.md:8\tB\tsection end\n' } }),
    [],
  );
});

test('malformed line ranges and inconsistent class lists make the spec unreadable', () => {
  const run = (spec) => {
    const { repo, specDirectory } = fixture({ spec });
    return () => runImpact({ root: repo, specDirectory });
  };
  for (const range of ['6-5', '5-', '0', 'x']) {
    assert.throws(
      run({ 'regression.tsv': `scripts/tool.mjs\t${range}\tA\tcited\n` }),
      /bad line spec/u,
      range,
    );
  }
  const impact = (override) =>
    JSON.stringify({ ...JSON.parse(BASE_SPEC['impact.json']), ...override });
  assert.throws(
    run({ 'impact.json': impact({ otherOwnerClasses: ['NOEN'] }) }),
    /otherOwnerClasses not in passiveClasses: NOEN/u,
  );
  assert.throws(
    run({ 'impact.json': impact({ otherOwnerClasses: undefined }) }),
    /otherOwnerClasses must be an array/u,
  );
  assert.throws(
    run({ 'impact.json': impact({ passiveClasses: ['NONE', 'Z'] }) }),
    /passiveClasses not in classes: Z/u,
  );
  assert.throws(
    run({ 'impact.json': impact({ blockClasses: ['A', 'NONE'] }) }),
    /blockClasses not in non-passive classes: NONE/u,
  );
});

test('contract selectors and regression rows must cite existing lines', () => {
  // docs/guide.md has 7 lines and a final newline: ranges may end on the block map's end (8), not after it.
  assert.deepEqual(
    problems({ spec: { 'contract-targets.tsv': 'docs/guide.md:5-9\tA\tblocks\tafter end\n' } }),
    ['ERROR selector points to no line: docs/guide.md:5-9'],
  );
  assert.deepEqual(
    problems({ spec: { 'contract-targets.tsv': 'docs/guide.md:5-8\tB\tblocks\tsection\n' } }),
    [],
  );
  assert.deepEqual(problems({ spec: { 'regression.tsv': 'docs/guide.md\t9\tB\tafter end\n' } }), [
    'ERROR regression row points to no line: docs/guide.md:9',
  ]);
  assert.deepEqual(
    problems({ spec: { 'regression.tsv': '# Lane review\nscripts\t1\tA\tdirectory\n' } }),
    ['ERROR regression row points to no line: scripts:1'],
  );
  for (const selector of ['docs/guide.md:3-', 'docs/guide.md:6-5', 'docs/guide.md:0']) {
    const { repo, specDirectory } = fixture({
      spec: { 'contract-targets.tsv': `${selector}\tA\tblocks\tmalformed\n` },
    });
    assert.throws(() => runImpact({ root: repo, specDirectory }), /bad line spec/u, selector);
  }
});

test('the CLI exits 2 without output when the spec cannot be read', () => {
  const { repo, specDirectory, root } = fixture({
    spec: { 'regression.tsv': 'scripts/tool.mjs\t6-5\tA\tx\n' },
  });
  const out = resolve(root, 'out');
  const result = spawnSync(
    process.execPath,
    [
      resolve(repoRoot, 'scripts/agents/common/plan-impact.mjs'),
      '--spec',
      specDirectory,
      '--root',
      repo,
      '--out',
      out,
    ],
    { encoding: 'utf8' },
  );
  assert.equal(result.status, 2);
  assert.match(result.stderr, /bad line spec: 6-5/u);
  assert.equal(existsSync(out), false);
});

test('classified rows and overrides need a path:line key', () => {
  for (const key of ['docs/guide.md:3 ', 'docs/guide.md:03', 'docs/guide.md']) {
    assert.deepEqual(problems({ spec: { 'overrides.tsv': `${key}\tB\tx\n` } }), [
      'ERROR overrides.tsv:1 malformed',
    ]);
  }
  const rows = BASE_SPEC['rows/L1.tsv'];
  assert.deepEqual(problems({ spec: { 'rows/L1.tsv': `${rows}docs/guide.md:3x\tA\tx\n` } }), [
    'ERROR L1.tsv:4 malformed',
  ]);
});

test('contract targets and consumers need a known class and a reason', () => {
  assert.deepEqual(
    problems({ spec: { 'contract-targets.tsv': 'docs/guide.md#Details\tZ\tblocks\tx\n' } }),
    ['ERROR contract docs/guide.md#Details: bad class or empty reason'],
  );
  assert.deepEqual(
    problems({ spec: { 'contract-targets.tsv': 'docs/guide.md#Details\tA\tblocks\t \n' } }),
    ['ERROR contract docs/guide.md#Details: bad class or empty reason'],
  );
  assert.deepEqual(problems({ spec: { 'consumers.tsv': 'helper\tZ\t\tx\n' } }), [
    'ERROR consumer helper: bad class or empty reason',
  ]);
  assert.deepEqual(problems({ spec: { 'consumers.tsv': 'helper\tB\t\n' } }), [
    'ERROR consumer helper: bad class or empty reason',
  ]);
});

test('contract targets need a known scope, file targets a bare path and selectors one range', () => {
  assert.deepEqual(
    problems({ spec: { 'contract-targets.tsv': 'docs/guide.md\tA\tblock\ttypo\n' } }),
    ['ERROR contract scope must be blocks or file: docs/guide.md'],
  );
  assert.deepEqual(
    problems({ spec: { 'contract-targets.tsv': 'docs/guide.md:3-5\tA\tfile\trange\n' } }),
    ['ERROR file target must be a bare path: docs/guide.md:3-5'],
  );
  assert.deepEqual(
    problems({ spec: { 'contract-targets.tsv': 'docs/guide.md#Details\tA\tfile\theading\n' } }),
    ['ERROR file target must be a bare path: docs/guide.md#Details'],
  );
  // A `\` file target is stored as the same `/` path, so it matches `/` input everywhere downstream.
  const backslash = fixture({
    spec: { 'contract-targets.tsv': 'scripts\\lib.mjs\tB\tfile\tmodule\n' },
  });
  const stored = runImpact({ root: backslash.repo, specDirectory: backslash.specDirectory });
  assert.deepEqual(stored.problems, []);
  assert.deepEqual(
    stored.blocks.fileTargets.map((t) => t.path),
    ['scripts/lib.mjs'],
  );
  const { repo, specDirectory } = fixture({
    spec: { 'contract-targets.tsv': 'docs/guide.md:1,99,2\tA\tblocks\tlist\n' },
  });
  assert.throws(() => runImpact({ root: repo, specDirectory }), /bad line spec: 1,99,2/u);
});

test('a directory is not a contract target', () => {
  assert.deepEqual(
    problems({ spec: { 'contract-targets.tsv': 'scripts\tB\tblocks\tdirectory\n' } }),
    ['ERROR contract path missing: scripts'],
  );
  assert.deepEqual(
    problems({
      spec: {
        'contract-targets.tsv': 'scripts\tB\tfile\tdirectory\n',
        'consumers.tsv': '@exports:B\tB\t\tcallers\n',
      },
    }),
    ['ERROR contract path missing: scripts', 'ERROR consumer @exports:B found no exported names'],
  );
});

test('a file rule with an unknown class or an empty reason is rejected', () => {
  assert.deepEqual(problems({ spec: { 'file-rules.tsv': 'other/**\tNOEN\tproduct wording\n' } }), [
    'ERROR file rule other/**: bad class or empty reason',
  ]);
});

test('files whose rule names another owner leave the universe even under a universe glob', () => {
  const spec = (otherOwnerClasses) => ({
    'impact.json': JSON.stringify({
      ...JSON.parse(BASE_SPEC['impact.json']),
      classes: ['A', 'B', 'OWNER', 'NONE'],
      passiveClasses: ['NONE', 'OWNER'],
      otherOwnerClasses,
    }),
    'file-rules.tsv': 'docs/other.md\tOWNER\tanother owner\nother/**\tNONE\tproduct wording\n',
    'overrides.tsv': 'docs/other.md:1\tA\tactive here\n',
  });
  const files = { 'docs/other.md': '# Other\n' };
  assert.deepEqual(problems({ files, spec: spec(['OWNER']) }), [
    'ERROR active row outside universe: docs/other.md:1',
  ]);
  assert.deepEqual(problems({ files, spec: spec([]) }), []);
});

test('CRLF sources and spec files give the same result as LF', () => {
  const lf = fixture();
  const crlf = fixture({ crlf: true });
  const a = runImpact({ root: lf.repo, specDirectory: lf.specDirectory });
  const b = runImpact({ root: crlf.repo, specDirectory: crlf.specDirectory });
  assert.deepEqual(b.problems, []);
  assert.deepEqual(b.summary, { ...a.summary });
});

test('backslash path separators in spec files are read as POSIX paths', () => {
  const rows = BASE_SPEC['rows/L1.tsv']
    .replaceAll('docs/guide.md', 'docs\\guide.md')
    .replaceAll('scripts/', 'scripts\\');
  assert.deepEqual(
    problems({
      spec: {
        'rows/L1.tsv': rows,
        'regression.tsv': '# Lane review\nscripts\\tool.mjs\t5\tA\tcited\n',
      },
    }),
    [],
  );
});

test('word boundaries follow Unicode like ripgrep and Python re', () => {
  const sol = unicodeRegExp('\\bSol\\b');
  assert.equal(sol.test('Sol은 기본'), false);
  assert.equal(sol.test('Sol 은 기본'), true);
  assert.equal(sol.test('(Sol)'), true);
  assert.equal(sol.test('Solar'), false);
});

test('globs use prefix matching for dir/** and fnmatch elsewhere', () => {
  assert.equal(globMatch('scripts/ci/codex-a/b.mjs', 'scripts/ci/codex-*'), true);
  assert.equal(globMatch('docs/a/b.md', 'docs/**'), true);
  assert.equal(globMatch('docsx/a.md', 'docs/**'), false);
  assert.equal(globMatch('AGENTS.md', 'AGENTS.md'), true);
  assert.equal(globMatch('a.md', '[ab].md'), true);
  assert.deepEqual(expandLines('3,5-7'), [3, 5, 6, 7]);
});

test('code blocks follow top-level statements through templates, regex literals and comments', () => {
  const code = [
    '#!/usr/bin/env node', // 1
    '// lead comment', // 2
    "import { a } from './a.mjs';", // 3
    '', // 4
    'const text = `', // 5
    'column zero ${a.map((x) => `${x}}`)} still text', // 6
    '}`;', // 7
    'const pattern = /["{(]/u;', // 8
    '/* block', // 9
    'comment */', // 10
    'export function f() {', // 11
    "  return '}';", // 12
    '}', // 13
    '', // 14
    '// after the last statement', // 15
  ].join('\n');
  assert.deepEqual(blockMap('x.mjs', code), [
    [1, 3],
    [4, 7],
    [8, 8],
    [9, 13],
  ]);
});

test('decorators, generic closers and own-line class braces stay in one TypeScript statement', () => {
  const code = [
    '@Injectable()', // 1
    'export class A', // 2
    '  implements B', // 3
    '{', // 4
    '  run() {}', // 5
    '}', // 6
    'type C = Pick<', // 7
    '  D,', // 8
    "  'e'", // 9
    '>;', // 10
  ].join('\n');
  assert.deepEqual(blockMap('x.ts', code), [
    [1, 6],
    [7, 10],
  ]);
});

test('Markdown, JSON and other files map to sections, root children and whole files', () => {
  assert.deepEqual(blockMap('a.md', 'intro\n# One\ntext\n## Two\ntext\n'), [
    [1, 1],
    [2, 3],
    [4, 6],
  ]);
  assert.deepEqual(blockMap('a.json', '{\n  "a": 1,\n  "b": {\n    "c": "}"\n  }\n}\n'), [
    [2, 2],
    [3, 5],
  ]);
  assert.deepEqual(
    blockMap('a.md', '# A\n\n```sh\n# comment\n``` x\n```\n## B\n~~~\n# not\n~~~\n'),
    [
      [1, 6],
      [7, 11],
    ],
  );
  // A fence closes only with its own character, at least as long and with nothing after it.
  assert.deepEqual(blockMap('a.md', '````\n```\n~~~~\n# in\n````\n# B\n'), [
    [1, 5],
    [6, 7],
  ]);
  // A backtick line whose info string holds a backtick is inline code, not a fence.
  assert.deepEqual(blockMap('a.md', '# A\n```js` code\n# B\n'), [
    [1, 2],
    [3, 4],
  ]);
  assert.deepEqual(blockMap('a.toml', 'a = 1\nb = 2\n'), [[1, 3]]);
  assert.deepEqual(blockMap('a.tsx', "const a = 1;\nexport const B = () => <p>it's</p>;\n"), [
    [1, 3],
  ]);
});

test('the CLI writes the inventories and exits 1 only when a check fails', () => {
  const { repo, specDirectory, root } = fixture();
  const out = resolve(root, 'out');
  assert.equal(
    main(['--spec', specDirectory, '--root', repo, '--out', out], { cwd: root, log: () => {} }),
    0,
  );
  for (const name of [
    'scan.tsv',
    'unclassified.tsv',
    'inventory.tsv',
    'blocks.tsv',
    'blocks-inventory.tsv',
    'files-inventory.tsv',
    'summary.json',
  ]) {
    assert.ok(existsSync(resolve(out, name)), name);
  }
  assert.match(readFileSync(resolve(out, 'blocks.tsv'), 'utf8'), /^scripts\/lib\.mjs\t1\t1\tno$/mu);
  assert.match(
    readFileSync(resolve(out, 'blocks.tsv'), 'utf8'),
    /^scripts\/tool\.mjs\t3\t6\tyes$/mu,
  );
  assert.match(
    readFileSync(resolve(out, 'blocks-inventory.tsv'), 'utf8'),
    /^path\tstart\tend\tclasses\tsource\n/u,
  );
  writeFileSync(resolve(specDirectory, 'patterns.tsv'), 'model\t\\bSol\\b\nretired\t\\bLuna\\b\n');
  const lines = [];
  assert.equal(
    main(['--spec', specDirectory, '--root', repo, '--out', out], {
      cwd: root,
      log: (l) => lines.push(l),
    }),
    1,
  );
  assert.ok(lines.includes('DEAD PATTERN retired'));
  assert.ok(readFileSync(resolve(out, 'unclassified.tsv'), 'utf8').startsWith('# Fill class'));
});

// Files git does not track (plans, evidence), a control per pattern, the judgment table and its comparison with a
// recorded one (OSS-RL P8 8c, RED R8c-1).
const PLAN_FILES = {
  '.gitignore': '.notes/\n.evidence/\n',
  '.notes/a/plan.md': '# Plan\n\nnothing\n\nThe Sol model is named here.\n',
  '.notes/finished/old.md': '# Old\n\nSol\n',
  '.notes/a/note.txt': 'Sol\n',
};
const withConfig = (extra) =>
  JSON.stringify({ ...JSON.parse(BASE_SPEC['impact.json']), ...extra }, null, 2);
const PLAN_CONFIG = withConfig({
  ignored: { roots: ['.notes'], include: ['*.md'], exclude: ['.notes/finished/**'] },
});
const PLAN_ROWS = `${BASE_SPEC['rows/L1.tsv']}.notes/a/plan.md:5\tNONE\tthe sentence stays true\n`;
function cli({ repo, specDirectory, root }, args = [], out = 'out') {
  const result = spawnSync(
    process.execPath,
    [
      resolve(repoRoot, 'scripts/agents/common/plan-impact.mjs'),
      ...['--spec', specDirectory, '--root', repo, '--out', resolve(root, out)],
      ...args,
    ],
    { cwd: root, encoding: 'utf8' },
  );
  const [lines, errors] = [result.stdout, result.stderr].map((text) =>
    text.split('\n').filter(Boolean),
  );
  return { status: result.status, lines, errors, out: resolve(root, out) };
}

test('the scan reads the files git does not track under the roots the spec names (R8c-1)', () => {
  const files = PLAN_FILES;
  assert.deepEqual(
    problems({ files, spec: { 'impact.json': PLAN_CONFIG } }),
    ['UNCLASSIFIED .notes/a/plan.md:5'],
    'R8c-1: the line of the ignored plan is not found',
  );
  const classified = fixture({
    files,
    spec: { 'impact.json': PLAN_CONFIG, 'rows/L1.tsv': PLAN_ROWS },
  });
  const result = runImpact({ root: classified.repo, specDirectory: classified.specDirectory });
  assert.deepEqual(result.problems, []);
  assert.deepEqual(result.summary.scan.ignored, {
    roots: ['.notes'],
    files: 1,
    outputs: 0,
    binary: 0,
    links: 0,
  });
  // A spec that names no such root scans what it scanned before.
  const before = fixture({ files });
  const plain = runImpact({ root: before.repo, specDirectory: before.specDirectory });
  assert.deepEqual(plain.problems, []);
  assert.equal('ignored' in plain.summary.scan, false);
});

test('an active row of a file git does not track needs its block like a tracked one (R8c-1)', () => {
  const rows = PLAN_ROWS.replace('\tNONE\tthe sentence', '\tA\tthe sentence');
  const { repo, specDirectory } = fixture({
    files: PLAN_FILES,
    spec: { 'impact.json': PLAN_CONFIG, 'rows/L1.tsv': rows },
  });
  const result = runImpact({ root: repo, specDirectory });
  assert.deepEqual(result.problems, []);
  assert.ok(
    result.blocks.flagged.some((b) => b.path === '.notes/a/plan.md' && b.classes.has('A')),
    'R8c-1: the block of the ignored plan is not flagged',
  );
});

test('a tracked file under such a root counts once, links and binary files are counted and not read (R8c-1)', () => {
  const { repo, specDirectory, root } = fixture({
    files: PLAN_FILES,
    spec: {
      'impact.json': withConfig({ ignored: { roots: ['.notes', '.notes/a'], include: ['*.md'] } }),
      'rows/L1.tsv': `${PLAN_ROWS}.notes/finished/old.md:3\tNONE\told plan\n`,
    },
  });
  execFileSync('git', ['add', '-f', '.notes/finished/old.md'], { cwd: repo });
  writeFileSync(resolve(repo, '.notes/a/binary.md'), 'Sol\0\n');
  writeFileSync(resolve(root, 'outside.md'), 'Sol\n');
  symlinkSync(resolve(root, 'outside.md'), resolve(repo, '.notes/a/link.md'));
  const result = runImpact({ root: repo, specDirectory });
  assert.deepEqual(result.problems, [], 'R8c-1');
  assert.deepEqual(result.summary.scan.ignored, {
    roots: ['.notes', '.notes/a'],
    files: 1,
    outputs: 0,
    binary: 1,
    links: 1,
  });
});

test('the spec, the output and the recorded table are never scanned (R8c-1)', () => {
  const { repo } = fixture({ files: PLAN_FILES });
  const inside = resolve(repo, '.evidence');
  writeTree(resolve(inside, 'spec'), {
    ...BASE_SPEC,
    'impact.json': withConfig({ ignored: { roots: ['.evidence'] } }),
    'reason.md': 'Sol\n',
  });
  writeTree(inside, {
    'note.md': '# Note\n',
    'recorded.md': 'path\tline\tpattern\tvia\tclass\nSol\n',
  });
  const f = { repo, specDirectory: resolve(inside, 'spec'), root: inside };
  const first = cli(f, ['--compare', resolve(inside, 'recorded.md')], 'first');
  assert.equal(first.status, 1, first.errors.join('\n'));
  assert.deepEqual(
    first.lines.filter((line) => line.startsWith('UNCLASSIFIED')),
    [],
    'R8c-1: an input or an output of the tool is scanned',
  );
  // Its output is under the root now, with the reason file of the spec and the recorded table beside it.
  assert.deepEqual(
    cli(f, ['--compare', resolve(inside, 'recorded.md')], 'first').lines.filter((line) =>
      line.startsWith('UNCLASSIFIED'),
    ),
    [],
  );
});

test('what an earlier run left under the root is not scanned, any other file beside it is (R8c-1, r1 m1-F1)', () => {
  const { repo, specDirectory } = fixture({
    files: PLAN_FILES,
    spec: { 'impact.json': withConfig({ ignored: { roots: ['.notes/a'] } }) },
  });
  writeTree(specDirectory, {
    'rows/L1.tsv': `${PLAN_ROWS}.notes/a/note.txt:1\tNONE\ta note\n`,
  });
  const f = { repo, specDirectory, root: resolve(repo, '.notes/a') };
  const first = cli(f, [], 'run-1');
  assert.equal(first.status, 0, `R8c-1: ${first.lines.join('\n')}`);
  const table = resolve(repo, '.notes/a/run-1/judgments.tsv');
  const again = cli(f, ['--compare', table], 'run-2');
  assert.deepEqual(
    again.lines.filter((line) => /^(?:UNCLASSIFIED|RECORD)/u.test(line)),
    [],
    'r1 m1-F1: the output of the earlier run is scanned',
  );
  assert.equal(again.status, 0, again.lines.join('\n'));
  // The files left out are counted: those of run-1 besides the table the run reads.
  const { ignored } = JSON.parse(readFileSync(resolve(again.out, 'summary.json'), 'utf8')).scan;
  assert.deepEqual(ignored, { roots: ['.notes/a'], files: 2, outputs: 7, binary: 0, links: 0 });
  // A run of a version that wrote no judgment table is one too; a file of another name beside a run is scanned.
  rmSync(table);
  writeFileSync(resolve(repo, '.notes/a/run-1/log.txt'), 'Sol\n');
  assert.deepEqual(
    cli(f, [], 'run-3').lines.filter((line) => line.startsWith('UNCLASSIFIED')),
    ['UNCLASSIFIED .notes/a/run-1/log.txt:1'],
  );
  // One file with the name of an output is no run.
  writeTree(repo, { '.notes/a/other/scan.tsv': 'Sol\n' });
  rmSync(resolve(repo, '.notes/a/run-1/log.txt'));
  assert.deepEqual(
    cli(f, [], 'run-4').lines.filter((line) => line.startsWith('UNCLASSIFIED')),
    ['UNCLASSIFIED .notes/a/other/scan.tsv:1'],
  );
});

test('a pattern whose control has no hit fails, and one with a hit needs no line in the tree (R8c-1)', () => {
  const spec = {
    'patterns.tsv': `${BASE_SPEC['patterns.tsv']}retired\t\\bLuna\\b\n`,
    'controls.tsv': 'model\t-\tdocs/guide.md\nretired\tHEAD\tdocs/old.md\n',
  };
  const f = fixture({ files: { 'docs/old.md': '# Old\n\nLuna\n' }, spec });
  execFileSync(
    'git',
    ['-c', 'user.name=T', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'before'],
    { cwd: f.repo },
  );
  writeFileSync(resolve(f.repo, 'docs/old.md'), '# Old\n\nfixed\n');
  const good = cli(f);
  assert.equal(good.status, 0, `R8c-1: ${good.lines.join('\n')}`);
  assert.deepEqual(JSON.parse(good.lines[0]).scan.controls, [
    { pattern: 'model', revision: null, path: 'docs/guide.md', hits: 1 },
    { pattern: 'retired', revision: 'HEAD', path: 'docs/old.md', hits: 1 },
  ]);
  // The same control on the fixed file finds nothing, so it does not show that the pattern works.
  writeTree(f.specDirectory, {
    'controls.tsv': 'model\t-\tdocs/guide.md\nretired\t-\tdocs/old.md\n',
  });
  const bad = cli(f);
  assert.equal(bad.status, 1, 'R8c-1: a control without a hit passes');
  assert.ok(
    bad.lines.includes('CONTROL WITHOUT HITS retired: docs/old.md'),
    `R8c-1: ${bad.lines.join('\n')}`,
  );
});

test('every pattern of a spec with controls has one that names a readable file (R8c-1)', () => {
  const run = (controls) => problems({ spec: { 'controls.tsv': controls } });
  assert.deepEqual(run('# none yet\n'), ['CONTROL MISSING model']);
  assert.deepEqual(run('model\t-\tdocs/guide.md\nother\t-\tdocs/guide.md\n'), [
    'ERROR controls.tsv:2 names no pattern: other',
  ]);
  assert.deepEqual(run('model\t-\tdocs/absent.md\n'), [
    'ERROR control model cannot be read: docs/absent.md',
  ]);
  assert.deepEqual(run('model\tno-such-revision\tdocs/guide.md\n'), [
    'ERROR control model cannot be read: no-such-revision:docs/guide.md',
  ]);
  assert.deepEqual(run('model\tdocs/guide.md\n'), [
    'ERROR controls.tsv:1 malformed',
    'CONTROL MISSING model',
  ]);
});

test('a control in the tree has to be a file the scan reads (R8c-1, r2 F1)', () => {
  const run = (path, spec = {}) =>
    problems({
      files: PLAN_FILES,
      spec: { 'rows/L1.tsv': PLAN_ROWS, 'controls.tsv': `model\t-\t${path}\n`, ...spec },
    });
  const scanned = { 'impact.json': PLAN_CONFIG };
  // The pattern hits the plan, but without the root the scan never comes there.
  assert.deepEqual(run('.notes/a/plan.md', { 'rows/L1.tsv': BASE_SPEC['rows/L1.tsv'] }), [
    'CONTROL NOT SCANNED model: .notes/a/plan.md',
  ]);
  assert.deepEqual(run('.notes/a/plan.md', scanned), []);
  assert.deepEqual(run('./docs/guide.md', scanned), []);
  assert.deepEqual(run('.notes/finished/old.md', scanned), [
    'CONTROL NOT SCANNED model: .notes/finished/old.md',
  ]);
});

test('the judgment table names the patterns, the source and the class of every line in path order (R8c-1)', () => {
  const guide = `# Guide\n\nUse the Sol model here.\n${'\n'.repeat(6)}Sol and Luna.\n\n## Details\n\nNothing else.\n`;
  const f = fixture({
    files: { ...PLAN_FILES, 'docs/guide.md': guide },
    spec: {
      'impact.json': PLAN_CONFIG,
      'patterns.tsv': `${BASE_SPEC['patterns.tsv']}moon\t\\bLuna\\b\n`,
      'rows/L1.tsv': PLAN_ROWS,
      'additional/L2.tsv':
        'docs/guide.md:12\tB\tsemantic review\ndocs/guide.md:14\tB\tsemantic review\n',
      // Line 3 is a hit of the scan, line 14 only an additional row.
      'overrides.tsv':
        'docs/guide.md:3\tA\tParent: keep A\ndocs/guide.md:14\tA\tParent: A instead\n',
    },
  });
  const run = cli(f);
  assert.equal(run.status, 1);
  assert.ok(existsSync(resolve(run.out, 'judgments.tsv')), 'R8c-1: no judgment table');
  assert.equal(
    readFileSync(resolve(run.out, 'judgments.tsv'), 'utf8'),
    [
      'path\tline\tpattern\tvia\tclass',
      '.notes/a/plan.md\t5\tmodel\trows/L1.tsv\tNONE',
      'docs/guide.md\t3\tmodel\toverrides.tsv\tA',
      'docs/guide.md\t10\tmodel,moon\t-\tUNCLASSIFIED',
      'docs/guide.md\t12\t-\tadditional/L2.tsv\tB',
      'docs/guide.md\t14\t-\toverrides.tsv\tA',
      'other/product.mjs\t1\tmodel\trule other/**\tNONE',
      'scripts/tool.mjs\t2\t@import\trows/L1.tsv\tB',
      'scripts/tool.mjs\t5\tmodel\trows/L1.tsv\tA',
      '',
    ].join('\n'),
  );
});

test('a line that only links to a target document has the link as its evidence (R8c-1)', () => {
  const f = fixture({
    files: { 'docs/index.md': '# Index\n\n[the details](./guide.md#details)\n' },
    spec: {
      'impact.json': withConfig({ linkTargets: ['guide.md'] }),
      'rows/L2.tsv': 'docs/index.md:3\tA\tlink to the guide\n',
    },
  });
  const run = cli(f);
  assert.equal(run.status, 0, run.lines.join('\n'));
  assert.match(
    readFileSync(resolve(run.out, 'judgments.tsv'), 'utf8'),
    /^docs\/index\.md\t3\t@link\t/mu,
  );
});

test('a flag the tool does not know or that has no value is a usage error', () => {
  const f = fixture();
  for (const args of [['--bogus', 'x'], ['--compare']]) {
    const run = cli(f, args);
    assert.equal(run.status, 2, args.join(' '));
    assert.match(
      run.errors.join('\n'),
      /usage: plan-impact --spec .* \(got --(?:bogus|compare)\)/u,
    );
    assert.equal(existsSync(run.out), false);
  }
});

test('a second run that differs from the recorded table fails and names the rows (R8c-1)', () => {
  const f = fixture({
    files: PLAN_FILES,
    spec: { 'impact.json': PLAN_CONFIG, 'rows/L1.tsv': PLAN_ROWS },
  });
  const first = cli(f, [], 'first');
  assert.equal(first.status, 0, `R8c-1: ${first.lines.join('\n')}${first.errors.join('\n')}`);
  const recorded = resolve(first.out, 'judgments.tsv');
  const same = cli(f, ['--compare', recorded], 'second');
  assert.equal(same.status, 0, same.lines.join('\n'));
  assert.deepEqual(JSON.parse(same.lines[0]).compare, { rows: 5, added: 0, removed: 0 });
  // The plan gets a line above the hit: the row of the record is gone and another is there.
  writeFileSync(
    resolve(f.repo, '.notes/a/plan.md'),
    '# Plan\n\nnothing\n\nmore\nThe Sol model is named here.\n',
  );
  const changed = cli(f, ['--compare', recorded], 'third');
  assert.equal(changed.status, 1);
  for (const line of [
    'RECORD LACKS .notes/a/plan.md:6 model - UNCLASSIFIED',
    'RECORD HOLDS .notes/a/plan.md:5 model rows/L1.tsv NONE',
  ])
    assert.ok(changed.lines.includes(line), `R8c-1: ${line}\n${changed.lines.join('\n')}`);
  // The same rows in another order are another file.
  const rows = readFileSync(recorded, 'utf8').split('\n');
  writeFileSync(recorded, [rows[0], rows[2], rows[1], ...rows.slice(3)].join('\n'));
  writeFileSync(resolve(f.repo, '.notes/a/plan.md'), PLAN_FILES['.notes/a/plan.md']);
  const reordered = cli(f, ['--compare', recorded], 'fourth');
  assert.equal(reordered.status, 1);
  assert.ok(reordered.lines.includes('RECORD ORDER DIFFERS'), reordered.lines.join('\n'));
});

test('a recorded table that cannot be read or would be overwritten ends with exit 2 and no output (R8c-1)', () => {
  const f = fixture();
  const first = cli(f, [], 'first');
  assert.equal(first.status, 0);
  const recorded = resolve(first.out, 'judgments.tsv');
  assert.ok(existsSync(recorded), 'R8c-1: no judgment table');
  writeFileSync(resolve(f.root, 'notes.tsv'), 'key\tclass\n');
  for (const [table, out, message] of [
    [resolve(f.root, 'absent.tsv'), 'second', /cannot read/u],
    [resolve(f.root, 'notes.tsv'), 'second', /not a judgment table/u],
    [recorded, 'first', /--out would overwrite/u],
  ]) {
    const before = readFileSync(recorded, 'utf8');
    const run = cli(f, ['--compare', table], out);
    assert.equal(run.status, 2, `R8c-1: ${table}`);
    assert.match(run.errors.join('\n'), message);
    assert.equal(readFileSync(recorded, 'utf8'), before);
    assert.equal(existsSync(resolve(f.root, 'second')), false);
  }
});

test('a root, a glob list or an extension the tool would read as nothing ends with exit 2 (R8c-1, S204)', () => {
  const files = { ...PLAN_FILES, '.evidence/image.md': 'Sol\0\n' };
  const only = (include) => ({ ignored: { roots: ['.notes'], include } });
  for (const [config, message] of [
    [{ ignored: ['.notes'] }, /ignored must be an object/u],
    // A glob that no path fits, alone or beside one that does (r2 F1).
    [only(['./.notes/**']), /include \.\/\.notes\/\*\* matches no file/u],
    [only(['.notes/*/deep/**']), /include \.notes\/\*\/deep\/\*\* matches no file/u],
    [only(['plan.md']), /include plan\.md matches no file/u],
    [only(['.notes/a/**', '.notes/b/**']), /include \.notes\/b\/\*\* matches no file/u],
    // A root without a file to scan, alone or beside one that has some: left out, binary, or tracked.
    [{ ignored: { roots: ['.notes'], exclude: ['.notes/**'] } }, /root \.notes has no file/u],
    [{ ignored: { roots: ['.notes', '.evidence'] } }, /root \.evidence has no file/u],
    [{ ignored: { roots: ['docs'] } }, /root docs has no file/u],
    [{ ignored: { roots: [] } }, /ignored\.roots/u],
    [{ ignored: { roots: ['.notes'], includes: ['*.md'] } }, /ignored has no field includes/u],
    [{ ignored: { roots: ['.notes'], exclude: '*.md' } }, /ignored\.exclude/u],
    [{ ignored: { roots: ['../spec'] } }, /\.\.\/spec is not a directory of the repository/u],
    [{ ignored: { roots: ['.absent'] } }, /\.absent is not a directory of the repository/u],
    [{ ignored: { roots: ['.notes/a/plan.md'] } }, /plan\.md is not a directory/u],
    // The repository itself would add .git and every tracked file a second time.
    [{ ignored: { roots: ['./'] } }, /ignored root \. is not a directory/u],
    [{ blockFiles: { extensions: ['.mjs', 'md'], names: [] } }, /extensions.*\.mjs/u],
    [{ blockFiles: { extensions: [''], names: [] } }, /extensions/u],
    [{ blockFiles: { extensions: 'mjs', names: [] } }, /extensions/u],
    [{ blockFiles: { extensions: [1], names: [] } }, /extensions/u],
  ]) {
    const f = fixture({ files, spec: { 'impact.json': withConfig(config) } });
    const run = cli(f);
    assert.equal(run.status, 2, `R8c-1/S204: ${JSON.stringify(config)}`);
    assert.match(run.errors.join('\n'), message);
    assert.equal(existsSync(run.out), false);
  }
  // An absolute path would be the path of every row.
  const f = fixture({ files });
  const roots = [resolve(f.repo, '.notes')];
  writeFileSync(resolve(f.specDirectory, 'impact.json'), withConfig({ ignored: { roots } }));
  const run = cli(f);
  assert.equal(run.status, 2, 'R8c-1: an absolute root');
  assert.match(run.errors.join('\n'), /\.notes is not a directory of the repository/u);
  // A link leads out of the repository, as the root itself and on the way to it (r1 m1-F6).
  writeTree(f.root, { 'outside/deep/plan.md': 'Sol\n' });
  symlinkSync(resolve(f.root, 'outside'), resolve(f.repo, '.linked'));
  for (const linked of ['.linked', '.linked/deep']) {
    writeFileSync(
      resolve(f.specDirectory, 'impact.json'),
      withConfig({ ignored: { roots: [linked] } }),
    );
    const through = cli(f);
    assert.equal(through.status, 2, `r1 m1-F6: ${linked}`);
    assert.match(through.errors.join('\n'), /written from its root and without a link/u);
    assert.equal(existsSync(through.out), false);
  }
});

test(
  'a file git does not track that cannot be read ends with exit 2 (R8c-1)',
  { skip: process.getuid?.() === 0 && 'root reads every file' },
  () => {
    const f = fixture({
      files: PLAN_FILES,
      spec: { 'impact.json': PLAN_CONFIG, 'rows/L1.tsv': PLAN_ROWS },
    });
    for (const path of ['.notes/a/plan.md', '.notes/a']) {
      const target = resolve(f.repo, path);
      chmodSync(target, 0);
      const run = cli(f);
      chmodSync(target, 0o755);
      assert.equal(run.status, 2, `R8c-1: ${path}`);
      assert.match(run.errors.join('\n'), /cannot read \.notes\/a/u);
    }
  },
);

test('the impact tool stays OS-neutral: no shell, ripgrep or subprocess other than git', () => {
  for (const path of [
    'scripts/agents/common/plan-impact.mjs',
    'scripts/agents/common/plan-impact-blocks.mjs',
  ]) {
    const source = readFileSync(resolve(repoRoot, path), 'utf8');
    const childProcess = [...source.matchAll(/import \{([^}]*)\} from 'node:child_process'/gu)];
    assert.ok(
      childProcess.every((m) => m[1].trim() === 'execFileSync'),
      path,
    );
    assert.doesNotMatch(source, /shell\s*:/u, path);
    assert.doesNotMatch(source, /['"]rg['"]/u, path);
    for (const match of source.matchAll(/execFileSync\(\s*([^,]+),/gu)) {
      assert.equal(match[1].trim(), "'git'", path);
    }
  }
});

test('the root package script runs the impact tool', async () => {
  const scripts = JSON.parse(readFileSync(resolve(repoRoot, 'package.json'), 'utf8')).scripts;
  // The alias calls the dispatcher by name; the dispatcher table runs the impact module with no fixed argument.
  assert.equal(scripts['plan:impact'], 'node scripts/htyc.mjs plan:impact');
  const { SUBCOMMANDS } = await import('../../../htyc.mjs');
  assert.deepEqual(SUBCOMMANDS['plan:impact'], {
    module: 'scripts/agents/common/plan-impact.mjs',
    args: [],
  });
});

// OSS-RL P12 R12-5: a value that selects no file looked like one without a hit. A file the change deletes was in the
// history of HEAD, so a spec that looks for what still names it stays valid.
const SELECTION = {
  universe: ['docs/**', 'scripts/**'],
  importTargets: ['scripts/lib.mjs'],
  linkTargets: ['guide.md'],
  blockFiles: { extensions: ['mjs', 'md'], names: ['Makefile'] },
};
// The selection above with one more value in one field.
const selectionWith = (field, value) => {
  const config = structuredClone(SELECTION);
  if (field.startsWith('blockFiles.')) config.blockFiles[field.split('.')[1]].push(value);
  else config[field].push(value);
  return withConfig(config);
};
function historyFixture() {
  const f = fixture({
    files: {
      Makefile: 'all:\n',
      'scripts/typed.ts': 'export const typed = 1;\n',
      'scripts/dir/index.mts': 'export const dir = 1;\n',
      'old/gone.md': '# Gone\n',
      'scripts/old.mjs': 'export const old = 1;\n',
      'scripts/typed-old.ts': 'export const typedOld = 1;\n',
      'old.cfg': 'x\n',
      Justfile: 'x\n',
    },
    spec: { 'impact.json': withConfig(SELECTION) },
  });
  const commit = (message) =>
    execFileSync(
      'git',
      ['-c', 'user.name=T', '-c', 'user.email=t@example.invalid', 'commit', '-qam', message],
      { cwd: f.repo },
    );
  commit('base');
  execFileSync(
    'git',
    ['rm', '-q', '-r', 'old', 'scripts/old.mjs', 'scripts/typed-old.ts', 'old.cfg', 'Justfile'],
    { cwd: f.repo },
  );
  commit('delete');
  return f;
}
const withSelection = (f, config, out) => {
  writeFileSync(resolve(f.specDirectory, 'impact.json'), config);
  return cli(f, [], out);
};

test('a selection value that takes no file is an input error that names the field and the value (OSS-RL P12 R12-5)', () => {
  const f = historyFixture();
  const plain = withSelection(f, withConfig(SELECTION), 'plain');
  assert.equal(plain.status, 0, plain.errors.join('\n'));
  assert.equal('notices' in JSON.parse(plain.lines[0]), false);
  for (const [field, wrong, deleted] of [
    ['universe', 'doc/**', 'old/**'],
    ['importTargets', 'scripts/libs.mjs', 'scripts/old.mjs'],
    ['linkTargets', 'guides.md', 'gone.md'],
    ['blockFiles.extensions', 'mjss', 'cfg'],
    ['blockFiles.names', 'scripts/Makefile', 'Justfile'],
  ]) {
    const refused = withSelection(f, selectionWith(field, wrong), 'refused');
    assert.equal(refused.status, 2, `R12-5: ${field} ${wrong}: ${refused.lines.join(' ')}`);
    assert.equal(refused.errors.length, 1, refused.errors.join('\n'));
    assert.ok(refused.errors[0].startsWith(`impact.json: ${field} ${wrong} `), refused.errors[0]);
    assert.equal(existsSync(refused.out), false, 'no output of a refused spec');
    const past = withSelection(f, selectionWith(field, deleted), `past-${field}`);
    assert.equal(past.status, 0, `R12-5: ${field} ${deleted}: ${past.errors.join('\n')}`);
    const notices = past.lines.filter((line) => line.startsWith('notice '));
    assert.equal(notices.length, 1, `R12-5: ${field} ${deleted}: ${past.lines.join('\n')}`);
    assert.ok(notices[0].startsWith(`notice ${field} ${deleted} `), notices[0]);
    const summary = JSON.parse(readFileSync(resolve(past.out, 'summary.json'), 'utf8'));
    assert.deepEqual(
      summary.notices.map((notice) => `notice ${notice}`),
      notices,
    );
  }
  // Every wrong value is named, not the first one alone.
  const config = JSON.parse(selectionWith('universe', 'doc/**'));
  config.linkTargets.push('guides.md');
  const both = withSelection(f, JSON.stringify(config), 'both');
  assert.equal(both.status, 2);
  assert.deepEqual(
    both.errors.map((line) => line.split(' ').slice(1, 3).join(' ')),
    ['universe doc/**', 'linkTargets guides.md'],
    'R12-5: both wrong values',
  );
});

test('an import target is the path an import writes, and a file git does not track is a file too (OSS-RL P12 R12-5)', () => {
  const f = historyFixture();
  // The scan compares the target with the written path: a TypeScript source is imported as .js or without an extension.
  for (const target of [
    'scripts/typed.js',
    'scripts/typed',
    'scripts/dir',
    'scripts/dir/index.mjs',
  ]) {
    const run = withSelection(f, selectionWith('importTargets', target), 'typed');
    assert.equal(run.status, 0, `R12-5: ${target}: ${run.errors.join('\n')}`);
    assert.deepEqual(
      run.lines.filter((line) => line.startsWith('notice ')),
      [],
      target,
    );
  }
  const old = withSelection(f, selectionWith('importTargets', 'scripts/typed-old.js'), 'typed-old');
  assert.equal(old.status, 0, old.errors.join('\n'));
  assert.equal(
    old.lines.filter((line) => line.startsWith('notice importTargets ')).length,
    1,
    'R12-5: a deleted TypeScript source',
  );
  assert.equal(
    withSelection(f, selectionWith('importTargets', 'scripts/typed.mjs'), 'typed-mjs').status,
    2,
    'R12-5: no .mts beside it',
  );
  // A repository without a commit has no history to look in.
  const bare = fixture({ files: PLAN_FILES, spec: { 'rows/L1.tsv': PLAN_ROWS } });
  const notes = (glob) =>
    JSON.stringify({
      ...JSON.parse(PLAN_CONFIG),
      universe: ['docs/**', 'scripts/**', glob],
    });
  assert.equal(withSelection(bare, notes('.notes/a/**'), 'ignored').status, 0);
  const none = withSelection(bare, notes('.notes/b/**'), 'none');
  assert.equal(none.status, 2, 'R12-5: no commit');
  assert.match(none.errors.join('\n'), /^impact\.json: universe \.notes\/b\/\*\* /u);
});

// OSS-RL P13 R13-3: a wrong subject of a consumer row left out no file, and a wrong pattern flagged no block, in silence.
const withConsumers = (f, rows, out) => {
  writeFileSync(
    resolve(f.specDirectory, 'consumers.tsv'),
    rows.map((cells) => `${cells.join('\t')}\n`).join(''),
  );
  return cli(f, [], out);
};
const noticesOf = (run) => run.lines.filter((line) => line.startsWith('notice '));

test('a consumer subject that takes no file is an input error, one of the history is noted (OSS-RL P13 R13-3)', () => {
  const f = historyFixture();
  const checked = (subjects) =>
    withConsumers(
      f,
      [['\\brun\\b', 'B', subjects, 'callers of run']],
      `subjects-${subjects.length}`,
    );
  for (const [name, subjects, wrong] of [
    ['a file', 'scripts/libs.mjs', 'scripts/libs.mjs'],
    ['a directory', 'script/', 'script/'],
    ['a directory without its last slash', 'scripts', 'scripts'],
    ['the second of two', 'scripts/lib.mjs,scripts/libs.mjs', 'scripts/libs.mjs'],
  ]) {
    const refused = checked(subjects);
    assert.equal(refused.status, 2, `R13-3: ${name}: ${refused.lines.join(' ')}`);
    assert.equal(refused.errors.length, 1, refused.errors.join('\n'));
    assert.ok(
      refused.errors[0].startsWith(`consumers.tsv: subject ${wrong} `),
      refused.errors.join('\n'),
    );
    assert.equal(existsSync(refused.out), false, 'no output of a refused spec');
  }
  for (const [name, subjects] of [
    ['a deleted file', 'scripts/old.mjs'],
    ['a deleted directory', 'old/'],
  ]) {
    const past = checked(subjects);
    assert.equal(past.status, 0, `R13-3: ${name}: ${past.errors.join('\n')}`);
    assert.equal(noticesOf(past).length, 1, `R13-3: ${name}: ${past.lines.join('\n')}`);
    assert.ok(
      noticesOf(past)[0].startsWith(`notice consumers.tsv: subject ${subjects} `),
      noticesOf(past)[0],
    );
  }
});

test('a consumer subject that takes a file, an empty one and that of an @exports row pass (OSS-RL P13 R13-3 regression)', () => {
  const f = historyFixture();
  for (const subjects of ['scripts/lib.mjs', 'docs/', 'scripts/lib.mjs,docs/', '']) {
    const run = withConsumers(f, [['\\brun\\b', 'B', subjects, 'callers of run']], 'subjects');
    assert.equal(run.status, 0, `R13-3: ${subjects}: ${run.errors.join('\n')}`);
    assert.deepEqual(noticesOf(run), [], subjects);
  }
  // The files an @exports row leaves out are its modules; its third column is not read.
  writeFileSync(
    resolve(f.specDirectory, 'contract-targets.tsv'),
    `${BASE_SPEC['contract-targets.tsv']}scripts/lib.mjs\tB\tfile\tmodule disposition\n`,
  );
  const exported = withConsumers(
    f,
    [['@exports:B', 'B', 'scripts/libs.mjs', 'callers']],
    'exports',
  );
  assert.equal(exported.status, 0, `R13-3: @exports: ${exported.errors.join('\n')}`);
  assert.deepEqual(noticesOf(exported), []);
});

test('a consumer pattern without a line to flag is noted and keeps the exit (OSS-RL P13 R13-3)', () => {
  const f = historyFixture();
  writeFileSync(
    resolve(f.specDirectory, 'contract-targets.tsv'),
    `${BASE_SPEC['contract-targets.tsv']}scripts/typed.ts\tB\tfile\tmodule disposition\n`,
  );
  for (const [name, pattern, subjects] of [
    ['a pattern of no line', '\\bnowhere\\b', ''],
    // Its lines are in the file it leaves out.
    ['a pattern of its subject alone', '\\brun\\b', 'scripts/tool.mjs'],
    ['names nobody uses', '@exports:B', ''],
  ]) {
    const run = withConsumers(f, [[pattern, 'B', subjects, 'callers']], `pattern-${name.length}`);
    assert.equal(run.status, 0, `R13-3: ${name}: ${run.errors.join('\n')}`);
    assert.equal(noticesOf(run).length, 1, `R13-3: ${name}: ${run.lines.join('\n')}`);
    assert.ok(noticesOf(run)[0].startsWith(`notice consumers.tsv: ${pattern} `), noticesOf(run)[0]);
    const summary = JSON.parse(readFileSync(resolve(run.out, 'summary.json'), 'utf8'));
    assert.deepEqual(
      summary.notices.map((notice) => `notice ${notice}`),
      noticesOf(run),
    );
  }
  // Each row is judged by itself.
  const rows = withConsumers(
    f,
    [
      ['\\brun\\b', 'B', '', 'callers of run'],
      ['\\bnowhere\\b', 'B', '', 'callers of nothing'],
    ],
    'rows',
  );
  assert.deepEqual(
    noticesOf(rows).map((line) => line.split(' ')[2]),
    ['\\bnowhere\\b'],
  );
});
