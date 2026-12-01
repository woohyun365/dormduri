# Actions cache 경계와 Nx affected lane evidence

> **Audience:** 사람 대상 portfolio·onboarding·engineering discussion. 규칙의 owner가 아닙니다. Job graph·cache 경계·runner
> 결정은 [Monorepo CI architecture](../../architecture/platform/monorepo-ci.md), 경로별 lane은
> [CI surface ownership](../../development/ci/ci-surface-ownership.md), setup 상한의 장애 기록은
> [setup timeout 트러블슈팅](../../development/troubleshooting/ci/repository-policy-pnpm-setup-timeout.md)이 소유합니다.

2026-11-30~12-01에 두 단계로 바꾼 CI 기록입니다. 첫째는 lane job의 pnpm·Node 설정, store 복원, 설치를 공통 composite
action(`.github/actions/setup-workspace`)으로 모으고 cache 저장을 `dev` push 전용 workflow(`cache-warm.yml`)로만 옮긴
변경입니다(#1066, merge `faab707d`, 이슈 #795·#1065). 둘째는 product lane을 경로 접두 규칙 대신 Nx project graph의 affected
project로 고르고, 최상위 `e2e/` workspace의 browser 실행을 PR CI의 `Cross-app e2e` job으로 둔 변경입니다(#1070, 이슈 #1068).

## 1. 문제와 관측

- Cache 한도: 2026-11-30 Actions cache 목록은 48 entry, 10.22GiB로 저장소 한도 10GiB를 넘었습니다. 47개가 PR ref
  (`refs/pull/<n>/merge`)이고 1개가 `refs/heads/main`(Next)이었습니다. family는 pnpm store 19개 6.12GiB, Next 15개 4.10GiB,
  Web tsc 14개 0.00GiB, PR ref는 13개이고 한 PR(#1025)이 11개를 가졌습니다.
- 복원 실패: 사람 PR 3 run·Renovate PR 3 run의 pnpm lane job 55개 가운데 pnpm store 복원 hit 6, miss 49였습니다. Web gate 5회는
  Next build cache 정확 key hit 0, Web tsc 복원 0이었습니다.
- Lane 과다 선택: 분류기는 project 경로 접두로 product lane을 골랐고 lockfile은 모든 product lane을 켰습니다. lockfile만 바꾼
  Renovate PR #987(`9ed2d7f0`)은 web·api·backoffice·shared 넷을 켰지만, 해석이 바뀐 의존을 따라가면 affected project는 api와
  app 넷에 implicit 의존하는 e2e뿐이었습니다.
- Cross-app 흐름: 여러 app·DB를 잇는 최상위 `e2e/` spec은 CI에서 Web gate 안 정적 검사만 돌았고 browser 실행은 local에서만
  했습니다.

## 2. 측정 방법과 재현 명령

| 신호                     | 방법                                                                                                                                                                                                                                                                        |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cache 목록               | `gh api --paginate 'repos/woohyun365/dormduri/actions/caches?per_page=100'`을 ref와 key 접두(family)로 셉니다                                                                                                                                                               |
| Job·step 초              | `gh api repos/woohyun365/dormduri/actions/runs/<run>/jobs`(재실행은 `.../attempts/<n>/jobs`)의 step `started_at`·`completed_at` 차이                                                                                                                                        |
| pnpm store 복원          | run log의 `Cache restored from key`·`Cache hit for restore-key` 줄. before는 setup-node의 `node-cache-…-pnpm` key, after는 setup action의 `…-pnpm-store-<lockfile hash>` key이고 restore-key 줄이 있으면 접두 복원입니다                                                    |
| setup 초                 | before는 `Setup pnpm`·`Setup Node.js`·`Install dependencies`·`Post Setup Node.js`·`Post Setup pnpm` 합, after는 `Setup workspace`·`Post Setup workspace` 합. pnpm을 설치하는 lane job만 셉니다                                                                              |
| Web gate                 | `Web static checks`·`Web production build` step 초와 job summary의 `next_build_cache_hit`, Web tsc 복원 줄                                                                                                                                                                  |
| cache-warm 비용          | `gh run list --workflow cache-warm.yml`의 run마다 job 초                                                                                                                                                                                                                    |
| Lane 전후                | 같은 commit 범위(`X^..X`)에 바꾸기 전 분류기(경로 규칙)와 바꾼 분류기(경로 규칙 + `nx show projects --affected`)를 적용합니다. dev first-parent 최근 40 commit과 lockfile만 바꾼 commit, 파일 하나만 바꾼 probe commit을 씁니다                                             |
| Run job 분·wall          | run(재실행은 attempt)마다 job 초 합과 job마다 분 올림한 합을 셉니다. Wall은 `Classify changed surfaces` 시작부터 마지막 job 끝까지입니다(lane job과 CI summary가 모두 classify 뒤에 돕니다)                                                                                 |
| Product lane job 분 전망 | Lane 전후와 같은 dev first-parent 40 commit(`dc8bbfbb`부터)마다 두 분류기가 고른 product lane의 lane별 job 분을 더한 추정입니다. Lane별 분은 공통 action 뒤 표본 가운데 product lane 넷이 모두 돈 5 run의 lane job 초 합 중앙값, e2e는 `Cross-app e2e` job 3회 중앙값입니다 |

## 3. Baseline

공통 setup action 전(2026-11-30, 사람 PR run `46384776365`·`46356662556`·`46335166487`, Renovate PR run `46394563329`·
`46394531124`·`46370466204`):

| 신호                            | 값                                     |
| ------------------------------- | -------------------------------------- |
| pnpm lane job                   | 55, 복원 hit 6·miss 49                 |
| setup 초(job당)                 | 중앙값 20s, 평균 21.1s, 6 run 합 1159s |
| Web static checks(Web gate 5회) | 81·52·65·67·79s, 중앙값 67s            |
| Web production build            | 45·29·35·39·44s, 중앙값 39s            |
| Next 정확 hit·Web tsc 복원      | 0/5·0/5                                |
| Classify job(설치 없음)         | 20~47s, 중앙값 29s(아래 주)            |

Classify job은 Nx 전까지 설치 없이 Node만 설정했으므로 공통 action 전후 차이가 없어, 위 6 run과 공통 action 뒤 Nx 전 PR 7 run을
합친 13 run으로 셉니다.

## 4. 원인

- Cache: 저장이 PR run의 post step(setup-node cache, Next `actions/cache`, Web tsc save)에서 일어났습니다. PR run이 만든 entry는
  그 PR의 재실행만 복원할 수 있어 다른 PR이 쓰지 못하고 한도만 채웠고, 한도를 넘은 동안 마지막 접근 순 삭제가 base branch
  entry도 지웠습니다.
- Lane: 경로 접두는 파일이 어느 디렉터리에 있는지만 보고 project 사이 의존과 lockfile에서 실제로 바뀐 의존을 보지 않습니다.

## 5. 대안과 기각

- setup-node 자동 cache를 두고 PR 저장만 끄기: setup-node 저장은 post step(`post-if: success()`)이라 lane job에서 저장만 끌 수
  없습니다.
- 저장 ref를 `main`·`dev` 둘로: `main` push는 승격 때만이고 PR base는 `dev`라 `main` entry는 승격 PR 말고는 복원되지 않습니다.
- GitHub eviction에 맡기기: 한도를 넘은 동안 base branch entry도 지워지고 저장·삭제가 반복됩니다.
- 분류기 경로 규칙을 더 잘게 나누기: lockfile 안에서 바뀐 의존을 project까지 따라가려면 lockfile을 해석해 project graph를 다시
  만들어야 하고, 그것이 Nx `projectsAffectedByDependencyUpdates: "auto"`가 하는 일입니다. Nx framework plugin·Nx Cloud·remote
  cache는 쓰지 않습니다.
- Classify job만 store 복원 끄기: Classify 첫 시도 취소(§6) 뒤 검토했지만, 원인이 문서로 남은 pnpm bootstrap 지연과 맞고 복원을
  끄면 registry에서 받는 package가 63개에서 406개로 늘어 기각했습니다. 대신 Repository policy gate와 같은 setup 상한을 둡니다.

## 6. 개선별 전후 측정

### 공통 setup action과 `dev` 전용 저장

| 신호                      | after                                                                                                               |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Cache 목록(2026-12-01)    | 4 entry, 0.75GiB: `refs/heads/dev` pnpm·Next·Web tsc 각 1, `refs/heads/main` Next 1(공통 action 전 entry), PR ref 0 |
| 앞 `dev` entry 정리       | `70aa8e46` push의 cache-warm run이 앞 `dev` entry 3개(584,885,662 bytes)를 지움(`deleted_entries: 3`)               |
| pnpm store 복원           | 사람 PR 2 run(`46464353920`·`46467982237`) 20/20 정확 key, Renovate PR 5 run 40 job 정확 10·접두 30, miss 0         |
| setup 초(job당)           | 사람 중앙값 20.0s·평균 21.8s, Renovate 중앙값 20.0s·평균 21.0s(before 20s·21.1s)                                    |
| Web gate(lockfile 그대로) | 사람 PR 2회 static 38·42s, build 5·5s, Next 정확 hit 2/2, Web tsc 복원 2/2                                          |
| Web gate(lockfile 바뀜)   | Renovate PR 3회 static 56·64·65s, build 7·6·33s, Next 정확 hit 1/3                                                  |
| cache-warm 비용           | `dev` push 3번 가운데 path filter로 2 run, job 초 합 240s(warm 127·99s, 정리 8·6s)                                  |

- 복원 miss는 0이 됐지만 job당 setup 초는 줄지 않았습니다. Workspace 전체 store(329MB)를 받아 푸는 시간이 registry에서 바로
  설치하던 시간과 비슷합니다.
- 줄어든 것은 Web gate입니다. run마다 (before 중앙값 static 67s − run static) + (before 중앙값 build 39s − run build)로 세면
  lockfile이 그대로인 사람 PR 2회는 63·59초, lockfile이 바뀐 Renovate PR 3회는 43·36·8초입니다.
- 같은 기간 자연 발생 PR run 5회의 Web 절감 합은 209초, #1070 classify 실패 재실행을 넣으면 241초로 cache-warm 240초와 같거나
  작습니다(표본을 얻으려고 같은 commit을 다시 돌린 2회는 뺐습니다). Cache 목록을 한도 안으로 되돌린 것이 주된 효과이고, Owner는
  지금 구조를 두고 `dev` push가 쌓인 뒤 다시 재기로 했습니다(§7).

### Nx affected lane

| 대상(product lane)          | 바꾸기 전 분류기                       | 바꾼 분류기                                                               |
| --------------------------- | -------------------------------------- | ------------------------------------------------------------------------- |
| #987 lockfile만(`9ed2d7f0`) | product lane web·api·backoffice·shared | product lane api·e2e                                                      |
| `apps/web` 파일 하나        | web                                    | web·e2e                                                                   |
| `packages/shared` 파일 하나 | api·backoffice·shared·web(4)           | api·backoffice·e2e·shared·web(5)                                          |
| dev 최근 40 commit          | -                                      | lane이 빠진 commit 12·더해진 commit 28, Nx 실패 0, formatting 범위 차이 0 |

- 40 commit에서 더해진 lane은 e2e 28·infra 2, 빠진 lane은 api 10·backoffice 6·shared 7·web 2입니다.
- 빠진 lane마다 그 lane이 그 diff를 읽지 않는 이유를 분류해 미분류 0입니다. e2e는 app을 바꾸면 cross-app 흐름을 다시 검사하려고
  더해지고, infra는 옮긴 infra 계약 spec이 읽는 project 밖 파일이 켭니다.
- importers가 그대로인 transitive-only lockfile 변경(`scheduler` 판만 바꾼 probe)도 Nx가 의존 project를 affected로 고르고,
  CI처럼 root만 설치한 tree의 project graph와 affected 결과가 전체 설치와 같았습니다.

### Cross-app e2e job과 product lane job 분

PR #1070 run `46487703844` attempt 2·3·4(같은 commit 재실행):

| attempt |  job | Setup workspace | Chromium 설치 | browser run | Playwright       | retry |
| ------: | ---: | --------------: | ------------: | ----------: | ---------------- | ----: |
|       2 | 328s |             26s |           40s |        204s | 48 passed (3.4m) |     0 |
|       3 | 246s |             26s |           15s |        157s | 48 passed (2.6m) |     0 |
|       4 | 257s |             23s |           41s |        142s | 48 passed (2.4m) |     0 |

- 사용자 Web은 dev server라 첫 compile이 test timeout(45초)을 먹는지 봤습니다. dev server 시작부터 첫 test까지 29·22·18초,
  가장 긴 test 13.0초로 timeout에 걸린 test는 없습니다.
- Product lane job 분 전망(§2 방법, e2e가 도는 commit 28): 바꾸기 전 699.0분, 바꾼 뒤 666.0분(−33.0, −4.7%)이고 손익 분기는
  e2e job 5.46분입니다. Lane별 분은 web 7.30·api 9.72·backoffice 6.07·shared 0.68·e2e 4.28분입니다.
- Classify job은 Nx graph를 읽으려고 run마다 중앙값 27초에서 78초로 51초 늘어(공통 action 뒤 표본 7 run 대 #1070 3회) 40
  commit이면 +34.0분이고, product lane과 합치면 +1.0분입니다. 분 올림으로는 classify가 run마다 1분에서 2분입니다. Owner는 이
  값으로 지금 조건대로 채택했습니다.

### Run 단위 job 분과 wall

Nx affected 전 값은 공통 action 뒤 표본이고, 바꾼 판은 #1070 자체 run입니다.

| 표본                  | run                                                                   | job 시간 합                | 분 올림 합       | wall                 | classify        |
| --------------------- | --------------------------------------------------------------------- | -------------------------- | ---------------- | -------------------- | --------------- |
| 사람 PR(Nx 전)        | `46464353920`·`46467982237`                                           | 30.8·33.4분                | 39·42분          | 312·352s             | 20·20s          |
| Renovate PR(Nx 전)    | `46420974301`·`46451919837`·`46469408451`·`46533358085`·`46533329498` | 32.5·19.4·18.6·32.0·33.5분 | 41·25·24·39·42분 | 400·299·355·378·399s | 21·27·29·28·32s |
| #1070(Nx affected 판) | `46487703844` attempt 2·3·4                                           | 41.2·38.1·39.0분           | 50·47·48분       | 451·412·484s         | 78·65·113s      |

- Renovate PR 가운데 observability image 두 run(`46451919837`·`46469408451`)은 바꾸기 전 분류기가 Web·Shared·Backoffice
  lane을 고르지 않아 그 job이 건너뛰어졌고(job 10개), Repository policy gate와 Infrastructure static gate는 실패했습니다.
- Wall은 classify job, 가장 긴 job, CI summary를 차례로 이은 길이에 job 시작 대기 3~9초를 더한 값입니다. #1070의 가장 긴 job은 Web gate 329~365초로 Nx 전
  product lane 넷이 모두 돈 5 run의 가장 긴 job 282~371초와 비슷하고, Cross-app e2e job(246~328초)은 그보다 짧아 wall을
  늘리지 않았습니다. Classify가 20~32초에서 65~113초로 늘어 그 차이만큼 wall이 늘고(#1070 412~484초 대 Nx 전 사람 PR
  312~352초), 가장 긴 job의 run 편차가 더해집니다.
- 실패 job만 다시 돌린 attempt 2는 Lifecycle gate가 앞 attempt 시각을 가져, 첫 job 시작부터 세면 wall이 1,301초가 됩니다.

### Classify job

- 바꾼 classify는 Nx graph를 읽으려고 root만 설치합니다(406 package). 같은 commit 3회 65·78·113s(store 복원 17~30s, 설치 13~32s,
  Nx affected 5~9s)로 바꾸기 전 중앙값 29s보다 길고, 1-core `ubuntu-slim` runner라 분 단가는 standard runner보다 낮습니다.
- 첫 시도(attempt 1)는 job 상한 5분에서 `Setup workspace`가 7분 51초 뒤 취소되고 뒤 step이 모두 skipped였습니다(job log 없음).
  local 1-core Linux container에서 같은 tree의 root만 cold 설치는 12초였습니다. Repository policy gate가 겪은 pnpm bootstrap 지연과
  같은 경계로 보고 job 15분(single-CPU runner 상한)·`Setup workspace` step 10분 상한을 뒀습니다.

## 7. 한계와 재측정 조건

- 표본이 작습니다. 공통 action after는 사람 PR 2 run·Renovate PR 5 run이고, Cross-app e2e는 같은 commit의 재실행 3회입니다.
  p50·p95는 게시하지 않습니다.
- Nx affected의 after(merge 뒤 같은 종류 PR의 job 분·wall)는 이 기록 시점에 표본 0/3입니다. merge 뒤 사람 PR·Renovate PR
  run을 §6 run 단위 표의 Nx 전 값과 같은 방법으로 비교합니다. PR마다 켜지는 lane이 달라 바뀐 경로가 비슷한 run끼리 맞댑니다.
- Product lane job 분 전망은 lane별 중앙값을 더한 추정이고, 실제 run의 cache 상태·runner 편차를 반영하지 않습니다. #1070 run은
  모든 lane을 켠 한 PR의 같은 commit 재실행이라 wall 비교도 참고값입니다.
- cache-warm 대 Web gate 절감 비교는 `dev` push 3번 구간입니다. `dev` push가 쌓이면 같은 방법(cache-warm run job 초 합 대
  Web gate가 돈 PR run의 절감 합, 표본용 재실행 제외)으로 다시 세고, 비용이 계속 크면 store family별 저장을 다시 판단합니다.
- Classify job 첫 시도가 멈춘 구간은 log가 없어 확정하지 못했습니다. 상한을 둔 뒤에도 `Setup workspace`가 10분에 걸리면
  troubleshooting 문서의 진단 순서로 bootstrap·설치 단계를 나눕니다.
- Classify 증가분은 product lane이 없는 PR(agent workflow·문서)에도 붙습니다. 그런 PR의 회귀 방지선(wall p95 4m, 기록 당시
  3m 32s, job 분 올림 합 7분, [Monorepo CI architecture](../../architecture/platform/monorepo-ci.md))을 중앙값 +51초·분 올림
  +1분이 넘길 수 있습니다. Owner는 classify 단축 후속까지 이 초과를 받아들였고, merge 뒤 agent-only PR 표본으로 실제 초과를
  잽니다.

- Remote cache 판단 입력: lane job은 Nx task가 아니라 각 job의 명령을 그대로 돌리므로 Nx local·remote cache가 줄일 task가
  없습니다. 이번 이득은 affected로 lane을 고르는 데서만 나왔고 product lane job 분 전망은 −4.7%, classify 증가분을 더하면 40 commit에 +1.0분입니다.
  Remote cache를 켜려면 lane 명령을 Nx task로 옮기는 변경이 먼저 필요하고, 이 측정은 그 이득을 재지 않습니다.

## 8. Interview evidence map

| 질문                                       | 근거 절 |
| ------------------------------------------ | ------- |
| 어떤 문제를 어떤 수치로 확인했는가         | §1, §3  |
| 원인을 어떻게 좁혔는가                     | §2, §4  |
| 왜 다른 방법을 쓰지 않았는가               | §5      |
| 개선 효과를 어떻게 검증하는가              | §2, §6  |
| 효과가 예상에 못 미친 것을 어떻게 다뤘는가 | §6      |
| 측정 중 생긴 장애를 어떻게 다뤘는가        | §5, §6  |
| 측정의 한계와 다시 측정할 조건은 무엇인가  | §7      |
