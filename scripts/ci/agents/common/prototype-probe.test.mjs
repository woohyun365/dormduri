import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

const htyc = resolve(import.meta.dirname, '../../../htyc.mjs');
const temporary = [];
test.after(() => temporary.forEach((path) => rmSync(path, { recursive: true, force: true })));

const temporaryDirectory = (name) => {
  const path = mkdtempSync(resolve(tmpdir(), name));
  temporary.push(path);
  return path;
};
const git = (cwd, ...args) =>
  execFileSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', ...args], {
    cwd,
    encoding: 'utf8',
  });

function writeTree(root, files) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(resolve(root, path)), { recursive: true });
    writeFileSync(resolve(root, path), text);
  }
}

const testFile = (title, module, call) =>
  `import assert from 'node:assert/strict';\nimport test from 'node:test';\n\ntest('${title}', async () => {\n  const { value } = await import(${JSON.stringify(module)});\n  assert.equal(value, ${call});\n});\n`;
const FILES = {
  '.gitignore': 'node_modules/\nignored.md\n',
  'src/label.mjs': 'export const value = 1;\n',
  'src/kept.mjs': 'export const value = 2;\n',
  'test/label.test.mjs': testFile('라벨 값을 읽는다', '../src/label.mjs', 1),
  'test/kept.test.mjs': testFile('kept value', '../src/kept.mjs', 2),
  'docs/guide.md': [
    '# Guide',
    '',
    'See the [label module](../src/label.mjs) and [how it is',
    'read](./label.md#reading).',
    '',
    '```md',
    '[in a fence](../src/label.mjs)',
    '```',
    '',
    '`label`은 값 하나를 둡니다. relabel과 label-maker는 다른 이름입니다.',
    '',
  ].join('\n'),
  'docs/label.md': '# Label\n\n## Reading\n\nBack to the [guide](./guide.md).\n',
  'docs/unused.md': '# Nothing points here\n',
};
const NODE_TEST = (...files) => [process.execPath, '--test', ...files];
const SUITE = { id: 'unit', command: NODE_TEST('test/label.test.mjs', 'test/kept.test.mjs') };

// A committed repository with an uncommitted edit, an untracked document and an ignored one.
function fixture(extra = {}) {
  const root = temporaryDirectory('prototype-probe-');
  writeTree(root, { ...FILES, ...extra });
  git(root, 'init', '-q');
  // git starts a detached `git maintenance run --auto` after a commit (seen with git 2.55); its lock file would come and go
  // in .git/objects, which state() lists before and after a run.
  git(root, 'config', 'maintenance.auto', 'false');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'fixture');
  writeTree(root, {
    'src/kept.mjs': 'export const value = 2; // edited\n',
    'docs/new.md': '[label](../src/label.mjs)\n',
    'ignored.md': '[label](src/label.mjs)\n',
  });
  return root;
}

function state(root) {
  const files = [];
  const walk = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = resolve(directory, entry.name);
      if (entry.name === '.git') continue;
      if (entry.isDirectory()) walk(path);
      else files.push([path, createHash('sha256').update(readFileSync(path)).digest('hex')]);
    }
  };
  walk(root);
  return {
    files: files.sort(),
    index: createHash('sha256')
      .update(readFileSync(resolve(root, '.git/index')))
      .digest('hex'),
    status: git(root, '--no-optional-locks', 'status', '--porcelain'),
    worktrees: git(root, 'worktree', 'list', '--porcelain'),
    objects: readdirSync(resolve(root, '.git/objects'), { recursive: true }).sort(),
  };
}

// Through the bundle command, as a reader runs it.
function start(root, spec, { flags = [], out, env = {} } = {}) {
  const directory = temporaryDirectory('prototype-probe-spec-');
  const specPath = resolve(directory, 'spec.json');
  writeFileSync(specPath, typeof spec === 'string' ? spec : JSON.stringify(spec));
  const output = out ?? resolve(directory, 'out');
  const { NODE_TEST_CONTEXT: _context, ...environment } = process.env;
  const child = spawn(
    process.execPath,
    [htyc, 'common:prototype-probe', '--spec', specPath, '--out', output, ...flags],
    { cwd: root, env: { ...environment, ...env }, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const text = { stdout: '', stderr: '' };
  for (const name of ['stdout', 'stderr']) {
    child[name].setEncoding('utf8');
    child[name].on('data', (chunk) => (text[name] += chunk));
  }
  const ended = new Promise((done) =>
    child.on('close', (code, signal) => done({ code, signal, out: output, ...text })),
  );
  return { child, ended };
}
const run = (root, spec, options) => start(root, spec, options).ended;
const probe = ({ out }) => {
  const path = resolve(out, 'probe.json');
  assert.ok(existsSync(path), 'R8c-2: no probe result');
  return JSON.parse(readFileSync(path, 'utf8'));
};
const places = (result, kind) =>
  result.left.filter((row) => row.kind === kind).map(({ path, line }) => `${path}:${line}`);

test('a deletion that breaks a suite names the test and counts the links, anchors and words that stay (R8c-2)', async () => {
  const root = fixture();
  const before = state(root);
  const ended = await run(root, {
    changes: [{ delete: 'src/label.mjs' }, { delete: 'docs/label.md' }],
    suites: [SUITE],
  });
  assert.equal(ended.code, 1, `R8c-2: ${ended.stderr}`);
  const result = probe(ended);
  const [suite] = result.suites;
  assert.equal(suite.status, 'broken');
  assert.deepEqual([suite.before.exit, suite.after.exit], [0, 1]);
  assert.deepEqual([suite.before.pass, suite.after.pass], [2, 1]);
  assert.deepEqual(
    suite.newFailures.map(({ file, name }) => [file, name]),
    [['test/label.test.mjs', '라벨 값을 읽는다']],
  );
  assert.match(suite.newFailures[0].firstLine, /label\.mjs/u);
  assert.deepEqual(places(result, 'link'), ['docs/guide.md:3', 'docs/new.md:1']);
  assert.deepEqual(places(result, 'anchor'), ['docs/guide.md:4']);
  // Line 7 is in a fence: no link, but the name is there. The words of both changes are the same, so a line counts once.
  assert.deepEqual(places(result, 'word'), [
    'docs/guide.md:3',
    'docs/guide.md:4',
    'docs/guide.md:7',
    'docs/guide.md:10',
    'docs/new.md:1',
    'test/label.test.mjs:5',
  ]);
  assert.deepEqual(result.summary, {
    suites: 1,
    broken: 1,
    fewer: 0,
    unclear: 0,
    newFailures: 1,
    links: 2,
    anchors: 1,
    words: 6,
    unseen: 0,
  });
  assert.match(ended.stdout, /unit\tbroken\texit 0 -> 1/u);
  assert.match(ended.stdout, /test\/label\.test\.mjs > 라벨 값을 읽는다/u);
  assert.match(ended.stdout, /anchor\tdocs\/guide\.md:4/u);
  assert.match(readFileSync(resolve(ended.out, 'unit.before.log'), 'utf8'), /ℹ pass 2/u);
  assert.match(readFileSync(resolve(ended.out, 'unit.after.log'), 'utf8'), /ℹ fail 1/u);
  assert.deepEqual(state(root), before);
});

test('an image, an HTML target and a link around an image count as links (R8c-2, r1 m1-F2)', async () => {
  const root = fixture({
    'docs/img/a.png': 'pixels\n',
    'docs/page.md': [
      '# Page',
      '',
      '![shown](./img/a.png "title")',
      '',
      '<img alt="shown" src="img/a.png">',
      '',
      '[![badge](img/a.png)](./unused.md) and <a href="./unused.md">unused</a>',
      '',
      '`![in code](img/a.png)` and ![elsewhere](https://example.com/img/a.png)',
      '',
      '```md',
      '![in a fence](img/a.png)',
      '```',
      '',
      '<img src=img/a.png> and <a href="with space.md">a name with a space</a>',
      '',
      '![shown](<img/a.png> "title") and [a name with a space](<with space.md>)',
      '',
      '[by reference]: <with space.md>',
      '',
    ].join('\n'),
    'docs/with space.md': '# A space in the name\n',
  });
  // Neither name is found by its default word: the documents write relative paths.
  const result = probe(
    await run(root, {
      changes: [
        { delete: 'docs/img' },
        { move: 'docs/unused.md', to: 'docs/kept/unused.md' },
        { delete: 'docs/with space.md', words: ['A space in the name'] },
      ],
      suites: [{ id: 'nothing', command: [process.execPath, '-e', '0'] }],
    }),
  );
  assert.deepEqual(
    result.left.map(({ kind, path, line, target }) => [kind, `${path}:${line}`, target]),
    [
      ['link', 'docs/page.md:3', 'docs/img/a.png'],
      ['link', 'docs/page.md:5', 'docs/img/a.png'],
      ['link', 'docs/page.md:7', 'docs/img/a.png'],
      ['link', 'docs/page.md:7', 'docs/unused.md'],
      ['link', 'docs/page.md:7', 'docs/unused.md'],
      ['link', 'docs/page.md:15', 'docs/img/a.png'],
      ['link', 'docs/page.md:15', 'docs/with space.md'],
      ['link', 'docs/page.md:17', 'docs/img/a.png'],
      ['link', 'docs/page.md:17', 'docs/with space.md'],
      ['link', 'docs/page.md:19', 'docs/with space.md'],
    ],
    'r1 m1-F2: the links that are left',
  );
});

// The suites of the next two tests list the files of the disposable copy, never this repository's tree, so they are shell
// lines of the fixture and this file stays in the agent workflow suite (repo-policy-test-files.test.mjs).
test('a suite that lists files with git sees the changes as a commit would hold them (R8c-2, r1 m2-F2)', async () => {
  const suite = (id, code) => ({
    id,
    tests: false,
    command: [
      process.execPath,
      '--input-type=module',
      '-e',
      `import { execFileSync, execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const list = (path = '') => execSync('git ls-files -z -- ' + path, { encoding: 'utf8' }).split('\\0').filter(Boolean);
${code}`,
    ],
  });
  const root = fixture();
  // The index of the checkout holds a new file that is not committed: both copies list it.
  writeTree(root, { 'docs/staged.md': '# Staged\n' });
  git(root, 'add', 'docs/staged.md');
  const before = state(root);
  const ended = await run(root, {
    changes: [
      { move: 'docs/unused.md', to: 'moved/unused.md' },
      { move: 'src', to: 'lib' },
      { delete: 'docs/label.md' },
    ],
    suites: [
      suite('reads', 'for (const file of list()) readFileSync(file);'),
      suite('registered', "if (list('moved').length) process.exit(3);"),
      suite('names', 'console.log(list().join("\\n"));'),
      suite('clean', "execFileSync('git', ['diff-files', '--quiet', '--', 'test']);"),
    ],
  });
  const result = probe(ended);
  const names = (moment) =>
    readFileSync(resolve(ended.out, `names.${moment}.log`), 'utf8')
      .trim()
      .split('\n');
  const kept = ['.gitignore', 'docs/guide.md', 'docs/staged.md'];
  const tests = ['test/kept.test.mjs', 'test/label.test.mjs'];
  assert.deepEqual(
    names('after'),
    [...kept, 'lib/kept.mjs', 'lib/label.mjs', 'moved/unused.md', ...tests],
    'r1 m2-F2: the list of the changed copy',
  );
  assert.deepEqual(names('before'), [
    ...['.gitignore', 'docs/guide.md', 'docs/label.md', 'docs/staged.md', 'docs/unused.md'],
    ...['src/kept.mjs', 'src/label.mjs', ...tests],
  ]);
  assert.deepEqual(
    result.suites.map(({ id, status }) => [id, status]),
    [
      ['reads', 'same'],
      ['registered', 'broken'],
      ['names', 'same'],
      ['clean', 'same'],
    ],
  );
  assert.deepEqual(state(root), before);
});

test('an index entry whose file is gone moves or goes with its directory (R8c-2)', async () => {
  const root = fixture({ 'src/gone.mjs': '', 'docs/gone.md': '' });
  rmSync(resolve(root, 'src/gone.mjs'));
  rmSync(resolve(root, 'docs/gone.md'));
  const ended = await run(root, {
    changes: [{ move: 'src', to: 'lib' }, { delete: 'docs' }],
    suites: [{ id: 'names', tests: false, command: ['sh', '-c', 'git ls-files src lib docs'] }],
  });
  assert.equal(probe(ended).suites[0].status, 'same');
  assert.equal(
    readFileSync(resolve(ended.out, 'names.after.log'), 'utf8'),
    'lib/gone.mjs\nlib/kept.mjs\nlib/label.mjs\n',
  );
});

// A Git hook runs its commands with these variables.
test('Git variables that name the checkout reach neither its index nor a suite (R8c-2)', async () => {
  const root = fixture();
  const before = state(root);
  const ended = await run(
    root,
    {
      changes: [{ delete: 'docs/unused.md' }],
      suites: [
        {
          id: 'index',
          tests: false,
          command: [
            process.execPath,
            '-e',
            "require('node:child_process').execFileSync('git', ['rm', '-q', '--cached', 'src/label.mjs']);",
          ],
        },
      ],
    },
    {
      env: {
        GIT_DIR: resolve(root, '.git'),
        GIT_INDEX_FILE: resolve(root, '.git/index'),
        GIT_WORK_TREE: root,
      },
    },
  );
  assert.equal(probe(ended).suites[0].status, 'same');
  assert.deepEqual(state(root), before);
});

test('a change that leaves the suite and every reference whole ends with exit 0 (R8c-2)', async () => {
  const root = fixture();
  const ended = await run(root, {
    changes: [
      { delete: 'docs/unused.md' },
      { move: 'docs/label.md', to: 'notes/tag.md', words: ['docs/label'] },
    ],
    suites: [SUITE],
  });
  const left = probe(ended).left.map(({ kind, path, line }) => [kind, path, line]);
  // The moved document is still linked from the guide.
  assert.deepEqual(left, [['anchor', 'docs/guide.md', 4]]);
  assert.equal(ended.code, 1);

  const clean = await run(root, { changes: [{ delete: 'docs/unused.md' }], suites: [SUITE] });
  const result = probe(clean);
  assert.equal(clean.code, 0, clean.stdout);
  assert.equal(result.suites[0].status, 'same');
  assert.deepEqual(result.left, []);
  assert.deepEqual(result.changes, [{ delete: 'docs/unused.md', words: ['unused'], files: 1 }]);
});

test('the changes apply together, and a link is read from where its document was and is (R8c-2)', async () => {
  const root = fixture({
    'a/one.md': '[two](./two.md) [gone](./gone.md) [guide](../docs/guide.md)\n',
    'a/two.md': '# Two\n',
    'a/four.md': '# Four\n',
    'a/gone.md': '# Gone\n',
    'b/three.md': '# Three\n',
    'c/index.md': '[one](../a/one.md)\n[three](../b/three.md)\n[four](../a/four.md)\n',
  });
  // a/four.md takes the name that b/three.md gives up, so a link to that name still reaches a document.
  const ended = await run(root, {
    changes: [
      { delete: 'a/gone.md', words: ['gone.md'] },
      { move: 'a/one.md', to: 'b/one.md' },
      { move: 'a/two.md', to: 'b/two.md' },
      { move: 'a/four.md', to: 'b/three.md' },
      { move: 'b/three.md', to: 'd/three.md' },
    ],
    suites: [{ id: 'list', command: [process.execPath, '-e', LIST] }],
  });
  const result = probe(ended);
  const listed = readFileSync(resolve(ended.out, 'list.after.log'), 'utf8').trim().split('\n');
  assert.deepEqual(
    listed.filter((path) => /^[abcd]\//u.test(path)),
    ['b/one.md', 'b/three.md', 'b/two.md', 'c/index.md', 'd/three.md'],
  );
  // b/one.md still reaches b/two.md; its link to the deleted file is read from the old place too.
  assert.deepEqual(
    result.left
      .filter(({ kind }) => kind === 'link')
      .map(({ path, line, target }) => [path, line, target]),
    [
      ['b/one.md', 1, 'a/gone.md'],
      ['c/index.md', 1, 'a/one.md'],
      ['c/index.md', 3, 'a/four.md'],
    ],
  );
  // A move that keeps the name looks for the old path, a rename for the name.
  assert.deepEqual(
    result.changes.map(({ words }) => words),
    [['gone.md'], ['a/one.md'], ['a/two.md'], ['four'], ['b/three.md']],
  );
});
const LIST =
  "const { readdirSync } = require('node:fs'); console.log(readdirSync('.', { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => (e.parentPath + '/' + e.name).replace(/^\\.\\//, '').replace(process.cwd() + '/', '')).sort().join('\\n'))";

test('a long list of places is cut in the printed lines and whole in the result (R8c-2)', async () => {
  const root = fixture({ 'docs/many.md': 'the retired name\n'.repeat(53) });
  const ended = await run(root, {
    changes: [{ delete: 'docs/unused.md', words: ['retired name'] }],
    suites: [SUITE],
  });
  assert.equal(ended.code, 1);
  assert.equal(places(probe(ended), 'word').length, 53);
  assert.equal(ended.stdout.match(/^word\tdocs\/many\.md:/gmu).length, 50);
  assert.match(ended.stdout, /^\.\.\. 3 more in probe\.json$/mu);
});

test('a directory moves with its files, and its default word is its path (R8c-2)', async () => {
  const root = fixture({ 'README.md': 'The docs/ directory.\n' });
  const ended = await run(root, {
    changes: [{ move: 'docs', to: 'handbook' }],
    suites: [SUITE],
  });
  const result = probe(ended);
  assert.deepEqual(result.changes, [{ move: 'docs', to: 'handbook', words: ['docs'], files: 4 }]);
  assert.deepEqual(
    result.left.map(({ kind, path, line }) => [kind, path, line]),
    [['word', 'README.md', 1]],
  );
  assert.equal(result.suites[0].status, 'same');
});

test('a test that failed before the change is no new failure, also when its file moves (R8c-2)', async () => {
  const root = fixture({ 'test/kept.test.mjs': testFile('kept value', '../src/kept.mjs', 3) });
  const ended = await run(root, {
    changes: [{ move: 'test/kept.test.mjs', to: 'test/moved.test.mjs', words: ['nowhere'] }],
    suites: [
      { id: 'glob', command: NODE_TEST('test/*.test.mjs') },
      { id: 'named', command: NODE_TEST('test/label.test.mjs', 'test/kept.test.mjs') },
    ],
  });
  const [glob, named] = probe(ended).suites;
  assert.deepEqual([glob.status, glob.before.fail, glob.after.fail], ['same', 1, 1]);
  assert.deepEqual(glob.newFailures, []);
  // The command names the old path: node runs the other file only, and the lost test is no pass.
  assert.deepEqual(
    [named.status, named.after.exit, named.before.tests, named.after.tests],
    ['fewer', 0, 2, 1],
  );
  assert.equal(ended.code, 1);
});

test('a command that ends before its tests is broken, or unclear when it failed before (R8c-2)', async () => {
  const imported = [
    process.execPath,
    '--import',
    './src/label.mjs',
    '--test',
    '--test-isolation=none',
    'test/kept.test.mjs',
  ];
  const quiet =
    "import { existsSync } from 'node:fs'; if (existsSync('src/label.mjs')) console.log('ℹ tests 1\\nℹ pass 1\\nℹ fail 0');";
  const spec = {
    changes: [{ delete: 'src/label.mjs', words: ['nowhere'] }],
    suites: [
      { id: 'imported', command: imported },
      { id: 'quiet', command: [process.execPath, '--input-type=module', '-e', quiet] },
    ],
  };
  const passing = await run(fixture(), spec);
  const [broken, uncounted] = probe(passing).suites;
  assert.equal(broken.status, 'broken');
  assert.deepEqual(broken.newFailures, []);
  assert.match(broken.detail, /ERR_MODULE_NOT_FOUND|Node\.js v/u);
  assert.equal(uncounted.status, 'unclear');
  assert.match(uncounted.detail, /no test count/u);
  const failing = await run(
    fixture({ 'test/kept.test.mjs': testFile('kept value', '../src/kept.mjs', 3) }),
    spec,
  );
  const [unclear] = probe(failing).suites;
  assert.equal(unclear.status, 'unclear');
  assert.match(unclear.detail, /the one after the changes names no failing test/u);
});

test('a suite in which no test passed before the changes is unclear (R8c-2, r2 F1)', async () => {
  const skipped = "import test from 'node:test';\n\ntest('left out', { skip: true }, () => {});\n";
  const root = fixture({
    'test/skipped.test.mjs': skipped,
    'test/unlinked.test.mjs': "import 'a-package-that-is-not-installed';\n",
  });
  const ended = await run(root, {
    changes: [{ delete: 'docs/unused.md' }],
    suites: [
      { id: 'absent', command: NODE_TEST('test/absent-*.test.mjs') },
      { id: 'skipped', command: NODE_TEST('test/skipped.test.mjs') },
      { id: 'unlinked', command: NODE_TEST('test/unlinked.test.mjs') },
      { id: 'some', command: NODE_TEST('test/skipped.test.mjs', 'test/kept.test.mjs') },
    ],
  });
  const { suites } = probe(ended);
  assert.deepEqual(
    suites.map(({ id, status }) => [id, status]),
    [
      ['absent', 'unclear'],
      ['skipped', 'unclear'],
      ['unlinked', 'unclear'],
      ['some', 'same'],
    ],
    'r2 F1: a suite that can show no break counts as unchanged',
  );
  assert.deepEqual(
    suites.map(({ before }) => [before.tests, before.pass]),
    [
      [0, 0],
      [1, 0],
      [1, 0],
      [2, 1],
    ],
  );
  assert.match(suites[1].detail, /before: no test passed/u);
  assert.equal(ended.code, 1);
});

// OSS-RL P13 R13-2: `node --test` counts a file in which a name pattern selects no test as one test that passed, under the
// name of the file, so a wrong pattern looked like a suite that stays whole.
const NAMED = (pattern, ...files) =>
  NODE_TEST(`--test-name-pattern=${pattern}`, ...(files.length ? files : SUITE.command.slice(2)));
test('a name pattern that selects no test in the first run is unclear (OSS-RL P13 R13-2)', async () => {
  const ended = await run(fixture(), {
    changes: [{ delete: 'docs/unused.md' }],
    suites: [{ id: 'none', command: NAMED('no such title') }],
  });
  const [suite] = probe(ended).suites;
  assert.equal(suite.status, 'unclear', 'R13-2: only files passed');
  assert.match(suite.detail, /^before: all 2 that passed are files /u);
  assert.equal('notice' in suite, false);
  assert.deepEqual([suite.before.pass, suite.after.pass], [2, 2]);
  assert.equal(ended.code, 1);
});

// A suite can run the tests in a directory of the copy, and a file has the name that directory gives it.
test('files in which no test ran are known by their path from any directory (OSS-RL P13 R13-2)', async () => {
  const root = fixture({
    'pkg/test/one.test.mjs': "import test from 'node:test';\n\ntest('one works', () => {});\n",
    'pkg/test/two.test.mjs': "import test from 'node:test';\n\ntest('two works', () => {});\n",
  });
  const within = (directory, pattern, ...files) => [
    ...['sh', '-c', `cd ${directory} && exec "$0" "$@"`],
    ...NODE_TEST(`--test-name-pattern=${pattern}`, ...files),
  ];
  const ended = await run(root, {
    changes: [{ delete: 'docs/unused.md' }],
    suites: [
      { id: 'none', command: within('pkg', 'no such', 'test/one.test.mjs', 'test/two.test.mjs') },
      { id: 'deep', command: within('pkg/test', 'no such', 'one.test.mjs') },
      { id: 'up', command: within('docs', 'no such', '../pkg/test/one.test.mjs') },
      { id: 'far', command: within('pkg/test', 'no such', '../../test/kept.test.mjs') },
      { id: 'one', command: within('pkg', 'one works', 'test/one.test.mjs', 'test/two.test.mjs') },
      { id: 'every', command: within('pkg', 'works', 'test/one.test.mjs', 'test/two.test.mjs') },
    ],
  });
  const { suites } = probe(ended);
  assert.deepEqual(
    suites.map(({ id, status, notice }) => [id, status, notice !== undefined]),
    [
      ['none', 'unclear', false],
      ['deep', 'unclear', false],
      ['up', 'unclear', false],
      ['far', 'unclear', false],
      ['one', 'same', true],
      ['every', 'same', false],
    ],
    'R13-2: files by their path from a directory',
  );
  assert.match(suites[0].detail, /^before: all 2 that passed are files /u);
  assert.match(suites[4].notice, /^before: 1 of the 2 that passed is a file /u);
  assert.equal(ended.code, 1);
});

test('a file in which a name pattern selects no test is told when another one has one (OSS-RL P13 R13-2)', async () => {
  const root = fixture({
    'test/group.test.mjs':
      "import test, { describe } from 'node:test';\n\ndescribe('src/kept.mjs', () => {\n  test('in a group', () => {});\n});\n",
  });
  const ended = await run(root, {
    changes: [{ delete: 'docs/unused.md' }],
    suites: [
      { id: 'one', command: NAMED('kept value') },
      { id: 'every', command: NAMED('kept value|라벨') },
      // The name of a suite can be a path; it is no file that passed.
      { id: 'group', command: NODE_TEST('test/group.test.mjs') },
    ],
  });
  const { suites } = probe(ended);
  assert.deepEqual(
    suites.map(({ id, status }) => [id, status]),
    [
      ['one', 'same'],
      ['every', 'same'],
      ['group', 'same'],
    ],
    'R13-2: the judgment stays',
  );
  assert.match(
    suites[0].notice ?? 'no notice',
    /^before: 1 of the 2 that passed is a file /u,
    'R13-2: how many are files',
  );
  assert.deepEqual(
    suites.map((suite) => 'notice' in suite),
    [true, false, false],
  );
  assert.deepEqual(
    ended.stdout.split('\n').filter((line) => line.startsWith('  ')),
    [`  ${suites[0].notice}`],
    'R13-2: one line under the suite',
  );
  assert.equal(ended.code, 0, ended.stdout);
});

test('a word that no line had before the changes is named (R8c-2, r2 F1)', async () => {
  const root = fixture();
  const ended = await run(root, {
    changes: [
      { delete: 'docs/unused.md', words: ['Nothing points here', 'relabeled'] },
      { move: 'docs/label.md', to: 'docs/tag.md', words: ['Back to the'] },
    ],
    suites: [SUITE],
  });
  const result = probe(ended);
  // The first word was in the deleted file only: it is gone, which is what the search has to show.
  assert.deepEqual(result.unseen, ['relabeled'], 'r2 F1: the word that finds nothing');
  assert.equal(result.summary.unseen, 1);
  assert.match(
    ended.stdout,
    /^unseen\trelabeled\tno line and no path had it before the changes$/mu,
  );

  const exitOf = async (words) => {
    const one = await run(root, {
      changes: [{ delete: 'docs/unused.md', words }],
      suites: [SUITE],
    });
    return [one.code, probe(one).left, probe(one).unseen];
  };
  assert.deepEqual(await exitOf(['unsued']), [1, [], ['unsued']], 'r2 F1: only a misspelled word');
  // Nobody writes the whole path, but it is a path of the tree and no misspelling.
  assert.deepEqual(await exitOf(['docs/unused.md']), [0, [], []]);
});

test('a run without a result is unclear and never counts as unchanged (R8c-2)', async () => {
  const root = fixture();
  const ended = await run(root, {
    timeoutSeconds: 3,
    changes: [{ delete: 'docs/unused.md' }],
    suites: [
      { id: 'hang', command: [process.execPath, '-e', 'setInterval(() => {}, 1000)'] },
      { id: 'silent', command: [process.execPath, '-e', 'process.exit(3)'] },
      { id: 'absent', command: ['no-such-command-of-this-test'] },
    ],
  });
  const result = probe(ended);
  assert.deepEqual(
    result.suites.map(({ id, status }) => [id, status]),
    [
      ['hang', 'unclear'],
      ['silent', 'unclear'],
      ['absent', 'unclear'],
    ],
  );
  assert.match(result.suites[0].detail, /no exit within 3000 ms/u);
  assert.equal(result.summary.unclear, 3);
  assert.equal(ended.code, 1);
});

test('the two runs of a suite do not see each other and get linked packages when asked (R8c-2)', async () => {
  const root = fixture({
    'package.json': '{ "name": "root", "type": "module" }\n',
    'node_modules/dep/package.json': '{ "name": "dep", "type": "module", "main": "index.mjs" }\n',
    'node_modules/dep/index.mjs': 'export const value = 1;\n',
  });
  const once =
    "import { existsSync, writeFileSync } from 'node:fs'; if (existsSync('left.txt')) process.exit(4); writeFileSync('left.txt', '');";
  const spec = {
    changes: [{ delete: 'docs/unused.md' }],
    suites: [
      { id: 'once', tests: false, command: [process.execPath, '--input-type=module', '-e', once] },
      {
        id: 'dep',
        tests: false,
        command: [
          process.execPath,
          '--input-type=module',
          '-e',
          "import 'dep'; if (process.env.pnpm_config_verify_deps_before_run !== 'false') process.exit(5);",
        ],
      },
    ],
  };
  const before = state(root);
  const linked = await run(root, spec, { flags: ['--link-node-modules'] });
  assert.deepEqual(
    probe(linked).suites.map(({ status, after }) => [status, after.exit]),
    [
      ['same', 0],
      ['same', 0],
    ],
  );
  assert.equal(linked.code, 0);
  const bare = await run(root, spec);
  assert.equal(probe(bare).suites[1].status, 'unclear');
  assert.deepEqual(state(root), before);
});

// Only the spec reporter of node and the default reporter of Vitest have a test count that is read. In any other output a
// test that went, or a pattern that selects none, looked like a suite that stays whole (OSS-RL P14 R14-1).
const REPORTED = (reporter, ...args) => NODE_TEST(`--test-reporter=${reporter}`, ...args);
// A command that prints one text before docs/unused.md is deleted and another one after it.
const PRINTS = (before, after) => [
  process.execPath,
  '-e',
  `console.log(require('node:fs').existsSync('docs/unused.md') ? ${JSON.stringify(before)} : ${JSON.stringify(after)});`,
];
const NODE_COUNT = 'ℹ tests 2\nℹ pass 2\nℹ fail 0';
const statuses = ({ suites }) => suites.map(({ id, status }) => [id, status]);

test('a suite whose output has no test count that is read is unclear (OSS-RL P14 R14-1)', async () => {
  const below = (command) => ['sh', '-c', 'cd test && exec "$0" "$@"', ...command];
  const ended = await run(fixture(), {
    changes: [{ delete: 'test/label.test.mjs' }],
    suites: [
      ...['tap', 'dot', 'junit'].flatMap((name) => [
        { id: `fewer-${name}`, command: REPORTED(name, 'test/*.test.mjs') },
        { id: `below-${name}`, command: below(REPORTED(name, '*.test.mjs')) },
        {
          id: `pattern-${name}`,
          command: REPORTED(name, '--test-name-pattern=no such title', 'test/*.test.mjs'),
        },
        { id: `glob-${name}`, command: REPORTED(name, 'none/*.test.mjs') },
      ]),
      { id: 'guard', command: [process.execPath, '-e', '0'] },
      { id: 'spec', command: REPORTED('spec', 'test/*.test.mjs') },
      // A failure that is new says more than the missing count.
      {
        id: 'breaks',
        command: [process.execPath, '-e', "require('node:fs').readFileSync('test/label.test.mjs')"],
      },
    ],
  });
  const result = probe(ended);
  assert.deepEqual(
    statuses(result),
    [
      ...['tap', 'dot', 'junit'].flatMap((name) =>
        ['fewer', 'below', 'pattern', 'glob'].map((id) => [`${id}-${name}`, 'unclear']),
      ),
      ['guard', 'unclear'],
      ['spec', 'fewer'],
      ['breaks', 'broken'],
    ],
    'R14-1: a suite without a test count',
  );
  const detail = (id) => result.suites.find((suite) => suite.id === id).detail;
  assert.match(detail('guard'), /^before and after: the output has no test count/u);
  assert.match(detail('guard'), /spec reporter of node.+Vitest.+"tests": false/u);
  // TAP is what tests print, so the field is not the way out (OSS-RL P17 R17-2).
  assert.match(detail('fewer-tap'), /spec reporter of node.+Vitest/u);
  assert.doesNotMatch(detail('fewer-tap'), /"tests": false/u);
  assert.equal(result.summary.unclear, 13);
  assert.equal(ended.code, 1);
});

test('a suite with a test count in one run only is unclear (OSS-RL P14 R14-1)', async () => {
  const ended = await run(fixture(), {
    changes: [{ delete: 'docs/unused.md' }],
    suites: [
      { id: 'after-only', command: PRINTS('nothing', NODE_COUNT) },
      { id: 'before-only', command: PRINTS(NODE_COUNT, 'nothing') },
    ],
  });
  const result = probe(ended);
  assert.deepEqual(
    statuses(result),
    [
      ['after-only', 'unclear'],
      ['before-only', 'unclear'],
    ],
    'R14-1: a count in one run only',
  );
  const [first, second] = result.suites.map(({ detail }) => detail);
  assert.match(first, /^before: the output has no test count/u);
  assert.match(second, /^after: the output has no test count/u);
  // The other run has a count, so the command runs tests and the field would not help.
  for (const detail of [first, second]) assert.doesNotMatch(detail, /"tests": false/u);
});

test('`tests: false` leaves the exits to compare when neither run has a test count (OSS-RL P14 R14-1)', async () => {
  const root = fixture();
  const said = (id, command) => ({ id, tests: false, command });
  const guard = said('guard', [process.execPath, '-e', '0']);
  const kept = said('kept', NODE_TEST('test/kept.test.mjs'));
  const ended = await run(root, {
    changes: [{ delete: 'docs/unused.md' }, { delete: 'test/label.test.mjs' }],
    suites: [
      guard,
      said('breaks', [process.execPath, '-e', "require('node:fs').readFileSync('docs/unused.md')"]),
      said('after-only', PRINTS('nothing', NODE_COUNT)),
      said('before-only', PRINTS(NODE_COUNT, 'nothing')),
      // Both runs have a count: it is compared as if the field were not there.
      said('counted', NODE_TEST('test/*.test.mjs')),
      kept,
    ],
  });
  assert.equal(ended.code, 1, `R14-1: ${ended.stderr}`);
  assert.deepEqual(statuses(probe(ended)), [
    ['guard', 'same'],
    ['breaks', 'broken'],
    ['after-only', 'unclear'],
    ['before-only', 'unclear'],
    ['counted', 'fewer'],
    ['kept', 'same'],
  ]);
  const clean = await run(root, {
    changes: [{ delete: 'docs/unused.md' }],
    suites: [guard, kept],
  });
  assert.equal(clean.code, 0, clean.stdout);
});

test('the default output of Vitest is counted, and a run that found no file is unclear (OSS-RL P14 R14-1)', async () => {
  // The result lines of Vitest 5.1.2, the last ones with `--passWithNoTests`.
  const passed = (files, tests) =>
    `\n Test Files  ${files} passed (${files})\n      Tests  ${tests} passed (${tests})\n   Start at  21:39:48\n`;
  const none = '\nNo test files found, exiting with code 0\n\nfilter: none/\n';
  const ended = await run(fixture(), {
    changes: [{ delete: 'docs/unused.md' }],
    suites: [
      { id: 'same', command: PRINTS(passed(2, 4), passed(2, 4)) },
      { id: 'fewer', command: PRINTS(passed(2, 4), passed(1, 2)) },
      { id: 'no-file', command: PRINTS(none, none) },
      { id: 'lost', command: PRINTS(passed(2, 4), none) },
    ],
  });
  const result = probe(ended);
  assert.deepEqual(
    statuses(result),
    [
      ['same', 'same'],
      ['fewer', 'fewer'],
      ['no-file', 'unclear'],
      ['lost', 'unclear'],
    ],
    'R14-1: the default output of Vitest',
  );
  assert.deepEqual(
    result.suites.slice(0, 2).map(({ before, after }) => [before.tests, after.tests]),
    [
      [4, 4],
      [4, 2],
    ],
  );
});

// The count of a suite is that of one runner. Results the output has beside it, of a second runner or in a form that is not
// read, were not in it: a test file of them went and the suite looked whole (OSS-RL P17 R17-1 to R17-3). The lines are
// those Vitest 5.1.2 and Playwright 1.66.1 print.
const VITEST = (tests) =>
  ` Test Files  1 passed (1)\n      Tests  ${tests} passed (${tests})\n   Start at  21:39:48\n`;
const INDENTED = NODE_COUNT.replace(/^.*$/gmu, '  $& ');
const VITEST_NO_FILE = 'No test files found, exiting with code 0\n\nfilter: none/\n';
const PLAYWRIGHT = (tests) =>
  `\nRunning ${tests} tests using 2 workers\n\n  ✓  1 pw/a.pw.mjs:2:1 › a one (1ms)\n\n  ${tests} passed (1.1s)\n`;
const REPORT_FILE = {
  junit: 'JUNIT report written to /tmp/vt/junit/output.xml',
  json: 'JSON report written to /tmp/vt/json/output.json',
  blob: 'blob report written to /tmp/vt/blob/blob.json',
};
const detailsOf = ({ suites }) => Object.fromEntries(suites.map(({ id, detail }) => [id, detail]));

test('a suite that runs a second test runner is unclear, not the same (OSS-RL P17 R17-1)', async () => {
  // The first command keeps its file, the second one loses test/label.test.mjs. The quotes keep the glob for node.
  const both = (first, second) => ['sh', '-c', `${first}; ${second}`];
  const node = (reporter, files) =>
    `'${process.execPath}' --test --test-reporter=${reporter} ${files}`;
  const kept = node('spec', 'test/kept.test.mjs');
  const lost = (reporter) => node(reporter, "'test/[l]*.test.mjs'");
  const ended = await run(fixture(), {
    changes: [{ delete: 'test/label.test.mjs' }, { delete: 'docs/unused.md' }],
    suites: [
      { id: 'spec-tap', command: both(kept, lost('tap')) },
      { id: 'tap-spec', command: both(lost('tap'), kept) },
      { id: 'spec-dot', command: both(kept, lost('dot')) },
      { id: 'spec-junit', command: both(kept, lost('junit')) },
      // The dot reporter prints a cross for a test that failed.
      {
        id: 'spec-dot-cross',
        command: PRINTS(`${NODE_COUNT}\n..X.`, `${NODE_COUNT}\n..X`),
      },
      {
        id: 'spec-vitest',
        command: PRINTS(`${NODE_COUNT}\n${VITEST(4)}`, `${NODE_COUNT}\n${VITEST(2)}`),
      },
      {
        id: 'vitest-spec',
        command: PRINTS(`${VITEST(4)}${NODE_COUNT}`, `${VITEST(2)}${NODE_COUNT}`),
      },
      // The count of node is read from a summary with blanks around it too.
      {
        id: 'indented-spec-vitest',
        command: PRINTS(`${INDENTED}\n${VITEST(4)}`, `${INDENTED}\n${VITEST(2)}`),
      },
      { id: 'vitest-vitest', command: PRINTS(VITEST(4) + VITEST(2), VITEST(2) + VITEST(2)) },
      {
        id: 'spec-playwright',
        command: PRINTS(`${NODE_COUNT}\n${PLAYWRIGHT(4)}`, `${NODE_COUNT}\n${PLAYWRIGHT(2)}`),
      },
      ...Object.entries(REPORT_FILE).map(([name, line]) => ({
        id: `spec-vitest-${name}`,
        command: PRINTS(`${NODE_COUNT}\n${line}`, `${NODE_COUNT}\n${line}`),
      })),
      // Two outputs of the spec reporter are counted together.
      { id: 'spec-spec', command: both(kept, lost('spec')) },
    ],
  });
  const result = probe(ended);
  assert.deepEqual(
    statuses(result),
    [
      ...['spec-tap', 'tap-spec', 'spec-dot', 'spec-junit', 'spec-dot-cross'],
      ...['spec-vitest', 'vitest-spec', 'indented-spec-vitest', 'vitest-vitest', 'spec-playwright'],
      ...['spec-vitest-junit', 'spec-vitest-json', 'spec-vitest-blob'],
    ]
      .map((id) => [id, 'unclear'])
      .concat([['spec-spec', 'fewer']]),
    'R17-1: a suite that runs two test runners',
  );
  const details = detailsOf(result);
  assert.match(details['spec-tap'], /^before: TAP; after: TAP\b/u);
  assert.match(details['spec-dot'], /^before: dot\b/u);
  assert.match(details['vitest-vitest'], /^before: more than one test runner; after: more than/u);
  for (const { id, detail = '' } of result.suites.slice(0, -1)) {
    assert.match(detail, /each runner a suite of its own.+spec reporter of node.+Vitest/u, id);
    assert.doesNotMatch(detail, /"tests": false/u, id);
  }
  assert.equal(ended.code, 1);
});

test('`tests: false` does not make a suite that runs tests the same (OSS-RL P17 R17-2)', async () => {
  const said = (id, command) => ({ id, tests: false, command });
  const printed = {
    'vitest-no-file': VITEST_NO_FILE,
    'vitest-no-file-color': '\u001b[31mNo test files found, exiting with code 0\u001b[39m\n',
    ...Object.fromEntries(
      Object.entries(REPORT_FILE).map(([name, line]) => [`vitest-${name}`, line]),
    ),
    // Each line alone: the failures reporter has no start line, and a run in which no test passed has no such summary.
    'playwright-start': '\nRunning 4 tests using 2 workers\n',
    'playwright-start-one': '\nRunning 1 test using 1 worker\n',
    'playwright-start-shard': '\nRunning 4 tests using 2 workers, shard 1 of 2\n',
    'playwright-summary-ms': '  4 passed (336ms)\n',
    'playwright-summary-s': '  4 passed (1.1s)\n',
    'playwright-summary-m': '  1 failed\n  4 passed (2.3m)\n',
    'playwright-summary-h': '  4 passed (1.0h)\n',
  };
  const ended = await run(fixture(), {
    changes: [{ delete: 'test/label.test.mjs' }, { delete: 'docs/unused.md' }],
    suites: [
      ...['tap', 'junit'].flatMap((name) => [
        said(`fewer-${name}`, REPORTED(name, 'test/*.test.mjs')),
        said(`glob-${name}`, REPORTED(name, 'none/*.test.mjs')),
      ]),
      ...Object.entries(printed).map(([id, text]) => said(id, PRINTS(text, text))),
    ],
  });
  const result = probe(ended);
  const ids = ['fewer-tap', 'glob-tap', 'fewer-junit', 'glob-junit', ...Object.keys(printed)];
  assert.deepEqual(
    statuses(result),
    ids.map((id) => [id, 'unclear']),
    'R17-2: `tests: false` on a suite that runs tests',
  );
  for (const { id, detail = '' } of result.suites) {
    assert.match(detail, /spec reporter of node.+Vitest/u, id);
    assert.doesNotMatch(detail, /"tests": false/u, id);
  }
  assert.equal(ended.code, 1);
});

test('a command that runs no test stays the same with `tests: false`, whatever it prints (OSS-RL P17 R17-2)', async () => {
  const said = (id, command) => ({ id, tests: false, command });
  const same = {
    dots: '.....',
    crosses: '..X..',
    // What other tools say in words close to those of a test runner.
    passed: '4 passed',
    'passed-time': '4 passed (1.1s)',
    'passed-blanks': '  4 passed',
    'passed-more': '  4 passed (1.1s) of 5',
    running: 'Running 4 tests',
    'running-more': 'Running 4 tests using 2 workers each',
    'running-in-line': 'now Running 4 tests using 2 workers',
    tap: 'see TAP version 13',
    'tap-more': 'TAP version 13 is read',
    report: 'lint report written to out.json',
    'no-files': 'No test files found in packages/x',
    xml: '  <testsuites>',
    'xml-name': '<testsuitesOf name="a">',
    // The count of Vitest is read, and these lines are no summary of node beside it.
    'vitest-says': `${VITEST(4)}see ℹ tests 4`,
    'vitest-says-more': `${VITEST(4)}ℹ tests 4 of 5`,
  };
  const root = fixture();
  const suites = Object.entries(same).map(([id, text]) => said(id, PRINTS(text, text)));
  const clean = await run(root, { changes: [{ delete: 'docs/unused.md' }], suites });
  assert.deepEqual(
    statuses(probe(clean)),
    Object.keys(same).map((id) => [id, 'same']),
    'R17-2: a guard',
  );
  assert.equal(clean.code, 0, clean.stdout);
  // A failure that is new says more than results that are not counted.
  const breaks = (text) => [
    process.execPath,
    '-e',
    `console.log(${JSON.stringify(text)}); require('node:fs').readFileSync('docs/unused.md');`,
  ];
  const broken = await run(root, {
    changes: [{ delete: 'docs/unused.md' }],
    suites: [said('dots', breaks('...')), said('tap', breaks('TAP version 13'))],
  });
  assert.deepEqual(statuses(probe(broken)), [
    ['dots', 'broken'],
    ['tap', 'broken'],
  ]);
});

test('a suite that failed before as well says first how its results can be read (OSS-RL P17 R17-3)', async () => {
  const root = fixture({
    'test/fails.test.mjs': "import test from 'node:test';\ntest('f', () => { throw 1; });\n",
  });
  const ended = await run(root, {
    changes: [{ delete: 'docs/unused.md' }],
    suites: [
      { id: 'tap', command: REPORTED('tap', 'test/*.test.mjs') },
      { id: 'guard', tests: false, command: [process.execPath, '-e', 'process.exit(1)'] },
    ],
  });
  const result = probe(ended);
  assert.deepEqual(statuses(result), [
    ['tap', 'unclear'],
    ['guard', 'unclear'],
  ]);
  const { tap, guard } = detailsOf(result);
  assert.match(
    tap,
    /^before: TAP; after: TAP\b.+spec reporter of node.+; both runs failed and the one before/u,
    'R17-3: the way out comes first',
  );
  assert.match(guard, /^both runs failed and the one before/u);
});

test('a value of `tests` other than false is an input error (OSS-RL P14 R14-1)', async () => {
  const root = fixture();
  for (const tests of [true, null, 0, 'false']) {
    const ended = await run(root, {
      changes: [{ delete: 'docs/unused.md' }],
      suites: [{ ...SUITE, tests }],
    });
    assert.equal(ended.code, 2, `R14-1: ${JSON.stringify(tests)}`);
    assert.match(
      ended.stderr,
      /suite 0: tests must be false or left out/u,
      `R14-1: ${JSON.stringify(tests)}: ${ended.stderr}`,
    );
  }
});

test('input errors end with exit 2 and write no result (R8c-2)', async () => {
  const root = fixture({
    'packages/a/index.mjs': 'export {};\n',
    'package.json': '{ "name": "root" }\n',
    'node_modules/dep/index.mjs': 'export {};\n',
  });
  const change = { delete: 'docs/unused.md' };
  const spec = (over) => ({ changes: [change], suites: [SUITE], ...over });
  const before = state(root);
  for (const [value, message, flags] of [
    ['{', /spec\.json/u],
    ['[]', /must be a JSON object/u],
    [spec({ extra: 1 }), /unknown key extra/u],
    [spec({ changes: [] }), /changes/u],
    [spec({ changes: ['docs/unused.md'] }), /change 0 must be an object/u],
    [spec({ changes: [{ ...change, to: 'x.md' }] }), /change 0/u],
    [spec({ changes: [{ move: 'docs/unused.md' }] }), /change 0/u],
    [spec({ changes: [{ ...change, move: 'docs/guide.md', to: 'x.md' }] }), /change 0/u],
    [spec({ changes: [{ ...change, word: ['x'] }] }), /unknown key word/u],
    [spec({ changes: [{ ...change, words: [] }] }), /words/u],
    [spec({ changes: [{ ...change, words: [''] }] }), /words/u],
    [spec({ changes: [{ delete: '../outside' }] }), /inside the repository/u],
    [spec({ changes: [{ delete: '/etc/hosts' }] }), /inside the repository/u],
    [spec({ changes: [{ delete: '.' }] }), /inside the repository/u],
    [spec({ changes: [{ move: 'docs/unused.md', to: '../x.md' }] }), /inside the repository/u],
    [spec({ changes: [{ delete: '.git/config' }] }), /inside the repository/u],
    [spec({ changes: [{ move: 'docs/unused.md', to: '.git/x' }] }), /inside the repository/u],
    [
      spec({ changes: [{ move: 'docs/unused.md', to: 'node_modules/x.md' }] }),
      /node_modules\/x\.md is outside the copy/u,
      ['--link-node-modules'],
    ],
    [spec({ changes: [{ delete: 'docs/absent.md' }] }), /no file of the copy: docs\/absent\.md/u],
    [spec({ changes: [{ delete: 'ignored.md' }] }), /no file of the copy/u],
    [spec({ changes: [change, { delete: 'docs' }] }), /overlap/u],
    [spec({ changes: [change, change] }), /overlap/u],
    [
      spec({ changes: [{ move: 'docs/unused.md', to: 'docs/guide.md' }] }),
      /docs\/guide\.md is already there/u,
    ],
    [
      spec({
        changes: [
          { move: 'docs/unused.md', to: 'x.md' },
          { move: 'docs/label.md', to: 'x.md' },
        ],
      }),
      /x\.md is already there/u,
    ],
    [spec({ changes: [{ move: 'docs/unused.md', to: 'docs/guide.md/x.md' }] }), /cannot move/u],
    [spec({ suites: [] }), /suites/u],
    [spec({ suites: ['unit'] }), /suite 0 must be an object/u],
    [spec({ suites: [{ ...SUITE, name: 'x' }] }), /unknown key name/u],
    [spec({ suites: [{ ...SUITE, id: '../unit' }] }), /id/u],
    [spec({ suites: [SUITE, SUITE] }), /id/u],
    [spec({ suites: [{ id: 'unit', command: [] }] }), /command/u],
    [spec({ timeoutSeconds: 0 }), /timeoutSeconds/u],
    [
      spec({ changes: [{ delete: 'packages/a/index.mjs' }] }),
      /packages\/a\/index\.mjs is a workspace package/u,
      ['--link-node-modules'],
    ],
    [
      spec({ changes: [{ move: 'docs/unused.md', to: 'packages/a/x.md' }] }),
      /packages\/a\/x\.md is a workspace package/u,
      ['--link-node-modules'],
    ],
    [spec({ changes: [{ delete: 'packages' }] }), /workspace package/u, ['--link-node-modules']],
    [spec(), /unknown option|Unknown option/u, ['--bogus']],
    [spec(), /not in a git repository/u, ['--root', tmpdir()]],
  ]) {
    const ended = await run(root, value, { flags });
    assert.equal(ended.code, 2, `R8c-2: ${JSON.stringify(value)}\n${ended.stderr}`);
    assert.match(ended.stderr, message, JSON.stringify(value));
    assert.equal(existsSync(resolve(ended.out, 'probe.json')), false);
  }
  assert.deepEqual(state(root), before);
});

test('a result that is there is never written over, and a missing option is a usage error (R8c-2)', async () => {
  const root = fixture();
  const spec = { changes: [{ delete: 'docs/unused.md' }], suites: [SUITE] };
  const first = await run(root, spec);
  assert.equal(probe(first).summary.broken, 0);
  const recorded = readFileSync(resolve(first.out, 'probe.json'), 'utf8');
  const again = await run(root, spec, { out: first.out });
  assert.equal(again.code, 2);
  assert.match(again.stderr, /--out must be a new or empty directory/u);
  assert.equal(readFileSync(resolve(first.out, 'probe.json'), 'utf8'), recorded);
  const file = resolve(first.out, 'unit.before.log');
  const under = await run(root, spec, { out: file });
  assert.equal(under.code, 2);
  assert.match(under.stderr, /--out/u);
  const below = await run(root, spec, { out: resolve(file, 'deeper') });
  assert.equal(below.code, 2);
  assert.match(below.stderr, /--out/u);
  const bare = spawn(process.execPath, [htyc, 'common:prototype-probe'], {
    cwd: root,
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let said = '';
  bare.stderr.on('data', (chunk) => (said += chunk));
  assert.equal(await new Promise((done) => bare.on('close', done)), 2);
  assert.match(said, /usage: prototype-probe --spec/u);
});

for (const [signal, code] of [
  ['SIGINT', 130],
  ['SIGTERM', 143],
]) {
  test(`an interrupt (${signal}) stops the suite, removes both copies and leaves no result (R8c-2)`, async () => {
    const root = fixture();
    const before = state(root);
    const pidFile = resolve(temporaryDirectory('prototype-probe-pid-'), 'pid');
    const { child, ended } = start(
      root,
      {
        timeoutSeconds: 120,
        changes: [{ delete: 'docs/unused.md' }],
        suites: [
          {
            id: 'hang',
            command: [
              process.execPath,
              '-e',
              "require('node:fs').writeFileSync(process.env.PROBE_PID_FILE, String(process.pid)); setInterval(() => {}, 1000);",
            ],
          },
        ],
      },
      { env: { PROBE_PID_FILE: pidFile } },
    );
    let over = false;
    ended.then(() => (over = true));
    while (!over && (!existsSync(pidFile) || !readFileSync(pidFile, 'utf8'))) await delay(50);
    assert.ok(existsSync(pidFile), 'R8c-2: the suite did not start');
    const pid = Number(readFileSync(pidFile, 'utf8'));
    const copies = git(root, 'worktree', 'list', '--porcelain')
      .split('\n')
      .filter((line) => line.startsWith('worktree '))
      .slice(1)
      .map((line) => line.slice('worktree '.length));
    try {
      // The bundle command runs the tool in its own process, so the signal goes to the tool.
      child.kill(signal);
      const { code: exit, out } = await ended;
      assert.equal(exit, code);
      await delay(200);
      assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
      assert.equal(copies.length, 2);
      assert.equal(existsSync(resolve(out, 'probe.json')), false);
      assert.deepEqual(state(root), before);
    } finally {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {}
      copies.forEach((copy) => rmSync(dirname(copy), { recursive: true, force: true }));
    }
  });
}

// OSS-RL P12 R12-4: the usage is printed on request, without the options a run needs.
test('-h and --help print the usage and end with exit 0 (OSS-RL P12 R12-4)', () => {
  const root = resolve(import.meta.dirname, '../../../..');
  const run = (...args) =>
    spawnSync(
      process.execPath,
      [resolve(root, 'scripts/htyc.mjs'), 'common:prototype-probe', ...args],
      {
        cwd: tmpdir(),
        encoding: 'utf8',
      },
    );
  for (const flag of ['-h', '--help']) {
    const { status, stdout, stderr } = run(flag);
    assert.equal(status, 0, `R12-4: ${flag}: ${stderr}`);
    assert.match(stdout, /^usage: prototype-probe --/u, `R12-4: ${flag} on stdout`);
    assert.equal(stderr, '');
    const [, place] = /^spec: .*?(scripts\/\S+\.mjs)/mu.exec(stdout) ?? [];
    assert.equal(
      place,
      'scripts/agents/common/prototype-probe.mjs',
      'R12-4: where the spec is described',
    );
    assert.match(readFileSync(resolve(root, place), 'utf8'), /^\/\/ Spec: \{/mu);
  }
  const unknown = run('--helq');
  assert.equal(unknown.status, 2, unknown.stdout);
  assert.equal(unknown.stdout, '');
  for (const one of [
    ['--spec', 'probe.json'],
    ['--out', 'out'],
  ]) {
    const { status, stderr } = run(...one);
    assert.equal(status, 2, `R12-4: ${one[0]} alone`);
    assert.match(stderr, /^usage: prototype-probe --/u, `R12-4: ${one[0]} alone`);
  }
});
