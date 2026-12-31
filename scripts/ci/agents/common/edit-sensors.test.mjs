import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';

import {
  CRITERIA_DIR,
  CRITERIA_ITEMS,
  LINT_ERROR,
  SESSION,
  SLOW,
  TYPE_ERROR,
  UNFORMATTED,
  sensorRepo,
  sensorTable,
  stubCommand,
} from './fixtures/edit-sensors-repo.mjs';

const repoRoot = resolve(import.meta.dirname, '../../../..');
const MODULE = resolve(repoRoot, 'scripts/agents/common/edit-sensors.mjs');
// Loaded per test so the missing module fails each case on this reason instead of an import error.
async function sensors() {
  try {
    return await import('../../../agents/common/edit-sensors.mjs');
  } catch {
    assert.fail('edit-sensors module is not implemented');
  }
}
// The fixture keeps its sample files in the first workspace; the web trigger of its criteria needs that to be the web app.
async function repo(t, options = {}) {
  const module = await sensors();
  const isWeb = ({ dir }) => dir === 'apps/web';
  const workspaces = module.EDIT_SENSOR_WORKSPACES.toSorted((a, b) => isWeb(b) - isWeb(a));
  return { module, ...sensorRepo(t, { workspaces, ...options }) };
}
const base = (r, extra = {}) => ({
  root: r.root,
  sessionId: SESSION,
  host: 'claude',
  env: {},
  ...extra,
});
const results = (records) => records.map(({ sensor, result }) => `${sensor}:${result}`);

test('the binding 편집 rows give each sensor its points, limits and targets', async (t) => {
  const r = await repo(t);
  const rows = r.module.editSensorRows(r.root);
  assert.deepEqual(
    rows.map(({ id, points }) => [id, points]),
    [
      ['sensor.format', { 직후: 8000 }],
      ['sensor.lint', { 직후: 8000 }],
      ['sensor.typecheck', { 끝: 30000 }],
      ['sensor.test-change', { 직후: 8000, 끝: 30000 }],
    ],
    'a row without 편집 is not an edit sensor',
  );
  assert.deepEqual(rows.find(({ id }) => id === 'sensor.lint').targets.include, [
    'apps/**',
    'packages/**',
  ]);
});

test('every 편집 row of the repository binding has a runner and the format, lint and typecheck rows run at 편집', async () => {
  const module = await sensors();
  const rows = module.editSensorRows(repoRoot);
  assert.deepEqual(rows.map(({ id }) => id).sort(), [
    'sensor.format',
    'sensor.lint',
    'sensor.test-change',
    'sensor.typecheck',
  ]);
  for (const { id } of rows) assert.ok(module.EDIT_SENSOR_RUNNERS[id], `${id} has no runner`);
  // The repository limits are the Owner's: 8 seconds right after an edit, 30 before the turn ends.
  assert.deepEqual(Object.fromEntries(rows.map(({ id, points }) => [id, points])), {
    'sensor.format': { 직후: 8000 },
    'sensor.lint': { 직후: 8000 },
    'sensor.typecheck': { 끝: 30000 },
    'sensor.test-change': { 직후: 8000, 끝: 30000 },
  });
  // Review round 1 unjudged u0: the repository's test file names are test-change targets, the API e2e
  // `<name>.e2e-spec.ts` included. The names are neutral: an agent test names no product file.
  const { matchPathGlob } = await import('../../../agents/common/review-criteria-selection.mjs');
  const testChange = rows.find(({ id }) => id === 'sensor.test-change');
  for (const file of [
    'area/e2e/flow.e2e-spec.ts',
    'area/src/unit.test.ts',
    'area/src/unit.spec.tsx',
  ])
    assert.ok(
      testChange.targets.include.some((glob) => matchPathGlob(file, glob)),
      `${file} is a test-change target`,
    );
  // S6 points at the test change row (Owner 3.1); the row reaches no other item.
  const swe = readFileSync(join(repoRoot, CRITERIA_DIR, 'swe.md'), 'utf8');
  const s6 = swe.slice(swe.indexOf('### S6. '), swe.indexOf('### S7. '));
  assert.match(s6, /^- 센서: \{\{binding:sensor\.test-change\}\}$/mu);
});

// RED 1: a format failure comes back next to the tool result with the sensor, how to fix and where to read.
test('a file that fails the format check gets feedback and one fail record; a passing file gets neither', async (t) => {
  const r = await repo(t);
  r.write(r.files.doc, `# notes ${UNFORMATTED}\n`);
  const event = {
    session_id: SESSION,
    hook_event_name: 'PostToolUse',
    tool_name: 'Write',
    tool_input: { file_path: join(r.root, r.files.doc) },
    cwd: r.root,
  };
  const output = r.module.claudeSensorHook(event, { root: r.root, env: {} });
  assert.equal(output?.hookSpecificOutput?.hookEventName, 'PostToolUse');
  const context = output.hookSpecificOutput.additionalContext;
  assert.match(context, /sensor\.format/u);
  assert.match(context, /notes\.md/u);
  assert.match(context, /Code style issues/u, 'the tool output summary is in the feedback');
  assert.match(context, /How to fix: /u);
  assert.match(context, /Reference: /u);
  const [record, ...rest] = r.records();
  assert.deepEqual(rest, []);
  assert.equal(record.schema, 'edit-sensor-activation/v1');
  assert.deepEqual(
    [record.host, record.agent, record.point, record.sensor, record.file, record.result],
    ['claude', 'parent', '직후', 'sensor.format', r.files.doc, 'fail'],
  );
  assert.match(record.sha256, /^sha256:[0-9a-f]{64}$/u);
  assert.equal(record.sessionId, SESSION);
  assert.ok(Array.isArray(record.criteria));

  r.write(r.files.doc, '# notes fixed\n');
  assert.equal(r.module.claudeSensorHook(event, { root: r.root, env: {} }), null);
  assert.equal(r.records().length, 1, 'a passing check leaves no record');
});

test('a lint failure names the guidance and the criteria item that point at the lint row', async (t) => {
  const r = await repo(t);
  r.write(r.files.source, `export const unused = 1; // ${LINT_ERROR}\n`);
  const { message, records } = r.module.afterEdit(
    base(r, { agent: 'parent', files: [r.files.source] }),
  );
  assert.match(message, /sensor\.lint/u);
  assert.match(message, /no-unused-vars/u);
  assert.ok(message.includes(CRITERIA_ITEMS.lint.guidance), message);
  assert.ok(message.includes(`${CRITERIA_DIR}/swe.md ${CRITERIA_ITEMS.lint.id}`), message);
  assert.deepEqual(results(records), ['sensor.lint:fail']);
  assert.deepEqual(records[0].criteria, [`swe.md ${CRITERIA_ITEMS.lint.id}`]);
  // The lint stub ran inside the file's workspace with the workspace-relative path.
  assert.ok(
    r.stubCalls().some((call) => /^eslint (?:-\S+ )*src\/sample\.ts$/u.test(call)),
    r.stubCalls().join('\n'),
  );
});

// RED 2: over the limit is a timeout record and silence; a missing prerequisite is a skipped record.
test('a check over its limit records timeout and gives no feedback; a missing prerequisite records skipped', async (t) => {
  const r = await repo(t, { table: sensorTable({ after: '직후 1초', end: '끝 1초' }) });
  r.write(r.files.source, `export const value = 1; // ${SLOW}\n`);
  const started = Date.now();
  const { message, records } = r.module.afterEdit(
    base(r, { agent: 'parent', files: [r.files.source] }),
  );
  assert.ok(Date.now() - started < 2500, 'the point stops at its limit');
  assert.equal(message, null);
  assert.ok(results(records).includes('sensor.format:timeout'), results(records).join());

  const bare = await repo(t, { prerequisites: false });
  bare.write(bare.files.source, `export const unused = 1; // ${LINT_ERROR}\n`);
  const after = bare.module.afterEdit(base(bare, { agent: 'parent', files: [bare.files.source] }));
  assert.equal(after.message, null);
  assert.deepEqual(results(after.records), ['sensor.lint:skipped']);
  const end = bare.module.beforeEnd(base(bare, { agent: 'parent', stopHookActive: false }));
  assert.ok(results(end.records).includes('sensor.typecheck:skipped'), results(end.records).join());
  assert.ok(
    !bare.stubCalls().some((call) => call.startsWith('tsc ')),
    'no typecheck without its prerequisites',
  );
});

// #1085 (KNU-CFG 14① goal 7): the Legal libraries are workspaces of their own, and a workspace whose package.json
// depends on a workspace library waits for that library's dist before its lint and typecheck run.
const LIBRARIES = {
  '@repo/shared': 'packages/shared',
  '@repo/legal-contract': 'packages/legal/contract',
  '@repo/legal-util': 'packages/legal/util',
  '@repo/database': 'packages/database',
};
test('the Legal libraries are sensor workspaces and every dependent waits for their dist (#1085)', async (t) => {
  const module = await sensors();
  const dirs = module.EDIT_SENSOR_WORKSPACES.map(({ dir }) => dir);
  for (const dir of ['packages/legal/contract', 'packages/legal/util'])
    assert.ok(dirs.includes(dir), `#1085: ${dir} is a sensor workspace (${dirs.join(', ')})`);
  for (const workspace of module.EDIT_SENSOR_WORKSPACES) {
    const pkg = JSON.parse(readFileSync(resolve(repoRoot, workspace.dir, 'package.json'), 'utf8'));
    const dists = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })
      .filter((name) => Object.hasOwn(LIBRARIES, name))
      .map((name) => `${LIBRARIES[name]}/dist`);
    for (const dist of dists)
      assert.ok(
        workspace.prerequisites.includes(dist),
        `#1085: ${workspace.dir} depends on ${dist} (${workspace.prerequisites.join(', ')})`,
      );
  }
  const r = await repo(t);
  r.write('packages/legal/util/src/edition.ts', `export const unused = 1; // ${LINT_ERROR}\n`);
  const { records } = r.module.afterEdit(
    base(r, { agent: 'parent', files: ['packages/legal/util/src/edition.ts'] }),
  );
  assert.deepEqual(results(records), ['sensor.lint:fail']);
  assert.ok(
    r.stubCalls().some((call) => /^eslint (?:-\S+ )*src\/edition\.ts$/u.test(call)),
    r.stubCalls().join('\n'),
  );
});

// #1162: the sensor workspaces come from the workspace definition (pnpm-workspace.yaml and each package.json), so a new
// library is one without an edit here. The packages are found on their own, by directory, to check the result.
test('every app and package with a tsconfig is a sensor workspace that waits for the dist of its whole library closure (#1162)', async () => {
  const { EDIT_SENSOR_WORKSPACES } = await sensors();
  const manifests = new Map();
  const find = (parent) => {
    for (const entry of readdirSync(join(repoRoot, parent), { withFileTypes: true })) {
      const dir = `${parent}/${entry.name}`;
      if (!entry.isDirectory() || entry.name === 'node_modules') continue;
      if (existsSync(join(repoRoot, dir, 'package.json')))
        manifests.set(dir, JSON.parse(readFileSync(join(repoRoot, dir, 'package.json'), 'utf8')));
      else if (!parent.includes('/')) find(dir);
    }
  };
  find('apps');
  find('packages');
  const dirOf = new Map([...manifests].map(([dir, { name }]) => [name, dir]));
  const closure = (dir, found = new Set()) => {
    const { dependencies, devDependencies } = manifests.get(dir);
    for (const name of Object.keys({ ...dependencies, ...devDependencies })) {
      const library = dirOf.get(name);
      if (!library || found.has(library)) continue;
      found.add(library);
      closure(library, found);
    }
    return found;
  };
  const expected = [...manifests.keys()].filter((dir) =>
    existsSync(join(repoRoot, dir, 'tsconfig.json')),
  );
  assert.ok(expected.length > 10, expected.join(', '));
  const dirs = EDIT_SENSOR_WORKSPACES.map(({ dir }) => dir);
  assert.deepEqual(
    expected.filter((dir) => !dirs.includes(dir)),
    [],
    '#1162: a workspace has no edit sensor',
  );
  for (const { dir, tsconfig, prerequisites } of EDIT_SENSOR_WORKSPACES) {
    assert.ok(existsSync(join(repoRoot, dir, tsconfig)), `${dir}/${tsconfig}`);
    if (!manifests.has(dir)) continue;
    const dists = [...closure(dir)]
      .filter((library) =>
        JSON.stringify(manifests.get(library).exports ?? null).includes('"./dist/'),
      )
      .map((library) => `${library}/dist`);
    assert.deepEqual(
      dists.filter((dist) => !prerequisites.includes(dist)),
      [],
      `#1162: ${dir} does not wait for a library it is built on`,
    );
  }
  const of = (dir) => EDIT_SENSOR_WORKSPACES.find((workspace) => workspace.dir === dir);
  assert.equal(of('apps/web').tsconfig, 'tsconfig.product.json');
  assert.ok(of('apps/web').prerequisites.includes('apps/web/.next/types'));
  assert.ok(
    of('packages/database').prerequisites.includes('packages/database/src/generated/prisma'),
  );
});

test('the sensor workspaces follow a workspace definition: globs, literals, indirect libraries, broken and missing files (#1162)', async (t) => {
  const { editSensorWorkspaces } = await sensors();
  assert.equal(typeof editSensorWorkspaces, 'function', '#1162: no editSensorWorkspaces');
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'sensor-workspaces-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (path, text) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  const dist = { '.': { types: './dist/index.d.ts', default: './dist/index.js' } };
  const manifest = (dir, value, ...tsconfigs) => {
    write(`${dir}/package.json`, JSON.stringify(value));
    for (const name of tsconfigs) write(`${dir}/${name}`, '{}\n');
  };
  assert.deepEqual(editSensorWorkspaces(root), [], 'no workspace definition');
  write(
    'pnpm-workspace.yaml',
    [
      '# The workspaces.',
      'packages:',
      "  - 'apps/*'",
      '  # Libraries',
      '',
      '  - libs/* # every library',
      '  - "tool"',
      '  - missing/*',
      '  - gone',
      'overrides:',
      '  - other/*',
      '',
    ].join('\n'),
  );
  assert.deepEqual(editSensorWorkspaces(root), [], 'no workspace directory');
  manifest(
    'apps/site',
    { name: 'site', dependencies: { next: '16.0.0', '@x/top': 'workspace:*' } },
    'tsconfig.json',
    'tsconfig.product.json',
  );
  manifest(
    'libs/top',
    { name: '@x/top', exports: dist, devDependencies: { '@x/base': 'workspace:*', left: '1.0.0' } },
    'tsconfig.json',
  );
  // Two libraries that depend on each other, and a config package without a build or a tsconfig.
  manifest(
    'libs/base',
    { name: '@x/base', exports: dist, dependencies: { '@x/top': 'workspace:*', '@x/config': '*' } },
    'tsconfig.json',
  );
  manifest('libs/config', { name: '@x/config', exports: { './base': './base.mjs' } });
  manifest('libs/plain', { name: '@x/plain' });
  manifest(
    'tool',
    { name: 'tool', dependencies: { '@x/config': 'workspace:*', '@x/plain': 'workspace:*' } },
    'tsconfig.json',
  );
  manifest('other/unlisted', { name: 'unlisted' }, 'tsconfig.json');
  write('libs/broken/package.json', '{ "name": ');
  write('libs/broken/tsconfig.json', '{}\n');
  write('libs/null/package.json', 'null\n');
  write('libs/null/tsconfig.json', '{}\n');
  write('libs/empty/README.md', 'no manifest\n');
  write('libs/file.txt', 'no directory\n');
  assert.deepEqual(editSensorWorkspaces(root), [
    {
      dir: 'apps/site',
      tsconfig: 'tsconfig.product.json',
      prerequisites: ['libs/base/dist', 'libs/top/dist', 'apps/site/.next/types'],
    },
    { dir: 'libs/base', tsconfig: 'tsconfig.json', prerequisites: ['libs/top/dist'] },
    { dir: 'libs/top', tsconfig: 'tsconfig.json', prerequisites: ['libs/base/dist'] },
    { dir: 'tool', tsconfig: 'tsconfig.json', prerequisites: [] },
  ]);
  // The same list without indentation, with a comment in it and no line break at the end of the file.
  write('pnpm-workspace.yaml', 'packages:\n- apps/*\n# Libraries\n- libs/top');
  assert.deepEqual(editSensorWorkspaces(root), [
    {
      dir: 'apps/site',
      tsconfig: 'tsconfig.product.json',
      prerequisites: ['libs/top/dist', 'apps/site/.next/types'],
    },
    { dir: 'libs/top', tsconfig: 'tsconfig.json', prerequisites: [] },
  ]);
});

test('an edit in a library the list by hand left out is linted once its own libraries are built (#1162)', async (t) => {
  const r = await repo(t);
  const file = 'packages/account/contract/src/session.ts';
  r.write(file, `export const unused = 1; // ${LINT_ERROR}\n`);
  const lint = () => r.module.afterEdit(base(r, { agent: 'parent', files: [file] })).records;
  assert.deepEqual(results(lint()), ['sensor.lint:fail'], '#1162: no lint ran');
  rmSync(join(r.root, 'packages/profile/contract/dist'), { recursive: true });
  assert.deepEqual(
    lint().map(({ sensor, result, detail }) => [sensor, result, detail]),
    [['sensor.lint', 'skipped', 'prerequisite packages/profile/contract/dist']],
  );
});

// OSS-RL P17 R17-5: another process builds a prerequisite again while tsc runs, and tsc reports the moment it was gone as
// an error of the edited file. The stub tsc does both; one workspace for each kind of prerequisite.
test('a typecheck that fails while a prerequisite was built again is skipped (OSS-RL P17 R17-5)', async (t) => {
  const says = `echo "src/a.ts(1,1): error TS2307: Cannot find module"; exit 2`;
  const cases = {
    'gone at the end': [`rm -r "$BUILT"; ${says}`, 'skipped'],
    'built again': [`rm -r "$BUILT"; mkdir "$BUILT"; ${says}`, 'skipped'],
    // Each half of the state alone: a file that comes in the same directory, a new directory with the old time.
    'a file more': [`echo x > "$BUILT/a.js"; ${says}`, 'skipped'],
    'built again, the old time': [
      `mv "$BUILT" "$BUILT.old"; mkdir "$BUILT"; touch -r "$BUILT.old" "$BUILT"; rm -r "$BUILT.old"; ${says}`,
      'skipped',
    ],
    'built again, no type error': ['rm -r "$BUILT"; mkdir "$BUILT"; echo crash; exit 3', 'skipped'],
    'built again, tsc passes': ['rm -r "$BUILT"; mkdir "$BUILT"; exit 0', 'pass'],
    untouched: [says, 'fail'],
    // A limit: only the directory itself is looked at.
    'a file inside changed': [`echo x > "$BUILT/in/a.js"; ${says}`, 'fail'],
  };
  const r = await repo(t);
  const ofKind = (end) =>
    r.module.EDIT_SENSOR_WORKSPACES.flatMap(({ dir, prerequisites }) =>
      prerequisites.filter((path) => path.endsWith(end)).map((path) => ({ dir, path })),
    )[0];
  const kinds = ['/dist', '/.next/types', '/generated/prisma'].map(ofKind);
  assert.ok(kinds.every(Boolean), 'a workspace for each kind of prerequisite');
  for (const { dir, path } of kinds)
    for (const [name, [script, expected]] of Object.entries(cases)) {
      mkdirSync(join(r.root, path, 'in'), { recursive: true });
      utimesSync(join(r.root, path), 1_600_000_000, 1_600_000_000);
      r.write('node_modules/.bin/tsc', `#!/bin/sh\n${script}\n`);
      const file = `${dir}/src/a.ts`;
      const context = {
        root: r.root,
        files: [file],
        deadline: Date.now() + 20000,
        env: { BUILT: join(r.root, path) },
      };
      const targets = { include: ['apps/**', 'packages/**'], exclude: [] };
      const rows = r.module.EDIT_SENSOR_RUNNERS['sensor.typecheck'].끝(context, { targets });
      const where = `R17-5: ${path}: ${name}`;
      assert.deepEqual(
        rows.map((row) => [row.result, row.file, row.workspace]),
        [[expected, file, dir]],
        where,
      );
      if (expected === 'skipped')
        assert.equal(rows[0].detail, `prerequisite changed ${path}`, where);
    }
});

// RED 3: the end check gives feedback once; stop_hook_active records only; a child's edits are not the Parent's.
test('the Stop check returns its failure once and records only when the stop hook already continued', async (t) => {
  const r = await repo(t);
  const edit = (file, agent) =>
    r.module.claudeSensorHook(
      {
        session_id: SESSION,
        hook_event_name: 'PostToolUse',
        tool_name: 'Edit',
        tool_input: { file_path: join(r.root, file) },
        ...(agent ? { agent_id: agent, agent_type: 'general-purpose' } : {}),
        cwd: r.root,
      },
      { root: r.root, env: {} },
    );
  const stop = (active) =>
    r.module.claudeSensorHook(
      { session_id: SESSION, hook_event_name: 'Stop', stop_hook_active: active, cwd: r.root },
      { root: r.root, env: {} },
    );
  assert.equal(r.module.recordParentBaseline(base(r)).result, 'recorded');
  r.write(r.files.source, `export const value: number = 'x'; // ${TYPE_ERROR}\n`);
  assert.equal(edit(r.files.source), null);
  const first = stop(false);
  assert.equal(first?.hookSpecificOutput?.hookEventName, 'Stop');
  assert.match(first.hookSpecificOutput.additionalContext, /sensor\.typecheck/u);
  assert.match(first.hookSpecificOutput.additionalContext, /TS2322/u);
  assert.ok(first.hookSpecificOutput.additionalContext.includes(CRITERIA_ITEMS.typecheck.guidance));
  assert.deepEqual(results(r.records().filter(({ point }) => point === '끝')), [
    'sensor.typecheck:fail',
  ]);
  // The continued turn edits again and stops with stop_hook_active: the check runs and is recorded, nothing returns.
  assert.equal(edit(r.files.source), null);
  assert.equal(stop(true), null);
  assert.equal(
    r.records().filter(({ point, sensor }) => point === '끝' && sensor === 'sensor.typecheck')
      .length,
    2,
  );
  // A turn with only a child's edits: the Parent Stop does not typecheck them.
  const calls = r.stubCalls().filter((call) => call.startsWith('tsc ')).length;
  assert.equal(edit(r.files.source, 'agent-1'), null);
  assert.equal(stop(false), null);
  assert.equal(r.stubCalls().filter((call) => call.startsWith('tsc ')).length, calls);
});

// RED 5: KNU_EDIT_SENSORS=0 is silence; reminders are off by default and bounded when on.
test('the sensor switch turns everything off and reminders are off until KNU_EDIT_REMINDERS=1', async (t) => {
  const r = await repo(t);
  r.write(r.files.source, `export const unused = 1; // ${LINT_ERROR}\n`);
  const off = r.module.afterEdit(
    base(r, { agent: 'parent', files: [r.files.source], env: { KNU_EDIT_SENSORS: '0' } }),
  );
  assert.deepEqual([off.message, off.records], [null, []]);
  assert.deepEqual(r.stubCalls(), [], 'no tool runs with the switch off');
  assert.equal(
    r.module.beforeEnd(base(r, { agent: 'parent', env: { KNU_EDIT_SENSORS: '0' } })).message,
    null,
  );
  assert.deepEqual(r.records(), []);

  r.write(r.files.source, 'export const value = 2;\n');
  const quiet = r.module.afterEdit(base(r, { agent: 'parent', files: [r.files.source] }));
  assert.equal(quiet.message, null, 'no reminder by default');
  const on = { KNU_EDIT_REMINDERS: '1' };
  const first = r.module.afterEdit(base(r, { agent: 'parent', files: [r.files.source], env: on }));
  const reminders = (records) => records.filter(({ result }) => result === 'reminder');
  assert.equal(reminders(first.records).length, 3, 'three reminders a point at most');
  assert.match(first.message, /요구를 지키는가\?/u);
  assert.match(
    first.message,
    /web trigger 질문인가\?/u,
    'an item whose trigger matches the file is chosen',
  );
  const second = r.module.afterEdit(base(r, { agent: 'parent', files: [r.files.source], env: on }));
  const seen = new Set(reminders(first.records).flatMap(({ criteria }) => criteria));
  assert.ok(reminders(second.records).length > 0);
  for (const record of reminders(second.records))
    for (const id of record.criteria) assert.ok(!seen.has(id), `${id} reminded twice in a session`);
  // A file the trigger does not match never gets that item.
  const other = await repo(t);
  const pkg = other.module.EDIT_SENSOR_WORKSPACES.find(({ dir }) =>
    dir.startsWith('packages/'),
  ).dir;
  other.write(`${pkg}/src/x.ts`, 'export const x = 1;\n');
  const outside = other.module.afterEdit(
    base(other, { agent: 'parent', files: [`${pkg}/src/x.ts`], env: on }),
  );
  assert.doesNotMatch(outside.message ?? '', /web trigger 질문인가\?/u);
});

// RED 6: an existing test changed or deleted is marked once; tests deleted before the session are not.
test('existing tests are marked when changed or deleted during the session, once, and never block', async (t) => {
  const r = await repo(t);
  r.remove(r.files.keptTest); // deleted before the session started: the baseline holds it
  assert.equal(r.module.recordParentBaseline(base(r)).result, 'recorded');
  const changed = r.module.afterEdit(base(r, { agent: 'parent', files: [r.files.oldTest] }));
  assert.match(changed.message, /sensor\.test-change/u);
  assert.ok(changed.message.includes(CRITERIA_ITEMS.test.guidance));
  assert.deepEqual(results(changed.records), ['sensor.test-change:warning']);
  r.write(`${r.module.EDIT_SENSOR_WORKSPACES[0].dir}/src/new.test.ts`, 'new\n');
  const created = r.module.afterEdit(
    base(r, {
      agent: 'parent',
      files: [`${r.module.EDIT_SENSOR_WORKSPACES[0].dir}/src/new.test.ts`],
    }),
  );
  assert.equal(created.message, null, 'a new test file is not an existing test');
  // The same file is marked once a session (2.7절 Parent 기본값 7): deleting the changed test marks nothing more.
  r.remove(r.files.oldTest);
  const marked = r.module.beforeEnd(base(r, { agent: 'parent', stopHookActive: false }));
  assert.doesNotMatch(marked.message ?? '', /old\.test\.ts/u);
  // A second SessionStart (compact) keeps the first baseline, so a test deleted in between is still marked.
  const d = await repo(t);
  d.remove(d.files.keptTest); // deleted before the session started: the baseline holds it
  assert.equal(d.module.recordParentBaseline(base(d)).result, 'recorded');
  d.remove(d.files.oldTest); // a Bash deletion: no edit hook saw it
  assert.equal(d.module.recordParentBaseline(base(d)).result, 'exists');
  const end = d.module.beforeEnd(base(d, { agent: 'parent', stopHookActive: false }));
  assert.match(end.message, new RegExp(d.files.oldTest.replaceAll('.', '\\.'), 'u'));
  assert.doesNotMatch(
    end.message,
    /kept\.test\.ts/u,
    'a deletion before the session is not marked',
  );
  assert.deepEqual(results(end.records.filter(({ sensor }) => sensor === 'sensor.test-change')), [
    'sensor.test-change:warning',
  ]);
  const again = d.module.beforeEnd(base(d, { agent: 'parent', stopHookActive: false }));
  assert.equal(again.message, null, 'the same deletion is marked once a session');
  // A Codex patch that deletes a test file is marked right after the edit.
  const codex = await repo(t);
  assert.equal(
    codex.module.recordParentBaseline(base(codex, { host: 'codex' })).result,
    'recorded',
  );
  codex.remove(codex.files.keptTest);
  const deleted = codex.module.afterEdit(
    base(codex, { host: 'codex', agent: 'parent', files: [], deleted: [codex.files.keptTest] }),
  );
  assert.match(deleted.message, /kept\.test\.ts/u);
  assert.deepEqual(results(deleted.records), ['sensor.test-change:warning']);
});

test('a baseline over its five seconds records timeout and the end check then records the deletion check skipped', async (t) => {
  const r = await repo(t);
  const git = stubCommand(t, 'git', { sleepSeconds: 7 });
  const started = Date.now();
  const baseline = r.module.recordParentBaseline(base(r, { env: { PATH: git.path } }));
  assert.ok(Date.now() - started < 6500, 'the baseline stops at its limit');
  assert.equal(baseline.result, 'timeout');
  assert.deepEqual(results(r.records()), ['sensor.test-change:timeout']);
  r.remove(r.files.oldTest);
  const end = r.module.beforeEnd(base(r, { agent: 'parent', stopHookActive: false }));
  assert.doesNotMatch(end.message ?? '', /old\.test\.ts/u);
  assert.ok(
    results(end.records).includes('sensor.test-change:skipped'),
    results(end.records).join(),
  );
  const again = r.module.beforeEnd(base(r, { agent: 'parent', stopHookActive: false }));
  assert.deepEqual(
    results(again.records),
    [],
    'the skipped deletion check is recorded once a session',
  );
});

// RED 8: the record format and the false positive candidates: a fail whose file is unchanged at the agent's end.
test('the summary counts activations by sensor and criteria item and the unchanged fails as false positive candidates', async (t) => {
  const r = await repo(t);
  r.write(r.files.source, `export const unused = 1; // ${LINT_ERROR}\n`);
  r.module.afterEdit(base(r, { agent: 'parent', files: [r.files.source] }));
  const end = r.module.beforeEnd(base(r, { agent: 'parent', stopHookActive: false }));
  const repeat = end.records.find(({ unchangedSince }) => unchangedSince);
  assert.ok(repeat, 'the unchanged lint fail is recorded at the end');
  assert.deepEqual([repeat.sensor, repeat.point, repeat.result], ['sensor.lint', '끝', 'fail']);
  // A hook-side Codex record is read from its own place.
  mkdirSync(join(r.root, '.codex/state/knu-edit-sensors'), { recursive: true });
  writeFileSync(
    join(r.root, '.codex/state/knu-edit-sensors', `${SESSION}.jsonl`),
    `${JSON.stringify({ schema: 'edit-sensor-activation/v1', at: '2026-11-21T00:00:00.000Z', host: 'codex', sessionId: SESSION, agent: 'parent', point: '직후', sensor: null, criteria: [], file: null, sha256: null, result: 'skipped', detail: 'codex-not-found' })}\n`,
  );
  const summary = r.module.summarizeEditSensors(r.root);
  assert.equal(summary.schema, 'edit-sensor-summary/v1');
  assert.equal(summary.falsePositiveCandidates, 1);
  // The unchanged end record is a false positive candidate, not a second activation (review round 1 F2).
  assert.equal(summary.bySensor['sensor.lint'].fail, 1);
  assert.equal(summary.bySensor['(hook)'].skipped, 1);
  assert.equal(summary.byCriteria[`swe.md ${CRITERIA_ITEMS.lint.id}`], 1);
  const cli = spawnSync(process.execPath, [MODULE, '--summary', '--root', r.root], {
    encoding: 'utf8',
  });
  assert.equal(cli.status, 0, cli.stderr);
  assert.deepEqual(JSON.parse(cli.stdout), summary);
});

// RED 10: the sensors run the tools in check mode and leave the working tree as it was.
test('the sensors leave git status --short unchanged', async (t) => {
  const r = await repo(t);
  r.write(
    r.files.source,
    `export const unused: number = 'x'; // ${LINT_ERROR} ${TYPE_ERROR} ${UNFORMATTED}\n`,
  );
  const before = r.status();
  r.module.recordParentBaseline(base(r));
  r.module.afterEdit(base(r, { agent: 'parent', files: [r.files.source] }));
  r.module.beforeEnd(base(r, { agent: 'parent', stopHookActive: false }));
  assert.equal(r.status(), before);
});

test('the Codex CLI entry runs one event inside the sandbox and prints the feedback as JSON', async (t) => {
  const r = await repo(t);
  r.write(r.files.source, `export const unused = 1; // ${LINT_ERROR}\n`);
  const run = (...args) =>
    spawnSync(process.execPath, [MODULE, 'codex', '--root', r.root, ...args], { encoding: 'utf8' });
  const edit = run(
    '--event',
    'PostToolUse',
    '--session',
    SESSION,
    '--agent',
    'parent',
    '--files',
    JSON.stringify([r.files.source]),
    '--deleted',
    '[]',
    '--reminders',
    '0',
    '--stop-hook-active',
    '0',
    '--deadline-ms',
    '7000',
  );
  assert.equal(edit.status, 0, edit.stderr);
  const output = JSON.parse(edit.stdout);
  assert.match(output.additionalContext, /sensor\.lint/u);
  assert.deepEqual(
    r.records().map(({ host }) => host),
    ['codex'],
  );
  const stop = run(
    '--event',
    'Stop',
    '--session',
    SESSION,
    '--agent',
    'parent',
    '--files',
    '[]',
    '--deleted',
    '[]',
    '--reminders',
    '0',
    '--stop-hook-active',
    '0',
    '--deadline-ms',
    '29000',
  );
  assert.equal(stop.status, 0, stop.stderr);
  assert.equal(typeof JSON.parse(stop.stdout), 'object');
  const usage = run('--event', 'Nope');
  assert.equal(usage.status, 2);
});
