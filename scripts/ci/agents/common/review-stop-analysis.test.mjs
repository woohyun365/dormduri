import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

import { PLAN_ROOT } from '../../../agents/common/plan-store.mjs';

// The quality stop table (OSS-RL P6 contract 4 (a)·(b)·(d)): rounds and signals from the Parent's adjudication records
// of one subject, and the check a review registration runs on a table file. Loaded through a dynamic import so a
// missing module fails each test with one reason instead of the whole file.
const repoRoot = resolve(import.meta.dirname, '../../../..');
const modulePath = resolve(repoRoot, 'scripts/agents/common/review-stop-analysis.mjs');
const loaded = await import(modulePath).catch(() => null);
function api() {
  if (!loaded) assert.fail('review-stop-analysis module is missing');
  return loaded;
}

const temporary = [];
test.after(() => temporary.forEach((path) => rmSync(path, { recursive: true, force: true })));
function scratch() {
  const root = mkdtempSync(join(tmpdir(), 'stop-analysis-'));
  temporary.push(root);
  return root;
}
const digest = (bytes) => `sha256:${createHash('sha256').update(bytes).digest('hex')}`;

// One adjudication record of `round` with the results of its reviews. A review is { verdict, findings, unjudged,
// taskId }; findings carry severity, origin and location; record findings copy severity and origin. `base` is the
// root-relative directory of the record and its results.
function writeRecord(
  root,
  round,
  reviews,
  { subject = 'subject-a', name, raised = 0, base = 'evidence' } = {},
) {
  const dir = join(root, base);
  mkdirSync(dir, { recursive: true });
  const file = name ?? `r${round}-adjudication.json`;
  const recordReviews = [];
  const findings = [];
  const unjudged = [];
  reviews.forEach((review, index) => {
    const taskId = review.taskId ?? `task-${round}-${index + 1}`;
    const resultPath = `${base}/${file.replace('.json', '')}-result-${index + 1}.json`;
    const resultFindings = (review.findings ?? []).map((finding, at) => ({
      id: finding.id ?? `F${round}${index}${at}`,
      severity: finding.severity,
      ...(finding.location === undefined ? {} : { location: finding.location }),
    }));
    const unjudgedBehaviors = Array.from({ length: review.unjudged ?? 0 }, (_, at) => ({
      behavior: `b${at}`,
      reason: 'r',
    }));
    writeFileSync(
      join(root, resultPath),
      JSON.stringify({ verdict: review.verdict, findings: resultFindings, unjudgedBehaviors }),
    );
    recordReviews.push({ taskId, resultPath });
    (review.findings ?? []).forEach((finding, at) =>
      findings.push({
        id: resultFindings[at].id,
        severity: finding.severity,
        disposition: 'fixed',
        fixRef: 'evidence',
        ...(round >= 2 ? { origin: finding.origin ?? 'fix-induced' } : {}),
      }),
    );
    for (let at = 0; at < (review.unjudged ?? 0); at += 1)
      unjudged.push({
        id: `${taskId}#u${at}`,
        disposition: at < raised ? 'raised' : 'out-of-scope',
        reason: 'r',
      });
  });
  const record = {
    schema: 'review-adjudication/v1',
    subject,
    round,
    reviews: recordReviews,
    findings,
  };
  if (unjudged.length) record.unjudged = unjudged;
  const path = `${base}/${file}`;
  writeFileSync(join(root, path), JSON.stringify(record));
  return path;
}
const FAIL = (findings = [{ severity: 'medium' }]) => ({ verdict: 'FAIL', findings });
const PASS = () => ({ verdict: 'PASS', findings: [] });
function build(root, paths) {
  return api().buildStopAnalysis(paths, { root });
}
function table(root, paths) {
  const built = build(root, paths);
  assert.deepEqual(built.issues, [], 'the records build a table');
  return built.table;
}
function check(root, value, round) {
  return api().checkStopAnalysis(value, { root, round });
}
// Three non-PASS rounds and a table for round 4.
function stopped(root) {
  return [1, 2, 3].map((round) => writeRecord(root, round, [FAIL()]));
}
// The same three rounds of `subject` under the root-relative directory `base`.
const stoppedAt = (root, base, subject = 'subject-a') =>
  [1, 2, 3].map((round) => writeRecord(root, round, [FAIL()], { base, subject }));
const CELLS = {
  root: '같은 결속을 모양을 다 세지 않은 식별자의 같음으로 대조함',
  guarantee: '판정 값은 사슬 값, 표는 bytes digest로 결속',
  options: [
    { label: '보장 수단 바꾸기', kind: 'change-guarantee' },
    { label: '범위 빼기', kind: 'drop-scope' },
  ],
  recommended: 1,
  closure: [],
};

test('V1·V2·V12: a round passes only when every result of its records is PASS', () => {
  const root = scratch();
  const one = writeRecord(root, 1, [PASS(), FAIL()], { name: 'r1-group.json' });
  const two = writeRecord(root, 2, [PASS()]);
  const three = writeRecord(root, 3, [PASS()], { name: 'r3-a.json' });
  const threeMore = writeRecord(root, 3, [FAIL()], { name: 'r3-b.json' });
  const four = writeRecord(root, 4, [PASS()], { name: 'r4-a.json' });
  const fourMore = writeRecord(root, 4, [PASS()], { name: 'r4-b.json' });
  const built = table(root, [one, two, three, threeMore, four, fourMore]);
  assert.deepEqual(
    built.rounds.map(({ round, verdict, records }) => [round, verdict, records.length]),
    [
      [1, 'non-PASS', 1],
      [2, 'PASS', 1],
      [3, 'non-PASS', 2],
      [4, 'PASS', 2],
    ],
  );
  assert.equal(built.schema, 'review-stop-analysis/v1');
  assert.equal(built.subject, 'subject-a');
  assert.deepEqual(built.rounds[0].records[0], {
    path: one,
    digest: digest(readFileSync(join(root, one))),
    taskIds: ['task-1-1', 'task-1-2'],
  });
  // The three cells start empty.
  assert.deepEqual(
    [built.root, built.guarantee, built.options, built.recommended, built.closure],
    ['', '', [], null, []],
  );
});

test('V3·V4: qualityStop is three trailing non-PASS rounds, not two', () => {
  const root = scratch();
  const pass = writeRecord(root, 1, [PASS()]);
  const twoFails = [2, 3].map((round) => writeRecord(root, round, [FAIL()]));
  assert.deepEqual(table(root, [pass, ...twoFails]).signals.trailingNonPass, 2);
  assert.equal(table(root, [pass, ...twoFails]).signals.qualityStop, false);
  const three = writeRecord(root, 4, [FAIL()]);
  const stop = table(root, [pass, ...twoFails, three]).signals;
  assert.equal(stop.trailingNonPass, 3);
  assert.equal(stop.qualityStop, true);
});

test('V5·V6·V11: previouslyMissedRun counts trailing rounds whose blocking findings are all previously-missed', () => {
  const root = scratch();
  const missed = { severity: 'medium', origin: 'previously-missed' };
  const r1 = writeRecord(root, 1, [FAIL([{ severity: 'high' }])]);
  const r2 = writeRecord(root, 2, [FAIL([missed])]);
  const r3 = writeRecord(root, 3, [FAIL([missed, { ...missed, severity: 'critical' }])]);
  assert.equal(table(root, [r1, r2, r3]).signals.previouslyMissedRun, 2);
  // One blocking finding of another origin in the last round stops the count at 0.
  const mixed = writeRecord(root, 4, [
    FAIL([missed, { severity: 'medium', origin: 'fix-induced' }]),
  ]);
  assert.equal(table(root, [r1, r2, r3, mixed]).signals.previouslyMissedRun, 0);
  // A round without blocking findings (PASS, or only low) stops the count.
  const lowOnly = writeRecord(root, 4, [FAIL([{ severity: 'low', origin: 'previously-missed' }])], {
    name: 'r4-low.json',
  });
  const r5 = writeRecord(root, 5, [FAIL([missed])]);
  assert.equal(table(root, [r1, r2, r3, lowOnly, r5]).signals.previouslyMissedRun, 1);
  const blocking = table(root, [r1, r2, r3]).rounds[2].blocking;
  assert.deepEqual(
    blocking.map(({ severity, origin }) => [severity, origin]),
    [
      ['medium', 'previously-missed'],
      ['critical', 'previously-missed'],
    ],
  );
});

test('V7·V8: sameLocation keys blocking locations before the first colon across rounds and skips findings without one', () => {
  const root = scratch();
  const r1 = writeRecord(root, 1, [
    FAIL([
      { severity: 'medium', location: 'scripts/a.mjs:10' },
      { severity: 'low', location: 'scripts/b.mjs:1' },
      { severity: 'medium' },
    ]),
  ]);
  const r2 = writeRecord(root, 2, [
    FAIL([
      { severity: 'high', location: 'scripts/a.mjs:42' },
      { severity: 'medium', location: 'scripts/c.mjs' },
    ]),
  ]);
  const r3 = writeRecord(root, 3, [FAIL([{ severity: 'medium', location: 'scripts/b.mjs:3' }])]);
  const built = table(root, [r1, r2, r3]);
  assert.deepEqual(built.signals.sameLocation, [{ key: 'scripts/a.mjs', rounds: [1, 2] }]);
  assert.deepEqual(
    built.rounds[0].blocking.map(({ location }) => location),
    ['scripts/a.mjs:10', null],
  );
});

test('V9: unjudgedRaised counts the raised unjudged lines of a round', () => {
  const root = scratch();
  const r1 = writeRecord(root, 1, [{ ...PASS(), unjudged: 3 }], { raised: 2 });
  const r2 = writeRecord(root, 2, [{ ...FAIL(), unjudged: 1 }]);
  assert.deepEqual(
    table(root, [r1, r2]).rounds.map(({ unjudgedRaised }) => unjudgedRaised),
    [2, 0],
  );
});

test('V10: a record that breaks the adjudication rules builds no table and the CLI exits 1', () => {
  const root = scratch();
  const good = writeRecord(root, 1, [FAIL()]);
  const bad = 'evidence/r2-bad.json';
  writeFileSync(
    join(root, bad),
    JSON.stringify({
      schema: 'review-adjudication/v1',
      subject: 'subject-a',
      round: 2,
      reviews: [],
      findings: [],
      extra: 1,
    }),
  );
  const built = build(root, [good, bad]);
  assert.equal(built.table, null);
  assert.match(built.issues.join('\n'), /r2-bad\.json/u);
  const cli = spawnSync(
    process.execPath,
    [
      modulePath,
      'build',
      '--root',
      root,
      '--record',
      good,
      '--record',
      bad,
      '--out',
      join(root, 't.json'),
    ],
    { encoding: 'utf8' },
  );
  assert.equal(cli.status, 1, cli.stderr);
  const ok = spawnSync(
    process.execPath,
    [modulePath, 'build', '--root', root, '--record', good, '--out', join(root, 't.json')],
    { encoding: 'utf8' },
  );
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(
    JSON.parse(readFileSync(join(root, 't.json'), 'utf8')).schema,
    'review-stop-analysis/v1',
  );
  const usage = spawnSync(process.execPath, [modulePath, 'build', '--root', root], {
    encoding: 'utf8',
  });
  assert.equal(usage.status, 2);
});

test('G7: a changed record or a table value that its records do not rebuild is stop-analysis-stale', () => {
  const root = scratch();
  const paths = stopped(root);
  const value = { ...table(root, paths), ...CELLS };
  assert.equal(check(root, value, 4).issue, null);
  const edited = structuredClone(value);
  edited.rounds[1].verdict = 'PASS';
  assert.match(check(root, edited, 4).issue ?? 'accepted', /^stop-analysis-stale/u);
  const signal = structuredClone(value);
  signal.signals.qualityStop = false;
  assert.match(check(root, signal, 4).issue ?? 'accepted', /^stop-analysis-stale/u);
  writeFileSync(
    join(root, paths[0]),
    readFileSync(join(root, paths[0]), 'utf8').replace('"round":1', '"round": 1'),
  );
  assert.match(check(root, value, 4).issue ?? 'accepted', /^stop-analysis-stale/u);
});

test('G14·G20: list conditions and the schema are stop-analysis-invalid', () => {
  const root = scratch();
  const paths = stopped(root);
  const value = { ...table(root, paths), ...CELLS };
  // The last round is N-1.
  assert.match(check(root, value, 5).issue ?? 'accepted', /^stop-analysis-invalid/u);
  // A gap between rounds.
  const gap = structuredClone(value);
  gap.rounds.splice(1, 1);
  assert.match(check(root, gap, 4).issue ?? 'accepted', /^stop-analysis-invalid/u);
  // The same record twice.
  const twice = structuredClone(value);
  twice.rounds[2].records.push(twice.rounds[2].records[0]);
  assert.match(check(root, twice, 4).issue ?? 'accepted', /^stop-analysis-invalid/u);
  // A record of another subject.
  const other = writeRecord(root, 3, [FAIL()], { subject: 'subject-b', name: 'r3-other.json' });
  const mixed = structuredClone(value);
  mixed.rounds[2].records = table(root, [other]).rounds[0].records;
  assert.match(check(root, mixed, 4).issue ?? 'accepted', /^stop-analysis-invalid/u);
  // A record listed under another round than its own.
  const misplaced = structuredClone(value);
  misplaced.rounds[1].records = value.rounds[2].records;
  misplaced.rounds[2].records = value.rounds[1].records;
  assert.match(check(root, misplaced, 4).issue ?? 'accepted', /^stop-analysis-invalid/u);
  // Neither from round 1, nor a PASS round, nor three rounds.
  const short = { ...table(root, paths.slice(1)), ...CELLS };
  assert.match(check(root, short, 4).issue ?? 'accepted', /^stop-analysis-invalid/u);
  // From round 1, or with a PASS round, a shorter table is complete.
  const passTwo = writeRecord(root, 2, [PASS()], { name: 'r2-pass.json' });
  const withPass = { ...table(root, [passTwo, paths[2]]), ...CELLS };
  assert.equal(check(root, withPass, 4).issue, null);
  assert.equal(check(root, { ...table(root, paths.slice(0, 2)), ...CELLS }, 3).issue, null);
  for (const broken of [{ ...value, schema: 'review-stop-analysis/v0' }, [], null, 'text'])
    assert.match(check(root, broken, 4).issue ?? 'accepted', /^stop-analysis-invalid/u);
});

test('G8~G11·G18·G19: with a quality stop the three cells are checked cell by cell', () => {
  const root = scratch();
  const base = { ...table(root, stopped(root)), ...CELLS };
  const { cellsMissing } = api();
  assert.deepEqual(cellsMissing(base), []);
  const cases = [
    [{ root: ' ' }, 'root'],
    [{ guarantee: '' }, 'guarantee'],
    [{ options: [{ label: '보장 수단 바꾸기', kind: 'change-guarantee' }] }, 'drop-scope'],
    [{ options: [{ label: '범위 빼기', kind: 'drop-scope' }], recommended: 1 }, 'change-guarantee'],
    [{ options: [...CELLS.options, { label: '', kind: 'other' }] }, 'label'],
    [{ options: [...CELLS.options, { label: '사례 고침', kind: 'case' }] }, 'kind'],
    [{ recommended: null }, 'recommended'],
    [{ recommended: 0 }, 'recommended'],
    [{ recommended: 3 }, 'recommended'],
    [{ recommended: 1.5 }, 'recommended'],
    [
      { options: [...CELLS.options, { label: '사례 고침', kind: 'fix-case' }], recommended: 3 },
      'closure',
    ],
    [
      {
        options: [...CELLS.options, { label: '사례 고침', kind: 'fix-case' }],
        recommended: 3,
        closure: [{ element: '입력 사본 경로', observation: '' }],
      },
      'observation',
    ],
  ];
  for (const [patch, cell] of cases) {
    const missing = cellsMissing({ ...base, ...patch });
    assert.ok(
      missing.some((name) => name.includes(cell)),
      `${JSON.stringify(patch)} → ${missing.join(', ') || 'none'}`,
    );
  }
  const closed = {
    ...base,
    options: [...CELLS.options, { label: '사례 고침', kind: 'fix-case' }],
    recommended: 3,
    closure: [{ element: '입력 사본 경로', observation: 'record-shapes.log 315건' }],
  };
  assert.deepEqual(cellsMissing(closed), []);
  assert.equal(
    api().cellsIssue(['root', 'guarantee']),
    'stop-analysis-cells-missing: root, guarantee',
  );
});

test('the check CLI prints its JSON and exits 0, 1 or 2', () => {
  const root = scratch();
  const value = { ...table(root, stopped(root)), ...CELLS };
  const file = join(root, 'r3-stop-analysis.json');
  writeFileSync(file, JSON.stringify(value));
  const run = (args) =>
    spawnSync(process.execPath, [modulePath, 'check', '--root', root, ...args], {
      encoding: 'utf8',
    });
  const ok = run(['--table', file, '--round', '4']);
  assert.equal(ok.status, 0, ok.stderr);
  const out = JSON.parse(ok.stdout);
  assert.equal(out.issue, null);
  assert.equal(out.table.signals.qualityStop, true);
  assert.deepEqual(out.cellsMissing, []);
  const wrong = run(['--table', file, '--round', '6']);
  assert.equal(wrong.status, 1);
  assert.match(JSON.parse(wrong.stdout).issue, /^stop-analysis-invalid/u);
  writeFileSync(file, 'not json');
  const text = run(['--table', file, '--round', '4']);
  assert.equal(text.status, 1);
  assert.match(JSON.parse(text.stdout).issue, /^stop-analysis-invalid/u);
  assert.equal(run(['--round', '4']).status, 2);
  assert.equal(run(['--table', join(root, 'none.json'), '--round', '4']).status, 2);
  // A registration round below 2 is a usage error, not a check (OSS-RL P6 operator sweep, P6 review r1 m2-F5).
  for (const round of ['1', '0', '01']) {
    const low = run(['--table', file, '--round', round]);
    assert.equal(low.status, 2, round);
    assert.match(low.stderr, /--round <N of 2 or more>/u, round);
  }
});

test('the module knows no host path and imports only node built-ins and the adjudication module', () => {
  assert.ok(loaded, 'review-stop-analysis module is missing');
  const source = readFileSync(modulePath, 'utf8');
  const imports = [...source.matchAll(/^import .* from '([^']+)';$/gmu)].map(([, from]) => from);
  assert.deepEqual(
    imports.filter((from) => !from.startsWith('node:')),
    ['./review-adjudication.mjs'],
  );
  assert.doesNotMatch(
    source,
    /claude-native|codex-native|claude-review-packets|\.claude\/|\.codex\//u,
  );
});

// Positive control of the list and shape conditions (operator sweep survivors): a round listed again or back, a round
// entry without records (it would rebuild as a PASS round) and round 0 are stop-analysis-invalid, and three rounds that
// do not start at round 1 decide the quality stop.
test('G14·G20: a round listed again or back, a round without records and round 0 are invalid; three rounds from round 2 decide', () => {
  const root = scratch();
  const paths = stopped(root);
  const value = { ...table(root, paths), ...CELLS };
  const second = writeRecord(root, 3, [FAIL()], { name: 'r3-second.json' });
  const again = structuredClone(value);
  again.rounds.push(table(root, [second]).rounds[0]);
  assert.match(
    check(root, again, 4).issue ?? 'accepted',
    /^stop-analysis-invalid: round 3 is followed by round 3/u,
  );
  const back = structuredClone(value);
  back.rounds.push(
    table(root, [writeRecord(root, 2, [FAIL()], { name: 'r2-second.json' })]).rounds[0],
  );
  assert.match(
    check(root, back, 3).issue ?? 'accepted',
    /^stop-analysis-invalid: round 3 is followed by round 2/u,
  );
  // A round 2 entry without records whose values are those of a PASS round: the signals and the other rounds rebuild.
  const passTwo = writeRecord(root, 2, [PASS()], { name: 'r2-pass-empty.json' });
  const empty = { ...table(root, [paths[0], passTwo, paths[2]]), ...CELLS };
  empty.rounds[1].records = [];
  assert.match(
    check(root, empty, 4).issue ?? 'accepted',
    /^stop-analysis-invalid: rounds must list each round/u,
  );
  const zero = structuredClone(value);
  zero.rounds[0].round = 0;
  assert.match(
    check(root, zero, 4).issue ?? 'accepted',
    /^stop-analysis-invalid: rounds must list each round/u,
  );
  // Rounds 2 to 4, all non-PASS, for round 5: three rounds decide without round 1.
  const later = [2, 3, 4].map((round) =>
    writeRecord(root, round, [FAIL()], { name: `later-r${round}.json` }),
  );
  const decided = check(root, { ...table(root, later), ...CELLS }, 5);
  assert.equal(decided.issue, null);
  assert.equal(decided.table.signals.qualityStop, true);
});

// Round 1 review disposition of the P6 PR (m2-F5): the check binds the table to a registration round, so a call
// without an integer round of 2 or more is an input error instead of a check that skips the last-round condition.
test('G6: a check without an integer registration round of 2 or more is an input error (P6 review r1)', () => {
  const root = scratch();
  const value = { ...table(root, stopped(root)), ...CELLS };
  assert.equal(check(root, value, 4).issue, null);
  for (const round of [undefined, null, 3.5, '4', 1, 0])
    assert.throws(
      () => api().checkStopAnalysis(value, { root, round }),
      /checkStopAnalysis needs the registration round \(an integer of 2 or more\)/u,
      String(round),
    );
});

// Records and results keep the paths they were written with when a move bundle relocates them (OSS-SCAFFOLD P1d, Owner
// 4.4~4.6): M0 moves the runtime kinds below the state root, M1 moves plan evidence into its plan unit's work directory.
const OLD_UNIT = '.artifacts/plans/umbrella-one/bounded-one';
const moveTree = (root, from, to) => {
  mkdirSync(join(root, to, '..'), { recursive: true });
  renameSync(join(root, from), join(root, to));
};

test('a table built before M1 checks after it and records moved by M0 or M1 build from their old paths (P1d 5d RED 1)', () => {
  const root = scratch();
  const paths = stoppedAt(root, OLD_UNIT);
  const before = table(root, paths);
  moveTree(root, OLD_UNIT, `${PLAN_ROOT}/umbrella-one/bounded-one/work`);
  assert.equal(check(root, before, 4).issue ?? 'accepted', 'accepted', 'P1d 5d RED 1: M1 check');
  assert.deepEqual(build(root, paths).issues, [], 'P1d 5d RED 1: M1 build');
  // The umbrella's own evidence moves into the umbrella's work directory.
  const own = '.artifacts/plans/umbrella-one/umbrella-one';
  const ownPaths = stoppedAt(root, own, 'subject-b');
  moveTree(root, own, `${PLAN_ROOT}/umbrella-one/work`);
  assert.deepEqual(build(root, ownPaths).issues, [], 'P1d 5d RED 1: umbrella');
  // M0: records and results left in a runtime kind directory move below the state root.
  const runtime = '.artifacts/tools/claude-review-packets';
  const runtimePaths = stoppedAt(root, runtime, 'subject-c');
  moveTree(root, runtime, '.artifacts/state/claude-review-packets');
  assert.deepEqual(build(root, runtimePaths).issues, [], 'P1d 5d RED 1: M0');
  // The new place is read with the listed digest: other bytes there are a changed record.
  const changed = '.artifacts/plans/umbrella-three/bounded-three';
  const changedPaths = stoppedAt(root, changed, 'subject-d');
  const listed = table(root, changedPaths);
  moveTree(root, changed, `${PLAN_ROOT}/umbrella-three/bounded-three/work`);
  writeFileSync(
    join(root, PLAN_ROOT, 'umbrella-three/bounded-three/work/r1-adjudication.json'),
    '{}',
  );
  assert.match(
    check(root, listed, 4).issue ?? 'accepted',
    /^stop-analysis-stale: record .* changed/u,
    'P1d 5d RED 1: digest',
  );
});

test('a record still at its old place is read there and one at neither place stays refused (P1d 5d regression)', () => {
  const root = scratch();
  const unit = '.artifacts/plans/umbrella-two/bounded-two';
  const paths = stoppedAt(root, unit);
  // A copy at the new place that cannot be read never replaces the old file.
  const moved = `${PLAN_ROOT}/umbrella-two/bounded-two/work`;
  mkdirSync(join(root, moved), { recursive: true });
  for (const path of paths) writeFileSync(join(root, path.replace(unit, moved)), '{');
  const before = table(root, paths);
  assert.equal(check(root, before, 4).issue ?? 'accepted', 'accepted');
  // Moved anywhere else with no file at the new place, a listed record is stale and an unlisted one is unreadable.
  rmSync(join(root, PLAN_ROOT), { recursive: true, force: true });
  moveTree(root, unit, 'elsewhere/bounded-two');
  assert.match(
    check(root, before, 4).issue ?? 'accepted',
    /^stop-analysis-stale: record .* no longer/u,
  );
  assert.match(build(root, paths).issues.join(' '), /not a readable file/u);
});
