import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { defaultFiles, prBody } from './fixtures/policy-repo.mjs';
import { parseLifecycleSection } from './lifecycle-section.mjs';
import {
  buildLifecycleContext,
  evaluateLifecycle,
  LIFECYCLE_CHECKS,
  runLifecycleGate,
} from './run.mjs';

const checkScript = fileURLToPath(new URL('./review-snapshot-check.mjs', import.meta.url));
const resultFixture = (name) =>
  fileURLToPath(new URL(`./fixtures/review-results/${name}`, import.meta.url));

const BASE = 'a'.repeat(40);
const MERGE_BASE = 'b'.repeat(40);
const HEAD = 'c'.repeat(40);
const EARLIER = 'd'.repeat(40);
const MISSING = 'e'.repeat(40);
const DIGEST = '1'.repeat(64);
const short = (sha) => sha.slice(0, 12);

const REVIEW_CHECKS = LIFECYCLE_CHECKS.filter((check) => check.name === 'review-snapshot');
const TRIGGER_PATHS = [
  'docs/development/agent-workflows/qa.md',
  'docs/development/agent-workflows/review-criteria/**',
  'scripts/agents/claude/native-task-helper.mjs',
  'scripts/agents/common/review-context-inputs.mjs',
  'scripts/agents/common/evidence-summary.mjs',
  '.claude/agents/knu_reviewer.md',
  '.codex/agents/knu_reviewer.toml',
  '.agents/skills/knu-review/SKILL.md',
  'scripts/agents/claude/model-policy.mjs',
  'scripts/agents/codex/model-profiles.mjs',
];
const NO_TRIGGER = '재채점 trigger 경로 변경 없음';

// In-memory reader over the policy fixture files. commits maps each PASS head the repository has to the paths that differ
// between it and the PR head; diffError makes the comparison throw.
function reader({ commits = {}, diffError = null } = {}) {
  const files = defaultFiles();
  const known = { [BASE]: [], [MERGE_BASE]: [], [HEAD]: [], ...commits };
  return {
    readFile: (revision, path) => files[path] ?? null,
    listFiles: () => Object.keys(files).sort(),
    hasCommit: (revision) => Object.hasOwn(known, revision),
    diffPaths(from, to) {
      if (diffError) throw diffError;
      assert.equal(to, HEAD);
      return known[from];
    },
  };
}

function evaluate({ lifecycle, changedPaths = ['scripts/ci/example.mjs'], ...repository }) {
  const context = buildLifecycleContext({
    body: prBody({ lifecycle }),
    author: 'woohyun365',
    baseRef: 'dev',
    revisions: { base: BASE, mergeBase: MERGE_BASE, head: HEAD },
    changedPaths,
    reader: reader(repository),
  });
  const result = evaluateLifecycle(context, REVIEW_CHECKS);
  assert.equal(result.failed, false, 'the review snapshot checks only warn');
  return result;
}

const rows = (result, check) =>
  result.findings
    .filter((finding) => finding.check === check)
    .map((finding) => [finding.level, finding.reason]);
const passLine = ({
  id = 'c542b64e-32855c6a',
  head = HEAD,
  diff = 'none',
  untracked = 'none',
} = {}) => ['리뷰 PASS', `${id} base=${BASE} head=${head} diff=${diff} untracked=${untracked}`];
const section = (grade, ...lines) => [
  ['변경 등급', grade],
  ['등급 근거', '근거'],
  ['정책 도메인', '없음'],
  ...lines,
];

test('W-REVIEW passes when the last PASS line is the PR head without uncommitted changes', () => {
  const result = evaluate({ lifecycle: section('feature', passLine()) });

  assert.deepEqual(rows(result, 'W-REVIEW'), [
    ['pass', `리뷰 PASS c542b64e-32855c6a: PR head ${short(HEAD)}와 같음, diff·untracked none`],
    ['pass', NO_TRIGGER],
  ]);
});

test('W-REVIEW warns with the files changed after the PASS head, judging only the last PASS line', () => {
  const changedAfter = evaluate({
    lifecycle: section('feature', passLine({ head: MISSING }), passLine({ head: EARLIER })),
    commits: {
      [EARLIER]: ['scripts/ci/lifecycle/run.mjs', 'docs/development/github/collaboration.md'],
    },
    changedPaths: ['docs/development/github/collaboration.md', 'scripts/ci/lifecycle/run.mjs'],
  });
  assert.deepEqual(rows(changedAfter, 'W-REVIEW'), [
    [
      'warn',
      `PASS head ${short(EARLIER)} ≠ PR head ${short(HEAD)}, PASS 뒤 바뀐 파일 2개: scripts/ci/lifecycle/run.mjs, docs/development/github/collaboration.md`,
    ],
    ['pass', NO_TRIGGER],
  ]);

  const rebased = evaluate({ lifecycle: section('feature', passLine({ head: MISSING })) });
  assert.deepEqual(rows(rebased, 'W-REVIEW')[0], [
    'warn',
    `PASS head ${short(MISSING)}를 저장소에서 찾지 못함(rebase 등)`,
  ]);

  const broken = evaluate({
    lifecycle: section('feature', passLine({ head: EARLIER })),
    commits: { [EARLIER]: [] },
    diffError: new Error('fatal: bad object'),
  });
  assert.deepEqual(rows(broken, 'W-REVIEW')[0], [
    'warn',
    `PASS head ${short(EARLIER)}와 PR head ${short(HEAD)} 비교 실패: fatal: bad object`,
  ]);
});

// A git fixture of a reviewed PR branch updated from its base (Update branch): the PASS head changes the PR file, then
// dev changes two other files and the branch merges dev. `after` commits more PR edits on top. The local gate run
// diffs the PR from the merge-base, as CI does.
function updatedBranch(t, after = null) {
  const dir = mkdtempSync(join(tmpdir(), 'knu-review-update-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, 'repo');
  mkdirSync(root);
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  const commit = (files, message) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    git('add', '-A');
    git('commit', '-q', '-m', message);
    return git('rev-parse', 'HEAD');
  };
  git('init', '-q', '-b', 'dev');
  git('config', 'user.email', 'fixture@example.invalid');
  git('config', 'user.name', 'fixture');
  git('config', 'commit.gpgsign', 'false');
  commit({ ...defaultFiles(), 'scripts/ci/example.mjs': '// fork\n' }, 'fork');
  git('switch', '-q', '-c', 'feature');
  const passHead = commit({ 'scripts/ci/example.mjs': '// reviewed\n' }, 'reviewed');
  git('switch', '-q', 'dev');
  const base = commit(
    { 'docs/base-moved.md': '# dev\n', 'scripts/ci/base-moved.mjs': '// dev\n' },
    'dev moved',
  );
  git('switch', '-q', 'feature');
  git('merge', '-q', '--no-ff', '--no-edit', 'dev');
  const head = after ? commit(after, 'after review') : git('rev-parse', 'HEAD');
  const bodyFile = join(dir, 'body.md');
  writeFileSync(
    bodyFile,
    prBody({
      lifecycle: section('feature', [
        '리뷰 PASS',
        `c542b64e-32855c6a base=${base} head=${passHead} diff=none untracked=none`,
      ]),
    }),
  );
  return { root, bodyFile, base, passHead, head };
}

async function gateReviewRow(repo) {
  const { summary } = await runLifecycleGate({
    cwd: repo.root,
    argv: ['--body-file', repo.bodyFile, '--base', repo.base, '--head', repo.head],
  });
  return summary.split('\n').find((line) => line.startsWith('| W-REVIEW | warn |'));
}

// RED 1: after Update branch, the files only the base changed leave the list and are counted instead.
test('W-REVIEW leaves the base-side files of an Update branch out of the files changed after the PASS head', async (t) => {
  const repo = updatedBranch(t);
  assert.equal(
    await gateReviewRow(repo),
    `| W-REVIEW | warn | PASS head ${short(repo.passHead)} ≠ PR head ${short(repo.head)}, PASS 뒤 바뀐 파일 0개(base 쪽 2개 제외) |`,
  );
});

// RED 2: a file the PR itself changed after the PASS head stays in the list beside the base-side count.
test('W-REVIEW keeps the files the PR changed after the PASS head beside the base-side count', async (t) => {
  const repo = updatedBranch(t, {
    'scripts/ci/added.mjs': '// new\n',
    'scripts/ci/example.mjs': '// after review\n',
  });
  assert.equal(
    await gateReviewRow(repo),
    `| W-REVIEW | warn | PASS head ${short(repo.passHead)} ≠ PR head ${short(repo.head)}, PASS 뒤 바뀐 파일 2개(base 쪽 2개 제외): scripts/ci/added.mjs, scripts/ci/example.mjs |`,
  );
});

// A file the PR returned to its merge-base content after the PASS head is outside the PR's own change, so it is counted
// with the base side.
test('W-REVIEW counts a file the PR returned to its merge-base content after the PASS head with the base side', async (t) => {
  const repo = updatedBranch(t, { 'scripts/ci/example.mjs': '// fork\n' });
  assert.equal(
    await gateReviewRow(repo),
    `| W-REVIEW | warn | PASS head ${short(repo.passHead)} ≠ PR head ${short(repo.head)}, PASS 뒤 바뀐 파일 0개(base 쪽 3개 제외) |`,
  );
});

test('W-REVIEW warns when the PASS snapshot carries uncommitted or untracked changes', () => {
  for (const [line, shown] of [
    [passLine({ diff: DIGEST }), `diff=${DIGEST} untracked=none`],
    [passLine({ untracked: DIGEST }), `diff=none untracked=${DIGEST}`],
  ]) {
    const result = evaluate({ lifecycle: section('feature', line) });
    assert.deepEqual(rows(result, 'W-REVIEW'), [
      ['warn', `리뷰 PASS c542b64e-32855c6a에 commit 밖 변경이 있음: ${shown}`],
      ['pass', NO_TRIGGER],
    ]);
  }
});

test('W-REVIEW warns when the body has no PASS line', () => {
  for (const lifecycle of [section('feature'), undefined]) {
    const result = evaluate({ lifecycle });
    assert.deepEqual(rows(result, 'W-REVIEW'), [
      ['warn', '리뷰 PASS 줄 없음'],
      ['pass', NO_TRIGGER],
    ]);
  }
});

test('W-REVIEW warns on malformed PASS lines such as a Claude adapter digest and leaves them unmatched', () => {
  const adapter = `c542b64e-32855c6a base=${BASE} head=${HEAD} diff=sha256:${DIGEST} untracked=none`;
  const header = `c542b64e-32855c6a KNU review snapshot sha256:${DIGEST}`;
  const abbreviated = `c542b64e-32855c6a base=${short(BASE)} head=${short(HEAD)} diff=none untracked=none`;
  const result = evaluate({
    lifecycle: section(
      'feature',
      ['리뷰 PASS', adapter],
      ['리뷰 PASS', header],
      ['리뷰 PASS', abbreviated],
    ),
  });
  assert.deepEqual(rows(result, 'W-REVIEW'), [
    ['warn', `형식이 틀린 리뷰 PASS 줄(대조하지 않음): ${adapter}`],
    ['warn', `형식이 틀린 리뷰 PASS 줄(대조하지 않음): ${header}`],
    ['warn', `형식이 틀린 리뷰 PASS 줄(대조하지 않음): ${abbreviated}`],
    ['pass', NO_TRIGGER],
  ]);

  const afterValid = evaluate({
    lifecycle: section('feature', passLine(), ['리뷰 PASS', adapter]),
  });
  assert.deepEqual(rows(afterValid, 'W-REVIEW').slice(0, 2), [
    ['warn', `형식이 틀린 리뷰 PASS 줄(대조하지 않음): ${adapter}`],
    ['pass', `리뷰 PASS c542b64e-32855c6a: PR head ${short(HEAD)}와 같음, diff·untracked none`],
  ]);
});

test('W-REVIEW asks a PR that changes a rescore trigger path for a rescore line', () => {
  for (const path of [
    'docs/development/agent-workflows/review-criteria/swe.md',
    'docs/development/agent-workflows/review-criteria/README.md',
    ...TRIGGER_PATHS.slice(1),
  ]) {
    const result = evaluate({ lifecycle: section('feature', passLine()), changedPaths: [path] });
    assert.deepEqual(
      rows(result, 'W-REVIEW').at(-1),
      ['warn', `재채점 줄 없음: trigger 경로 1개(${path})`],
      path,
    );
  }

  const changedPaths = [
    'scripts/ci/lifecycle/run.mjs',
    'docs/development/agent-workflows/review-criteria/swe.md',
    '.codex/agents/knu_reviewer.toml',
  ];
  const rescore = (value) =>
    rows(
      evaluate({ lifecycle: section('feature', passLine(), ['재채점', value]), changedPaths }),
      'W-REVIEW',
    ).slice(1);
  assert.deepEqual(rescore('해당 없음 — Codex 진입점은 측정 범위 밖(P3 한계)'), [
    ['pass', '재채점 해당 없음 — Codex 진입점은 측정 범위 밖(P3 한계)'],
  ]);
  assert.deepEqual(rescore('통과 2026-10-26 ho-002'), [['pass', '재채점 통과 2026-10-26 ho-002']]);
  assert.deepEqual(rescore('실패 2026-10-26 ho-002'), [
    ['warn', '재채점 실패 2026-10-26 ho-002: merge 전 Owner 판단'],
  ]);
  assert.deepEqual(rescore('통과 ho-002'), [['warn', '형식이 틀린 재채점 줄: 통과 ho-002']]);
  assert.deepEqual(rescore('해당 없음'), [['warn', '형식이 틀린 재채점 줄: 해당 없음']]);
});

test('the rescore trigger paths stay the contract list and leave binding, pack and other skill files out', async () => {
  const { RESCORE_TRIGGER_PATHS } = await import('./review-snapshot-check.mjs');
  assert.deepEqual(RESCORE_TRIGGER_PATHS, TRIGGER_PATHS);

  for (const path of [
    '.claude/skills/knu-review/SKILL.md',
    '.claude/skills/knu-settle/SKILL.md',
    'docs/development/agent-workflows/domain/knu-binding.md',
    'docs/development/agent-workflows/domain/web/pack.md',
    'scripts/agents/claude/native-session.mjs',
    'scripts/agents/common/review-criteria-selection.mjs',
  ]) {
    const result = evaluate({ lifecycle: section('feature', passLine()), changedPaths: [path] });
    assert.deepEqual(rows(result, 'W-REVIEW').at(-1), ['pass', NO_TRIGGER], path);
  }
});

// P9 R9-9: qa.md holds the severity rule and what each round reports, so a change to it asks for a rescore too.
test('W-REVIEW asks a PR that changes only qa.md for a rescore line (P9 R9-9)', () => {
  const path = 'docs/development/agent-workflows/qa.md';
  const result = evaluate({ lifecycle: section('feature', passLine()), changedPaths: [path] });
  assert.deepEqual(
    rows(result, 'W-REVIEW').at(-1),
    ['warn', `재채점 줄 없음: trigger 경로 1개(${path})`],
    'P9 R9-9: qa.md',
  );
});

test('W-CAUSE asks bugfix and hotfix for a cause PR line and leaves other grades out', () => {
  const cause = (grade, ...values) =>
    rows(
      evaluate({
        lifecycle: section(grade, passLine(), ...values.map((value) => ['원인 PR', value])),
      }),
      'W-CAUSE',
    );

  assert.deepEqual(cause('bugfix'), [['warn', 'bugfix에 원인 PR 줄 없음']]);
  assert.deepEqual(cause('hotfix'), [['warn', 'hotfix에 원인 PR 줄 없음']]);
  assert.deepEqual(cause('bugfix', '#645'), [['pass', '원인 PR #645']]);
  assert.deepEqual(cause('hotfix', '모름 — 재현 기록 없음'), [
    ['pass', '원인 PR 모름 — 재현 기록 없음'],
  ]);
  assert.deepEqual(cause('bugfix', 'PR 645', '모름'), [
    ['warn', '형식이 틀린 원인 PR 줄: PR 645'],
    ['warn', '형식이 틀린 원인 PR 줄: 모름'],
  ]);
  for (const grade of ['feature', 'trivial', 'policy-change'])
    assert.deepEqual(cause(grade, 'PR 645'), [['pass', `원인 PR 판정 밖(${grade})`]], grade);
  assert.deepEqual(
    rows(evaluate({ lifecycle: undefined }), 'W-CAUSE'),
    [['pass', '원인 PR 판정 밖(feature)']],
    'a body without the section counts as feature',
  );
});

test('Claude and Codex PASS results give a PASS line of the same shape', () => {
  const untracked = createHash('sha256')
    .update(
      [
        `scripts/ci/lifecycle/review-snapshot-check.mjs\t${'4'.repeat(64)}\n`,
        `scripts/ci/lifecycle/review-snapshot-check.test.mjs\t${'5'.repeat(64)}\n`,
      ].join(''),
    )
    .digest('hex');
  const snapshot = `base=124795825ffcf59de81ce1a7a60240720e08c793 head=c74d6abfbee3d82ce0e9b9c167f91e832fc1aa0e diff=${'3'.repeat(64)} untracked=${untracked}`;
  const line = (name) =>
    spawnSync(process.execPath, [checkScript, '--result', resultFixture(name)], {
      encoding: 'utf8',
    });

  const claude = line('claude-pass.json');
  const codex = line('codex-pass.json');
  assert.equal(claude.status, 0, claude.stderr);
  assert.equal(codex.status, 0, codex.stderr);
  assert.equal(claude.stdout, `- 리뷰 PASS: c542b64e-32855c6a ${snapshot}\n`);
  assert.equal(codex.stdout, `- 리뷰 PASS: review-oss4pr2-1 ${snapshot}\n`);

  // The gate parser reads both lines as one snapshot under two host review ids.
  const [fromClaude, fromCodex] = parseLifecycleSection(
    `## Lifecycle\n\n${claude.stdout}${codex.stdout}`,
  ).reviewPasses.map((line) => line.snapshot);
  assert.equal(fromClaude.reviewId, 'c542b64e-32855c6a');
  assert.equal(fromCodex.reviewId, 'review-oss4pr2-1');
  assert.deepEqual({ ...fromClaude, reviewId: null }, { ...fromCodex, reviewId: null });
});

test('the PASS line CLI writes none for a clean snapshot and refuses a result that is not a PASS', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'knu-review-pass-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const claude = JSON.parse(readFileSync(resultFixture('claude-pass.json'), 'utf8'));
  const run = (result) => {
    const path = join(root, 'result.json');
    writeFileSync(path, JSON.stringify(result));
    return spawnSync(process.execPath, [checkScript, '--result', path], { encoding: 'utf8' });
  };

  const clean = run({
    ...claude,
    reviewedSnapshot: {
      ...claude.reviewedSnapshot,
      dirtyDiffDigest: null,
      untrackedInputDigests: [],
    },
  });
  assert.equal(clean.status, 0, clean.stderr);
  assert.match(
    clean.stdout,
    /^- 리뷰 PASS: c542b64e-32855c6a base=[0-9a-f]{40} head=[0-9a-f]{40} diff=none untracked=none\n$/u,
  );

  const failed = run({ ...claude, verdict: 'FAIL' });
  assert.equal(failed.status, 2);
  assert.equal(failed.stdout, '');
  assert.match(failed.stderr, /verdict가 PASS가 아님: FAIL/u);

  const adapterHead = run({
    ...claude,
    reviewedSnapshot: { ...claude.reviewedSnapshot, headSHA: `sha256:${DIGEST}` },
  });
  assert.equal(adapterHead.status, 2);
  assert.match(adapterHead.stderr, /reviewedSnapshot\.headSHA/u);
});

// P9 R9-4: the packet a result was settled in decides whether its PASS is the PR's PASS line. A registration under the
// confirm rule leaves `<reviewId>.open.json` (`confirm: 1`, and the group of a first-round member); its packet, and every
// packet of its group, has to be closed as valid without a line the Parent raised.
test('the PASS line CLI needs every packet of the review closed and not raised (P9 R9-4)', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'knu-review-confirm-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const OWN = 'c542b64e-32855c6a';
  const write = (name, value) =>
    writeFileSync(join(root, name), typeof value === 'string' ? value : JSON.stringify(value));
  const remove = (name) => rmSync(join(root, name));
  const run = () =>
    spawnSync(process.execPath, [checkScript, '--result', join(root, `${OWN}.result.json`)], {
      encoding: 'utf8',
    });
  const passes = (name) => assert.match(run().stdout, /^- 리뷰 PASS: /u, `P9 R9-4: ${name}`);
  const refused = (name, reason) => {
    const { status, stdout, stderr } = run();
    assert.deepEqual([status, stdout], [2, ''], `P9 R9-4: ${name}`);
    assert.match(stderr, reason, `P9 R9-4: ${name}`);
  };
  write(`${OWN}.result.json`, readFileSync(resultFixture('claude-pass.json'), 'utf8'));
  passes('a result without an open record');
  write(`${OWN}.confirm.json`, { lines: [] });
  refused('a pending record without its open record', /읽을 수 없음/u);
  remove(`${OWN}.confirm.json`);
  write(`${OWN}.open.json`, { reviewId: OWN });
  passes('a packet registered before the rule');
  for (const text of ['{', 'null', '[]']) {
    write(`${OWN}.open.json`, text);
    refused(`an open record ${text}`, /읽을 수 없음/u);
  }

  // The packet itself, then the same states of the other member of its group.
  const confirmed = { valid: true, confirm: { outcome: 'confirmed' } };
  const states = (id) => {
    refused(`${id} not closed`, /닫히지 않은/u);
    for (const [closing, reason] of [
      [{ valid: true, confirm: { outcome: 'raised' } }, /raised/u],
      [{ valid: false }, /관측 오류/u],
      ['{', /읽을 수 없음/u],
    ]) {
      write(`${id}.settled.json`, closing);
      refused(`${id} closed as ${JSON.stringify(closing)}`, reason);
    }
    for (const closing of [{ valid: true }, confirmed]) {
      write(`${id}.settled.json`, closing);
      passes(`${id} closed as ${JSON.stringify(closing)}`);
    }
  };
  write(`${OWN}.open.json`, { reviewId: OWN, confirm: 1 });
  states(OWN);
  const open = (reviewId, groupId = 'aaaaaaaa') =>
    write(`${reviewId}.open.json`, { reviewId, confirm: 1, group: { groupId, reviewers: 2 } });
  open(OWN);
  open('other-group', 'bbbbbbbb');
  write('broken.open.json', '{');
  refused('the other member has no open record', /그룹/u);
  open('member');
  states('member');
  remove('member.settled.json');
  write('member.open.json', '{');
  refused('the open record of the other member cannot be read', /그룹/u);
});

// OSS-RL P10 goal 8: the closing record beside a Claude result names the models the reviewer used. A mark on them adds
// one line for the PR reader; the PASS line stays as it is, and the gate reads only that.
test('the PASS line CLI adds the reviewer models the closing record marks (R10-8)', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'knu-review-models-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const OWN = 'c542b64e-32855c6a';
  const write = (name, value) =>
    writeFileSync(join(root, name), typeof value === 'string' ? value : JSON.stringify(value));
  const lines = (name = `${OWN}.result.json`) => {
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      [checkScript, '--result', join(root, name)],
      { encoding: 'utf8' },
    );
    assert.equal(status, 0, stderr);
    const [pass, ...rest] = stdout.trimEnd().split('\n');
    assert.match(pass, /^- 리뷰 PASS: /u);
    return rest;
  };
  const result = readFileSync(resultFixture('claude-pass.json'), 'utf8');
  write(`${OWN}.result.json`, result);
  assert.deepEqual(lines(), [], 'no closing record');
  const [opus, sonnet] = ['claude-opus-5-6', 'claude-sonnet-5-6'];
  const effortDiffers = [{ model: 'claude-opus-9', efforts: ['high', 'medium'] }];
  const all = {
    modelsUsed: ['claude-nova-1', 'claude-opus-9'],
    requestedModel: opus,
    notUpgraded: true,
    differsFromRequested: true,
    unknownModel: ['claude-nova-1', 'claude-opus-9'],
    effortDiffers,
  };
  for (const [modelUse, expected] of [
    [undefined, []],
    [{ modelsUsed: [opus] }, []],
    [{ modelsUsed: [opus], requestedModel: opus }, []],
    [
      { modelsUsed: [opus, sonnet], notUpgraded: true },
      [`- 리뷰 모델: ${opus}, ${sonnet} (상향 리뷰가 아님)`],
    ],
    [
      { modelsUsed: ['claude-opus-5-5'], requestedModel: opus, differsFromRequested: true },
      [`- 리뷰 모델: claude-opus-5-5 (적은 판(${opus})과 다름)`],
    ],
    [
      { modelsUsed: ['claude-opus-9'], unknownModel: ['claude-opus-9'] },
      ['- 리뷰 모델: claude-opus-9 (처음 보는 판 claude-opus-9)'],
    ],
    [
      { modelsUsed: ['claude-opus-9'], effortDiffers },
      ['- 리뷰 모델: claude-opus-9 (작업 강도가 다름 claude-opus-9 high·medium)'],
    ],
    [
      all,
      [
        `- 리뷰 모델: claude-nova-1, claude-opus-9 (상향 리뷰가 아님; 적은 판(${opus})과 다름; 처음 보는 판 claude-nova-1, claude-opus-9; 작업 강도가 다름 claude-opus-9 high·medium)`,
      ],
    ],
  ]) {
    write(`${OWN}.settled.json`, { valid: true, modelUse });
    assert.deepEqual(lines(), expected, `R10-8: ${JSON.stringify(modelUse)}`);
  }
  // Only the closing record of the same packet is read.
  write('copy.json', result);
  assert.deepEqual(lines('copy.json'), [], 'a result outside a packet has no closing record');
});
