import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  AREA_PRODUCT_FILES,
  BINDING_FILE,
  bindingText,
  catalogFiles,
  LEGACY_PAGE,
  TWO_GLOB_KEYS,
} from './fixtures/area/catalog-repo.mjs';
import { defaultFiles, prBody } from './fixtures/policy-repo.mjs';
import { LIFECYCLE_CHECKS, renderSummary, runLifecycleGate } from './run.mjs';

const runScript = fileURLToPath(new URL('./run.mjs', import.meta.url));
const bodyFixture = (name) => fileURLToPath(new URL(`./fixtures/bodies/${name}`, import.meta.url));

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

function writeFiles(root, files) {
  for (const [path, text] of Object.entries(files)) {
    const target = resolve(root, path);
    if (text === null) {
      rmSync(target, { force: true });
      continue;
    }
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
}

// base: dev before the branch, head: the PR branch, moved: dev after the branch point (its paths are not the PR's).
// initial: files added to the fork point next to the policy fixture.
function fixtureRepository(t, { initial = {}, head = {}, moved = {} } = {}) {
  const root = mkdtempSync(resolve(tmpdir(), 'knu-lifecycle-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  git(root, 'init', '-q', '-b', 'dev');
  git(root, 'config', 'user.email', 'fixture@example.invalid');
  git(root, 'config', 'user.name', 'fixture');
  git(root, 'config', 'commit.gpgsign', 'false');
  writeFiles(root, { ...defaultFiles(), ...initial });
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'base');
  const forkPoint = git(root, 'rev-parse', 'HEAD');
  git(root, 'switch', '-q', '-c', 'feature');
  writeFiles(root, head);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '--allow-empty', '-m', 'head');
  const headSha = git(root, 'rev-parse', 'HEAD');
  git(root, 'switch', '-q', 'dev');
  writeFiles(root, moved);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '--allow-empty', '-m', 'moved');
  const baseSha = git(root, 'rev-parse', 'HEAD');
  return { root, forkPoint, headSha, baseSha };
}

function pullRequestEnv(t, repo, { baseSha = repo.baseSha } = {}) {
  const eventPath = resolve(repo.root, '..', `${repo.root.split('/').pop()}-event.json`);
  const summaryPath = resolve(repo.root, '..', `${repo.root.split('/').pop()}-summary.md`);
  t.after(() => {
    rmSync(eventPath, { force: true });
    rmSync(summaryPath, { force: true });
  });
  writeFileSync(
    eventPath,
    JSON.stringify({
      pull_request: {
        number: 7,
        base: { sha: baseSha, ref: 'dev' },
        head: { sha: repo.headSha },
        user: { login: 'event-author' },
      },
    }),
  );
  writeFileSync(summaryPath, '');
  return {
    env: {
      GITHUB_EVENT_NAME: 'pull_request',
      GITHUB_EVENT_PATH: eventPath,
      GITHUB_REPOSITORY: 'owner/repo',
      GITHUB_API_URL: 'https://api.github.invalid',
      GITHUB_TOKEN: 'token-for-test',
      GITHUB_STEP_SUMMARY: summaryPath,
    },
    summaryPath,
  };
}

const pullRequestResponse =
  (body, { login = 'woohyun365', baseRef = 'dev' } = {}) =>
  async (url, options) => {
    assert.equal(url, 'https://api.github.invalid/repos/owner/repo/pulls/7');
    assert.equal(options.headers.Authorization, 'Bearer token-for-test');
    return new Response(JSON.stringify({ body, user: { login }, base: { ref: baseRef } }), {
      status: 200,
    });
  };

test('run.mjs registers the policy-first, area criteria and review snapshot checks and leaves only L-CONFIRM out of overrides', () => {
  assert.deepEqual(
    LIFECYCLE_CHECKS.map((check) => [check.name, check.nonOverridable ?? []]),
    [
      ['policy-first', ['L-CONFIRM']],
      ['area-criteria', []],
      ['review-snapshot', []],
    ],
  );
});

test('the gate diffs from the merge-base, reads the current body and fails on a grounded-less product change', async (t) => {
  const repo = fixtureRepository(t, {
    head: { 'apps/api/src/matching/matches/matches.service.ts': '// changed\n' },
    moved: { 'apps/api/src/matching/chat/chat.service.ts': '// dev moved\n' },
  });
  const { env, summaryPath } = pullRequestEnv(t, repo);

  const result = await runLifecycleGate({
    env,
    cwd: repo.root,
    fetchImpl: pullRequestResponse(prBody()),
  });

  assert.equal(result.exitCode, 1);
  const summary = readFileSync(summaryPath, 'utf8');
  assert.match(summary, /^### Lifecycle gate$/mu);
  assert.match(
    summary,
    /\| W-SCOPE \| fail \| 판정 도메인이 선언에 없음: matching-algorithm, matching-lifecycle \|/u,
  );
  assert.match(summary, /\| W-IRREV \| pass \|/u);
  assert.match(summary, /\| L-CONFIRM \| pass \|/u);
  assert.doesNotMatch(
    summary,
    /chat-lifecycle/u,
    'a path changed only on the base branch is not part of the PR',
  );
  assert.match(summary, new RegExp(`merge-base \`${repo.forkPoint.slice(0, 12)}`, 'u'));
});

test('a pull request body API error fails the job closed', async (t) => {
  const repo = fixtureRepository(t, {
    head: { 'apps/api/src/matching/matches/matches.service.ts': '// x\n' },
  });
  const { env, summaryPath } = pullRequestEnv(t, repo);

  const result = await runLifecycleGate({
    env,
    cwd: repo.root,
    fetchImpl: async () => new Response('{"message":"Bad credentials"}', { status: 401 }),
  });

  assert.equal(result.exitCode, 2);
  assert.match(readFileSync(summaryPath, 'utf8'), /job 실패: PR 본문을 읽지 못함: HTTP 401/u);
});

test('a malformed path table or tracking record fails the job closed', async (t) => {
  for (const [path, text, reason] of [
    [
      'docs/policies/path-domains.json',
      '{ "schema": ',
      /docs\/policies\/path-domains\.json 형식 오류/u,
    ],
    [
      'docs/policies/path-domains.json',
      JSON.stringify({ schema: 'lifecycle-path-domains/v1' }),
      /docs\/policies\/path-domains\.json 형식 오류: confirmedBy/u,
    ],
    ['docs/product/artifact-map.json', '[]', /docs\/product\/artifact-map\.json 형식 오류/u],
  ]) {
    const repo = fixtureRepository(t, {
      head: { [path]: text, 'apps/api/src/matching/matches/matches.service.ts': '// x\n' },
    });
    const { env, summaryPath } = pullRequestEnv(t, repo);

    const result = await runLifecycleGate({
      env,
      cwd: repo.root,
      fetchImpl: pullRequestResponse(prBody()),
    });

    assert.equal(result.exitCode, 2, path);
    assert.match(readFileSync(summaryPath, 'utf8'), reason);
  }
});

test('an unknown base commit fails the job closed instead of falling back', async (t) => {
  const repo = fixtureRepository(t);
  const { env, summaryPath } = pullRequestEnv(t, repo, { baseSha: 'f'.repeat(40) });

  const result = await runLifecycleGate({
    env,
    cwd: repo.root,
    fetchImpl: pullRequestResponse(prBody()),
  });

  assert.equal(result.exitCode, 2);
  assert.match(readFileSync(summaryPath, 'utf8'), /job 실패: merge-base/u);
});

test('the author and base branch come from the REST response, not the event payload', async (t) => {
  const repo = fixtureRepository(t, {
    head: { 'apps/api/src/matching/matches/matches.service.ts': '// x\n' },
  });
  const { env, summaryPath } = pullRequestEnv(t, repo);

  const result = await runLifecycleGate({
    env,
    cwd: repo.root,
    fetchImpl: pullRequestResponse(prBody(), { login: 'renovate[bot]' }),
  });

  assert.equal(result.exitCode, 0);
  assert.match(readFileSync(summaryPath, 'utf8'), /경고로 낮춤: author renovate\[bot\]/u);
});

test('the summary escapes table separators and never starts a line with a workflow command', () => {
  const summary = renderSummary({
    meta: {
      number: 7,
      author: '::error::x',
      baseRef: 'dev',
      revisions: { base: 'a'.repeat(40), mergeBase: 'b'.repeat(40), head: 'c'.repeat(40) },
      changedPaths: [],
      grade: { declared: null, effective: 'feature' },
    },
    evaluation: {
      failed: false,
      downgrade: null,
      findings: [{ check: '(형식)', level: 'warn', reason: 'a | b\n::warning::c' }],
    },
  });

  assert.match(summary, /\| \(형식\) \| warn \| a \\\| b ::warning::c \|/u);
  for (const line of summary.split('\n')) assert.doesNotMatch(line, /^::/u, line);
});

test('the summary escapes backslashes before table separators so a cell cannot unescape its own pipe', () => {
  const summary = renderSummary({
    meta: {
      number: 7,
      author: 'a',
      baseRef: 'dev',
      revisions: { base: 'a'.repeat(40), mergeBase: 'b'.repeat(40), head: 'c'.repeat(40) },
      changedPaths: [],
      grade: { declared: null, effective: 'feature' },
    },
    evaluation: {
      failed: false,
      downgrade: null,
      findings: [{ check: 'x\\', level: 'warn', reason: 'a\\| b \\\\' }],
    },
  });
  const row = summary.split('\n').find((line) => line.startsWith('| x'));

  assert.equal(row, '| x\\\\ | warn | a\\\\\\| b \\\\\\\\ |');
  // A pipe is a column separator only when an even number of backslashes precedes it.
  assert.equal(row.match(/(?<!\\)(?:\\\\)*\|/gu).length, 4, row);
});

test('local mode reads a body file and explicit revisions', async (t) => {
  const repo = fixtureRepository(t, {
    head: { 'apps/api/prisma/migrations/20261017000000_fix/migration.sql': '-- fix\n' },
  });

  const run = spawnSync(
    process.execPath,
    [
      runScript,
      '--body-file',
      bodyFixture('bugfix-migration-override.md'),
      '--base',
      repo.baseSha,
      '--head',
      repo.headSha,
    ],
    { cwd: repo.root, encoding: 'utf8' },
  );

  assert.equal(run.status, 0, run.stderr);
  assert.match(
    run.stdout,
    /\| W-IRREV \| warn \| 비가역 경로 변경: apps\/api\/prisma\/migrations\/20261017000000_fix\/migration\.sql/u,
  );

  const withoutSection = spawnSync(
    process.execPath,
    [
      runScript,
      '--body-file',
      bodyFixture('without-section.md'),
      '--base',
      repo.baseSha,
      '--head',
      repo.headSha,
    ],
    { cwd: repo.root, encoding: 'utf8' },
  );
  assert.equal(withoutSection.status, 1, withoutSection.stderr);
  assert.match(
    withoutSection.stdout,
    /\| \(형식\) \| warn \| Lifecycle 절 없음: feature로 계산 \|/u,
  );
  assert.match(
    withoutSection.stdout,
    /\| W-SCOPE \| fail \| 판정 도메인이 선언에 없음: production-runtime-safety \|/u,
  );
});

test('local mode writes the area criteria rows to the summary', (t) => {
  const initial = {
    ...catalogFiles(),
    ...Object.fromEntries(AREA_PRODUCT_FILES.map((path) => [path, `// ${path}\n`])),
  };
  const local = (repo) =>
    spawnSync(
      process.execPath,
      [
        runScript,
        '--body-file',
        bodyFixture('without-section.md'),
        '--base',
        repo.baseSha,
        '--head',
        repo.headSha,
      ],
      { cwd: repo.root, encoding: 'utf8' },
    );

  const product = local(
    fixtureRepository(t, {
      initial,
      head: { 'apps/web/src/app/page.tsx': '// changed\n', 'apps/mobile/src/Home.tsx': '// new\n' },
    }),
  );
  assert.match(product.stdout, /^\| W-AREA \| pass \| 제품 경로 1개, 영역 fe \|$/mu);
  assert.match(
    product.stdout,
    /^\| W-AREA \| fail \| 영역 기준 없는 제품 경로: apps\/mobile\/src\/Home\.tsx\(맞은 키 repo-structure\.mobile-app에 pack 절 없음\) \|$/mu,
  );
  assert.equal(product.status, 1, product.stderr);

  const outside = local(
    fixtureRepository(t, { initial, head: { 'scripts/ci/example.mjs': '// changed\n' } }),
  );
  assert.match(outside.stdout, /^\| W-AREA \| pass \| 제품 경로 없음 \|$/mu);
  assert.equal(outside.status, 0, outside.stderr);
});

// Deleted paths through git: the fork point's FE key also lists LEGACY_PAGE, so a branch can delete the page with its
// glob. A rename is a deleted source and an added destination (--no-renames).
const twoGlobInitial = () => ({
  ...catalogFiles({ keys: TWO_GLOB_KEYS }),
  ...Object.fromEntries([...AREA_PRODUCT_FILES, LEGACY_PAGE].map((path) => [path, `// ${path}\n`])),
});
const localWithoutSection = (repo, headSha = repo.headSha) =>
  spawnSync(
    process.execPath,
    [
      runScript,
      '--body-file',
      bodyFixture('without-section.md'),
      '--base',
      repo.baseSha,
      '--head',
      headSha,
    ],
    { cwd: repo.root, encoding: 'utf8' },
  );

test('local mode passes a branch that deletes a file with its binding glob and judges a moved file on both sides', (t) => {
  const deleted = localWithoutSection(
    fixtureRepository(t, {
      initial: twoGlobInitial(),
      head: { [LEGACY_PAGE]: null, [BINDING_FILE]: bindingText() },
    }),
  );
  assert.match(deleted.stdout, /^\| W-AREA \| pass \| 삭제한 제품 경로 1개, base 영역 fe \|$/mu);
  assert.doesNotMatch(deleted.stdout, /^\| W-AREA \| fail \|/mu);
  assert.equal(deleted.status, 0, deleted.stderr);

  const moved = localWithoutSection(
    fixtureRepository(t, {
      initial: twoGlobInitial(),
      head: {
        'apps/web/src/app/page.tsx': null,
        'apps/web/src/app/home/page.tsx': '// apps/web/src/app/page.tsx\n',
      },
    }),
  );
  assert.match(moved.stdout, /^\| W-AREA \| pass \| 제품 경로 1개, 영역 fe \|$/mu);
  assert.match(moved.stdout, /^\| W-AREA \| pass \| 삭제한 제품 경로 1개, base 영역 fe \|$/mu);
  assert.doesNotMatch(moved.stdout, /^\| W-AREA \| fail \|/mu);
  assert.equal(moved.status, 0, moved.stderr);
});

test('local mode fails an older branch that deletes a path the base deleted first with its glob until it takes the base', (t) => {
  const repo = fixtureRepository(t, {
    initial: twoGlobInitial(),
    head: { [LEGACY_PAGE]: null },
    moved: { [LEGACY_PAGE]: null, [BINDING_FILE]: bindingText() },
  });

  const stale = localWithoutSection(repo);
  assert.match(
    stale.stdout,
    /^\| W-AREA \| fail \| 영역 기준 없는 제품 경로: apps\/web\/src\/legacy-page\.tsx\(삭제한 경로, base에 영역 키 없음\) — head에만 있는 영역 키는 삭제한 경로에 적용하지 않음\(이 PR이 더했거나 분기 뒤 base에서 지운 키\) \|$/mu,
  );
  assert.equal(stale.status, 1, stale.stderr);

  // Taking the base drops the path from the changed paths.
  git(repo.root, 'switch', '-q', 'feature');
  git(repo.root, 'merge', '-q', '--no-edit', 'dev');
  const updatedHead = git(repo.root, 'rev-parse', 'HEAD');
  git(repo.root, 'switch', '-q', 'dev');
  const updated = localWithoutSection(repo, updatedHead);
  assert.match(updated.stdout, /^\| W-AREA \| pass \| 제품 경로 없음 \|$/mu);
  assert.equal(updated.status, 0, updated.stderr);
});

test('local mode writes the review snapshot rows and a body whose only findings are those warnings exits 0', (t) => {
  const criteria = 'docs/development/agent-workflows/review-criteria/swe.md';
  const repo = fixtureRepository(t, {
    initial: { [criteria]: '# swe\n' },
    head: { [criteria]: '# swe\n\n오탈자 수정\n' },
  });

  const run = spawnSync(
    process.execPath,
    [
      runScript,
      '--body-file',
      bodyFixture('bugfix-review-warnings.md'),
      '--base',
      repo.baseSha,
      '--head',
      repo.headSha,
    ],
    { cwd: repo.root, encoding: 'utf8' },
  );

  assert.equal(run.status, 0, run.stderr);
  assert.match(
    run.stdout,
    /^\| W-REVIEW \| warn \| PASS head ffffffffffff를 저장소에서 찾지 못함\(rebase 등\) \|$/mu,
  );
  assert.match(
    run.stdout,
    /^\| W-REVIEW \| warn \| 재채점 줄 없음: trigger 경로 1개\(docs\/development\/agent-workflows\/review-criteria\/swe\.md\) \|$/mu,
  );
  assert.match(run.stdout, /^\| W-CAUSE \| warn \| bugfix에 원인 PR 줄 없음 \|$/mu);
  assert.doesNotMatch(run.stdout, /^\| [^|]+ \| fail \|/mu);
  assert.match(run.stdout, /- 결과: fail 0,/u);
});

test('local mode compares the PASS head with the PR head through git', (t) => {
  const repo = fixtureRepository(t, {
    head: { 'scripts/ci/example.mjs': '// first\n' },
  });
  const passHead = repo.headSha;
  git(repo.root, 'switch', '-q', 'feature');
  writeFiles(repo.root, {
    'scripts/ci/example.mjs': '// after review\n',
    'scripts/ci/added.mjs': '// new\n',
  });
  git(repo.root, 'add', '-A');
  git(repo.root, 'commit', '-q', '-m', 'after review');
  const headSha = git(repo.root, 'rev-parse', 'HEAD');
  git(repo.root, 'switch', '-q', 'dev');
  const body = resolve(repo.root, '..', `${repo.root.split('/').pop()}-body.md`);
  t.after(() => rmSync(body, { force: true }));
  writeFileSync(
    body,
    prBody({
      lifecycle: [
        ['변경 등급', 'feature'],
        ['등급 근거', '검사 script'],
        ['정책 도메인', '없음'],
        [
          '리뷰 PASS',
          `c542b64e-32855c6a base=${repo.baseSha} head=${passHead} diff=none untracked=none`,
        ],
      ],
    }),
  );

  const run = spawnSync(
    process.execPath,
    [runScript, '--body-file', body, '--base', repo.baseSha, '--head', headSha],
    { cwd: repo.root, encoding: 'utf8' },
  );

  assert.equal(run.status, 0, run.stderr);
  assert.match(
    run.stdout,
    new RegExp(
      `^\\| W-REVIEW \\| warn \\| PASS head ${passHead.slice(0, 12)} ≠ PR head ${headSha.slice(0, 12)}, PASS 뒤 바뀐 파일 2개: scripts/ci/added\\.mjs, scripts/ci/example\\.mjs \\|$`,
      'mu',
    ),
  );
});
