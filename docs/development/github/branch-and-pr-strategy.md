# Branch and pull request strategy

이 문서는 돔두리에서 구현 변경을 시작하고 통합하는 Git branch 책임을 정의합니다. 분석·계획처럼 source를
수정하지 않는 요청에는 branch 생성을 강제하지 않지만, 구현 요청은 edit·stage 전에 이 경계를 확인합니다.

## Branch 책임

| Branch                             | 책임                                                        |
| ---------------------------------- | ----------------------------------------------------------- |
| `main`                             | 검증된 release 기준과 default-branch provider 설정          |
| `dev`                              | 다음 통합을 위한 integration branch와 모든 일반 PR의 target |
| feature/fix/chore/perf/docs branch | 하나의 bounded implementation과 review·CI·rollback 경계     |
| `explore/<surface>`                | 시각 탐색 회차 전용 local branch. push·PR 없음              |

`dev`와 `main`에 직접 commit·push하지 않습니다. 사용자가 최신 integration baseline 위에서 구현하라고 요청한 경우에도
의미는 `dev`를 기준으로 삼는 것이지 `dev`가 implementation branch가 된다는 뜻이 아닙니다.

## 구현 시작 preflight

1. 현재 사용자 요청, branch, `HEAD`, `git status --short`를 확인합니다.
2. unrelated tracked·staged·untracked 파일과 사용자 소유 파일을 `doNotTouch`로 분리합니다. `DESIGN.md`처럼 작업 범위가
   아닌 파일을 stash, reset, delete, stage하지 않습니다.
3. `origin/dev`를 fetch합니다.
4. task working tree가 깨끗하면 local `dev`를 `origin/dev`에 fast-forward만 한 뒤 branch를 생성합니다.
5. task-owned uncommitted 파일이 이미 local `dev` 위에 있으면 reset하거나 임시 commit하지 않습니다. 현재 검증한
   `dev` HEAD에서 즉시 branch를 생성하고 파일이 그대로 유지되는지 확인합니다.
6. branch identity를 확인한 뒤에만 edit·stage·commit합니다.

예시:

```bash
git status --short
git branch --show-current
git rev-parse HEAD
git fetch origin dev
git switch dev
git merge --ff-only origin/dev
git switch -c feat/<bounded-outcome>
```

이미 task-owned 변경이 local `dev`에 있는 경우에는 fetch/merge로 working tree를 흔들기 전에 기준점을 확인하고 다음처럼
branch만 먼저 생성합니다.

```bash
git switch -c chore/<bounded-outcome>
git status --short
```

Local `dev`가 `origin/dev`와 diverge했다면 force/reset으로 숨기지 않고 commit graph와 작업 소유자를 먼저 확인합니다.

시각 탐색(`explore/<surface>`)을 확정한 뒤 구현을 시작할 때는 explore에서 정리 commit과 검사를 마친 tree의 필요한 경로만 fresh
`origin/dev`에서 만든 `feat/<surface>`로 옮겨 리뷰하기 좋은 commit으로 나눕니다. explore branch를 merge·rebase·cherry-pick하지
않고, 옮긴 경로 목록과 정리 뒤 explore tip sha를 PR 본문에 적습니다. 정리 commit과 확정 기록은
[시각 탐색 branch](../agent-workflows/visual-design/design-task-orchestration.md#시각-탐색-branch)가 소유합니다.

## Bounded PR

하나의 branch와 PR은 다음을 함께 설명할 수 있는 한 가지 결과를 소유합니다.

- objective와 사용자·운영 결과
- owned files와 제외 파일
- contract·migration·runtime 영향
- targeted regression과 확장 검증
- rollback 또는 clean forward-fix
- 알려진 gap과 다음 dependent unit

파일 수가 아니라 독립적으로 review·검증·rollback 가능한 책임을 기준으로 PR을 나눕니다. 단지 commit/PR 수를 줄이려고
dependency automation, product change, infrastructure, test topology를 한 branch에 누적하지 않습니다.

### Prospective change contract

Source mutation 전에 다음 세 문장을 현재 요청과 repository evidence로 작성합니다.

- `prospective outcome`: 이번 branch가 사용자·운영자·개발자에게 제공할 한 가지 결과
- `acceptance`: 그 결과가 완료됐음을 증명할 동작·contract·test·운영 evidence
- `non-scope`: 중요하지만 현재 결과와 독립적이거나 아직 evidence가 부족한 작업

이 계약은 고정된 최초 추측이 아닙니다. 현재 acceptance가 잘못됐다는 evidence가 나오면 owner authority 아래 수정할 수
있지만, branch 이름을 그대로 둔 채 새로운 outcome program을 흡수하는 근거로 사용하지 않습니다.

### Scope drift disposition

구현 중 새 개선점이나 누락을 발견하면 수정하기 전에 다음 네 가지 중 하나로 분류합니다.

| Disposition                | 기준                                            | 행동                                                  |
| -------------------------- | ----------------------------------------------- | ----------------------------------------------------- |
| `required-current`         | 현재 acceptance를 참으로 만들 수 없는 필수 작업 | 현재 branch에 유지하고 acceptance·verification을 갱신 |
| `prerequisite-predecessor` | 독립 review·rollback이 가능한 선행 조건         | 현재 mutation을 멈추고 predecessor Issue/PR로 분리    |
| `independent-follow-up`    | 가치가 있지만 현재 결과가 없어도 정확함         | Issue 또는 successor로 연결하고 현재 branch에서 제외  |
| `unrelated-or-speculative` | 현재 evidence·outcome·revisit trigger가 없음    | 구현하지 않고 폐기하거나 근거 있는 backlog로만 보존   |

다음 시점에는 line/commit 수와 무관하게 semantic checkpoint를 수행합니다.

- 계획된 acceptance slice가 검증됐을 때
- 인접 cleanup·새 기능·새 design direction을 발견했을 때
- prospective PR title, outcome 또는 non-scope가 달라질 때
- migration, trust, rollback, release owner가 추가될 때

예를 들어 현재 Storybook fixture로 합의된 visual direction을 구현하는 반복은 같은 outcome에 속할 수 있습니다. 그러나
Storybook 검토 중 선택한 **새로운 design direction** 또는 인접 페이지 개선은 `independent-follow-up`으로 둡니다.
backend 구현에서 현재 contract가 성립하려면 선행 mutation이 필요한 경우 `prerequisite-predecessor`로 분리하고, 발견한
unrelated cleanup은 별도 Issue로 옮기거나 구현하지 않습니다.

Scope audit 결과 서로 독립적으로 review 가능한 outcome, 다른 rollback·migration·security·release boundary, 또는
미병합 미래 작업에 의존하는 acceptance가 확인되면 현재 branch를 더 키우지 않고 predecessor/successor로 나눕니다.
Generated file, lockfile, codemod처럼 큰 diff는 context로 표시하되 크기만으로 분리하지 않습니다.

### Dependent acceptance batching

선행 contract/baseline과 바로 뒤의 implementation이 **같은 acceptance 결과**를 증명하고 아직 PR을 열지 않았다면, 두
단계를 같은 branch와 PR에 review 가능한 별도 commit으로 결합할 수 있습니다. 이는 모든 Phase를 합치는 일반 규칙이 아니라
다음 조건을 모두 만족하는 비용 최적화 예외입니다.

- 후속 구현이 선행 contract의 결과를 직접 소비한다.
- 동일한 owner, risk, rollback과 최종 verification 경계를 가진다.
- 결합 diff가 한 PR에서 이해 가능하고 실패 원인을 분리할 수 있다.
- Feature branch push만 존재하며 아직 `pull_request` CI가 시작되지 않았다.
- 별도 commit으로 contract와 implementation evidence를 구분하고 `dev` 대상 squash merge에서 통합한다.

이 조건이면 선행 PR의 별도 full workflow를 제거해 같은 acceptance의 중복 실행을 줄일 수 있습니다. `dev` merge push도 PR마다
모든 행을 도는 별도 Monorepo CI를 한 번 시작하므로([Monorepo CI architecture](../../architecture/platform/monorepo-ci.md#책임)) 그
실행도 하나 줄어듭니다. 반대로 서로 다른 lockfile·migration·runtime owner, 독립 rollback, provider/production gate, 큰 toolchain
migration은 비용을 이유로 결합하지 않습니다. 이미 PR review나 hosted CI가 시작됐다면 새 작업을 뒤늦게 밀어 넣지 않습니다.

## Plan과 branch

구현 가능한 plan은 최소한 다음을 명시합니다.

- baseline integration branch와 PR target
- implementation 전에 만들 branch 또는 naming rule
- 서로 의존하는 unit의 merge 순서
- 함께 review할 수 있는 bounded PR 단위
- provider·credential·production처럼 branch 밖에서 승인할 external gate
- 각 PR의 stop condition과 후속 branch의 시작 조건

Plan 작성 자체는 source mutation이 아니므로 branch 생성이 필수는 아닙니다. Plan 구현이 시작될 때는 fresh integration
branch에서 bounded branch를 생성합니다.

## Dependent work와 stacked PR

- dependent unit은 선행 PR이 `dev`에 병합된 뒤 fresh `dev`에서 시작하는 것이 기본입니다.
- stacked PR은 독립 review가 가능하고 base 관계가 명확할 때만 예외적으로 사용합니다.
- stacked PR을 `dev`로 전환하기 전에는 선행 merge 결과에 맞추고 fresh CI를 다시 요구합니다. 선행 PR은 squash로 들어가 그 commit이
  `dev` ancestry에 없으므로, 보통의 merge·rebase는 이미 들어간 변경에서 충돌할 수 있습니다. 그때는
  `git merge-tree --write-tree --merge-base=<리뷰 base> <dev> <head>`로 tree를 만들고(리뷰 base는 이 branch가 갈라진 선행 PR의
  commit) `git commit-tree <tree> -p <head> -p <dev> -m <제목>`으로 만든 merge commit으로 branch를 fast-forward합니다. PR
  자신의 diff가 리뷰한 diff와 같은지 파일마다 대조합니다(같은 diff의 뜻은 [PR과 merge](#pr과-merge) 7). `merge-tree`가
  exit 1이면 자기 변경이 `dev`와 겹친 것이므로 충돌 표시가 든 그 tree를 쓰지 않고, 겹친 곳을 푼 판을 다시 리뷰받습니다.
- 새 importer를 더한 branch가 `dev`의 의존성 갱신을 받으면 `pnpm-lock.yaml`이 충돌 없이 합쳐지고도 frozen install이
  `ERR_PNPM_LOCKFILE_MISSING_DEPENDENCY`로 실패할 수 있습니다. `git checkout origin/dev -- pnpm-lock.yaml`로 `dev`의 lockfile을
  두고 `pnpm install --lockfile-only`로 자기 importer만 더합니다. `--fix-lockfile`은 관계없는 줄까지 바꾸므로 쓰지 않습니다.
- 같은 lockfile, migration, workflow, generated file을 여러 sibling branch가 동시에 소유하지 않습니다.

따라서 stacked PR은 기본 전략이 아니며, 긴 plan을 하나의 long-lived branch에서 수행하는 것도 기본 전략이 아닙니다.

## Agent Git ownership과 비동기 작업

Agent orchestration은 Git mutation authority를 자동으로 만들지 않습니다. Async 작업은 다음 boundary를 따릅니다.

- `read-only` agents may share the current checkout when they do not mutate the index or working tree.
- `one write-capable agent` owns the current checkout and branch at a time.
- 별도 asynchronous writer는 `distinct fresh branch`와 명시적인 owned/non-owned paths를 가져야 하며, 가능하면
  `separate worktree`에서 실행합니다.
- sibling agents do not push to the same branch and do not resolve each other's conflicts implicitly.
- the leader owns fan-in: 결과를 검토하고 integration 순서, verification, merge와 다음 fresh baseline을 결정합니다.
- local runtime state, child completion message, task label은 commit·push·merge 권한의 증거가 아닙니다.

현재 checkout에서 writer가 이미 작업 중이면 다른 child는 read-only evidence만 제공하거나 sequential handoff로 대기합니다.
미래에 반복적으로 production owner를 맡는 인간 contributor가 추가되면 CODEOWNERS와 non-author approval을 별도 remote-setting
결정으로 검토하며, agent review를 human approval로 가장하지 않습니다.

## Remote push budget

Local iteration은 빠른 feedback 경계이고 remote push는 GitHub Actions 사용량을 발생시키는 검증 이벤트입니다. Bounded PR
원칙은 유지하되, 같은 결과를 얻기 위한 불필요한 remote synchronization을 줄입니다.

1. 첫 push 전에 작업 범위의 targeted test, repository policy(선택기 run plan의 local 목록. Agent 표면을 바꾸지 않은 PR은 바뀐
   test와 `--add` test뿐임. 나머지 대상 test는 증거 공백 행으로 같은 sha CI나 merge 전 background local 실행이 받고, 닫힌 미영향
   test는 공백 행이 아님, [PR과 merge](#pr과-merge) 7), lint/format과 diff check를 가능한 범위까지 local-green으로 만듭니다.
2. 기본 remote budget은 독립 검토 회차마다 push 한 번입니다. 1회차는 local-green인 HEAD를 push하고, 다음 회차부터는 앞 회차의 지적과
   CI 실패를 함께 고친 corrective push 한 번입니다. 검토 중에는 push하지 않습니다. PASS 뒤 기계적 수정이나 `dev`를 받은 commit도 모아서
   한 번에 push합니다. 독립 검토가 필요 없는 변경은 최초 push 1회와 corrective push 1회입니다. 이보다 더 push하면 한 번에 고치지 못한
   이유를 checkpoint/PR에 남깁니다.
3. 동일한 active run 중 cosmetic text, PR body, local evidence만 변경하는 source push를 하지 않습니다. 같은 outcome의 변경을
   모아서 한 번에 push합니다.
4. PR title/body/label처럼 repository file을 바꿀 필요가 없는 metadata는 GitHub UI/API에서 수정하고 source push를 만들지
   않습니다.
5. Remote failure 뒤에는 모든 annotation과 log를 먼저 읽고 같은 root cause의 fix를 하나의 corrective push로 묶습니다.
   반복적인 trial push를 debugging loop로 사용하지 않습니다.
6. Provider permission, billing, budget 같은 control-plane 문제는 source를 변경하지 않습니다. GitHub가 prior success를
   보존하면 failed job만 rerun하고, source/workflow가 바뀐 경우에만 새 full run을 시작합니다.
7. `cancel-in-progress`는 superseded completion을 막지만 이미 사용한 runner minutes를 복구하지 않습니다. 그래서 active run을 끊는
   push는 두 경우에만 합니다. 하나는 PASS를 얻지 못한 검토 회차의 지적을 고친 corrective push입니다. 그 head는 merge하지 않으므로 run이
   끝나기를 기다리지 않고, 보내기 전에 그때까지 실패한 행의 log를 읽어 함께 고칩니다. 다른 하나는 알려진 security, credential,
   destructive migration 문제를 중단할 때이고, 검토 중이어도 바로 보냅니다. 그 밖의 push(PASS 뒤에 생긴 commit, 독립 검토가 필요 없는
   변경의 corrective push)는 active run이 끝난 뒤에 보냅니다.
8. Draft PR도 현재 `pull_request` workflow를 실행합니다. 독립 검토가 필요한 변경은 local gate가 통과한 뒤 1회차 검토와 함께 draft
   PR을 엽니다. 그 밖에는 remote test runner 용도로만 draft를 일찍 열지 않고, hosted-only evidence나 PR에서만 할 수 있는
   review(사람 reviewer 등)가 필요할 때 생성합니다.
9. Agent 독립 검토와 hosted CI는 1회차부터 같은 head에서 함께 시작합니다. 마지막 검토를 기다리는 시간이 CI와 겹치고, CI에서만 보이는
   실패를 1회차 지적과 함께 고칠 수 있습니다. 대가는 회차마다 선택된 행 전체가 다시 도는 것이고, PR마다 평균 1.11번입니다(2026-12-20~27에
   merge된 PR 가운데 회차를 적은 127개의 평균 2.11회차). 순서는 [PR과 merge](#pr과-merge) 5·6을 따릅니다.
10. `[skip ci]`, direct `dev`/`main` push, red fail-closed summary merge는 정상적인 비용 절감 수단이 아닙니다.
11. Review 시작 후 단순 history 미화를 위한 force-push를 피합니다. 추가 bounded commit으로 evidence를 보존하고 `dev`
    대상 squash merge를 bounded integration history 정리 경계로 사용합니다.
12. 시각 탐색의 local `explore/<surface>` branch는 push하지 않습니다(push 0). 첫 remote 검증은 정리한 tree를 옮긴
    `feat/<surface>` branch에서 합니다.

이 전략은 PR 수를 무작정 줄이지 않습니다. 서로 독립적인 owner와 rollback 경계는 별도 PR로 유지하고, CI 비용은 safe
change selection, local-green 검증, 같은 목적의 batch와 failed-job rerun으로 줄입니다.

## Pre-PR CI lane preflight

Feature branch push 자체는 현재 Monorepo CI를 시작하지 않지만 draft를 포함한 PR 생성은 `pull_request` workflow를 즉시
시작합니다. 따라서 최초 PR 생성 전에 GitHub와 동일한 CI plan으로 예상 행을 확인하고, 그 행이 속한 영역의 가장 가까운 local
gate를 실행합니다. 문서나 설정 변경처럼 보여도 CI pipeline 입력이나 어느 CI target input에도 없는 경로가 포함되면 모든 행이
선택될 수 있으므로 파일 종류만 보고 CI 범위를 추측하지 않습니다.

1. `git fetch origin dev` 후 [Branch readiness evidence](./branch-readiness.md)를 실행합니다. 간단한 변경은 outcome,
   acceptance, non-scope를 command line에 선언하고, owner/boundary 판단이 필요하면 task-local JSON을 사용합니다.

```bash
pnpm git:branch-readiness -- \
  --base origin/dev \
  --outcome '한 가지 결과' \
  --acceptance '완료 evidence' \
  --non-scope '독립 작업' \
  --json
```

2. `scope-audit-required`이면 current code·contract·test를 읽고 PR의 `Scope audit`에 signal, facts, disposition,
   exclusion과 gap을 기록합니다. `stop-and-split`이면 remote push 전에 predecessor/successor로 나눕니다. Path·line·commit
   count는 context이며 그 자체로 pass/fail gate가 아닙니다.
3. 현재 branch의 merge-base, `origin/dev...HEAD` changed path, dirty working tree와 `doNotTouch` 제외가 의도와 맞는지
   확인합니다. Raw evidence를 직접 대조할 때는 `git diff --name-only origin/dev...HEAD`를 사용합니다.
4. Branch readiness command가 CI가 import하는 동일한 `planComparison()`(Nx task 단위 affected와 target inputs)으로 출력한 예상
   행과 그 영역(`selectedLanes`)을 확인합니다. 필요한 경우 다음 raw plan 확인으로 evidence를 교차 검증할 수 있습니다. Nx
   affected는 설치된 workspace에서 돌고, 실패하면 CI처럼 모든 행을 냅니다.

```bash
node --input-type=module <<'NODE'
import { execFileSync } from 'node:child_process';
import { planComparison } from './scripts/ci/lanes/ci-plan.mjs';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const base = git('merge-base', 'origin/dev', 'HEAD');
const head = git('rev-parse', 'HEAD');
const paths = git('diff', '--name-only', '--diff-filter=ACDMRTUXB', base, head)
  .split(/\n/u)
  .filter(Boolean);

const plan = planComparison({ comparison: { base, head }, changedPaths: paths });
console.log(JSON.stringify({ paths, rows: plan.rows.map((row) => row.id), failOpen: plan.failOpen }, null, 2));
NODE
```

5. 항상 task-targeted regression을 먼저 실행하고, plan 결과의 영역에 따라 다음 경계를 확장합니다.

| 선택된 영역(`selectedLanes`)                 | Pre-PR local gate                                                                                                                                                                                                                |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `repoPolicy`, `agentWorkflow`                | 선택기 run plan의 local 목록(`evidence-selector plan`, 대상은 `pnpm test:repo-policy` 두 suite. 나머지는 증거 공백 행이고 닫힌 미영향 test는 공백 행이 아님. 표 아래 agent 표면 문단을 따름)                                     |
| `shared`, `api`, `web`, `backoffice`, `e2e`  | 바뀐 project마다 `ci:lint`·`ci:typecheck`(그 project에 있는 것)와 바뀐 code를 다루는 test 파일. Library build나 Prisma client가 없거나 만든 뒤 library·DB schema가 바뀌었으면(`dev`를 받은 때도) 그 app의 `ci:prepare`를 먼저 돎 |
| `web`·`backoffice`에서 화면이나 story가 바뀜 | 그 app의 `ci:storybook:build` 뒤 그 화면의 story 검사(사용자 Web `ci:storybook:visual`, 백오피스 Web `ci:storybook:check`에 `--grep`으로 story 제목을 줌)                                                                        |
| `infra`                                      | `pnpm infra:check:static`; runtime/Compose 변경일 때만 `pnpm infra:check`까지 확장                                                                                                                                               |
| 여러 product 영역 또는 fail-open             | 바뀐 project가 있는 영역마다 위 gate를 합치되 같은 build·prepare는 한 번만 돎                                                                                                                                                    |

Agent 표면은 `nx.json`의 `agentSurface`와 `scripts/ci/agents/**`입니다. 이것을 바꾸지 않은 PR의 run plan은 local 목록이 바뀐 test와
`--add` test뿐이고, CI가 도는 suite마다 증거 공백 행이 하나이며, base index가 필요 없습니다(`.github/workflows`나 그 밖의
`scripts/**`만 바꾼 PR도 같음). 바꾼 PR의 local 목록은 base index로 고르고, 그 index가 없으면 두 suite 전체입니다.

인증, DB migration, 배포 설정을 바꾸면 관련 통합 test를 push 전에 꼭 돕니다. 경로는 여기에 복사하지 않고 원본에서 봅니다.

- 인증: [`path-domains.json`](../../policies/path-domains.json)의 `domains`에 `authentication`이 든 항목과
  [KNU domain binding](../agent-workflows/domain/knu-binding.md)의 `repo-structure.be-auth` 행을 합친 것입니다. 앞의 것만 보면 백오피스
  운영자의 로그인·session·권한 code와 두 API의 보안 공통 code가 빠집니다.
- DB: `packages/database/prisma/**`입니다. 배포 설정: `path-domains.json` `irreversiblePaths`의 배포 항목(DB migration을 뺀
  나머지)입니다.
- 인증과 DB는 그 경로를 다루는 통합 test 파일을 `apps/api`와 `apps/backoffice-api` 양쪽에서 골라 돕니다(local PostgreSQL). 통합 test가
  없는 화면 쪽 인증 경로는 바뀐 code를 다루는 test 파일을 돕니다.
- 배포 설정은 `pnpm infra:check:static`을 돌고, compose나 image를 바꾸면 `pnpm infra:check`까지 돕니다.

바꾸지 않은 다른 app에서 나는 실패는 push 뒤 CI가 받습니다. `pnpm check`는 이 표가 요구하지 않지만 필요하면 손으로 돌립니다. Commit
전 `pnpm check:fast`는 그대로 돕니다.

6. 위 gate에서 나온 실제 assertion·type·lint·format·build 실패는 첫 push 전에 해결합니다. Agent sandbox의 port binding 차단,
   provider credential, Docker authority처럼 source 변경으로 해결할 수 없는 **environment gap**은 같은 명령을 적절한 local authority에서
   한 번만 재검증하고, 계속 제한되면 PR 검증 공백에 기록합니다. 환경 제한을 추측으로 고치거나 trial push로 디버깅하지 않습니다.
7. 예상 lane, scope audit, local-green 결과, 환경 gap, `doNotTouch` 파일을 PR body에 한 번에 기록한 뒤 branch를 한 번 push하고 PR을
   생성합니다. 독립 검토가 필요한 변경은 검토 결과를 기다리지 않고 draft로 열어 그 head로 1회차를 등록하고, 검토 결과는 PASS 뒤에
   더합니다([PR과 merge](#pr과-merge) 5·6). Remote failure가 발생하면 전체 log를 읽어 하나의 corrective push로 묶습니다. 검토 중에 나온
   실패는 그 회차의 지적과 함께 묶습니다.

## PR과 merge

1. 변경 범위에 가장 가까운 targeted test를 먼저 실행합니다.
2. 관련 lint, typecheck, build, integration, repository policy를 확장합니다.
3. staged 범위와 unrelated 파일 제외를 다시 확인합니다. 바꾸거나 지운 기존 test·story가 있으면 구현 전에 확인받은 표(지키던 동작,
   바꾸는 이유, 대신 지킬 test)와 견주고, 표에 없는 것은 commit 전에 확인받습니다.
4. commit은 하나의 의도와 Lore evidence를 가집니다.
5. [Pre-PR CI lane preflight](#pre-pr-ci-lane-preflight)를 거쳐 branch를 한 번 push하고 PR을 만듭니다. PR은 `dev`를 target으로
   하며 실제 검증 결과와 검증 공백을 기록합니다. merge 전 독립 검토가 필요한 변경([QA disposition](../agent-workflows/qa.md#independent-review-disposition))은
   draft로 열고, `Lifecycle` 절은 `리뷰 PASS:` 줄만 빼고 처음 열 때 다 적습니다.
6. 독립 검토는 1회차부터 push한 head에서 hosted CI와 함께 받습니다. 검토 중에는 push하지 않습니다. 검토 지적과 그동안 나온 CI 실패는
   함께 고쳐 local commit으로 모으고, push 한 번으로 보낸 뒤(도는 CI run을 기다리지 않음, [Remote push budget](#remote-push-budget) 7)
   [다음 회차](../agent-workflows/qa.md#리뷰-회차)를 등록합니다(reviewer가 읽는 delta와 전 범위로 돌아가는 조건은 그 회차 규칙을
   따릅니다). PASS 뒤에 CI 실패 등으로 source가 바뀌어도 다음 회차로 다시 검토합니다. 실행 의미가 바뀌지 않는 기계적 수정은
   [QA PASS 뒤 처분](../agent-workflows/qa.md#pass-뒤-처분)으로 닫고, `dev`를 받은 경우는 7의 같은 diff 대조를 따릅니다. PASS가 나오면
   검토 결과와 `리뷰 PASS:` 줄을 PR에 더하고, 그 CI run이 끝난 다음 `Lifecycle gate` job만 다시 돌린 뒤 draft를
   풉니다([Lifecycle 절](./collaboration.md#lifecycle-절)).
7. Required CI가 green이 된 뒤 target branch가 허용하는 merge method로 merge합니다. `dev`는 최신 branch를 요구하지 않으므로, merge
   직전에 `git fetch origin dev`를 하고 PR head 뒤에 `dev`로 들어온 commit(`git log <head>..origin/dev`)을 봅니다. PR이 바꾼 것과 같은
   파일이나 DB migration, 공유 계약, lockfile, CI·lint·formatting 규칙이 바뀌었으면 `dev`를 받아 관련 검사를 다시 하고, 없으면 받지 않고
   merge합니다. Renovate 자동 merge는 이 확인 없이 들어옵니다. merge는 `gh pr merge --match-head-commit <sha>`로 하고, 그 sha의 CI run이
   완료·green인지 확인합니다. 리뷰한 sha와 다르면 Lifecycle gate W-REVIEW 행(PASS head와 PR head, base 쪽을 뺀 바뀐 파일 수,
   `scripts/ci/lifecycle/review-snapshot-check.mjs`)이 base 쪽 변경만임을 보이는지 확인합니다. PASS 뒤 기계적 수정 commit이 있으면
   W-REVIEW의 PR 쪽 파일이 그 PASS 뒤 처분 기록(`fixed-mechanical`)의 파일뿐인지 확인합니다([QA PASS 뒤 처분](../agent-workflows/qa.md#pass-뒤-처분)).
   리뷰 증거 공백에 받는 곳 `post-run` 행이 있으면 그 background 결과(통과)를 merge 전에 PR Review evidence 칸에 적습니다. Run
   plan으로 리뷰한 PR에서 run plan이 고르지 않은 대상 test가 그 sha의 CI에서 실패하면 놓친 회귀로 PR Review evidence와 작업 노트에
   한 줄로 적습니다. Agent 표면을 바꾸지 않아 run plan이 정책·agent test를 모두 CI로 넘긴 PR(run plan의 `reason`이
   `no-agent-surface`)의 실패는 놓친 회귀로 적지 않고 다른 CI 실패처럼 고칩니다. 새 강제 수단은 두지 않고 이 확인으로 대신합니다.
   Merge 확인을 사람에게 물을 때는 "dev를 다시 받아도 PR 자신의 diff가 리뷰 판과 같고 CI가 통과하면 다시 묻지 않고 merge"를
   선택지로 둡니다. 답을 기다리는 동안 Renovate lockfile 갱신처럼 위 확인에서 `dev`를 다시 받게 하는 commit이 들어올 수 있기
   때문입니다. PR 자신의 diff는 전체 diff의 sha 하나가 아니라 파일마다 견줍니다. 리뷰한 diff에 있던 파일이
   빠졌으면 `dev`의 그 파일이 리뷰한 판과 바이트까지 같을 때만(같은 고침이 먼저 들어온 경우)
   같은 것으로 봅니다. `dev`가 같은 파일의 다른 곳을 고쳐 `index` 줄과 `@@` 줄만 달라졌으면 같은 diff이고, 더하거나 뺀 줄이나 앞뒤
   줄이 다르면 같은 diff가 아닙니다.
8. merge 후 그 commit의 [`dev` push CI](#dev-push-ci-실패)가 끝날 때까지 보고, local `dev`를 fast-forward하고
   [local branch disposition](#local-branch-cleanup)을 기록합니다. 리뷰 증거 공백에서 받는 곳 `post-merge` 행의 확인은 merge한 writer가
   합니다([QA Verification strategy](../agent-workflows/qa.md#verification-strategy)). 다음 dependent work는 그 상태에서 새 branch를
   만듭니다.

`dev -> main` 승격은 feature PR과 별도의 integration 경계입니다. External provider 설정은 default branch 반영이 필요할 수
있지만, repository owner 승인과 green CI 없이 직접 main을 수정하지 않습니다.

### `dev` push CI 실패

두 PR이 합쳐져 깨지는 조합은 merge 뒤 `dev` push의 전체 실행이 찾습니다. merge한 세션은 그 commit의 `dev` push CI가 끝날 때까지
보고, 실패하면 작은 수정 PR로 고칩니다.

- 깨뜨린 PR을 merge한 세션이 맡고, 바로 못 고치면 그 PR을 되돌립니다. 되돌리는 PR도 작은 PR로 보고, 독립 검토가 필요한지는
  [QA disposition](../agent-workflows/qa.md#independent-review-disposition)으로 정합니다.
- 깨뜨린 merge가 Renovate 자동 merge면 맡을 세션이 없으므로 그 실패를 먼저 본 세션이 맡습니다. 그 group의 자동 merge를 끄는 조건은
  [Dependency automation의 Revisit triggers](../../architecture/platform/dependency-automation.md#revisit-triggers)가 정합니다.
- 실행 환경 문제(image나 글꼴 내려받기 등)로 확인되면 그 run을 다시 돌립니다. test가 때에 따라 실패하면 다시 돌려 통과해도 끝난 것으로
  보지 않고, 깨뜨린 PR을 merge한 세션이 그 PR의 변경에서 원인을 찾습니다.
- 고치는 동안 다른 merge를 멈추지 않고, 최신 branch 요구를 다시 켜는 자동 조건도 두지 않습니다. PR CI는 그 PR이 고른 행만 돌아 이 실패를
  보지 못할 수 있으므로, 고친 세션이 자기 수정 PR 뒤의 `dev` push CI가 통과하는지까지 봅니다.

### Target별 merge method

```text
feature/fix/chore branch -> dev: squash merge
dev -> main integration: merge commit
```

- `dev`는 bounded PR의 여러 review commit을 하나의 의도 단위로 squash해 linear history를 유지합니다.
- `main`은 장기 integration branch인 `dev`를 merge commit으로 받아 `dev` commit ancestry와 명시적인 release integration
  point를 보존합니다.
- `dev -> main`에서 squash를 사용하지 않습니다. 같은 파일 snapshot이 반영돼도 Git이 `dev` ancestry를 잃어 후속 promotion
  conflict와 byte-identical reconciliation을 만들 수 있습니다.
- Repository setting은 squash와 merge commit을 모두 허용하되, active `dev-integration-gate`는 squash only,
  `main-release-gate`는 merge only로 제한합니다. 상세 expected/actual evidence는 `remote-repository-settings.md`가 소유합니다.

## Local branch cleanup

통합 완료 시 이번 task-local branch를 `deleted` 또는 `retained-with-reason`으로 인계합니다. 전체 local branch inventory
audit는 별도 요청·대상 확정이 필요한 작업이며, 현재 PR 완료를 다른 작업/세션의 일괄 정리 권한으로 확대하지 않습니다.
업무 권한은 현재 요청의 cleanup 대상·행동에서 확인합니다. MERGED, CI green, reviewer PASS는 삭제 승인을 대신하지 않습니다.
권한이 없거나 증거가 모호하면 보존 이유와 다시 판단할 조건을 남기고, 독립적인 다음 구현은 계속할 수 있습니다.

| Ref surface         | 의미와 정리 경계                                                                                                                                  |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| local branch        | 현재 clone의 `refs/heads/*`; 아래 절차의 대상                                                                                                     |
| remote branch       | GitHub 등 서버의 branch; merge 후 자동 삭제돼도 local ref는 남음                                                                                  |
| remote-tracking ref | local 관측값 `refs/remotes/*`; `git fetch origin --prune`은 사라진 remote ref의 관측값을 정리할 뿐 local branch를 삭제하거나 병합을 증명하지 않음 |

### 판정과 보호

1. 저장소 identity, 정확한 ref 이름/OID, upstream, 현재 branch/status와 `git worktree list --porcelain`을 확인합니다.
   `main`·`dev` 및 owner가 보호한 ref, 모든 registered worktree와 다른 세션의 작업을 후보에서 제외합니다.
2. 같은 repository의 PR, merged head OID와 local tip의 일치, expected base, 실제 merge OID를 확인합니다.
   merge OID가 fresh target history의 ancestor인지 확인합니다. ref 이름이나 과거 PR 번호만으로 연결하지 않습니다.
   squash에서는 원본 commit ancestry가 필수 조건이 아니며, PR head→merge 결과의 변경 반영을 별도로 확인합니다.
   target이 전진했다면 현재 dev 전체 tree와 원본 branch tree를 단순 비교하지 않습니다.
   `git branch --merged`의 후보 목록도 PR·권한·소유권 증거를 대신하지 않습니다.
3. 아래 판정에서 하나라도 보존 조건이면 삭제하지 않습니다. 이름이 재사용되거나 추가 commit이 있으면 기존 merged PR의
   승인을 새 tip에 전용하지 않고 다시 소유권·통합 여부를 확인합니다.

| 관찰                             | Disposition                                                                                |
| -------------------------------- | ------------------------------------------------------------------------------------------ |
| 정확한 merged tip·통합 증거 있음 | 보호 충돌이 없을 때만 삭제 후보; 권한·복구·재확인까지 충족해야 실행                        |
| 추가 commit·branch 이름 재사용   | `retained-with-reason`; 현재 tip의 소유권·별도 통합 증거 확인                              |
| OPEN·CLOSED-unmerged·unpublished | `retained-with-reason`; 완료하지 않은 작업으로 보존                                        |
| `[gone]`·CI green만 확인         | `retained-with-reason`; remote 부재/테스트 성공은 merge 증거가 아님                        |
| feature upstream에만 포함        | `-d`가 성공할 수 있어도 dev 통합 증거가 없으면 `retained-with-reason`                      |
| current·`main`·`dev`·보호 ref    | 보존; 자신의 clean checkout에서 안전하게 다른 branch로 이동한 뒤에만 current 후보를 재판정 |
| 모든 registered worktree         | attached·locked·경로 unavailable 모두 보존; 다른 worktree를 강제로 전환·제거하지 않음      |
| 소유권·provider 증거 불명        | `retained-with-reason`; 확인할 owner·증거·권한을 다음 조건으로 기록                        |

### 실행·복구·인계

1. 대상 ref/OID, upstream, repository·PR·base·merge 증거와 보호 판정을 고정합니다. 복구는 위험에 비례해 준비합니다.
   원본 tip이 보존할 target history에 도달 가능하면 그 history로 ref를 복원할 수 있습니다. squash 원본처럼 도달 가능하지
   않은 commit은 삭제 전에 적절한 bundle과 ref manifest 등으로 객체 보존을 확인하거나 branch를 보존합니다.
   bundle은 `git bundle verify`와 `git bundle list-heads`로 의존 history와 정확한 tip 포함 여부를 확인합니다.
   self-contained bundle을 사용하거나 제외된 prerequisite가 이번 삭제 대상 밖의 history/ref 또는 검증한 backup에
   독립적으로 보존됨을 확인합니다. 현재 checkout의 verify 성공만으로 삭제 후 prerequisite 생존을 보장하지 않으며,
   이를 확인할 수 없으면 branch를 보존합니다.
   SHA 기록이나 삭제되는 branch의 reflog만으로 복구를 보장하지 않습니다. branch 삭제는 그 reflog도 삭제합니다.
2. 삭제 직전 ref/OID·target·current branch/status·worktree 상태를 재확인합니다. 관찰은 원자적 lock이 아니므로 다른 writer와
   조율하고, ref 이동·새 attachment·증거 불일치가 있으면 중단·재판정합니다. 다중 writer 경쟁을 배제할 수 없으면 보존합니다.
3. 승인된 정확한 단일 branch에 `git branch -d -- <branch>`를 우선 사용합니다. 이 명령은 설정된 upstream(없으면 HEAD)의
   도달 가능성을 검사하므로 성공 자체가 dev 통합 증거는 아닙니다. 위 판정을 명령의 성공 여부로 대체하지 않습니다.
   실패를 자동으로 강제 삭제로 전환하지 않습니다. `-D`는 별도 확인된 강제 삭제 범위의 권한과 통합·보호·복구 조건이
   모두 갖춰진 정확한 ref에만 사용합니다. blanket deletion이나 삭제 loop를 기본 절차로 두지 않습니다.
4. 삭제 후 정확한 local ref가 없는지 확인하고 다른 ref/worktree가 바뀌지 않았는지 확인합니다. 실패·변동을 숨기지 않습니다.
   복구 시에도 동일 이름의 새 ref를 덮어쓰지 않습니다. manifest와 보존 history/bundle로 정확한 tip을 되살리되 upstream
   등 branch 설정은 별도 확인합니다. reflog/history 복원과 설정 복원은 같은 주장이 아닙니다.
5. handoff에 branch/tip·통합 PR·`deleted` 또는 `retained-with-reason`·근거·복구 위치 또는 보존 이유·다음 판단 조건을
   남깁니다. `retained-with-reason`도 정리 판정의 완료이며 삭제 실패를 감추는 표현은 아닙니다.

Local cleanup은 remote 삭제, worktree 제거, GC를 포함하지 않습니다. 각각 별도 범위·권한을 확인하고 복구 객체를 지우지
않습니다. 개인 경로·과거 branch inventory·bundle receipt는 local artifact/handoff에 두며 장기 정책에 복제하지 않습니다.
이 절차는 advisory-policy이고 관련 문서 회귀는 deterministic-static 정합성 검사입니다. Agent의 실제 삭제 판단이나
host 권한을 강제하지 않으며, 새 CLI·hook·상태 파일 설치를 요구하지 않습니다.

시각 탐색의 local `explore/<surface>` branch와 정리 전 후보 tag는 구현 PR merge와 증거 기록 뒤 정리하며, `dev`에 merge되지
않고 내용을 보관하지 않는 ref이므로 위 표의 unpublished 보존 행과 실행 1의 bundle 보존을 적용하지 않고 그 구현 PR과 확정
기록의 tip sha를 통합 증거로 삼습니다([시각 탐색 branch](../agent-workflows/visual-design/design-task-orchestration.md#시각-탐색-branch)).
정리는 다음 순서입니다.

1. 지울 ref 이름과 OID를 구현 PR tip·확정 기록으로 고정하고, 삭제 직전 `git rev-parse --verify refs/heads/explore/<surface>`와
   `git rev-parse --verify 'refs/tags/<tag>^{commit}'`가 그 OID인지 확인합니다. 다르면 지우지 않고 `retained-with-reason`으로 남깁니다.
2. 그 branch를 쓰는 worktree는 정리 요청이 worktree 제거를 포함할 때만 `git worktree remove <경로>`로 제거합니다(강제 option
   없음). 포함하지 않거나 제거가 실패하면 그 branch를 지우지 않고(Git도 worktree가 쓰는 branch의 삭제를 거부)
   `retained-with-reason`으로 남깁니다.
3. 정확한 ref 하나씩 `git branch -D -- explore/<surface>`와 `git tag -d <tag>`를 실행합니다(loop·`xargs` 없음). `-D`는 1에서
   고정하고 확인한 ref에만 씁니다.
4. 뒤에 `git for-each-ref refs/heads/explore/<surface> refs/tags/<tag>`가 아무 줄도 내지 않고, worktree를 제거했으면
   `git worktree list --porcelain`에 그 경로가 없음을 확인합니다.

## 예외와 복구

- Production incident나 security hotfix도 명시적인 owner authority가 없다면 direct push 대신 가장 작은 fix branch와 PR을
  사용합니다.
- branch를 잘못 선택했어도 unrelated work를 reset하지 않습니다. 새 branch 생성, commit 이동, cherry-pick처럼 git
  history가 설명 가능한 복구를 사용합니다.
- PR이 실패하면 같은 branch에서 원인을 해결하고 fresh checks를 읽습니다. 실패한 branch를 새 branch로 복제해 evidence를
  분산시키지 않습니다.
