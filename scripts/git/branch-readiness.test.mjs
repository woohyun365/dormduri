import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  assessBranchReadiness,
  collectBranchEvidence,
  normalizeDeclaration,
} from './branch-readiness.mjs';

const fixtureUrl = new URL('./fixtures/branch-readiness-cases.json', import.meta.url);
const fixtures = JSON.parse(readFileSync(fixtureUrl, 'utf8'));

for (const fixture of fixtures) {
  test(`assesses ${fixture.name} by semantic evidence rather than size`, () => {
    const assessment = assessBranchReadiness(fixture);
    assert.equal(assessment.recommendation, fixture.expected);
    assert.equal(assessment.valid, fixture.expectedValid ?? true);
  });
}

test('keeps the verdict stable when only commit-count context changes', () => {
  const declaration = {
    outcome: '한 계약을 검증한다',
    acceptance: ['contract test'],
    nonScope: ['독립 기능'],
    semantic: { independentOutcomes: 1 },
  };
  const evidence = { changedPaths: ['apps/api/src/a.ts'], selectedLanes: ['api'] };

  const oneCommit = assessBranchReadiness({
    declaration,
    evidence: { ...evidence, stats: { commitCountContext: 1 } },
  });
  const manyCommits = assessBranchReadiness({
    declaration,
    evidence: { ...evidence, stats: { commitCountContext: 120 } },
  });

  assert.equal(oneCommit.recommendation, manyCommits.recommendation);
  assert.equal(oneCommit.decisionSource, manyCommits.decisionSource);
});

test('treats the agent workflow lane as a policy lane, not a second product lane', () => {
  const assessment = assessBranchReadiness({
    declaration: {
      outcome: '한 화면 문서를 고친다',
      acceptance: ['web test'],
      nonScope: ['독립 기능'],
      semantic: { independentOutcomes: 1 },
    },
    evidence: {
      changedPaths: ['apps/web/src/legal/test-support/legal-seed-documents.ts'],
      selectedLanes: ['web', 'agentWorkflow'],
    },
  });

  assert.ok(!assessment.reasons.some((reason) => reason.code === 'MULTI_LANE_ACCEPTANCE_REVIEW'));
});

test('requires a model-mediated audit when several product lanes lack shared acceptance', () => {
  const assessment = assessBranchReadiness({
    evidence: {
      changedPaths: ['apps/web/src/a.ts', 'apps/api/src/a.ts'],
      selectedLanes: ['web', 'api'],
    },
    declaration: {
      outcome: '한 사용자 흐름을 수정한다',
      acceptance: ['flow test'],
      nonScope: ['인프라'],
    },
  });

  assert.equal(assessment.recommendation, 'scope-audit-required');
  assert.equal(assessment.decisionSource, 'model-mediated');
  assert.ok(assessment.reasons.some((reason) => reason.code === 'MULTI_LANE_ACCEPTANCE_REVIEW'));
});

test('does not let doNotTouch declarations hide an already committed branch change', () => {
  const assessment = assessBranchReadiness({
    evidence: {
      changedPaths: ['DESIGN.md'],
      selectedLanes: ['repoPolicy'],
      workingTree: { doNotTouchConflicts: ['DESIGN.md'] },
    },
    declaration: {
      outcome: 'tracked guidance를 수정한다',
      acceptance: ['policy test'],
      nonScope: ['사용자 소유 visual draft'],
      doNotTouch: ['DESIGN.md'],
    },
  });

  assert.equal(assessment.recommendation, 'scope-audit-required');
  assert.ok(assessment.reasons.some((reason) => reason.code === 'COMMITTED_DO_NOT_TOUCH_CONFLICT'));
});

test('normalizes explicit owner dispositions without guessing them from paths', () => {
  const declaration = normalizeDeclaration({
    ownerDisposition: {
      requiredCurrent: ['공개 contract producer'],
      independentFollowUp: [{ summary: '인접 UI 개선', issue: '#12' }],
    },
  });

  assert.deepEqual(declaration.ownerDisposition.requiredCurrent, [
    { summary: '공개 contract producer', issue: '' },
  ]);
  assert.deepEqual(declaration.ownerDisposition.independentFollowUp, [
    { summary: '인접 UI 개선', issue: '#12' },
  ]);
});

function git(cwd, args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

test('collects dirty-branch evidence without changing the index or working tree', () => {
  const root = mkdtempSync(join(tmpdir(), 'knu-branch-readiness-'));
  try {
    git(root, ['init', '-b', 'dev']);
    git(root, ['config', 'user.name', 'Branch Readiness Test']);
    git(root, ['config', 'user.email', 'branch-readiness@example.com']);
    writeFileSync(join(root, 'README.md'), '# baseline\n');
    git(root, ['add', 'README.md']);
    git(root, ['commit', '-m', 'test: baseline']);
    git(root, ['branch', '-M', 'dev']);
    git(root, ['switch', '-c', 'feat/test']);
    writeFileSync(join(root, 'README.md'), '# changed\n');
    writeFileSync(join(root, 'untracked.md'), 'one\ntwo\n');

    const before = git(root, ['status', '--porcelain=v2']);
    const evidence = collectBranchEvidence({
      base: 'dev',
      cwd: root,
      declaration: { doNotTouch: [] },
    });
    const after = git(root, ['status', '--porcelain=v2']);

    assert.equal(after, before);
    assert.deepEqual(evidence.changedPaths, ['README.md', 'untracked.md']);
    assert.equal(evidence.workingTree.dirty, true);
    assert.equal(evidence.stats.additions, 3);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// Registry S62 (#601): the readiness git calls only read, so each one runs with GIT_OPTIONAL_LOCKS=0. A git shim in
// front of PATH records the value every call sees; the ambient environment does not set it.
test('runs every git call with GIT_OPTIONAL_LOCKS=0 and keeps the evidence (S62)', () => {
  const root = mkdtempSync(join(tmpdir(), 'knu-branch-readiness-locks-'));
  const shim = mkdtempSync(join(tmpdir(), 'knu-branch-readiness-shim-'));
  try {
    git(root, ['init', '-b', 'dev']);
    git(root, ['config', 'user.name', 'Branch Readiness Test']);
    git(root, ['config', 'user.email', 'branch-readiness@example.com']);
    writeFileSync(join(root, 'README.md'), '# baseline\n');
    git(root, ['add', 'README.md']);
    git(root, ['commit', '-m', 'test: baseline']);
    git(root, ['switch', '-c', 'feat/test']);
    writeFileSync(join(root, 'README.md'), '# changed\n');
    const realGit = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
    writeFileSync(
      join(shim, 'git'),
      `#!/bin/sh\nprintf '%s\\n' "\${GIT_OPTIONAL_LOCKS-unset}" >> "$GIT_SHIM_LOG"\nexec "${realGit}" "$@"\n`,
    );
    chmodSync(join(shim, 'git'), 0o755);
    const log = join(shim, 'calls.log');
    const { GIT_OPTIONAL_LOCKS: _ambient, ...ambient } = process.env;
    const module = new URL('./branch-readiness.mjs', import.meta.url).href;
    const result = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import { collectBranchEvidence } from ${JSON.stringify(module)};
const evidence = collectBranchEvidence({ base: 'dev', cwd: ${JSON.stringify(root)}, declaration: { doNotTouch: [] } });
process.stdout.write(JSON.stringify(evidence.changedPaths));`,
      ],
      {
        encoding: 'utf8',
        env: { ...ambient, PATH: `${shim}:${process.env.PATH}`, GIT_SHIM_LOG: log },
      },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), ['README.md']);
    const seen = readFileSync(log, 'utf8').trim().split('\n');
    assert.ok(seen.length >= 3, seen.join(','));
    assert.deepEqual(
      seen.filter((value) => value !== '0'),
      [],
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(shim, { recursive: true, force: true });
  }
});

test('fails closed with an actionable message when the requested base is absent', () => {
  assert.throws(
    () => collectBranchEvidence({ base: 'origin/missing', cwd: process.cwd() }),
    /git fetch origin dev/u,
  );
});
