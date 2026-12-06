import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

import { links as markdownLinks } from '../../agents/common/markdown-links.mjs';

const repoRoot = process.cwd();

function read(path) {
  return readFileSync(resolve(repoRoot, path), 'utf8');
}

test('pull request input asks for current risk and verification evidence', () => {
  const template = read('.github/PULL_REQUEST_TEMPLATE.md');

  for (const heading of [
    '## Summary',
    '## Related',
    '## Lifecycle',
    '## Changes',
    '## Risk / Migration / Operations',
    '## Verification',
    '## UI Evidence',
  ]) {
    assert.ok(template.includes(heading), `missing PR section: ${heading}`);
  }

  for (const staleInput of ['- [ ] FE+BE', '`pnpm test`', '`tsc --noEmit`']) {
    assert.ok(!template.includes(staleInput), `stale PR input: ${staleInput}`);
  }

  for (const currentInput of [
    '`pnpm test:repo-policy`',
    '`pnpm api:check`',
    '`pnpm web:check`',
    'Not tested',
  ]) {
    assert.ok(template.includes(currentInput), `missing current PR input: ${currentInput}`);
  }
});

test('the collaboration guide explains how the Lifecycle section is read', () => {
  const collaboration = read('docs/development/github/collaboration.md');
  const pullRequest = collaboration.slice(
    collaboration.indexOf('## Pull request'),
    collaboration.indexOf('\n## ', collaboration.indexOf('## Pull request') + 1),
  );

  assert.match(pullRequest, /`Lifecycle` 절/u);
  assert.match(pullRequest, /feature로 계산/u);
  assert.match(pullRequest, /Lifecycle gate/u);
  assert.match(pullRequest, /re-run/u);
  assert.match(pullRequest, /본문을 직접 넘겨/u);
});

test('developer documentation separates local feedback, CI, and remote settings', () => {
  const index = read('docs/development/github/README.md');
  const branchStrategy = read('docs/development/github/branch-and-pr-strategy.md');
  const collaboration = read('docs/development/github/collaboration.md');
  const remoteSettings = read('docs/development/github/remote-repository-settings.md');
  const developmentIndex = read('docs/development/README.md');

  assert.match(index, /\.\/collaboration\.md/u);
  assert.match(index, /\.\/branch-and-pr-strategy\.md/u);
  assert.match(index, /\.\/remote-repository-settings\.md/u);
  assert.match(developmentIndex, /\.\/github\/README\.md/u);
  assert.match(collaboration, /pre-commit.*pnpm check:fast/su);
  assert.match(collaboration, /merge correctness/u);
  assert.match(collaboration, /CI summary/u);
  assert.match(collaboration, /branch-and-pr-strategy\.md/u);
  for (const boundary of [
    'integration branch',
    'origin/dev',
    'fast-forward',
    'git switch -c',
    'bounded PR',
    'Dependent acceptance batching',
    '같은 acceptance 결과',
    'Feature branch push',
    '별도 Monorepo CI',
    'stacked PR',
    'DESIGN.md',
    'Remote push budget',
    'local-green',
    'corrective push',
    'active run',
    '[skip ci]',
    'failed job',
    'Pre-PR CI lane preflight',
    'planComparison',
    'git diff --name-only',
    'repoPolicy',
    'environment gap',
    'feature/fix/chore branch -> dev: squash merge',
    'dev -> main integration: merge commit',
    'dev-integration-gate',
    'main-release-gate',
  ]) {
    assert.match(branchStrategy, new RegExp(boundary, 'u'));
  }
  assert.match(branchStrategy, /`dev`와 `main`에 직접 commit·push하지 않/u);
  assert.match(remoteSettings, /PENDING_ACCOUNT_TIER/u);
  assert.match(remoteSettings, /GitHub Pro/u);
  assert.match(remoteSettings, /Require branches to be up to date/u);
  assert.match(remoteSettings, /CI summary.*GitHub Actions/su);
  assert.match(remoteSettings, /Actions cache policy/u);
  assert.match(remoteSettings, /2GB/u);
  assert.match(remoteSettings, /10GB/u);
  assert.match(remoteSettings, /checkedAt:/u);
  assert.match(remoteSettings, /gh api/u);
  assert.doesNotMatch(remoteSettings, /gh api .*--method (?:PATCH|PUT|POST|DELETE)/u);
});

test('remote-setting handoff exposes expected values, evidence states, and mutation boundaries', () => {
  const remoteSettings = read('docs/development/github/remote-repository-settings.md');

  for (const expectedSetting of [
    'sha_pinning_required',
    'allowed_actions',
    'delete_branch_on_merge',
    'default_workflow_permissions=read',
    'CI summary',
    'Vulnerability alerts',
    'Dependabot security updates',
    'enabled=false',
    'squash merge',
    'merge commit',
    'dev-integration-gate',
    'main-release-gate',
    'Force push',
    'Branch deletion',
  ]) {
    assert.ok(
      remoteSettings.includes(expectedSetting),
      `missing remote setting: ${expectedSetting}`,
    );
  }

  for (const evidenceState of [
    'VERIFIED_REMOTE',
    'VERIFIED_OWNER_UI',
    'PENDING_OWNER_ACTION',
    'PENDING_ACCOUNT_TIER',
    'PENDING_EVIDENCE',
  ]) {
    assert.ok(remoteSettings.includes(evidenceState), `missing evidence state: ${evidenceState}`);
  }

  for (const evidenceField of [
    'checkedAt:',
    'operator:',
    'actual:',
    'blocker:',
    'verification command:',
    'evidence link:',
  ]) {
    assert.ok(remoteSettings.includes(evidenceField), `missing evidence field: ${evidenceField}`);
  }

  assert.match(remoteSettings, /read-only/u);
  assert.match(remoteSettings, /owner 승인/u);
  assert.match(remoteSettings, /selected; GitHub-owned/u);
  assert.match(remoteSettings, /sha_pinning_required=true/u);
  assert.match(remoteSettings, /dev-integration-gate/u);
  assert.match(remoteSettings, /main-release-gate/u);
  assert.match(remoteSettings, /delete_branch_on_merge=true/u);
  assert.match(remoteSettings, /Rulesets.*classic Branches/su);
  assert.match(remoteSettings, /Remote branch inventory.*`main`, `dev`/su);
  // The Environments row lists "<count>: `<name>`(...)", and every listed environment must be the one a workflow uses
  // (expected state: only environments with a caller).
  const environmentsRow = remoteSettings.match(
    /^\| Environments +\| (\d+): (.+?) +\| `[A-Z_]+` +\|$/mu,
  );
  assert.ok(environmentsRow, 'Environments row must record "<count>: <names>" and a status');
  const documentedEnvironments = [...environmentsRow[2].matchAll(/`([\w-]+)`\(/gu)].map(
    (match) => match[1],
  );
  assert.equal(
    documentedEnvironments.length,
    Number(environmentsRow[1]),
    'Environments count must match the listed names',
  );
  const workflowEnvironments = new Set(
    readdirSync(resolve(repoRoot, '.github/workflows'))
      .filter((name) => /\.ya?ml$/u.test(name))
      .flatMap((name) =>
        [
          ...read(`.github/workflows/${name}`).matchAll(
            /^\s+environment:[ \t]*(?:([\w-]+)|\n\s+name:[ \t]*([\w-]+))[ \t]*$/gmu,
          ),
        ].map((match) => match[1] ?? match[2]),
      ),
  );
  assert.deepEqual([...workflowEnvironments].sort(), [...documentedEnvironments].sort());
  assert.match(remoteSettings, /CI summary.*GitHub Actions/su);
  assert.match(remoteSettings, /enabled=false.*paused=false/su);
  assert.match(remoteSettings, /\| Dependabot security updates\s+\| disabled/u);
  assert.match(remoteSettings, /\| Allow auto-merge\s+\| disabled/u);
  assert.doesNotMatch(remoteSettings, /gh api[^\n]*--method\s+(?:PATCH|PUT|POST|DELETE)/u);
});

// The repository Actions setting allows GitHub-owned actions plus the `owner/repo@*` patterns the Actions row lists. A
// workflow step outside that set never starts (startup failure), so every `uses:` must be GitHub-owned or match a listed
// pattern, and every listed pattern must still have a caller.
export function actionAllowListProblems(remoteSettings, workflows) {
  const actionsRow = remoteSettings.match(
    /^\| Actions +\| selected; GitHub-owned true, (.+?) +\| `[A-Z_]+` +\|$/mu,
  );
  if (!actionsRow)
    return ['Actions row must record "selected; GitHub-owned true, ..." and a status'];
  const patterns = [...actionsRow[1].matchAll(/`([\w.-]+\/[\w.*-]+(?:\/[\w.*-]+)*)@\*`/gu)].map(
    (m) => m[1],
  );
  const matches = (action, pattern) =>
    pattern.endsWith('/*') ? action.startsWith(pattern.slice(0, -1)) : action === pattern;
  const problems = [];
  const used = new Set();
  for (const [name, text] of workflows) {
    for (const [, action] of text.matchAll(/^\s*(?:-\s+)?uses:\s*([^@\s]+)@\S+/gmu)) {
      if (action.startsWith('./') || action.startsWith('docker://')) continue;
      if (/^(?:actions|github)\//u.test(action)) continue;
      const pattern = patterns.find((candidate) => matches(action, candidate));
      if (pattern) used.add(pattern);
      else
        problems.push(
          `${name}: ${action} is not GitHub-owned and not in the Actions allow list row`,
        );
    }
  }
  for (const pattern of patterns)
    if (!used.has(pattern))
      problems.push(`Actions allow list pattern ${pattern}@* has no workflow caller`);
  return problems;
}

// Local composite actions (`.github/actions/<name>/action.yml`): the repository Actions setting also applies to the
// actions their steps use.
function localActions() {
  return readdirSync(resolve(repoRoot, '.github/actions'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `.github/actions/${entry.name}/action.yml`)
    .filter((path) => existsSync(resolve(repoRoot, path)))
    .map((path) => [path, read(path)]);
}

test('every workflow action is GitHub-owned or in the documented Actions allow list', () => {
  const remoteSettings = read('docs/development/github/remote-repository-settings.md');
  const workflows = readdirSync(resolve(repoRoot, '.github/workflows'))
    .filter((name) => /\.ya?ml$/u.test(name))
    .map((name) => [name, read(`.github/workflows/${name}`)]);
  const actions = localActions();
  assert.ok(actions.length > 0, 'the local setup action must be checked');
  assert.deepEqual(actionAllowListProblems(remoteSettings, [...workflows, ...actions]), []);

  // Every local action a workflow uses exists, and every local action has a workflow caller.
  const used = new Set(
    workflows.flatMap(([, text]) =>
      [...text.matchAll(/^\s*(?:-\s+)?uses:\s*\.\/(\S+)\s*$/gmu)]
        .map((match) => match[1])
        .filter((path) => path.startsWith('.github/actions/')),
    ),
  );
  for (const path of used)
    assert.ok(existsSync(resolve(repoRoot, path, 'action.yml')), `${path}/action.yml is missing`);
  for (const [path] of actions)
    assert.ok(used.has(path.replace(/\/action\.yml$/u, '')), `${path} has no workflow caller`);
});

test('the Actions allow list check rejects an unlisted publisher and an unused pattern', () => {
  const row = (list) =>
    `| Actions | selected; GitHub-owned true, verified creators false, ${list} | \`VERIFIED_REMOTE\` |`;
  const workflow = [
    'ci.yml',
    'steps:\n  - uses: actions/checkout@abc\n  - uses: pnpm/action-setup@abc\n  - uses: aws-actions/amazon-ecr-login@abc\n  - uses: ./local\n',
  ];
  assert.deepEqual(
    actionAllowListProblems(row('`pnpm/action-setup@*`, `aws-actions/amazon-ecr-login@*`'), [
      workflow,
    ]),
    [],
  );
  assert.deepEqual(actionAllowListProblems(row('`pnpm/action-setup@*` only'), [workflow]), [
    'ci.yml: aws-actions/amazon-ecr-login is not GitHub-owned and not in the Actions allow list row',
  ]);
  assert.deepEqual(
    actionAllowListProblems(
      row('`pnpm/action-setup@*`, `aws-actions/amazon-ecr-login@*`, `docker/login-action@*`'),
      [workflow],
    ),
    ['Actions allow list pattern docker/login-action@* has no workflow caller'],
  );
  assert.deepEqual(
    actionAllowListProblems('| Actions | allowed | `VERIFIED_REMOTE` |', [workflow]),
    ['Actions row must record "selected; GitHub-owned true, ..." and a status'],
  );
  // Docker and local references are skipped, an `owner/*@*` pattern covers that owner's actions, and a GitHub-owned
  // action under another owner name is not.
  const mixed = [
    'mixed.yml',
    'steps:\n  - uses: docker://alpine@sha256:abc\n  - uses: ./.github/actions/local@v1\n  - name: Tool\n    uses: octo/tool/sub@abc\n  - uses: github/codeql-action/init@abc\n',
  ];
  assert.deepEqual(actionAllowListProblems(row('`octo/*@*`'), [mixed]), []);
  assert.deepEqual(actionAllowListProblems(row('`octo/other@*`'), [mixed]), [
    'mixed.yml: octo/tool/sub is not GitHub-owned and not in the Actions allow list row',
    'Actions allow list pattern octo/other@* has no workflow caller',
  ]);
});

test('GitHub operator authentication stays layered, least-privilege, and secret-free', () => {
  const agents = read('AGENTS.md');
  const index = read('docs/development/github/README.md');
  const authentication = read('docs/development/github/authentication-and-operator-access.md');
  const execution = read('docs/development/agent-workflows/agent-execution-contract.md');

  assert.match(index, /\.\/authentication-and-operator-access\.md/u);
  for (const boundary of [
    'Git credential',
    'gh browser OAuth',
    'GitHub connector',
    'GitHub Actions `GITHUB_TOKEN`',
    'gh auth setup-git',
    '`repo`',
    '`read:org`',
    '`gist`',
    '`workflow`',
    'Plan: Read',
    'Only select repositories',
    'Always ask',
    'Allow read actions',
    'Allow low-risk actions',
    'Allow all actions',
    'Permissions',
    'Skills',
    'Read actions',
    'Information',
    'read-only',
    'multiple account',
    'gh-fix-ci',
    'gh-address-comments',
    'Recovery matrix',
    'CLI-first',
    'Connector-first',
    'same-surface',
    'Silent',
  ]) {
    assert.match(authentication, new RegExp(boundary, 'u'));
  }

  assert.match(authentication, /Billing.*Plan: Read.*repository access 없음/su);
  // The billing policy fixture owns the token expiry; every expiry date in the document must match it.
  const billingPolicy = JSON.parse(read('scripts/ops/fixtures/account-evidence-policy.json'));
  const documentedExpiries = [...authentication.matchAll(/(\d{4}-\d{2}-\d{2})에 만료/gu)].map(
    ([, date]) => date,
  );
  assert.ok(documentedExpiries.length > 0, 'billing token expiry is not documented');
  for (const date of documentedExpiries) {
    assert.equal(date, billingPolicy.billingCredential.expiresOn, 'billing token expiry drift');
  }
  // Dated snapshots keep a dated checkedAt line and link the shared re-check rule.
  assert.match(authentication, /^- checkedAt: \d{4}-\d{2}-\d{2}$/mu);
  assert.match(authentication, /\]\(\.\.\/\.\.\/README\.md#날짜-snapshot-재확인\)/u);
  assert.match(read('docs/README.md'), /^## 날짜 snapshot 재확인$/mu);
  assert.match(authentication, /ghs_APPID_JWT/u);
  assert.match(authentication, /opaque credential/u);
  assert.match(authentication, /최소 520자/u);
  assert.match(authentication, /ghs_\[A-Za-z0-9\.\\-_\]\{36,\}/u);
  assert.match(authentication, /Connector permission: `Allow read actions`/u);
  assert.match(authentication, /gh auth status --show-token.*금지/su);
  assert.match(authentication, /Shell-capable local Codex\/Claude.*`gh` CLI-first/su);
  assert.match(authentication, /ChatGPT Web \(지원된 Connector\).*GitHub Connector-first/su);
  assert.match(authentication, /다른 no-shell host는 실제 지원·승인된 Connector/u);
  assert.match(authentication, /Mutation 전에.*duplicate.*Mutation 뒤에는 같은 surface/su);
  assert.match(authentication, /Silent\s+fallback.*tool switching/su);
  assert.match(authentication, /Connector 기반 skill\/workflow.*intentional\s+override/su);
  assert.match(
    authentication,
    /Local token을 Connector에 전달하거나 Connector credential을 shell로 추출하지 않습니다/u,
  );
  assert.match(
    agents,
    /local coding session.*`gh` CLI-first.*shell이 없는 session.*GitHub Connector-first/su,
  );
  assert.match(
    execution,
    /shell-capable local session.*`gh` CLI-first.*No-shell host는 실제 지원·승인된.*Connector.*ChatGPT Web의 GitHub Connector-first/su,
  );
  assert.match(execution, /같은 대상이 이미 존재.*같은 surface로 결과를 read back/su);
  assert.doesNotMatch(authentication, /\b(?:ghp|github_pat)_[A-Za-z0-9_]{12,}\b/u);
  assert.doesNotMatch(authentication, /Authorization:\s*Bearer\s+\S+/iu);
});

test('Renovate owns every version update while Dependabot keeps alerts only', () => {
  const renovate = JSON.parse(read('renovate.json'));
  const collaboration = read('docs/development/github/collaboration.md');
  const workspace = read('pnpm-workspace.yaml');
  const lockfile = read('pnpm-lock.yaml');
  const actionsGroup = renovate.packageRules.find(
    ({ groupName }) => groupName === 'actions-minor-patch',
  );

  assert.equal(existsSync(resolve(repoRoot, '.github/dependabot.yml')), false);
  assert.equal(existsSync(resolve(repoRoot, '.github/dependabot.yaml')), false);
  assert.equal(renovate.enabled, true);
  assert.deepEqual(renovate.enabledManagers, [
    'npm',
    'github-actions',
    'dockerfile',
    'docker-compose',
    'nodenv',
    'custom.regex',
  ]);
  assert.deepEqual(renovate.baseBranchPatterns, ['dev']);
  assert.equal(renovate.automerge, false);
  assert.equal(renovate.platformAutomerge, false);
  assert.match(workspace, /^\s{2}typescript: 6\./mu);
  assert.doesNotMatch(workspace, /^\s{2}typescript: 7\./mu);
  assert.doesNotMatch(lockfile, /typescript@7(?:\.|:)/u);
  assert.match(renovate.commitMessagePrefix, /^chore\(deps\): /u);
  assert.match(actionsGroup.commitMessagePrefix, /^ci\(deps\): /u);
  assert.equal(renovate.labels, undefined);
  assert.match(
    collaboration,
    /모든 version update와 보안 update PR은 Renovate가 `dev`를 대상으로/u,
  );
  assert.match(collaboration, /Dependabot은 alert만 맡습니다/u);
});

test('bounded change guidance classifies scope drift before mutation', () => {
  const branchStrategy = read('docs/development/github/branch-and-pr-strategy.md');
  const collaboration = read('docs/development/github/collaboration.md');

  for (const disposition of [
    'required-current',
    'prerequisite-predecessor',
    'independent-follow-up',
    'unrelated-or-speculative',
  ]) {
    assert.match(branchStrategy, new RegExp(disposition, 'u'));
  }

  for (const requiredInput of ['prospective outcome', 'acceptance', 'non-scope']) {
    assert.match(branchStrategy, new RegExp(requiredInput, 'iu'));
  }

  assert.match(branchStrategy, /Storybook.*새로운 design direction.*follow-up/su);
  assert.match(branchStrategy, /backend.*prerequisite-predecessor.*unrelated cleanup/isu);
  assert.match(collaboration, /scope drift.*네 가지 disposition/isu);
  assert.match(collaboration, /현재 acceptance가 바뀌기 전에/u);
});

test('Issues own durable outcomes, blockers, dependencies, and trigger-gated scheduling', () => {
  const index = read('docs/development/github/README.md');
  const collaboration = read('docs/development/github/collaboration.md');
  const issueGuide = read('docs/development/github/issues-and-work-tracking.md');
  const workItem = read('.github/ISSUE_TEMPLATE/work-item.yml');
  const blocker = read('.github/ISSUE_TEMPLATE/blocker.yml');
  const config = read('.github/ISSUE_TEMPLATE/config.yml');

  assert.match(index, /issues-and-work-tracking\.md/u);
  assert.match(collaboration, /Issues and work tracking/u);
  for (const boundary of [
    'durable work item',
    'transient local diagnostic',
    'blocked work',
    'unblock evidence',
    'revisit trigger',
    'sub-issue',
    'Milestone',
    'GitHub Projects',
    'status:blocked',
  ]) {
    assert.match(issueGuide, new RegExp(boundary, 'iu'));
  }
  assert.match(issueGuide, /세 개 이상의 Issue.*dated release/isu);
  assert.match(issueGuide, /다섯 개보다 많은.*independently scheduled/isu);

  for (const field of ['Outcome', 'Acceptance', 'Non-scope', 'Evidence']) {
    assert.match(workItem, new RegExp(field, 'u'));
  }
  for (const field of ['Blocked work', 'Cause', 'Owner', 'Unblock evidence', 'Revisit trigger']) {
    assert.match(blocker, new RegExp(field, 'u'));
  }
  assert.match(blocker, /status:blocked/u);
  assert.match(config, /blank_issues_enabled:\s*false/u);
});

test('pull request template keeps dev references separate from main closing semantics', () => {
  const template = read('.github/PULL_REQUEST_TEMPLATE.md');

  assert.match(template, /Refs #번호/u);
  assert.match(template, /Development sidebar/u);
  assert.match(template, /`main`.*Closes #번호/su);
  assert.match(template, /Outcome/u);
  assert.match(template, /Non-scope/u);
  assert.match(template, /Follow-up disposition/u);
  assert.doesNotMatch(template, /Issue:\s*<!--\s*Closes #번호 또는 해당 없음/u);
});

test('asynchronous agent writes use distinct Git ownership while the leader integrates', () => {
  const branchStrategy = read('docs/development/github/branch-and-pr-strategy.md');
  const orchestration = read('docs/development/agent-workflows/orchestration.md');

  assert.match(orchestration, /\.\.\/github\/branch-and-pr-strategy\.md/u);
  assert.match(orchestration, /Git branch\/worktree isolation/u);
  assert.match(orchestration, /agent review.*human approval.*대체하지/iu);

  for (const boundary of [
    'read-only.*share.*checkout',
    'one write-capable.*current checkout',
    'distinct fresh branch',
    'separate worktree',
    'sibling.*same branch',
    'leader.*fan-in',
  ]) {
    assert.match(branchStrategy, new RegExp(boundary, 'isu'));
  }
});

test('branch readiness stays advisory, semantic, and discoverable before pre-PR CI', () => {
  const packageJson = JSON.parse(read('package.json'));
  const index = read('docs/development/github/README.md');
  const branchStrategy = read('docs/development/github/branch-and-pr-strategy.md');
  const readiness = read('docs/development/github/branch-readiness.md');
  const template = read('.github/PULL_REQUEST_TEMPLATE.md');

  assert.equal(
    packageJson.scripts['git:branch-readiness'],
    'node scripts/git/branch-readiness.mjs',
  );
  assert.match(index, /\.\/branch-readiness\.md/u);
  assert.match(branchStrategy, /Pre-PR CI lane preflight/u);
  assert.match(branchStrategy, /pnpm git:branch-readiness/u);
  assert.match(template, /Scope audit/u);

  for (const contract of [
    'Deterministic evidence',
    'Declared semantic disposition',
    'cohesive',
    'scope-audit-required',
    'stop-and-split',
    'decisionSource=model-mediated',
    'lockfile',
    'codemod',
    'commit count',
    'single-writer boundary',
  ]) {
    assert.match(readiness, new RegExp(contract, 'iu'));
  }

  assert.match(readiness, /planComparison\(\)/u);
  assert.match(readiness, /advisory/u);
  assert.doesNotMatch(readiness, /Phase\s+\d/iu);
});

function localBranchCleanupSection() {
  const guide = read('docs/development/github/branch-and-pr-strategy.md');
  const heading = '## Local branch cleanup\n';
  assert.ok(guide.includes(heading), 'missing canonical local branch cleanup procedure');
  return guide.split(heading)[1].split('\n## ')[0];
}

function assertCleanupSafetyContract(section) {
  // Bounded document assertions, not an executable Git deletion gate.
  for (const contract of [
    /업무 권한.*MERGED.*CI.*대신하지/su,
    /같은 repository.*PR.*head OID.*local tip.*expected base/su,
    /merge OID.*fresh target.*ancestor/su,
    /squash.*원본 commit ancestry.*필수 조건이 아니/su,
    /현재 dev 전체 tree.*비교하지 않/u,
    /`git branch --merged`.*증거.*대신하지 않/u,
    /\| 추가 commit·branch 이름 재사용[ \t]*\|[^\n]*retained-with-reason/u,
    /\| OPEN·CLOSED-unmerged·unpublished[ \t]*\|[^\n]*retained-with-reason/u,
    /\| `\[gone\]`·CI green만 확인[ \t]*\|[^\n]*retained-with-reason/u,
    /\| feature upstream에만 포함[ \t]*\|[^\n]*`-d`[^\n]*retained-with-reason/u,
    /\| current·`main`·`dev`·보호 ref[ \t]*\|[^\n]*보존/u,
    /\| 모든 registered worktree[ \t]*\|[^\n]*locked[^\n]*보존/u,
    /\| 소유권·provider 증거 불명[ \t]*\|[^\n]*retained-with-reason/u,
    /SHA.*reflog만.*복구.*보장하지 않/su,
    /bundle.*verify.*list-heads/su,
    /self-contained bundle.*제외된 prerequisite.*독립적으로 보존/su,
    /삭제 직전.*ref\/OID.*worktree.*재확인/su,
    /원자적 lock.*아니/su,
    /`-D`.*별도.*강제 삭제.*권한.*복구/su,
    /실패를 자동.*강제 삭제.*전환하지 않/u,
    /동일 이름.*새 ref.*덮어쓰지 않/u,
  ]) {
    assert.match(section, contract);
  }
  assert.doesNotMatch(section, /git branch -d[^\n]*\|\|[^\n]*git branch -D/u);
  assert.doesNotMatch(section, /git branch[^\n]*\|[^\n]*xargs[^\n]*git branch -D/u);
}

test('local cleanup separates ref surfaces, task scope, and execution authority', () => {
  const section = localBranchCleanupSection();
  assert.match(section, /local branch.*refs\/heads/su);
  assert.match(section, /remote branch.*서버/su);
  assert.match(section, /remote-tracking.*refs\/remotes/su);
  assert.match(section, /task-local.*전체.*audit.*별도/su);
  assert.match(section, /remote 삭제.*worktree 제거.*GC.*별도/su);
  assert.match(section, /advisory-policy.*deterministic-static.*강제하지 않/su);
  assert.doesNotMatch(section, /\.?artifacts\/(?:local|plans|tools)\/\S*\d{4}-\d{2}-\d{2}/u);
});

test('post-merge cleanup requires integration, protection, recovery, and revalidation', () => {
  assertCleanupSafetyContract(localBranchCleanupSection());
});

test('cleanup contract assertions reject bounded unsafe guidance mutations', () => {
  const section = localBranchCleanupSection();
  assertCleanupSafetyContract(section);
  for (const removedClause of [
    /업무 권한[^\n]*/u,
    /\| feature upstream에만 포함[ \t]*\|[^\n]*/u,
    /\| 모든 registered worktree[ \t]*\|[^\n]*/u,
    /SHA[^\n]*reflog만[^\n]*/u,
    /self-contained bundle[^\n]*/u,
    /삭제 직전[^\n]*/u,
    /실패를 자동[^\n]*/u,
  ]) {
    assert.match(section, removedClause);
    assert.throws(() => assertCleanupSafetyContract(section.replace(removedClause, '')), {
      name: 'AssertionError',
    });
  }
  for (const unsafeCommand of [
    'git branch -d branch || git branch -D branch',
    'git branch --merged | xargs git branch -D',
  ]) {
    assert.throws(() => assertCleanupSafetyContract(`${section}\n${unsafeCommand}`), {
      name: 'AssertionError',
    });
  }
});

test('integration handoff records deleted or retained local branches through the canonical owner', () => {
  const lifecycle = read('docs/development/agent-workflows/development-lifecycle.md');
  assert.match(lifecycle, /branch-and-pr-strategy\.md#local-branch-cleanup/u);
  assert.match(lifecycle, /deleted.*retained-with-reason/su);
  assert.match(lifecycle, /보존 이유.*다음.*조건/su);
  const section = localBranchCleanupSection();
  assert.match(section, /삭제 후.*ref.*없.*확인/su);
  assert.match(section, /retained-with-reason.*완료.*실패.*아닙/su);
});

function branchStrategySection(guide, heading) {
  const marker = `\n## ${heading}\n`;
  assert.ok(guide.includes(marker), `missing branch strategy section: ${heading}`);
  return guide.split(marker)[1].split('\n## ')[0];
}

// KNU-CFG 목표 3 (S126): the exploration cleanup fixes its refs, removes a worktree only when asked, deletes one exact
// ref at a time and confirms the refs and the worktree are gone. Bounded document assertions, not a Git deletion gate.
test('visual exploration cleanup deletes exact refs one at a time and confirms them gone (KNU-CFG 목표 3)', () => {
  const section = localBranchCleanupSection();
  const start = section.indexOf('시각 탐색의 local `explore/<surface>`');
  assert.ok(start >= 0, 'Local branch cleanup: visual exploration paragraph');
  const explore = section.slice(start);
  for (const [step, contract] of [
    ['refs fixed', /지울 ref 이름과 OID.*구현 PR tip.*확정 기록.*고정/su],
    ['worktree only when asked', /worktree 제거를 포함할 때만[^\n]*`git worktree remove <경로>`/u],
    ['branch deletion', /`git branch -D -- explore\/<surface>`/u],
    ['tag deletion', /`git tag -d <tag>`/u],
    ['one ref at a time', /정확한 ref 하나씩/u],
    ['refs confirmed gone', /`git for-each-ref[^`]*`[^\n]*내지 않/u],
    ['worktree confirmed gone', /`git worktree list --porcelain`[^\n]*경로가 없/u],
    ['no bundle preservation', /bundle 보존[^\n]*(적용하지 않|요구하지 않)/u],
  ])
    assert.match(explore, contract, `visual exploration cleanup: ${step}`);
  assert.doesNotMatch(explore, /git worktree remove (--force|-f)\b/u);
});

// Structure only (table row, section mention, link), not the wording of the exploration branch rule.
test('visual exploration branches stay local and hand the visual side to the design owner', () => {
  const path = 'docs/development/github/branch-and-pr-strategy.md';
  const guide = read(path);
  const exploreRows = branchStrategySection(guide, 'Branch 책임')
    .split('\n')
    .filter((line) => line.trimStart().startsWith('|'))
    .slice(2)
    .filter((line) => /^\|\s*`explore\//u.test(line.trimStart()));
  assert.equal(exploreRows.length, 1, 'Branch 책임 table explore branch row');
  for (const heading of ['Remote push budget', 'Local branch cleanup'])
    assert.match(branchStrategySection(guide, heading), /explore\//u, `${heading}: explore branch`);
  const preflight = branchStrategySection(guide, '구현 시작 preflight');
  assert.ok(
    markdownLinks(repoRoot, path, preflight).some(
      (link) =>
        link.path === 'docs/development/agent-workflows/visual-design/design-task-orchestration.md',
    ),
    '구현 시작 preflight: visual exploration owner link',
  );
});
