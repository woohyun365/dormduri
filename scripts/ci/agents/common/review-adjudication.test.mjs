import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import test from 'node:test';

import * as adjudication from '../../../agents/common/review-adjudication.mjs';
import { main, readAdjudicationRecords } from '../../../agents/common/review-adjudication.mjs';
import { PLAN_ROOT } from '../../../agents/common/plan-store.mjs';

const tool = resolve(import.meta.dirname, '../../../agents/common/review-adjudication.mjs');
const temporary = [];
test.after(() => temporary.forEach((path) => rmSync(path, { recursive: true, force: true })));

const finding = (severity, extra = {}) => ({
  severity,
  location: 'a.mjs:1',
  impact: 'i',
  reproduction: 'r',
  evidence: 'e',
  ...extra,
});

// Round 1 had two reviewers: task-a reported two findings (ids task-a#0 and task-a#1), task-b one finding that carries
// its own id. Round 2 had one reviewer with one finding.
const RESULTS = {
  'review/r1-a-result.json': { verdict: 'FAIL', findings: [finding('medium'), finding('low')] },
  'review/r1-b-result.json': { verdict: 'FAIL', findings: [finding('medium', { id: 'b-dup' })] },
  'review/r2-result.json': { verdict: 'FAIL', findings: [finding('medium')] },
  'review/r1-c-result.json': { verdict: 'FAIL', findings: [finding('low', { id: 'b-dup' })] },
  'review/r1-u-result.json': {
    verdict: 'PASS',
    findings: [],
    unjudgedBehaviors: [
      { behavior: 'retry after a network error', reason: 'no requirement covers it' },
      { behavior: 'empty list order', reason: 'no decision record covers it' },
    ],
  },
};

// A snapshot digest is one of the three fixRef forms (with a commit SHA and a repository path).
const DIGEST = `sha256:${'b'.repeat(64)}`;

const ROUND1 = {
  schema: 'review-adjudication/v1',
  subject: 'feature-x',
  round: 1,
  reviews: [
    { taskId: 'task-a', resultPath: 'review/r1-a-result.json' },
    { taskId: 'task-b', resultPath: 'review/r1-b-result.json' },
  ],
  findings: [
    { id: 'task-a#0', severity: 'medium', disposition: 'fixed', fixRef: DIGEST },
    { id: 'task-a#1', severity: 'low', disposition: 'rejected', reason: 'not reproduced' },
    { id: 'b-dup', severity: 'medium', disposition: 'fixed', duplicateOf: 'task-a#0' },
  ],
};

const ROUND2 = {
  schema: 'review-adjudication/v1',
  subject: 'feature-x',
  round: 2,
  reviews: [{ taskId: 'task-c', resultPath: 'review/r2-result.json' }],
  findings: [
    {
      id: 'task-c#0',
      severity: 'medium',
      disposition: 'fixed',
      origin: 'fix-induced',
      fixRef: 'review/r2-result.json',
    },
  ],
};

function fixture(records) {
  const root = mkdtempSync(resolve(tmpdir(), 'review-adjudication-'));
  temporary.push(root);
  mkdirSync(resolve(root, 'review'));
  for (const [path, value] of Object.entries(RESULTS))
    writeFileSync(resolve(root, path), JSON.stringify(value));
  for (const [path, value] of Object.entries(records))
    writeFileSync(resolve(root, path), typeof value === 'string' ? value : JSON.stringify(value));
  return root;
}

function run(argv, cwd) {
  const out = [];
  const err = [];
  const code = main(argv, { cwd, log: (line) => out.push(line), error: (line) => err.push(line) });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

function json(text) {
  assert.match(text, /^\{/u, 'JSON output');
  return JSON.parse(text);
}

function check(record) {
  const root = fixture({ 'review/x-adjudication.json': record });
  const { code, out } = run(['--json', '--root', root, 'review/x-adjudication.json'], root);
  return { code, kinds: json(out).violations.map(({ kind, id }) => (id ? `${kind}:${id}` : kind)) };
}

test('a multi-reviewer round 1 record and a round 2 record with origins pass', () => {
  const root = fixture({
    'review/r1-adjudication.json': ROUND1,
    'review/r2-adjudication.json': ROUND2,
  });
  const { code, out } = run(
    ['--json', '--root', root, 'review/r1-adjudication.json', 'review/r2-adjudication.json'],
    root,
  );
  assert.equal(code, 0);
  const { files, findings, violations } = json(out).summary;
  assert.deepEqual({ files, findings, violations }, { files: 2, findings: 4, violations: 0 });
});

// KNU-CFG 14③ goal 17: the summary counts the findings by disposition and by severity (the values found, in contract
// order), so the disposition line of a PR body is copied from the output.
test('the summary counts the findings by disposition and by severity (KNU-CFG 14③ goal 17)', () => {
  const root = fixture({
    'review/r1-adjudication.json': ROUND1,
    'review/r2-adjudication.json': ROUND2,
  });
  const files = ['review/r1-adjudication.json', 'review/r2-adjudication.json'];
  assert.deepEqual(
    {
      summary: json(run(['--json', '--root', root, ...files], root).out).summary,
      text: run(['--root', root, ...files], root).out,
    },
    {
      summary: {
        files: 2,
        findings: 4,
        violations: 0,
        withoutConfirm: 2,
        dispositions: { fixed: 3, rejected: 1 },
        severities: { medium: 3, low: 1 },
      },
      text: 'files 2 findings 4 violations 0 withoutConfirm 2 dispositions fixed 3, rejected 1 severities medium 3, low 1',
    },
    'goal 17: no disposition and severity counts in the summary',
  );
});

test('missing, repeated and unknown finding ids are violations', () => {
  const [a0, a1, b] = ROUND1.findings;
  assert.deepEqual(check({ ...ROUND1, findings: [a0, b] }), {
    code: 1,
    kinds: ['missing-finding:task-a#1'],
  });
  assert.deepEqual(check({ ...ROUND1, findings: [a0, a1, a1, b] }), {
    code: 1,
    kinds: ['duplicate-finding:task-a#1'],
  });
  assert.deepEqual(
    check({ ...ROUND1, findings: [...ROUND1.findings, { ...a0, id: 'task-a#2' }] }),
    { code: 1, kinds: ['unknown-finding:task-a#2'] },
  );
});

// One disposition must not cover two findings that happen to carry the same id.
test('a finding id that two results share is a violation', () => {
  assert.deepEqual(
    check({
      ...ROUND1,
      reviews: [...ROUND1.reviews, { taskId: 'task-c', resultPath: 'review/r1-c-result.json' }],
    }),
    { code: 1, kinds: ['duplicate-result-id:b-dup'] },
  );
});

test('dispositions, reasons, duplicates and origins follow the record rules', () => {
  const [a0, a1, b] = ROUND1.findings;
  for (const [findings, kinds] of [
    [[a0, { ...a1, reason: undefined }, b], ['missing-reason:task-a#1']],
    [[a0, { ...a1, disposition: 'deferred', reason: ' ' }, b], ['missing-reason:task-a#1']],
    [
      [{ ...a0, disposition: 'ignored' }, a1, b],
      ['invalid-field:task-a#0', 'invalid-duplicate:b-dup'],
    ],
    [[{ ...a0, severity: 'blocker' }, a1, b], ['invalid-field:task-a#0']],
    [[a0, a1, { ...b, duplicateOf: 'task-a#9' }], ['invalid-duplicate:b-dup']],
    [[a0, a1, { ...b, duplicateOf: 'b-dup' }], ['invalid-duplicate:b-dup']],
    [
      [a0, { ...a1, disposition: 'fixed', reason: undefined, duplicateOf: 'b-dup' }, b],
      ['invalid-duplicate:task-a#1'],
    ],
    [[a0, a1, { ...b, disposition: 'deferred', reason: 'later' }], ['invalid-duplicate:b-dup']],
    [[{ ...a0, orgin: 'fix-induced' }, a1, b], ['unknown-key:task-a#0']],
  ])
    assert.deepEqual(check({ ...ROUND1, findings }), { code: 1, kinds }, JSON.stringify(findings));
  const [c0] = ROUND2.findings;
  assert.deepEqual(check({ ...ROUND2, findings: [{ ...c0, origin: undefined }] }), {
    code: 1,
    kinds: ['missing-origin:task-c#0'],
  });
  assert.deepEqual(check({ ...ROUND2, findings: [{ ...c0, origin: 'new' }] }), {
    code: 1,
    kinds: ['invalid-field:task-c#0'],
  });
});

test('record fields and result files are checked', () => {
  for (const [record, kinds] of [
    [{ ...ROUND1, schema: 'review-adjudication/v2' }, ['invalid-field']],
    [{ ...ROUND1, subject: '' }, ['invalid-field']],
    [{ ...ROUND1, round: 0 }, ['invalid-field']],
    [{ ...ROUND1, reviews: [], findings: [] }, ['invalid-field']],
    [
      {
        ...ROUND1,
        reviews: [ROUND1.reviews[0], ROUND1.reviews[0]],
        findings: ROUND1.findings.slice(0, 2),
      },
      ['invalid-field'],
    ],
    [
      {
        ...ROUND1,
        reviews: [{ taskId: 'task-z', resultPath: 'review/absent.json' }],
        findings: [],
      },
      ['result-unreadable'],
    ],
    [{ ...ROUND1, notes: 'x' }, ['unknown-key']],
  ])
    assert.deepEqual(check(record).kinds, kinds, JSON.stringify(record));
});

test('input errors exit 2 instead of passing', () => {
  const root = fixture({ 'review/bad-adjudication.json': '{', 'review/list.json': '[]' });
  for (const argv of [
    ['--root', root],
    ['--root', root, 'review/absent-adjudication.json'],
    ['--root', root, 'review/bad-adjudication.json'],
    ['--root', root, 'review/list.json'],
    ['--root', root, '--bogus', 'review/r1-a-result.json'],
  ]) {
    const { code, err } = run(argv, root);
    assert.equal(code, 2, argv.join(' '));
    assert.ok(err.length > 0, argv.join(' '));
  }
});

test('the command line exits 1 on an invalid record and 0 on a valid one', () => {
  const root = fixture({
    'review/r1-adjudication.json': ROUND1,
    'review/x-adjudication.json': { ...ROUND1, findings: [] },
  });
  for (const [path, status] of [
    ['review/r1-adjudication.json', 0],
    ['review/x-adjudication.json', 1],
  ]) {
    const result = spawnSync(process.execPath, [tool, '--root', root, path], {
      cwd: root,
      encoding: 'utf8',
    });
    assert.equal(result.status, status, result.stderr);
  }
});

// A result's unjudged behavior lines are adjudicated one by one: `<taskId>#u<index>` takes out-of-scope, raised or
// follow-up with a reason, and a line left without a disposition is a violation.
const UNJUDGED = {
  schema: 'review-adjudication/v1',
  subject: 'feature-y',
  round: 1,
  reviews: [{ taskId: 'task-u', resultPath: 'review/r1-u-result.json' }],
  findings: [],
  unjudged: [
    { id: 'task-u#u0', disposition: 'out-of-scope', reason: 'the acceptance names no retry' },
    { id: 'task-u#u1', disposition: 'follow-up', reason: 'issue for the list order' },
  ],
};

test('every unjudged behavior line of a reviewed result needs one disposition with a reason', () => {
  assert.deepEqual(check(UNJUDGED), { code: 0, kinds: [] });
  assert.deepEqual(
    check({
      ...UNJUDGED,
      unjudged: [{ ...UNJUDGED.unjudged[0], disposition: 'raised' }, UNJUDGED.unjudged[1]],
    }),
    {
      code: 0,
      kinds: [],
    },
  );
  const [u0, u1] = UNJUDGED.unjudged;
  const withoutKey = { ...UNJUDGED };
  delete withoutKey.unjudged;
  for (const [record, kinds] of [
    [{ ...UNJUDGED, unjudged: [u0] }, ['missing-unjudged:task-u#u1']],
    [withoutKey, ['missing-unjudged:task-u#u0', 'missing-unjudged:task-u#u1']],
    [
      { ...UNJUDGED, unjudged: [u0, u1, { ...u1, id: 'task-u#u2' }] },
      ['unknown-unjudged:task-u#u2'],
    ],
    [{ ...UNJUDGED, unjudged: [u0, u1, u1] }, ['duplicate-unjudged:task-u#u1']],
    [{ ...UNJUDGED, unjudged: [{ ...u0, disposition: 'fixed' }, u1] }, ['invalid-field:task-u#u0']],
    [{ ...UNJUDGED, unjudged: [{ ...u0, reason: ' ' }, u1] }, ['missing-reason:task-u#u0']],
    [{ ...UNJUDGED, unjudged: [{ ...u0, severity: 'low' }, u1] }, ['unknown-key:task-u#u0']],
    [
      { ...UNJUDGED, unjudged: {} },
      ['invalid-field', 'missing-unjudged:task-u#u0', 'missing-unjudged:task-u#u1'],
    ],
  ])
    assert.deepEqual(check(record), { code: 1, kinds }, JSON.stringify(record));
  // A result without unjudged lines needs no key, and an empty list is allowed.
  assert.deepEqual(check({ ...ROUND2, unjudged: [] }), { code: 0, kinds: [] });
});

// P6 ② RED 1: a fixed finding names what fixed it. The forms are a 40-character commit SHA the --root repository has,
// a `sha256:` snapshot digest and a repository-relative path that exists; anything else is invalid-fix-ref.
function gitFixture(records) {
  const root = fixture(records);
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  git('init', '-q');
  git('add', '.');
  git('-c', 'user.name=T', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'fix');
  return { root, sha: git('rev-parse', 'HEAD').trim() };
}

function checkIn(root, record) {
  writeFileSync(resolve(root, 'review/x-adjudication.json'), JSON.stringify(record));
  const { code, out } = run(['--json', '--root', root, 'review/x-adjudication.json'], root);
  return { code, kinds: json(out).violations.map(({ kind, id }) => (id ? `${kind}:${id}` : kind)) };
}

test('a fixed or fixed-mechanical finding needs a fixRef in one of three forms (P6 ② RED 1)', () => {
  const { root, sha } = gitFixture({});
  const [c0] = ROUND2.findings;
  const withRef = (patch) => ({ ...ROUND2, findings: [{ ...c0, ...patch }] });
  for (const fixRef of [sha, DIGEST, 'review/r2-result.json', 'review'])
    assert.deepEqual(
      checkIn(root, withRef({ fixRef })),
      { code: 0, kinds: [] },
      `a valid fixRef passes: ${fixRef}`,
    );
  for (const disposition of ['fixed', 'fixed-mechanical'])
    assert.deepEqual(
      checkIn(root, withRef({ disposition, fixRef: undefined })),
      { code: 1, kinds: ['missing-fix-ref:task-c#0'] },
      `missing-fix-ref for ${disposition}`,
    );
  for (const fixRef of [
    'f'.repeat(40), // a SHA the repository does not have
    sha.slice(0, 8), // a short SHA
    'review/absent.json',
    '/etc/hosts',
    '../outside.json',
    'fix-r1',
    'review/r2-result.json:3',
    'sha256:abc',
    '',
    7,
  ])
    assert.deepEqual(
      checkIn(root, withRef({ fixRef })),
      { code: 1, kinds: ['invalid-fix-ref:task-c#0'] },
      `invalid-fix-ref for ${String(fixRef)}`,
    );
  // A fixRef on another disposition is checked the same way; none is needed there.
  const deferred = { disposition: 'deferred', reason: 'later' };
  assert.deepEqual(checkIn(root, withRef({ ...deferred, fixRef: undefined })), {
    code: 0,
    kinds: [],
  });
  assert.deepEqual(checkIn(root, withRef({ ...deferred, fixRef: 'fix-r1' })), {
    code: 1,
    kinds: ['invalid-fix-ref:task-c#0'],
  });
  // A duplicate follows the fix of the finding it duplicates.
  const [a0, a1, b] = ROUND1.findings;
  assert.equal(b.fixRef, undefined);
  assert.deepEqual(checkIn(root, { ...ROUND1, findings: [a0, a1, b] }), { code: 0, kinds: [] });
});

test('a commit fixRef outside a git repository root is invalid', () => {
  const [c0] = ROUND2.findings;
  assert.deepEqual(check({ ...ROUND2, findings: [{ ...c0, fixRef: 'a'.repeat(40) }] }), {
    code: 1,
    kinds: ['invalid-fix-ref:task-c#0'],
  });
});

test('the command line exits 1 with missing-fix-ref on a record whose fixed finding has no fixRef (P6 ② RED 6)', () => {
  const [c0] = ROUND2.findings;
  const root = fixture({
    'review/old-adjudication.json': { ...ROUND2, findings: [{ ...c0, fixRef: undefined }] },
  });
  const result = spawnSync(
    process.execPath,
    [tool, '--root', root, 'review/old-adjudication.json'],
    {
      cwd: root,
      encoding: 'utf8',
    },
  );
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stdout, /\tmissing-fix-ref\ttask-c#0\t/u);
});

// P6 ② RED 2: an unjudged line the Parent reproduced or compared and found no defect in is parent-checked, and its
// reason names that log by a repository path in backticks. A defect that was there before this change is
// pre-existing (Owner 2026-11-21 1.2). Every value still needs a reason; an unknown value stays refused.
test('an unjudged line takes parent-checked with a repository log path, or pre-existing (P6 ② RED 2)', () => {
  const root = fixture({ 'review/u0-repro.log': 'reproduced, no defect\n' });
  const [, u1] = UNJUDGED.unjudged;
  const first = (disposition, reason) => ({
    ...UNJUDGED,
    unjudged: [{ id: 'task-u#u0', disposition, reason }, u1],
  });
  for (const record of [
    first('parent-checked', 'compared both orders: `review/u0-repro.log`'),
    first('parent-checked', 'the log `review` directory holds the run'),
    first('pre-existing', 'the old order bug predates this change; issue #12'),
  ])
    assert.deepEqual(
      checkIn(root, record),
      { code: 0, kinds: [] },
      `${record.unjudged[0].disposition} passes: ${record.unjudged[0].reason}`,
    );
  for (const reason of [
    'checked by hand',
    'see review/u0-repro.log without backticks',
    'see `review/absent.log`',
    'see `/etc/hosts`',
    'see `../outside.log`',
  ])
    assert.deepEqual(
      checkIn(root, first('parent-checked', reason)),
      { code: 1, kinds: ['missing-reason:task-u#u0'] },
      `parent-checked missing-reason: ${reason}`,
    );
  assert.deepEqual(checkIn(root, first('pre-existing', ' ')), {
    code: 1,
    kinds: ['missing-reason:task-u#u0'],
  });
  assert.deepEqual(checkIn(root, first('checked', 'see `review/u0-repro.log`')), {
    code: 1,
    kinds: ['invalid-field:task-u#u0'],
  });
});

// Review 1 m2-F4: the repository root itself names nothing that fixed a finding or logged a check.
test('the repository root is neither a fixRef path nor a parent-checked log path', () => {
  const root = fixture({});
  const fixed = (fixRef) => ({ ...ROUND2, findings: [{ ...ROUND2.findings[0], fixRef }] });
  for (const fixRef of ['.', './', 'review/..'])
    assert.deepEqual(
      checkIn(root, fixed(fixRef)),
      { code: 1, kinds: ['invalid-fix-ref:task-c#0'] },
      `invalid-fix-ref for ${fixRef}`,
    );
  const [, u1] = UNJUDGED.unjudged;
  for (const span of ['.', './'])
    assert.deepEqual(
      checkIn(root, {
        ...UNJUDGED,
        unjudged: [
          { id: 'task-u#u0', disposition: 'parent-checked', reason: `no defect in \`${span}\`` },
          u1,
        ],
      }),
      { code: 1, kinds: ['missing-reason:task-u#u0'] },
      `parent-checked missing-reason: ${span}`,
    );
});

// A record keeps the result paths it was written with when a move bundle relocates the results (OSS-SCAFFOLD P1d, Owner
// 4.4·4.5): M0 moves the runtime kinds below the state root, M1 moves plan evidence into its plan unit's work directory.
test('result paths written before M0 or M1 are read at their new place by the check and the ledger reader (P1d 5d RED 2)', () => {
  const root = fixture({});
  const write = (path, value) => {
    mkdirSync(resolve(root, path, '..'), { recursive: true });
    writeFileSync(resolve(root, path), typeof value === 'string' ? value : JSON.stringify(value));
  };
  const work = `${PLAN_ROOT}/umbrella-one/bounded-one/work`;
  const record = (taskId, resultPath) => ({
    schema: 'review-adjudication/v1',
    subject: `moved-${taskId}`,
    round: 1,
    reviews: [{ taskId, resultPath }],
    findings: [{ id: `${taskId}#0`, severity: 'medium', disposition: 'fixed', fixRef: DIGEST }],
  });
  const result = { verdict: 'FAIL', findings: [finding('medium')] };
  // M1 moved the unit evidence; M0 moved the runtime packet directory.
  write(`${work}/r1-result.json`, result);
  write(
    `${work}/r1-m1-adjudication.json`,
    record('task-m1', '.artifacts/plans/umbrella-one/bounded-one/r1-result.json'),
  );
  write('.artifacts/state/claude-review-packets/abcd1234-0123abcd.result.json', result);
  write(
    `${work}/r1-m0-adjudication.json`,
    record('task-m0', '.artifacts/tools/claude-review-packets/abcd1234-0123abcd.result.json'),
  );
  // Regression: a result still at its old place is read there, not from a copy at the new place.
  write('.artifacts/plans/umbrella-one/bounded-two/r1-result.json', result);
  write(`${PLAN_ROOT}/umbrella-one/bounded-two/work/r1-result.json`, '{');
  write(
    `${work}/r1-kept-adjudication.json`,
    record('task-kept', '.artifacts/plans/umbrella-one/bounded-two/r1-result.json'),
  );
  const files = ['m1', 'm0', 'kept'].map((name) => `${work}/r1-${name}-adjudication.json`);
  const cli = run(['--json', '--root', root, ...files], root);
  assert.equal(cli.code, 0, `P1d 5d RED 2: ${cli.out}`);
  const read = readAdjudicationRecords(root, [resolve(root, work)]);
  assert.deepEqual([read.violations, read.legacy.records], [[], 0], 'P1d 5d RED 2: ledger reader');
  // Regression: a result at neither place stays unreadable.
  write(
    `${work}/r1-none-adjudication.json`,
    record('task-none', '.artifacts/plans/umbrella-one/bounded-three/r1-result.json'),
  );
  const none = run(['--json', '--root', root, `${work}/r1-none-adjudication.json`], root);
  assert.equal(none.code, 1);
  assert.ok(
    json(none.out).violations.some(({ kind }) => kind === 'result-unreadable'),
    none.out,
  );
});

// P9: a PASS in which the reviewer rated a defect below its criterion default, or left a criterion undecided, stands only
// when the Parent confirms every such line. Which lines those are comes from the result and the criteria documents.
const SEVERITY_OF = new Map([
  ['swe.md S1', 'medium'],
  ['swe.md S8', 'low'],
  ['swe.md S9', 'high'],
]);
const LOWERED = { kind: 'wording-only', reason: 'only a comment differs', location: 'a.mjs:1' };
const linesOf = (result) => {
  assert.equal(typeof adjudication.confirmLines, 'function', 'P9 R9-2: no confirmLines');
  return adjudication.confirmLines('task-p', { verdict: 'PASS', ...result }, SEVERITY_OF);
};
test('a PASS result names the lines the Parent has to confirm (P9 R9-2)', () => {
  const line = (extra) => ({ id: 'task-p#0', kind: 'finding', downgrade: 'missing', ...extra });
  for (const [name, extra, expected] of [
    [
      'default medium, basis given',
      { criteriaItem: 'swe.md S1', downgrade: LOWERED },
      line({ baseSeverity: 'medium', criteriaItem: 'swe.md S1', downgrade: 'wording-only' }),
    ],
    [
      'default high',
      { criteriaItem: 'swe.md S9' },
      line({ baseSeverity: 'high', criteriaItem: 'swe.md S9' }),
    ],
    [
      'default medium, basis outside the three kinds',
      { criteriaItem: 'swe.md S1', downgrade: { ...LOWERED, kind: 'draft' } },
      line({ baseSeverity: 'medium', criteriaItem: 'swe.md S1' }),
    ],
    [
      'default medium, basis without a location',
      { criteriaItem: 'swe.md S1', downgrade: { ...LOWERED, location: ' ' } },
      line({ baseSeverity: 'medium', criteriaItem: 'swe.md S1' }),
    ],
    [
      'the document value wins over the reviewer value',
      { criteriaItem: 'swe.md S1', baseSeverity: 'low' },
      line({ baseSeverity: 'medium', criteriaItem: 'swe.md S1' }),
    ],
    ['default low', { criteriaItem: 'swe.md S8', baseSeverity: 'medium' }, null],
    [
      'an item no document has',
      { criteriaItem: 'swe.md S99', baseSeverity: 'low' },
      line({ baseSeverity: 'unknown', criteriaItem: 'swe.md S99' }),
    ],
    [
      'no item, reviewer value medium',
      { criteriaItem: ' ', baseSeverity: 'medium' },
      line({ baseSeverity: 'medium', criteriaItem: null }),
    ],
    ['no item, no reviewer value', {}, line({ baseSeverity: 'unknown', criteriaItem: null })],
    [
      'no item, reviewer value outside the four',
      { baseSeverity: 'minor' },
      line({ baseSeverity: 'unknown', criteriaItem: null }),
    ],
  ])
    assert.deepEqual(
      linesOf({ findings: [finding('low', extra)] }),
      { lines: expected ? [expected] : [], lowWithoutCriterion: 0 },
      `P9 R9-2: ${name}`,
    );
  // A PASS holds low findings only: any other severity, or none, is for the Parent whatever its default is.
  for (const [value, severity] of [
    ['medium', 'medium'],
    ['Low', 'Low'],
    [undefined, null],
  ])
    assert.deepEqual(
      linesOf({ findings: [finding(value, { criteriaItem: 'swe.md S8' })] }),
      {
        lines: [line({ severity, baseSeverity: 'low', criteriaItem: 'swe.md S8' })],
        lowWithoutCriterion: 0,
      },
      `P9 R9-2: severity ${severity}`,
    );
  assert.deepEqual(
    linesOf({ findings: [null] }).lines,
    [line({ severity: null, baseSeverity: 'unknown', criteriaItem: null })],
    'P9 R9-2: a finding that is no object',
  );
  // The known limit: with no item and a reviewer value of low nothing shows a lowering, so only the count is given.
  assert.deepEqual(
    linesOf({ findings: [finding('low', { baseSeverity: 'low' })] }),
    { lines: [], lowWithoutCriterion: 1 },
    'P9 R9-2: no item, reviewer value low',
  );
  const boundaries = ['criteria-undecided', undefined, 'somewhere', 'outside-scope'];
  assert.deepEqual(
    linesOf({
      findings: [],
      unjudgedBehaviors: boundaries.map((boundary, at) => ({
        behavior: `b${at}`,
        reason: 'r',
        boundary,
      })),
    }).lines,
    [0, 1, 2].map((at) => ({
      id: `task-p#u${at}`,
      kind: 'unjudged',
      boundary: 'criteria-undecided',
      behavior: `b${at}`,
    })),
    'P9 R9-2: unjudged lines',
  );
  for (const verdict of ['FAIL', 'BLOCKED'])
    assert.deepEqual(
      linesOf({
        verdict,
        findings: [finding('low', { criteriaItem: 'swe.md S1' })],
        unjudgedBehaviors: [{ behavior: 'b', reason: 'r' }],
      }),
      { lines: [], lowWithoutCriterion: 0 },
      `P9 R9-2: ${verdict}`,
    );
});

// The record side: what settles a line. The rule is on for a record that says `confirm: 1` or whose review was registered
// under it (`confirm: 1` in the open record beside its result), and never for a ledger reader.
const CONFIRM_RESULT = {
  verdict: 'PASS',
  findings: [
    finding('low', { criteriaItem: 'swe.md S1', downgrade: LOWERED }),
    finding('low', { criteriaItem: 'swe.md S8' }),
  ],
  unjudgedBehaviors: [
    { behavior: 'empty list order', reason: 'r', boundary: 'criteria-undecided' },
    { behavior: 'retry', reason: 'r', boundary: 'outside-scope' },
  ],
};
const CONFIRM_RECORD = {
  schema: 'review-adjudication/v1',
  subject: 'feature-z',
  round: 1,
  confirm: 1,
  reviews: [{ taskId: 'task-p', resultPath: 'review/p1.result.json' }],
  findings: [
    {
      id: 'task-p#0',
      severity: 'low',
      disposition: 'deferred',
      reason: 'issue #1',
      downgradeBasis: { kind: 'wording-only', evidence: 'review/check.log:3' },
    },
    { id: 'task-p#1', severity: 'low', disposition: 'deferred', reason: 'issue #2' },
  ],
  unjudged: [
    { id: 'task-p#u0', disposition: 'parent-checked', reason: 'compared: `review/check.log`' },
    { id: 'task-p#u1', disposition: 'out-of-scope', reason: 'the request names no retry' },
  ],
};
function confirmFixture(open) {
  const criteria = 'docs/development/agent-workflows/review-criteria';
  const root = fixture({
    'review/p1.result.json': CONFIRM_RESULT,
    'review/check.log': 'only the comment differs\n',
    ...(open ? { 'review/p1.open.json': open } : {}),
  });
  mkdirSync(resolve(root, criteria), { recursive: true });
  writeFileSync(
    resolve(root, criteria, 'swe.md'),
    [...SEVERITY_OF]
      .map(([id, severity]) => `### ${id.split(' ')[1]}. x\n\n- 기본 severity: \`${severity}\`\n`)
      .join('\n'),
  );
  return root;
}
const patched = (record, list, at, patch) => ({
  ...record,
  [list]: record[list].map((entry, index) => (index === at ? { ...entry, ...patch } : entry)),
});

test('a record under the confirm rule settles every lowered finding and undecided line (P9 R9-5)', () => {
  const root = confirmFixture();
  assert.deepEqual(checkIn(root, CONFIRM_RECORD), { code: 0, kinds: [] }, 'P9 R9-5: confirmed');
  const lineless = patched(CONFIRM_RECORD, 'findings', 0, { downgradeBasis: undefined });
  for (const [name, record, kinds] of [
    ['no basis', lineless, ['unconfirmed-finding:task-p#0']],
    ['raised severity', patched(lineless, 'findings', 0, { severity: 'medium' }), []],
    ['rejected', patched(lineless, 'findings', 0, { disposition: 'rejected' }), []],
    [
      'evidence that does not exist',
      patched(CONFIRM_RECORD, 'findings', 0, {
        downgradeBasis: { kind: 'wording-only', evidence: 'review/absent.log' },
      }),
      ['unconfirmed-finding:task-p#0'],
    ],
    ...[
      { kind: 'draft', evidence: 'review/check.log' },
      { kind: 'wording-only' },
      { kind: 'wording-only', evidence: 'review/check.log', note: 'x' },
      'wording-only',
    ].map((downgradeBasis) => [
      `basis shape ${JSON.stringify(downgradeBasis)}`,
      patched(CONFIRM_RECORD, 'findings', 0, { downgradeBasis }),
      ['invalid-field:task-p#0', 'unconfirmed-finding:task-p#0'],
    ]),
    ...['out-of-scope', 'follow-up'].map((disposition) => [
      disposition,
      patched(CONFIRM_RECORD, 'unjudged', 0, { disposition }),
      ['unconfirmed-unjudged:task-p#u0'],
    ]),
    ['raised line', patched(CONFIRM_RECORD, 'unjudged', 0, { disposition: 'raised' }), []],
    [
      'pre-existing without a log',
      patched(CONFIRM_RECORD, 'unjudged', 0, { disposition: 'pre-existing', reason: 'issue #3' }),
      ['unconfirmed-unjudged:task-p#u0'],
    ],
    [
      'pre-existing with a log',
      patched(CONFIRM_RECORD, 'unjudged', 0, { disposition: 'pre-existing' }),
      [],
    ],
    ['a marker other than 1', { ...CONFIRM_RECORD, confirm: true }, ['invalid-field']],
  ])
    assert.deepEqual(
      checkIn(root, record),
      { code: kinds.length ? 1 : 0, kinds },
      `P9 R9-5: ${name}`,
    );
});

test('the confirm rule is on by the open record of the result and off without a marker (P9 R9-5)', () => {
  const { confirm, ...unmarked } = patched(CONFIRM_RECORD, 'unjudged', 0, {
    disposition: 'out-of-scope',
  });
  assert.equal(confirm, 1);
  const kinds = ['unconfirmed-unjudged:task-p#u0'];
  const summaryIn = (root) => {
    const { out } = run(['--json', '--root', root, 'review/x-adjudication.json'], root);
    return json(out).summary.withoutConfirm;
  };
  const opened = confirmFixture({ reviewId: 'p1', closedBy: 'settle', confirm: 1 });
  assert.deepEqual(checkIn(opened, unmarked), { code: 1, kinds }, 'P9 R9-5: open record');
  assert.equal(summaryIn(opened), 0, 'P9 R9-5: open record count');
  // A review from before the rule: its record gives no new violation and is counted.
  for (const open of [undefined, { reviewId: 'p1', closedBy: 'settle' }]) {
    const old = confirmFixture(open);
    assert.deepEqual(checkIn(old, unmarked), { code: 0, kinds: [] }, 'P9 R9-5: old record');
    assert.equal(summaryIn(old), 1, 'P9 R9-5: old record count');
  }
  // An open record nobody can read may have carried the marker, so it does not turn the rule off.
  for (const text of ['{"confirm": 1', 'null', '[]']) {
    writeFileSync(resolve(opened, 'review/p1.open.json'), text);
    assert.deepEqual(checkIn(opened, unmarked), { code: 1, kinds }, `P9 R9-5: open ${text}`);
  }
});

test('a ledger reader does not apply the confirm rule (P9 R9-5)', () => {
  const root = confirmFixture({ reviewId: 'p1', closedBy: 'settle', confirm: 1 });
  const record = patched(CONFIRM_RECORD, 'unjudged', 0, { disposition: 'out-of-scope' });
  writeFileSync(resolve(root, 'review/r1-adjudication.json'), JSON.stringify(record));
  const { byTask, violations, legacy } = readAdjudicationRecords(root, [resolve(root, 'review')]);
  assert.deepEqual([violations, legacy.records], [[], 0], 'P9 R9-5: ledger');
  assert.equal(byTask.get('task-p').valid, true);
});

// A PASS with several reviews is under the rule when any of them was registered under it, and a malformed entry is a
// violation of the record, not a crash of the check.
test('one marked review turns the confirm rule on and malformed entries stay violations (P9 R9-5)', () => {
  const { confirm, ...unmarked } = CONFIRM_RECORD;
  assert.equal(confirm, 1);
  const root = confirmFixture({ reviewId: 'p1', closedBy: 'settle' });
  const write = (path, value) => writeFileSync(resolve(root, path), JSON.stringify(value));
  write('review/p2.result.json', {
    ...CONFIRM_RESULT,
    findings: [],
    unjudgedBehaviors: [null, { behavior: 'b', reason: 'r', boundary: 'outside-scope' }],
  });
  write('review/p2.open.json', { reviewId: 'p2', closedBy: 'settle', confirm: 1 });
  const both = {
    ...unmarked,
    reviews: [...unmarked.reviews, { taskId: 'task-q', resultPath: 'review/p2.result.json' }],
    unjudged: [
      ...unmarked.unjudged,
      { id: 'task-q#u0', disposition: 'out-of-scope', reason: 'r' },
      { id: 'task-q#u1', disposition: 'out-of-scope', reason: 'r' },
    ],
  };
  assert.deepEqual(
    checkIn(root, both),
    { code: 1, kinds: ['unconfirmed-unjudged:task-q#u0'] },
    'P9 R9-5: the second review is marked, and its malformed line is undecided',
  );
  assert.deepEqual(
    checkIn(root, { ...unmarked, reviews: [...unmarked.reviews, { taskId: 'task-r' }] }),
    { code: 1, kinds: ['invalid-field'] },
    'P9 R9-5: a review without a result path',
  );
  assert.deepEqual(
    checkIn(root, { ...CONFIRM_RECORD, unjudged: [null, ...CONFIRM_RECORD.unjudged] }),
    { code: 1, kinds: ['invalid-field'] },
    'P9 R9-5: a null unjudged entry',
  );
});

test('a settlement gives the lines it recorded instead of the criteria documents (P9 R9-3)', () => {
  const root = confirmFixture();
  const lineless = patched(CONFIRM_RECORD, 'findings', 0, { downgradeBasis: undefined });
  const kinds = (options) =>
    adjudication
      .validateAdjudication(lineless, () => CONFIRM_RESULT, { root, confirm: true, ...options })
      .map(({ kind, id }) => `${kind}:${id}`);
  assert.deepEqual(kinds(), ['unconfirmed-finding:task-p#0'], 'P9 R9-3: documents');
  assert.deepEqual(kinds({ linesOf: () => [] }), [], 'P9 R9-3: recorded lines');
});

// A raised line stops the PASS whether or not it had to be confirmed; the settlement keeps every such line once.
test('any raised line makes the result of a PASS raised (P9 R9-4)', () => {
  assert.equal(typeof adjudication.confirmResult, 'function', 'P9 R9-4: no confirmResult');
  const root = confirmFixture();
  const { lines } = linesOf(CONFIRM_RESULT);
  const settled = (list, at, patch) =>
    adjudication.confirmResult(
      list ? patched(CONFIRM_RECORD, list, at, patch) : CONFIRM_RECORD,
      'task-p',
      CONFIRM_RESULT,
      lines,
      root,
    );
  const result = (outcome, ...expected) => ({
    outcome,
    lines: expected.map(([id, lineOutcome]) => ({ id: `task-p#${id}`, outcome: lineOutcome })),
  });
  for (const [name, args, expected] of [
    ['all confirmed', [], result('confirmed', ['0', 'confirmed'], ['u0', 'confirmed'])],
    [
      'a listed finding',
      ['findings', 0, { severity: 'medium' }],
      result('raised', ['0', 'raised'], ['u0', 'confirmed']),
    ],
    [
      'a finding outside the list',
      ['findings', 1, { severity: 'medium' }],
      result('raised', ['0', 'confirmed'], ['u0', 'confirmed'], ['1', 'raised']),
    ],
    [
      'an unjudged line outside the list',
      ['unjudged', 1, { disposition: 'raised' }],
      result('raised', ['0', 'confirmed'], ['u0', 'confirmed'], ['u1', 'raised']),
    ],
  ])
    assert.deepEqual(settled(...args), expected, `P9 R9-4: ${name}`);
});

// A duplicate follows the finding it names: another reviewer's copy of the same defect needs no basis of its own.
test('a duplicate of a confirmed or raised finding follows it (P9 R9-3)', () => {
  assert.equal(typeof adjudication.confirmOutcome, 'function', 'P9 R9-3: no confirmOutcome');
  const root = confirmFixture();
  const line = { id: 'b', kind: 'finding' };
  const basis = { kind: 'covered-elsewhere', evidence: 'review/check.log' };
  const outcome = (target, own = {}) =>
    adjudication.confirmOutcome(
      {
        findings: [
          { id: 'a', severity: 'low', disposition: 'deferred', reason: 'r', ...target },
          {
            id: 'b',
            severity: 'low',
            disposition: 'deferred',
            reason: 'r',
            duplicateOf: 'a',
            ...own,
          },
        ],
      },
      line,
      root,
    ).outcome;
  for (const [name, target, own, expected] of [
    ['the target has a basis', { downgradeBasis: basis }, {}, 'confirmed'],
    ['the target is medium', { severity: 'medium' }, {}, 'raised'],
    [
      'the target is a rejected medium',
      { severity: 'medium', disposition: 'rejected' },
      { disposition: 'rejected' },
      'confirmed',
    ],
    ['the target has none', {}, {}, null],
    ['only the duplicate has a basis', {}, { downgradeBasis: basis }, null],
    ['the duplicate itself is raised', { downgradeBasis: basis }, { severity: 'high' }, 'raised'],
  ])
    assert.equal(outcome(target, own), expected, `P9 R9-3: ${name}`);
});

// OSS-RL P12 R12-7: a wrong id left its writer to look the right one up in the results.
test('a wrong finding or unjudged id is answered with the ids the reviewed results have (OSS-RL P12 R12-7)', () => {
  const detailOf = (record, wanted) => {
    const root = fixture({ 'review/x-adjudication.json': record });
    const { code, out } = run(['--json', '--root', root, 'review/x-adjudication.json'], root);
    assert.equal(code, 1);
    const found = json(out).violations.filter(({ kind }) => kind === wanted);
    assert.equal(found.length, 1, out);
    return found[0];
  };
  const [a0] = ROUND1.findings;
  const finding = detailOf(
    { ...ROUND1, findings: [...ROUND1.findings, { ...a0, id: 'a#0' }] },
    'unknown-finding',
  );
  assert.equal(finding.id, 'a#0');
  assert.match(finding.detail, /: task-a#0, task-a#1, b-dup$/u, 'R12-7: the finding ids');
  const [u0, u1] = UNJUDGED.unjudged;
  const line = detailOf(
    { ...UNJUDGED, unjudged: [u0, u1, { ...u1, id: 'task-u#1' }] },
    'unknown-unjudged',
  );
  assert.equal(line.id, 'task-u#1');
  assert.match(line.detail, /: task-u#u0, task-u#u1$/u, 'R12-7: the unjudged line ids');
  // The results of these records have no finding and no unjudged line.
  assert.match(
    detailOf({ ...UNJUDGED, findings: [{ ...a0, id: 'task-u#0' }] }, 'unknown-finding').detail,
    /they have none$/u,
    'R12-7: no finding',
  );
  assert.match(
    detailOf({ ...ROUND2, unjudged: [{ ...u0, id: 'task-c#u0' }] }, 'unknown-unjudged').detail,
    /they have none$/u,
    'R12-7: no unjudged line',
  );
  // A result that cannot be read is not one without a finding.
  const unread = { taskId: 'task-z', resultPath: 'review/none.json' };
  assert.match(
    detailOf({ ...ROUND1, reviews: [unread], findings: [a0] }, 'unknown-finding').detail,
    /; those that could be read have none$/u,
    'R12-7: no result could be read',
  );
  assert.match(
    detailOf(
      {
        ...ROUND1,
        reviews: [...ROUND1.reviews, unread],
        findings: [...ROUND1.findings, { ...a0, id: 'a#0' }],
      },
      'unknown-finding',
    ).detail,
    /; those that could be read have: task-a#0, task-a#1, b-dup$/u,
    'R12-7: one result could not be read',
  );
});
