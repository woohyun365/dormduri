import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'vitest';
import { fileURLToPath } from 'node:url';

const script = resolve(fileURLToPath(new URL('.', import.meta.url)), 'deploy-inputs-current.sh');

// main receives dev promotions as merge commits (no fast-forward), as the main ruleset requires.
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'deploy-inputs-'));
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  const write = (path, text) => {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'fixture@example.invalid');
  git('config', 'user.name', 'fixture');
  // git starts a detached `git maintenance run --auto` after commit and merge (seen with git 2.55); one still writing in the
  // fixture repository races the cleanup (ENOTEMPTY).
  git('config', 'maintenance.auto', 'false');
  write('apps/web/page.tsx', 'a\n');
  write('docs/readme.md', 'a\n');
  git('add', '-A');
  git('commit', '-qm', 'base');
  const promote = (path, text) => {
    git('checkout', '-q', '-B', 'dev');
    write(path, text);
    git('add', '-A');
    git('commit', '-qm', `change ${path}`);
    git('checkout', '-q', 'main');
    git('merge', '-q', '--no-ff', 'dev', '-m', `promote ${path}`);
    return git('rev-parse', 'HEAD');
  };
  return { root, promote, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}
// The two path-list cases promote every deploy input path in turn (about 250 git processes each). They took 3.7–4.4 s
// locally and over 5 s on a slow CI runner, past Vitest's default limit (#1179). Each promotion is the evidence that its
// path makes an older run stale, so the cases keep their work and get a limit with room for a slow runner.
const GIT_PATH_LIST_TIMEOUT_MS = 60_000;
const pathListTest = (name, fn) => test(name, fn, GIT_PATH_LIST_TIMEOUT_MS);

const check = (root, run, main = 'main', stage) =>
  spawnSync('bash', [script, run, main, ...(stage ? [stage] : [])], {
    cwd: root,
    encoding: 'utf8',
  });

test('a promotion merge commit at the main head is current', () => {
  const { root, promote, cleanup } = fixture();
  try {
    const merge = promote('apps/web/page.tsx', 'b\n');
    const result = check(root, merge);
    assert.equal(result.status, 0, result.stderr);
  } finally {
    cleanup();
  }
});

// 경로 목록은 배포 계획(infra/release/scripts/deploy-plan.mjs)이 원본이고, 상위 배포 workflow 파일은 세 서비스 모두의 배포 입력이다.
test('a newer promotion that changes the deploy workflow makes the older run of every stage stale', () => {
  const { root, promote, cleanup } = fixture();
  try {
    const older = promote('apps/web/page.tsx', 'b\n');
    promote('.github/workflows/deploy.yml', 'name: Deploy\n');
    for (const stage of ['web', 'api', 'backoffice'])
      assert.equal(check(root, older, 'main', stage).status, 1, stage);
    assert.equal(check(root, older, 'main', 'admin').status, 2);
  } finally {
    cleanup();
  }
});

test('a newer promotion that changes a deploy input makes the older run stale', () => {
  const { root, promote, cleanup } = fixture();
  try {
    const older = promote('apps/web/page.tsx', 'b\n');
    promote('apps/web/page.tsx', 'c\n');
    assert.equal(check(root, older).status, 1);
  } finally {
    cleanup();
  }
});

test('a newer promotion outside the deploy inputs keeps the older run current', () => {
  const { root, promote, cleanup } = fixture();
  try {
    const older = promote('apps/web/page.tsx', 'b\n');
    promote('docs/readme.md', 'b\n');
    assert.equal(check(root, older).status, 0);
  } finally {
    cleanup();
  }
});

// The shared library (infra/user-host/ssm/lib.sh) is a web bundle input; the API bundle inputs belong to api-cd.
test('a newer API bundle change keeps the older web run current, and a web bundle change does not', () => {
  const { root, promote, cleanup } = fixture();
  try {
    const older = promote('infra/user-host/compose.yml', 'a\n');
    promote('infra/user-host/api/compose.yml', 'b\n');
    promote('infra/user-host/api/ssm/deploy-api.sh', 'b\n');
    assert.equal(check(root, older).status, 0);
    promote('infra/user-host/ssm/lib.sh', 'b\n');
    assert.equal(check(root, older).status, 1);
  } finally {
    cleanup();
  }
});

test('an unknown commit is a comparison error, not a pass', () => {
  const { root, promote, cleanup } = fixture();
  try {
    promote('apps/web/page.tsx', 'b\n');
    assert.equal(check(root, 'f'.repeat(40)).status, 2);
  } finally {
    cleanup();
  }
});

// api-cd compares its own inputs (production-api-baseline D-AB12): the API image inputs, the API bundle, the shared
// library both documents embed, and the shared packages. A Web-only change keeps an older API run current.
pathListTest('an API run is stale only after a newer API deploy input change', () => {
  const { root, promote, cleanup } = fixture();
  try {
    const older = promote('apps/api/src/main.ts', 'a\n');
    for (const path of [
      'apps/web/page.tsx',
      'infra/user-host/compose.yml',
      'apps/web/docker/Dockerfile',
      // 관측 설정 image에 들지 않는 local 관측 파일은 API 배포 입력이 아니다.
      'infra/observability/compose.base.yml',
      'infra/observability/README.md',
    ])
      promote(path, 'b\n');
    assert.equal(check(root, older, 'main', 'api').status, 0, 'Web-only changes');
    for (const path of [
      'apps/api/src/main.ts',
      'packages/database/prisma/schema.prisma',
      'infra/database/migrate-deploy.sh',
      'apps/api/docker/Dockerfile',
      'infra/user-host/api/compose.yml',
      'infra/user-host/ssm/lib.sh',
      'infra/observability/Dockerfile',
      'infra/observability/prometheus/rules/host-alerts.yml',
      'infra/observability/alloy/pipeline.alloy',
      'packages/shared/index.ts',
      '.github/workflows/api-cd.yml',
    ]) {
      const run = promote('docs/readme.md', `${path}\n`);
      promote(path, `${path} changed\n`);
      assert.equal(check(root, run, 'main', 'api').status, 1, path);
    }
    const web = promote('apps/web/page.tsx', 'd\n');
    promote('packages/database/prisma/schema.prisma', 'later\n');
    assert.equal(check(root, web).status, 0, 'a DB package change keeps a Web run current');
    assert.equal(check(root, web, 'main', 'web').status, 0);
  } finally {
    cleanup();
  }
});

test('an unknown stage is refused before comparing', () => {
  const { root, promote, cleanup } = fixture();
  try {
    const merge = promote('apps/api/src/main.ts', 'b\n');
    assert.equal(check(root, merge, 'main', 'admin').status, 2);
  } finally {
    cleanup();
  }
});

// 백오피스 단계(backoffice-foundation D-BF16): 백오피스 image 셋·document의 입력만 백오피스 실행을 낡게 한다. 공유 package·
// lockfile·document가 담는 secret 묶음 script는 셋 모두의 입력이다.
pathListTest('a backoffice run is stale only after a newer backoffice deploy input change', () => {
  const { root, promote, cleanup } = fixture();
  try {
    const older = promote('apps/backoffice-api/src/main.ts', 'a\n');
    for (const path of [
      'apps/web/page.tsx',
      'apps/api/src/main.ts',
      'infra/user-host/compose.yml',
      'infra/user-host/api/compose.yml',
      'infra/user-host/api/ssm/deploy-api.sh',
      'apps/api/docker/Dockerfile',
      'infra/observability/prometheus/rules/backoffice-alerts.yml',
      'infra/backoffice-host/scripts/ssm-document.mjs',
    ])
      promote(path, 'b\n');
    assert.equal(check(root, older, 'main', 'backoffice').status, 0, 'other stage changes');
    for (const path of [
      'apps/backoffice-api/src/main.ts',
      'apps/backoffice-web/src/proxy.ts',
      'packages/database/prisma/schema.prisma',
      'packages/eslint-config/base.mjs',
      'pnpm-lock.yaml',
      '.dockerignore',
      'apps/api/docker/rds-ca-bundle.sha256',
      'infra/backoffice-host/compose.yml',
      'infra/backoffice-host/ssm/deploy.sh',
      'apps/backoffice-api/docker/Dockerfile',
      'apps/backoffice-web/docker/Dockerfile',
      'infra/user-host/api/ssm/secret_bundle.py',
      '.github/workflows/backoffice-cd.yml',
    ]) {
      const run = promote('docs/readme.md', `${path}\n`);
      promote(path, `${path} changed\n`);
      assert.equal(check(root, run, 'main', 'backoffice').status, 1, path);
    }
    const api = promote('apps/api/src/main.ts', 'd\n');
    promote('apps/backoffice-web/src/proxy.ts', 'later\n');
    assert.equal(
      check(root, api, 'main', 'api').status,
      0,
      'a backoffice change keeps an API run current',
    );
  } finally {
    cleanup();
  }
});
