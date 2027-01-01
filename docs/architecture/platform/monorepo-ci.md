# Monorepo CI architecture

## 책임

돔두리의 pull request와 `main`·`dev` push 검증은 `.github/workflows/ci.yml`이 진입점이다. `Plan CI rows` job이 비교 범위의 Nx task 단위 affected로 CI target을 고르고 행으로 묶어, 실행 자원 profile(static·db·browser·container·governance) matrix job 다섯이 그 행을 돌린다. `dev` push는 PR 선택과 별개로 모든 행을 돌리는 안전망이다: `dev`는 active ruleset이 PR-only integration과 green `CI summary`를 요구하지만, task 단위 선택이 target inputs 선언에 기대므로 merge된 tree 전체를 한 번 더 돌려 선택 누락과 두 PR이 합쳐져 깨지는 조합을 찾는다. Pull request에서는 plan과 무관하게 `Lifecycle gate`도 실행하고, 항상 존재하는 `CI summary` job에서 plan 결과, profile별 행 수와 job 결과, `Lifecycle gate`의 성공 여부를 fail-closed로 판정한다.

이 문서의 CI workflow는 production deploy 권한을 갖지 않는다(`PRS-R47`). CD는 서비스마다 별도 workflow다. Web 단계는
`.github/workflows/web-cd.yml`, API 단계는 `.github/workflows/api-cd.yml`, 백오피스 단계는 `.github/workflows/backoffice-cd.yml`이고,
`main` push는 상위 배포 workflow `.github/workflows/deploy.yml`이 받아 배포 입력이 바뀐 서비스의 CD만 api → backoffice → web 순서로
부른다(그 밖에는 `main`의 dispatch). 서비스 CD가 image publish, 그 서비스 environment(`production`·`production-api`·
`production-backoffice`) 승인, OIDC deployment identity, SSM 배포, rollback을 소유한다. Web·API CD는 user host concurrency group
하나에 줄 선다. CI graph(`ci.yml`)는 CD를 호출하지 않고 CD는 CI
결과를 다시 판정하지 않는다. `main`에 들어온 commit은 이미 `dev` PR의 `CI summary`를 통과했다. CD workflow를 바꾼 PR은 infra
계약 test와 repository policy 행(workflow trust test)을 고른다. CD 절차는
[Web 단계 배포](../../../infra/release/runbooks/web-stage-deploy.md)와 [API 단계 배포](../../../infra/release/runbooks/api-stage-deploy.md),
지금 운영 구성은 `infra/README.md#production-environment`가 소유한다.

## Decision과 drivers

이 저장소는 사용자 Web, BFF, API와 공유 contract를 하나의 TypeScript workspace로 유지한다. CI 비용만 줄이기 위해
repository를 분리하지 않고, 변경 surface 분류·준비 작업 재사용·상태 격리·선택적 병렬화로 실행 graph를 개선한다.

결정의 drivers는 다음과 같다.

- `packages/shared`의 request/response schema와 상수는 Web/API가 같은 변경에서 함께 검증해야 한다.
- 하나의 lockfile과 catalog는 framework·validation·test toolchain의 버전 drift를 줄인다.
- FE/BE/contract 변경을 한 PR에서 atomic하게 검토할 수 있어 별도 schema publish와 compatibility coordination이 줄어든다.
- lint, typecheck, test와 onboarding command를 공통화할 수 있다.
- 반대로 root/shared/lockfile 변경은 여러 행과 cache를 무효화하고, 무분별한 job 분리는 cache transfer·install·분 단위
  billing을 반복한다.

행 선택 단위는 Nx task다. `nx` core(framework plugin 없음, `nx.json`)가 package.json workspace와 source import로 project graph를
만들고, 모든 project의 CI target(`ci:*`)이 읽는 파일을 `inputs`로 선언한다(project 밖 파일은 `{workspaceRoot}` 항목과 named
input). Plan job은 `nx affected -t <CI target> --explain`(task 단위, Nx 24 기본값)으로 바뀐 경로가 input에 걸린 task만 고르고,
project 하나(작은 library·도구 project는 고정 묶음 둘)를 행으로 그 행의 affected target만 돌린다. 긴 target은 shard
행으로 나누고(Web 화면 검사 3, API integration 3, Web browser smoke 2), Web unit test와 백오피스 Web story 검사는 행을 따로 둔다.
Cross-app e2e의 browser 실행은 회원 흐름과 게시·운영 여정으로 갈라 행 둘이 돈다. Lockfile은 target의 `externalDependencies` 선언으로
바뀐 package를 쓰는 task만 고르고, 다른 app의 외부 package 판에 기대는 `type:e2e` project는 project 단위 affected(`nx show projects --affected`)로 더
고른다. 어느 CI target input에도 없는 경로, Nx 실패와 비교 실패는 모든 행이다(fail-open). 행 target은 Nx task로 Nx cache 없이
돈다.

## Alternatives와 consequences

- **Repository 분리:** 독립 release/data/ownership 경계가 생기기 전에는 contract publish와 호환성 관리 비용이 더 크므로
  채택하지 않는다.
- **모든 변경에서 전체 CI:** 가장 단순하지만 제품과 무관한 문서/tooling 변경에도 API/Web runner 비용을 발생시키므로
  사용하지 않는다. 알 수 없는 경로와 분류 실패만 correctness 우선으로 fail-open한다.
- **먼저 job을 많이 분할:** wall time은 줄어도 raw compute, cache transfer와 job별 올림 비용이 증가할 수 있어 기본값으로
  사용하지 않는다. 한 job 안의 준비 재사용과 환경 분리를 먼저 측정한다.
- **Turborepo/remote cache 도입:** 쓰지 않는다. 행은 Nx task로 돌지만 local·remote cache를 쓰지
  않는다. Remote cache는 input hash가 같으면 실행 없이 결과를 재생하므로 inputs 선언이 빠진 task가 `dev` push 전체 실행에서도 옛
  성공을 재생할 수 있고, Nx self-hosted cache package는 폐기됐다. 재검토 조건: `dev` push 안전망이 일정 기간 누락 0을 보이고 같은
  input hash task의 반복 실행이 job 분의 큰 몫일 때(측정)이며, 그때도 안전망 실행은 cache를 쓰지 않는다.

결과적으로 monorepo의 atomic change 장점은 유지되지만, root/shared 변경의 넓은 fan-out은 의도된 비용으로 남는다. 성능
최적화는 wall time만이 아니라 raw compute, job-rounded minutes, transfer/storage와 실패·retry waste를 함께 통과해야 한다.

## Job graph

```text
plan               # root 설치 뒤 nx affected -t <CI target> --explain → profile별 행 JSON(dev push는 모든 행)
  ├─ static        # 서비스 없음: web, web-unit, infra-tests, (선택된 target에 따라) shared 등
  ├─ db            # PostgreSQL: api, api-integration-1-of-3 ~ 3-of-3, backoffice-api, shared(database)
  ├─ browser       # PostgreSQL + Playwright headless shell: web-browser-1-of-2 ~ 2-of-2, web-storybook-1-of-3 ~ 3-of-3,
  │                #   backoffice-web, backoffice-web-storybook, e2e, e2e-operations
  ├─ container     # docker: infra-checks(container config 검사)
  └─ governance    # 도구 test·formatting: repo-policy, repo-tools, agent-workflow(PR은 pnpm·설치 없이 하위 선택, dev push는 설치·index)
lifecycle-gate     # 모든 pull request(plan과 무관): PR 본문 Lifecycle 절과 정책 우선·영역 기준 존재·리뷰 snapshot 검사
CI summary         # plan, profile별 행 수와 job 결과, lifecycle-gate 결과를 하나의 required check로 판정(dev push는 실패 행 분류)
```

- 행은 고른 target 가운데 가장 무거운 profile job으로 간다. 행이 없는 profile job은 돌지 않고, 건너뛴 job은 required check에
  성공으로 보이므로 `CI summary`가 profile별 행 수와 결과를 함께 본다.
- 행은 준비(DB schema migrate, 준비 script, Playwright headless shell 설치)를 한 번 하고 target마다 Nx task 하나를 시간 기록과
  함께 돌린다(`scripts/ci/lanes/run-ci-row.mjs`). 같은 행에서 이미 돈 의존 task(Web build)는 다시 돌리지 않는다. 의존 일부만 행에서
  돌았으면(백오피스 Web e2e는 행의 백오피스 Web build와 행 밖 백오피스 API build에 기댐) 행 밖 의존을 먼저 따로 돌린다.
  Nx는 `FORCE_COLOR`가 없으면 task에 색 강제(`FORCE_COLOR=true`)를 넣어 자식 process 출력 값에 색을 입히므로, 행의 Nx 호출은
  `FORCE_COLOR=0`으로 돌아 Nx 없이 script를 돌리던 옛 lane step과 같은 출력을 낸다.
- Web-only 변경은 API 행을 돌리지 않는다. 최상위 `e2e` project가 app의 production input을 읽으므로 app 제품 code 변경은 `e2e`·`e2e-operations`
  행에서 cross-app e2e도 돌리고, app test 파일만 바꾼 변경은 `e2e` 행에서 project graph 경계 검사만 돌린다(아래 graph 검사 문단).
- 두 API가 함께 쓰는 `packages/database`·`packages/shared`·`packages/legal/*`·`packages/account/contract`·`packages/profile/contract`·
  `packages/retention/data-access`·`packages/notifications/*`·`packages/product-metrics/contract`·`packages/support/data-access`·`packages/account/data-access`·`packages/moderation/*` 변경은 그
  production input을 `^production`으로 읽는 app target을 함께 고른다. 사용자 app만 쓰는 `packages/profile/util`
  변경은 백오피스 행을 고르지 않는다. `packages/safety/contract`는 두 API와 사용자 Web이, `packages/safety/util`은 두 API와 백오피스 Web이 쓰고(백오피스 Web은 이 library를 거쳐
  `packages/safety/contract`도 build한다), `packages/safety/data-access`와 `packages/matching/data-access`는 백오피스 API만 써 그 변경은
  사용자 API 행을 고르지 않는다. 알림 contract library(`packages/notifications/contract`)와 제품 분석
  contract library(`packages/product-metrics/contract`)는 사용자 Web도 의존해 그 변경은 사용자 Web 행도 고른다.
- Docs-only 변경은 product 행을 돌리지 않고 governance profile의 저장소 정책·저장소 도구·agent workflow 행을 돌린다. API test가 읽는
  문서(`apiTestReads`)를 바꾸면 API test target도, infra 계약·infra script가 읽는 문서(`infraContractReads`·`infraScriptReads`, 예:
  `docs/README.md`)를 바꾸면 그 infra target도 고른다.
- Agent workflow(host 설정, agent script·test·문서), repository 지원 script·설정 변경은 repository policy 행과 agent workflow 행을
  돌린다. Agent workflow test가 읽는 product 파일은 `agent-workflow:ci:test`의 inputs다.
- `dev` push 전체 실행은 실패한 행마다 그 push 범위의 PR plan이 그 행을 골랐는지 summary에 적고, 고르지 않았으면 누락, 골랐으면
  `dev` 실패(flake·merge 경합), 앞 `dev` 전체 실행에서 이미 실패한 행이면 이어진 실패로 나눈다. 셋 다 workflow 실패다. `dev` push
  run의 concurrency group은 commit마다 달라 연속 push의 어느 run도 취소·대체되지 않는다.
- Agent workflow 행은 agent harness 자기 선택기로 suite 안 test를 다시 고른다(`scripts/agents/common/evidence-selector.mjs`
  `ciRun`. plan이 행 env `KNU_AGENT_CI`로 mode, 비교 base·head, 바뀐 경로와 상태를 넘기고 `run-repo-policy.mjs`가 그 env가 있을 때
  맡김). PR은 비교 base(merge-base) commit의 `dev` push run이 올린 index artifact(`evidence-selector-index-<sha>`)를 행의 job
  token(governance job의 `actions: read`, `GH_TOKEN`은 이 행만)으로 받아, 읽기 trace가 닫혔고 base에서 exit 0이며 바뀐 경로가
  R1~R3(바뀐 test, 바뀐 경로 읽기(복사한 디렉터리 아래 경로 포함),
  바로 아래 항목이 새로 생기거나 사라진 디렉터리 나열)로 닿지 않는 test만 뺀다. 새로 생긴 항목은 head에서 그 아래 파일이 모두 이번에
  더해진 것이고, 사라진 항목은 head에서 그 아래 파일이 없는 것이다. 재귀로 나열한 디렉터리와 재귀 표시가 없는 index의 나열은 그 아래
  어디든 경로가 더해지거나 빠지면 닿은 것으로 본다. `node_modules/` 아래를 읽은 test는 `pnpm-lock.yaml`·
  `pnpm-workspace.yaml`·어느 위치의 `package.json`이 바뀐 PR에서 돈다. Index를 받지 못하거나, 행의 Node.js 판이 index와 다르거나,
  선택 장치 경로(선택기·trace와 그 import, suite 실행기, CI plan·행 실행기와 그 import, agent target, `nx.json`, 이 workflow,
  `.github/actions/**`, root `package.json`)가 바뀌면 suite 전체를 돈다. 어느 쪽이든 test 파일을 `dev` push처럼 4개씩 돌린다. 뺀 test와
  이유는 행 step summary에 적는다. 이 제외는 base index의 닫힌 trace에 근거한 관측 닫힘이라 merge 전 전체 실행을 두지 않는다.
- `dev` push의 agent workflow 행은 설치한 뒤 policy test 전체(두 suite)를 test 파일마다 읽기 trace 아래 4개씩 돌려 그 commit의
  index를 만들어 artifact로 올리고(보존 30일, 같은 run의 재실행은 덮어씀), agent workflow test가 하나라도 실패하면 행 실패다.
  Trace 아래 실패한 repository policy test는 summary에만 적고 이 행을 실패시키지 않는다(그 suite 행이 trace 없이 돌아 판정). 같은 행은 push 범위(`before`..`after`)에 PR 하위 선택을 `before` commit index로 적용해 실패한 agent workflow test
  가운데 그 선택 밖인 것을 놓침으로 summary에 적고, `before` index가 없으면 대조하지 않았다고 적는다. 놓침이 나오면 선택 상수
  `CI_SELECTION`을 `full`로 바꾸는 한 줄이 되돌림이다. Agent 표면을 바꾼 PR의 local 리뷰 runner도 같은 artifact를
  `evidence-selector.mjs fetch`로 받아 run plan에 쓴다([Claude same-host review](../../development/agent-workflows/adapters/claude-same-host-review.md)).
- `Lifecycle gate`는 `pull_request` event 조건으로만 실행되고 `CI summary`도 같은 조건으로 선택 여부를 정한다. Job은 실행 시점의
  PR 본문을 REST API로 읽고(`pull-requests: read`는 이 job에만), event의 base·head merge-base부터 head까지의 diff에 정책 우선
  검사와 영역 기준 존재 검사, 경고만 내는 리뷰 snapshot 검사를 적용한다. 본문 API·경로 표 JSON·merge-base 오류와, 제품 경로를
  바꾼 PR의 리뷰 기준 catalog·영역 검사 제외 표 형식 오류는 job 실패다. Push에서는 건너뛰고 `CI summary`는 그 `skipped`를 통과로
  본다. 검사 판정은 `scripts/ci/lifecycle/`, PR 작성법은 [GitHub collaboration guide](../../development/github/collaboration.md#lifecycle-절)가
  소유한다.
- Formatting 검사는 formatting 설정이 그대로이고 PR base·push 범위 기준의 변경 목록을 얻었으며 plan이 행을 고른 PR에서만 변경
  파일로 좁히고, 그 밖(`dev` 전체 실행 포함)에는 tree 전체를 검사한다. 판정 규칙은 CI surface ownership의 "Formatting 검사
  범위"가 소유한다.

경로 family별 표면·행·owner와 새 경로를 추가하는 절차는
[CI surface ownership](../../development/ci/ci-surface-ownership.md)이 소유한다. 손으로 쓴 분류기 시절의 문제·측정·결정 기록은
[CI change classification evidence](../../evidence/ci/ci-change-classification-evidence.md)에 둔다.

선택 source of truth는 `nx.json`과 app·library·도구 project 설정의 target inputs, CI target 표 `scripts/ci/lanes/ci-targets.mjs`,
plan `scripts/ci/lanes/ci-plan.mjs`이며, 경로 표본(`scripts/ci/lanes/fixtures/change-impact-cases.json`)과 Node built-in tests가
이 tree의 Nx 판정으로 고정한다. 모든 tracked test 파일은 정확히 한 CI target이 돌린다(`ci-targets.test.mjs`). 이 선택 규칙 guard(CI
target 표, target inputs 대조, test 소속)는 repository policy target(`ci-tooling:ci:test`)이 돌리고, 그 target은 project 설정
(`package.json`·`project.json`·`nx.json`)과 test runner 설정(vitest·Playwright config)을 inputs로 읽어 규칙을 바꾼 PR에서 골라진다.
어느 runner도 수집하지 않는 새 test 파일만 더한 PR은 `dev` push 전체 실행이 잡는다. 어떤 project도 최상위 `e2e`에 의존하지 않는다는
방향은 `scripts/ci/lanes/project-graph-boundary.mjs`가 e2e project의 `ci:graph-boundary` target에서 graph로 검사한다. test 파일과 도구
script의 import도 project 의존을 만들므로 이 target의 inputs는 project마다 그 code 파일(named input `projectSources`를 입력 객체
`projects: "*"`로 읽음)과 project 설정이고, project의 code를 바꾼 PR마다 `e2e` 행이 이 target을 돈다(다른 e2e target을 고르지 않았으면
이 target만 든 static profile 행). project 밖 code 파일(`scripts/agents/**`, `scripts/htyc.mjs`, root 설정 module)은 project 의존을
만들지 않아 이 target을 고르지 않는다. 같은 검사가 모든 project의 `package.json` `nx.tags`(scope·type 하나씩, 표에 있는
값)와 graph의 모든 의존(static·implicit)에 tag 허용 표를 적용하고, `@repo/<domain>-contract`·`-util` 이름의 type tag와 contract·util
type의 외부 runtime 의존(`zod`만)을 대조한다(표는 그 script의 상수, library type 표의 원본은
[code 단위 결정 기록](../decisions/infra.md#infraarchcode-unit)). image Dockerfile의 workspace COPY·build 줄은
`infra/tooling/scripts/check/docker-workspace-packages.mjs --check`가 같은 graph로 대조한다.

## Public command와 prepared command

Public command는 fresh checkout에서 단독 실행할 수 있도록 Shared build나 Prisma generation을 포함한다. CI는 행마다 prepare를 한 번만 실행하고 이후 각 project의 준비 없는 `ci:*` script를 Nx target으로 돌린다. 아래 표의 CI command는 같은 일을 하는 root prepared command이고, CI 행은 그 command가 부르는 project `ci:*` script를 target으로 직접 돌린다.

| 목적               | Local public command                  | CI command                                               |
| ------------------ | ------------------------------------- | -------------------------------------------------------- |
| API 준비           | public command가 자동 수행            | `pnpm api:prepare`                                       |
| API static         | `pnpm api:check`                      | `pnpm api:check:prepared`                                |
| API unit           | `pnpm api:test`                       | `pnpm api:test:prepared`                                 |
| API integration    | `pnpm api:test:integration`           | `pnpm api:test:integration:prepared`                     |
| API E2E            | `pnpm api:test:e2e`                   | `pnpm api:test:e2e:prepared`                             |
| API stress harness | `pnpm api:test:stress`                | `pnpm api:test:stress:prepared`                          |
| API build          | `pnpm api:build`                      | `pnpm api:build:prepared`                                |
| Web 준비           | public command가 자동 수행            | `pnpm web:prepare`                                       |
| Web static         | `pnpm web:lint`, `pnpm web:typecheck` | 각 prepared command                                      |
| e2e static         | `pnpm e2e:lint`, `pnpm e2e:typecheck` | 각 prepared command(`e2e` 행)                            |
| Cross-app e2e      | `pnpm e2e:test`                       | `pnpm e2e:test`(`e2e`·`e2e-operations` 행이 조각 하나씩) |
| Web unit           | `pnpm web:test`                       | `pnpm web:test:prepared`                                 |
| Web build          | `pnpm web:build`                      | `pnpm web:build:prepared`                                |
| Web browser smoke  | `pnpm web:e2e`                        | `ci:e2e:shard`(행 둘이 반씩)                             |
| Storybook static   | `pnpm web:storybook:build`            | Storybook 변경일 때 `ci:storybook:build`                 |

API Integration의 local/full command는 suite별 UUID PostgreSQL schema와 fork process isolation을 전제로 worker 2를
사용한다. Hosted CI는 세 runner가 각각 독립 PostgreSQL service와 Vitest shard 하나를 소유한다. API E2E는 `api` 행(`ci:test:e2e`)에서
worker 1을 유지한다. K6/Artillery/Docker real load는 일반 CI가 아니라 local/staging rehearsal이 소유한다.

## Build와 cache 경계

- API 행은 Shared build와 Prisma generation을 각각 한 번 수행한다(API 준비가 Shared build를 포함하므로 행은 Shared build를 따로 돌리지 않는다).
- Shared library(`@repo/shared`·`@repo/legal-*`·`@repo/profile-*`·`@repo/account-contract`·`@repo/safety-contract`·`@repo/safety-util`·`@repo/moderation-util`·`@repo/notifications-contract`·`@repo/product-metrics-contract`)의 CI target은 행 준비로 Shared build를 한 번 수행한 뒤 돈다. source와 test가 package 이름으로
  import하고 그 진입점이 build된 `dist`인데 CI checkout에는 build 산출물이 없다(옛 Shared contract gate도 build를 먼저 했다).
- data-access library(`@repo/retention-data-access`·`@repo/notifications-data-access`·`@repo/support-data-access`·`@repo/account-data-access`·`@repo/moderation-data-access`·`@repo/safety-data-access`·`@repo/matching-data-access`)는 database client를 이름으로 import하므로 그 CI
  target은 Shared 행에서 migrate한 schema로 client를 만든 준비 뒤에 돌고, target의 `dependsOn`이 library와 그것이 import하는 package를
  build한다. API 준비도 Prisma generation 뒤에 그 API가 쓰는 library들을 build한다.
- API runtime emit은 ESM-configured Nest SWC를 사용하고 TypeScript noEmit typecheck는 `ci:typecheck` target이 별도로 소유한다. API는
  private runtime app이므로 declaration emit을 build artifact로 사용하지 않는다.
- DB를 쓰는 행은 public CI schema migration을 한 번 적용한 뒤 TypedSQL/Prisma prepare를 실행한다. Integration/E2E suite의
  owner-local disposable schema migration은 별도 test isolation 경계다.
- `web` 행과 Web browser smoke 행 둘은 저마다 Next production build를 한 번 수행한다. `web` 행은 그 build로 Sentry 검사를, smoke 행은
  같은 workspace의 standalone artifact로 desktop/mobile Chromium smoke의 절반을 실행한다(두 target이 build에 의존하고 같은 행에서 다시
  build하지 않음). Web unit 행은 독립적으로 실행되어 static/build/browser와 wall time을 공유하지 않는다.
- pnpm을 쓰는 job은 local composite action `.github/actions/setup-workspace`로 pnpm·Node를 설정하고, pnpm store를 복원한 뒤
  `pnpm install --frozen-lockfile`을 한 step에서 실행한다. 설치가 필요 없는 PR의 agent workflow 행은 이 action 없이 Node.js만
  설정한다(`dev` push 행은 index를 만들려고 설치함).
  Plan job은 `restore-store: 'false'`로 store를 복원하지 않고 root만 빈 store에 설치한다(아래 runner 경계 문단). Profile job은 행
  이름을 `install-timing-scope`로 넘겨 install stage 시간을 summary에 남긴다. `actions/setup-node`의 자동 cache는 끈다("To turn off automatic caching, set
  `package-manager-cache` to `false`."). setup-node의 저장은 post step이라 job에서 저장만 끌 수 없기 때문이다. Store key는
  `<os>-<arch>-pnpm-store-<lockfile hash>`이고 restore-keys는 `<os>-<arch>-pnpm-store-` 접두다. 접두가 여럿 맞으면 가장 최근
  entry를 고른다("If there are multiple partial matches for a restore key, the action returns the most recently created
  cache."). Store 경로와 key는 action output이라 복원과 저장이 같은 규칙을 쓴다. 정확한 key 복원 여부는 summary의
  `pnpm_store_cache_hit`이다.
- Cache 저장은 `dev` push 전용 `.github/workflows/cache-warm.yml`만 한다. Pull request run은 복원만 한다. Pull request run은
  base branch의 cache를 복원할 수 있지만("If a workflow run is triggered for a pull request, it can also restore caches
  created in the base branch") pull request run이 만든 cache는 "can only be restored by re-runs of the pull request."
  (GitHub dependency caching)라, PR run이 저장한 entry는 다른 PR이 쓰지 못하고 한도만 채운다. `main` push run과 `main`이
  base인 승격 PR은 복원할 entry가 없어 store 없이 설치한다.
- `cache-warm.yml`은 cache key가 읽는 파일(key의 `hashFiles` 입력, test가 path filter와 대조)을 바꾼 `dev` push와 수동 실행에서
  돌고, 같은 ref의 run은 겹치지 않는다(ref를 넣은 `concurrency` group, `cancel-in-progress: false`. 다른 branch의 수동
  실행이 기다리는 `dev` run을 대신하지 않는다). Family마다 정확한 key가 이미 있으면 저장하지 않는다(key는 바꿀 수 없다:
  "You cannot change the contents of an existing cache. Instead, you can create a new cache with a new key."). pnpm
  store는 정확한 key만 복원하고 없으면 빈 store에서 설치해 저장하므로 저장된 store에는 그 lockfile의 package만 있다.
  Next·Web TypeScript는 `web` 행과 같은 명령·env·key로 build하고 저장한다.
- 저장 뒤 정리 job(`actions: write`는 이 job만)이 family마다 이번 run의 key만 남기고 `refs/heads/dev`의 앞 entry를 REST API로
  지운다. 한도 초과 때 GitHub가 마지막 접근 순으로 지우는 eviction("GitHub will save the new cache but will begin evicting
  caches until the total size is less than the repository limit.")에 맡기지 않는다. 정리는 그 run이 `dev`의 가장 최근
  cache-warm run일 때만 한다(REST workflow run 목록의 첫 run id와 비교). 옛 run의 재실행이나 뒤에 더 새 run이 기다리는 run은
  지우지 않고 그 정리를 더 새 run에 맡긴다. Cache key 입력을 바꾸지 않은 `dev` push는 run을 만들지 않으므로 정리를 막지
  않는다. 남길 entry가 목록에 없는 family는 지우지 않고, 목록을 읽은 뒤 이미 없어진 entry는 건너뛴다. 정리가 남긴 entry는
  7일 미접근 삭제("GitHub will remove any cache entries that have not been accessed in over 7 days.")가 지운다. 선택 규칙은
  `scripts/ci/performance/github-actions-cache-prune.mjs`와 그 test가 고정한다.
- Playwright browser binary는 cache하지 않는다("Caching browser binaries is not recommended, since the amount of time it
  takes to restore the cache is comparable to the time it takes to download the binaries."). browser profile 행(Web browser
  smoke·Web 화면 검사·백오피스 Web과 그 story 검사·`e2e`·`e2e-operations`)은 Chromium headless shell만
  받는다(`playwright install --with-deps --only-shell chromium`). Playwright config에 `channel`이 없고 쓰는
  `Desktop Chrome`·`Pixel 5` descriptor도 두지 않아 test가 headless shell로 돌기 때문이다("If you are
  only running tests in headless shell (i.e. the `channel` option is **not** specified)", "you can avoid downloading the
  full Chromium browser by passing `--only-shell` during installation."). `--with-deps`의 OS 의존 설치는 그대로이고, 설치
  step 시간의 큰 편차는 그 apt 받기에서 온다([Actions cache와 Nx affected evidence](../../evidence/ci/actions-cache-and-nx-affected-evidence.md)
  §6).
- Web TypeScript build-info는 architecture, lockfile, config, source-aware exact key와 config-compatible restore prefix를
  사용한다. 상대 경로만 포함하는 약 865KB 파일이며 stateful DB나 secret을 포함하지 않는다. API build-info는 hosted
  static stage를 줄이지 못해 cache하지 않는다.
- Web `.next/cache`는 `web` 행과 Web browser smoke 행이 `actions/cache/restore`로 복원하고 `next_build_cache_hit`을 summary에 남긴다. Key는
  OS/architecture, lockfile, Next/package/tsconfig toolchain으로 고정하고 source hash를 포함하지 않는다. Turbopack이 changed
  source를 invalidation하며, key 입력이 바뀐 `dev` push에서만 cache-warm이 새 entry를 만든다.
- Cache는 repository별 10GiB 경계와 7일 retention을 사용한다. 기대 상태는 `refs/heads/dev`에 family(pnpm store·Next·Web
  TypeScript)마다 entry 하나이고 PR ref entry가 0이다. Family를 별도로 측정하며, 80%부터 eviction churn 검토 신호로
  사용한다.
- Routine 성공 artifact는 downstream consumer가 없으면 업로드하지 않는다. Playwright report와 failure evidence는
  browser failure에서만 업로드하고 7일 안에 만료한다. 예외는 사람이 열어 보는 운영 기초 여정의 녹화로, `e2e-operations` 행이 통과해도
  업로드하고 7일 안에 만료한다([최상위 e2e](../../../e2e/README.md#ci-실행)). Cache와 달리 Actions artifact/Packages shared
  allowance에 포함된다.

Web standalone output은 약 54MiB uncompressed이고 `web` 행의 Sentry 검사와 browser smoke 행 둘이 쓴다. 한 행이 만든 build를 나머지가
받게 하면 production build(행마다 약 25초)는 줄지만 upload/download와 그 행을 기다리는 시간이 생긴다. 따라서 build artifact를
Actions storage로 전송하지 않고 행마다 자기 job의 workspace에서 만들어 바로 쓴다.

## Compiler와 runner 경계

Nest default TypeScript emit은 current local median 6.42s였고 configured ESM SWC는 1.59s였다. SWC output은 production
788 JS/source-map paths, decorator metadata, `dist/main.js`, health startup과 non-root Docker runtime을 보존한다. Default Nest
SWC의 CommonJS output, `dist/src` nesting, spec emit은 current ESM deployment와 호환되지 않아 사용하지 않는다. Current
compiler contract는 `apps/api/test/architecture/platform/api-build-compiler-boundary.spec.ts`가 고정한다.

Next 16은 Turbopack을 기본 bundler로 사용하고 repository에 Babel fallback config가 없다. Cross-run filesystem cache를
제거한 hosted A/B에서 production build가 cached 10s에서 cold 43s로 증가했으므로 cache는 retained decision이다. Build cache
flag를 별도로 강제하지 않고 current Next default/config compatibility를 lockfile upgrade 때 재검증한다.

Plan, Lifecycle gate, CI summary는 product compile을 수행하지 않으므로 official `ubuntu-slim` 1-core x64 runner를 사용한다.
Plan은 Nx graph와 task inputs에 필요한 root만 설치한다(root만 설치한 판의 task 목록·사유가 전체 설치 판과 같음). pnpm store는 복원하지 않는다.
1-core runner에서 workspace 전체 store(압축 약 365MB)를 복원하고 푸는 시간이 root package 406개를 받는 시간보다 길었다(store를
복원한 run의 옛 classify job 중앙값 104초 대 store 없이 설치한 run 45·65초, 받기 약 3초. [Actions cache와 Nx affected evidence](../../evidence/ci/actions-cache-and-nx-affected-evidence.md)
§3·§6). 설치에 pnpm bootstrap과 registry 요청(package 받기, pnpm의 lockfile supply-chain 검증)이 들어 job 15분, `Setup workspace` step
10분 상한을 둔다(governance job도 같은 step 상한, job 상한은 행 하나가 그 행의 target을 모두 도는 20분)
([setup timeout 트러블슈팅](../../development/troubleshooting/ci/repository-policy-pnpm-setup-timeout.md)).
Repository policy는 slim에서 docs/config feedback budget을 넘겨 standard x64 runner로 복구했고, profile job 다섯은 모두 standard
x64에서 돈다. Product arm64는 Prisma, SWC, Argon2, Playwright, Docker와 cache architecture parity를 증명하기
전에는 사용하지 않는다. Larger runner는 personal repository의 current owner surface가 아니며 cost-neutral evidence도 없어
사용하지 않는다.

## Web unit test environment 경계

Web unit tests는 전용 Web unit CI job의 한 Vitest process 안에서 두 project로 실행한다.

- Node-safe `.ts` tests: Node environment, DOM setup 없음
- `.tsx` tests와 명시적 `.dom.test.ts`: jsdom environment, `src/test-setup.ts` 적용
- Pool: repeated local correctness/timing을 통과한 `threads`; 고정 `maxWorkers`는 사용하지 않음

DOM 의존 TypeScript test는 suffix로 owner를 드러내며, `apps/web/test/contracts/web-vitest-project-ownership.test.mjs`가 test 파일마다
project 하나(두 project 모두 비어 있지 않음), Node project의 Testing Library exclusion, jsdom-only setup을 고정한다. 파일·case 수는
고정하지 않는다. Node/jsdom project를 각각 별도 GitHub
job이나 artifact로 나누지 않는다. Unit cohort 전체만 static/build/browser core와 병렬화한다.

Hosted Web-only evidence는 동일 221 files / 1,232 cases에서 Web unit 181s와 one-time rerun 184s를 기록했다. 이전 full-PR
stage provisional p50 267s 대비 각각 32.2%, 31.1% 감소했고 default first-attempt Web-only run은 12 rounded billed minutes로
그때의 Web-only 15-minute advisory 안에 있었다. 자연 발생 post-change sample이 추가되기 전에는 이 두 observation을 안정된 p50이나
p95로 승격하지 않는다.

## Web workflow DAG 경계

Web unit은 current Web job에서 가장 긴 독립 cohort였고 production build나 browser artifact를 소비하지 않는다. Hosted
evidence에서 unit만 별도 runner로 이동했을 때 workflow wall은 460s에서 286s로 줄었고 raw compute와 rounded billing은
bounded하게 증가했다. 상세 수치는 [CI baseline](../../evidence/ci/monorepo-ci-baseline.md)이 소유한다.

Static, build, Storybook build는 `web` 행에 남고 이 행은 browser 없이 static job에서 돈다. Storybook 화면 검사는 `web` 행의 나머지를 모두
합친 것보다 오래 걸려 행 셋으로 나누고, 행마다 runner 하나에서 Playwright worker 둘로 돌린다. 화면 검사 행은 `web` 행을 기다리지 않으려고
Storybook을 저마다 먼저 build한다. API integration도 행 셋이다.

그다음으로 PR CI의 끝을 정하던 긴 행 셋도 나눈다. Web browser smoke는 `ci:e2e:shard` 행 둘이 Playwright `--shard`로 반씩 돌고, 행마다 production
build를 먼저 한다. 백오피스 Web의 story 검사(`ci:storybook:check`)는 그 행의 나머지와 이어지지 않아 행을 따로 둔다. Cross-app e2e는 project가
`dependencies` 사슬로 이어져 `--shard`를 주면 첫 shard가 test를 모두 고르므로 `--shard`로 나누지 않는다. `e2e/playwright.config.ts`가 조각(회원 흐름,
게시·운영 여정)의 project 목록을 가지고, 행이 준 `DORMDURI_E2E_PART`로 조각 하나를 고른다. 어느 조각에도 들지 않거나 두 조각에 든 project가 있으면 config가 멈춘다. 나눈
까닭과 전후 측정은 [PR CI 행 shard evidence](../../evidence/ci/pr-ci-row-shards-evidence.md)가 소유한다.

`web` 행의 static/build를 더 나누는 구조, Web Node/jsdom project별 shard, `api` 행(unit·E2E·stress·build)의 추가 split, 별도
nested summary runner는 duplicated install과 job rounding 대비 추가 acceptance 근거가 없어 채택하지 않는다. `CI summary`가 plan 결과와 profile job 결과·행 수로 행의 failure나
cancellation을 fail-closed하게 판정한다.

## API integration database 경계

Integration spec은 UUID가 포함된 disposable schema를 생성하고 migration, runtime `DATABASE_URL`, app, truncate, cleanup을
해당 suite가 소유한다. `integration-db.ts`는 schema 생성 후 migration을 적용하고 `app close → DROP SCHEMA CASCADE` 순서로
정리한다. Local/full command는 이 process isolation을 이용해 worker 2를 사용한다.

Hosted runner에서는 같은 job의 worker 2가 CPU와 PostgreSQL resource를 공유해 frozen p50 대비 목표 개선율을 충족하지
못했다. CI는 Vitest `1/3`, `2/3`, `3/3` shard를 별도 runner와 PostgreSQL service에 배치하고 각 shard 내부를 worker 1로
유지한다. Vitest 기본 shard는 파일 경로 hash 순으로 파일 수만 나눠 실행 시간과 무관하므로("Vitest splits your test files, not
your test cases, into shards."), 세 shard는 CI shard job log의 파일별 시간 중앙값 표
(`apps/api/test/setup/integration-shard-durations.json`)로 가장 긴 파일부터 합이 작은 shard에 나눈다(`sequence.sequencer`,
파일마다 import 비용 1초를 더함). 표에 없는 새 spec은 Vitest 기본 배정이고 shard log가 그 이름을 한 줄로 알린다. 표에만 남은
지운 spec은 sequencer test가 거부한다. 2027-01-01 inventory 93 files / 975 tests는 29 files / 271 tests, 31 files / 342 tests, 33 files /
362 tests로 정확히 합쳐진다.
E2E/stress는 integration shard에 포함하지 않고 `api` 행에서 돌며, `CI summary`가 세 shard 행과 `api` 행이 든 db profile job 결과를
fail-closed로 판정한다.

처음 둘로 나눌 때 두 hosted 반복에서 느린 shard도 frozen integration p50 대비 acceptance를 넘었고 full-run job rounding 환산은
그때 baseline의 20% 증가 상한 안에 남았다. API-only run은 그때의 15-minute advisory를 넘었으므로 duplicated install/prepare와 artifact
reuse는 후속 DAG 최적화 대상이다. Timing과 cost 수치는
[CI baseline](../../evidence/ci/monorepo-ci-baseline.md)이 소유한다.

## Stage timing evidence

`scripts/ci/lanes/run-timed-command.mjs`는 install, schema, prepare, browser-install과 행의 target마다(`ci:lint`·`ci:test:unit`·`ci:build` 등) 실행하면서 `GITHUB_STEP_SUMMARY`에 시간과 성공 여부를 남긴다. 실패한 command의 exit code를 그대로 반환하므로 timing 수집이 gate 의미를 바꾸지 않는다.
Install 단계는 `.github/actions/setup-workspace`가 행 이름(`install-timing-scope`)으로 재고, 각 summary는 pnpm store의 정확한 key
복원 여부(`pnpm_store_cache_hit`)도 남긴다.

개선 전 비교 denominator는 [Monorepo CI baseline](../../evidence/ci/monorepo-ci-baseline.md)의 기준값 표와 Git 이력이
보존하고 fixture로 두지 않는다. Actions collector는 current checkout이 아니라 각 workflow run head commit의 dependency
input을 읽어 fingerprint를 생성한다. Image input은 `infra/tooling/image-inventory.json`과 그 inventory가 가리키는 owner 파일의 image
reference이므로 tag나 digest만 바뀐 image update도 fingerprint를 바꾼다. Report는 이 fingerprint로 표본을 묶고, exact input
hash, event, change surface가 다른 표본을 하나의 cohort로 합치지 않는다. 손으로 회전하는 측정 구간 fixture는 두지 않는다.

행 summary 단계(profile job의 행마다 행 이름 하나로, 이 순서):

- install(`.github/actions/setup-workspace`. 설치 없는 행은 이 단계가 없음)
- schema(CI DB schema가 필요한 target이 있는 행)
- prepare(행의 준비 명령마다: shared build, `api:prepare`, `backoffice-api:prepare`, `@repo/database` Prisma generate)
- browser-install(browser profile 행)
- 행의 target마다 그 target 이름(`scripts/ci/lanes/ci-targets.mjs` 표. 예: API 행은 `ci:lint`·`ci:typecheck`·`ci:test:unit`·
  `ci:test:e2e`·`ci:test:stress`·`ci:build`·`ci:schema-diff`·`ci:compose`, API integration shard 행은
  `ci:test:integration:shard`, Web 화면 검사 shard 행은 `ci:storybook:visual:shard`, Web browser smoke shard 행은
  `ci:e2e:shard`, 백오피스 story 행은 `ci:storybook:check`이고 이 세 시간에는 그 행이 먼저 만드는
  Storybook·production build도 든다). 행 밖 의존을 따로 돌린 단계는 그 task 이름(예: 백오피스 Web 행의 `backoffice-api:ci:build`)

각 행의 timing 절은 전체 시간과 pnpm store 복원 여부를 남기고, `web` 행과 Web browser smoke 행은 Next build cache
복원 여부(`next_build_cache_hit`)도 남긴다.

## Historical baseline과 performance budget

선택 실행 도입 전에는 모든 PR이 API·Web workflow를 함께 실행했다. 2026-08-06에 수집한 최근 merged PR 10개의 wall p50은
5m 50s였고, 당시 API job은 unit test만 실행했다. 같은 시기에 API CI가 integration·E2E·stress까지 실행하게 되면서 full
fan-out의 critical path가 API·Web job으로 바뀌었다. 개선 전 표본, 단계별 p50/p95, 개선별 전후 측정은
[Monorepo CI restructuring evidence](../../evidence/ci/monorepo-ci-restructuring-evidence.md)와
[CI baseline](../../evidence/ci/monorepo-ci-baseline.md)이 소유한다. 아래 budget은 분류별 성공 run이 쌓인 뒤 판정하며,
개선 전 표본만으로 목표 달성을 주장하지 않는다. 분류는 plan이 고른 행의 영역으로 정한다. 그래서 API test가 읽는 문서만 바꿔 API
target을 고른 run은 Docs-only가 아니라 API-only로 센다.

Rollout budget:

| 분류                | p95 목표 |
| ------------------- | -------: |
| Web-only            |  5m 이하 |
| API-only            |  5m 이하 |
| Shared/root fan-out |  8m 이하 |
| Docs-only           |  3m 이하 |
| Agent workflow      |  8m 이하 |

Job-rounded billed-minute advisory budget:

| 분류                |                       p95 budget |
| ------------------- | -------------------------------: |
| Full/shared fan-out |                      156 minutes |
| API-only            | 표본이 모일 때까지 판정하지 않음 |
| Web-only            | 표본이 모일 때까지 판정하지 않음 |
| Infra-only          | 표본이 모일 때까지 판정하지 않음 |
| Docs/config/tooling |                        6 minutes |
| Agent workflow      |                       14 minutes |

Full/shared fan-out 값은 p95 표본이 아니라 아래 행·profile 구조의 상한과 같은 값, 곧 모든 행을 돈 PR run 세 번의 중앙값 +10%다.
성능 보고서는 이 값을 여러 run의 p95와 견주므로 중앙값이 상한 안이어도 초과로 적을 수 있고, 그 표시는 CI를 막지 않는다. 숫자가 없는
세 분류는 보고서가 읽는 fixture에서도 `null`이라 표본 부족으로 적힌다.

Product 영역이 없는 PR(Docs-only, Docs/config/tooling, Agent workflow)은 plan, governance job의 repository policy·repository
tools·agent workflow 행, CI summary를 실행한다(pull request에서는 Lifecycle gate도). project 안 code(agent test `scripts/ci/agents/**`,
`scripts/ci/**` 같은 도구 project)를 바꾸면 project graph 경계 검사만 든 static `e2e` 행이, project 설정(`package.json`·`project.json`)을
바꾸면 그 project를 image workspace closure에 둔 app의 Dockerfile workspace 검사(그 app 행)와 infra 행(`infra-tests`·`infra-checks`)이,
infra가 읽는 문서·설정(`renovate.json` 등)이나 infra 구성 요소가 import하는 도구 project(예: `scripts/artifacts`)의 test 밖
파일을 바꾸면 그 infra 행이 더해진다. 행 선택이 비슷하므로 Agent workflow 분류는 변경
경로로 고른다: agent 지침·adapter·script·test·host 설정을 바꾼 PR이다. 성능 collector의 surface는 영역 기준이라 이 셋을
`docs-config-tooling-only`로 묶는다. 그래서 Agent workflow 예산은 collector의 advisory budget fixture에 두지 않고 분류별 표본으로
판정한다. 옛 선의 agent-only 표본 14개는 [CI baseline](../../evidence/ci/monorepo-ci-baseline.md)이, classify store 복원을 뺀 뒤의
옛 job 그래프 표본(classify·Agent workflow gate 몫)과 새 job 그래프 표본은
[Actions cache와 Nx affected evidence](../../evidence/ci/actions-cache-and-nx-affected-evidence.md) §6·§7이 가진다. 위 Agent
workflow 값(wall 8m, job 분 올림 합 14분)은 새 job 그래프(plan, governance 행과 위에서 더해지는 행, Lifecycle gate, CI
summary)에서 Agent workflow PR 표본 16 run의 nearest-rank p95(wall 477s, 분 올림 합 14분)를 분 단위로 올린 회귀 방지선이고, 이 wall은
run 생성부터 마지막 job 끝까지다. 표본은 바꾼 경로에 product 영역(`apps/`·`packages/`·`e2e/`·`infra/`·`nx.json`·`pnpm-*`)이 없는 PR
run 가운데 문서만 바꾼 run을 뺀 것이고, 분류되지 않은 경로 때문에 모든 행을 돈 fail-open run과 일부 job만 다시 돈 재실행 attempt는
넣지 않는다. 16 run의 중앙값은 wall 288s·분 올림 합 12분이다. 문서만 바꾼 4 run을 더한 product 영역 없는 PR 20 run(p95 376s·14분)의
중앙값(265s·11.5분)은 옛 job 그래프(classify, Repository policy gate, Agent workflow gate)의 같은 모양 표본 셋 중앙값(279s·14분)보다
짧다. 그 전 선(wall 6m, 분 올림 합 13분)은 새 job 그래프 표본 3 run의 최댓값이었고, 옛 선(wall 4m, 분 올림 합 7분)은 옛 job 그래프의
agent-only 표본 14개 p95였으며 그 wall은 첫 job 시작부터 마지막 job 끝까지였다. Agent workflow 행 자체의 길이는 이 선이 아니라 긴
agent test 파일을 둘씩 나누고 PR에서도 파일을 4개씩 돌려 줄인다. 전후 실측은
[CI change classification evidence](../../evidence/ci/ci-change-classification-evidence.md) §6에 있다.

Docs-only wall(3m)과 Docs/config/tooling 분(6분)은 바꾼 경로가 모두 `docs/`인 PR 표본 4 run(wall 125~141s, 분 올림 합 모두
6분)의 최댓값을 분 단위로 올린 값이다. 새 job 그래프에서는 문서만 바꾼 PR도 plan, governance 세 행, Lifecycle gate, CI summary의
6 job을 돌고 job마다 1분 이상으로 올림되므로 분 올림 합이 6분보다 작아지지 않는다. Collector의 advisory budget fixture
`docs-config-tooling-only`도 같은 값(wall p95 180초, 분 올림 합 p95 6분)이다. 그 cohort에는 영역 기준으로 Agent workflow PR도 들어가
이 값을 넘을 수 있고, 그 PR은 위 Agent workflow 값으로 판정한다.

Runner minutes도 함께 본다. Job split으로 wall time이 줄어도 total runner minutes가 증가하면 자동 채택하지 않는다. 행·profile 구조의
상한은 모든 행을 돈 PR run 표본 3 run 이상의 job 분 올림 합 중앙값 156분이다. 앱 연결 e2e, 백오피스 story 검사, 회원 Web 브라우저 검사를
나눈 22행 구성에서 모든 행이 성공하고 행의 runner 대기가 30초 이하인 세 번의 중앙값 142분의 +10%이고, 표본은
[PR CI 행 shard evidence](../../evidence/ci/pr-ci-row-shards-evidence.md) §9에 있다.
`dev` push 전체 실행의 job 분은 PR run 상한과 따로 적는다. 표본과 산출 근거는 `docs/evidence/ci/`에 유지한다.

비용 budget은 초기에는 advisory다. 지금 저장소는 public이라 표준 GitHub-hosted runner 사용은 무료다. PR별 list-price
estimate는 private 전환 뒤 비용을 미리 보는 값이고, 표준 Linux 2-core `$0.006/min`·1-core `$0.002/min`(2026-11-01 공식 문서
기준)으로 포함 사용량 할인 전 gross estimate에만 사용한다. Private 전환 전 확인 항목은
[Remote repository settings](../../development/github/remote-repository-settings.md#비공개-전환-전-확인)가 소유한다. 표본 5개
전에는 p50, 10개 전에는 p95를 게시하지 않는다. 실제 discount/net은 별도 Plan-Read credential을 child process에만 주입하는
`pnpm github:account:evidence`의 allowlisted 결과와 owner Billing UI/CSV가 일치할 때만 비용 ledger에 반영한다. PR별
list-price estimate와 account-level discount/net은 서로 다른 책임이므로 합산하거나 대체하지 않는다.

## Verification과 revisit trigger

- `pnpm ci:performance:collect`는 run identity, changed paths, plan 행과 관측 행·영역, stage, cache, tests, artifact, retry/waste와
  list-price gross estimate를 `.artifacts/tools/ci-performance/`에 저장한다.
- `pnpm ci:performance:resources`는 cache family와 artifact/Packages visibility를 별도 snapshot으로 수집한다.
- `pnpm ci:performance:report`는 dependency fingerprint가 같은 자연 발생 PR만 cohort 통계로 집계한다.
- `pnpm github:account:evidence`는 billing token을 daily gh와 분리하고 account usage·repository resource의 sanitized
  snapshot만 `.artifacts/tools/github/`에 기록한다. 지금 유효한 billing token이 없어 쓸 때 새로 만든다
  ([GitHub authentication and operator access](../../development/github/authentication-and-operator-access.md#billing과-임시-권한)).
- Concurrent contributor, p95 budget 초과, cache 80% 이상 churn, test inventory drift 또는 default-branch
  검증 공백, `dev` 전체 실행의 누락 행이 관측되면 target inputs·ruleset·job graph를 재검토한다. 두 PR이 합쳐져 `dev`가 깨진
  실패는 작은 수정 PR로 고치고, strict up-to-date를 다시 켜는 자동 조건으로 삼지 않는다.
- Repository 분리는 독립 release/data/ownership boundary가 실제로 생겼을 때, Turborepo/remote cache는 native 개선 후에도
  대표 narrow PR에서 비용을 포함한 추가 이득이 남을 때만 재검토한다.

## Branch protection 적용

Profile job은 plan에 따라 `skipped`되거나 matrix 행 이름이 PR마다 달라지므로 개별 job이 아니라 `CI summary` 하나를 required
check로 사용한다.

- `dev-integration-gate`: exact `dev`, PR 필수, conversation resolution, linear history, squash only, `CI summary`, force
  push/deletion 차단.
- `main-release-gate`: default `main`, PR 필수, conversation resolution, merge commit only, `CI summary`, force push/deletion
  차단.
- Strict up-to-date는 `dev`와 `main` 모두 끈다. `dev`에서는 2026-11-01에 켰다가 2026-12-27에 껐다(Owner). `dev`는 Renovate 자동
  merge와 사람 PR로 자주 움직여, 켜 두면 PR이 merge를 기다리는 동안 `dev`를 받고 CI를 다시 돌리는 일이 잦다. 끄기 전 한 주에 그런 PR
  CI가 103번 돌았지만 두 PR이 합쳐져 깨진 것을 잡은 일은 0건이었다. 끈 뒤에는 PR CI가 검사한 base와 merge 시점의 `dev`가 다른 조합을
  merge 전에 required check로 막지 않는다. 사람 PR은 merge 직전에 PR head 뒤로 `dev`에 들어온 commit을 보고 겹칠 때만 `dev`를
  받는다([PR과 merge](../../development/github/branch-and-pr-strategy.md#pr과-merge) 7). Renovate PR의 GitHub 자동
  merge(`platformAutomerge`)는 뒤처진 branch도 merge한다([자동 merge 경계](./dependency-automation.md#자동-merge-경계)). 남는 조합 실패는
  `dev` push 전체 실행이 merge 뒤에 찾고, 작은 수정 PR로 고친다([`dev` push CI
  실패](../../development/github/branch-and-pr-strategy.md#dev-push-ci-실패)). 근거와 수치는
  [`dev` up-to-date gate evidence](../../evidence/ci/dev-up-to-date-gate-evidence.md)가 소유한다. `main`은 `dev`→`main` 승격
  PR만 받으므로 끈다.

Check 이름이나 workflow/job 이름을 변경할 때 ruleset과 이 문서를 함께 갱신한다. Ruleset의 required check를 빼거나 바꾸는
동안에는 열린 Renovate PR에 걸린 GitHub 자동 merge를 먼저 끈다. GitHub 자동 merge는 required check만 기다리기 때문이다
([자동 merge 멈춤](../../development/github/dependency-updates.md#자동-merge-멈춤)). Repository setting mutation은 tracked
source merge로 완료됐다고 주장하지 않고 `remote-repository-settings.md`의 read-only evidence로 확인한다.

## 변경 시 검증

```bash
node --test scripts/ci/{lanes,performance,contracts,product,lifecycle}/*.test.mjs
pnpm api:check
pnpm api:test:ci
pnpm api:build
pnpm web:check
pnpm web:e2e
```

변경 범위에 맞는 targeted command를 먼저 실행하고, workflow·plan·target inputs 변경은 repo policy tests와 app별 full gate로 마감한다. Alias 제거 시에는 package scripts, README, workflow, runbook callsite를 함께 검색한다.
