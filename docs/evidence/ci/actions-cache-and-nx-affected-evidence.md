# Actions cache 경계와 Nx affected lane evidence

> **Audience:** 사람 대상 portfolio·onboarding·engineering discussion. 규칙의 owner가 아닙니다. Job graph·cache 경계·runner
> 결정은 [Monorepo CI architecture](../../architecture/platform/monorepo-ci.md), 경로별 lane은
> [CI surface ownership](../../development/ci/ci-surface-ownership.md), setup 상한의 장애 기록은
> [setup timeout 트러블슈팅](../../development/troubleshooting/ci/repository-policy-pnpm-setup-timeout.md)이 소유합니다.

2026-11-30~12-02에 세 단계로 바꾼 CI 기록입니다. 첫째는 lane job의 pnpm·Node 설정, store 복원, 설치를 공통 composite
action(`.github/actions/setup-workspace`)으로 모으고 cache 저장을 `dev` push 전용 workflow(`cache-warm.yml`)로만 옮긴
변경입니다(#1066, merge `faab707d`, 이슈 #795·#1065). 둘째는 product lane을 경로 접두 규칙 대신 Nx project graph의 affected
project로 고르고, 최상위 `e2e/` workspace의 browser 실행을 PR CI의 `Cross-app e2e` job으로 둔 변경입니다(#1070, 이슈 #1068).
셋째는 Nx affected 뒤 길어진 classify job의 pnpm store 복원을 빼고, browser 설치를 Chromium headless shell로 줄이고, API
integration 두 shard를 CI 실행 시간 표로 나눈 변경입니다(#1089, 이슈 #1088). §6·§7은 그 뒤 lane workflow 넷과 분류기의 lane 규칙을
지우고 plan job이 Nx task 단위 affected와 target inputs로 행을 골라 자원 profile matrix job 다섯에서 돌리며, `dev` push마다 전체
실행이 선택 누락을 보고하게 한 변경(#1114, 이슈 #1106) 전후의 job 분·wall과, 그 뒤 모인 좁은 제품 PR(API만·Web만)·Docs-only·product
영역 없는 PR 표본도 적습니다. 그 변경의 설계 결정, 기각한 대안과 예산 값은
[Monorepo CI architecture](../../architecture/platform/monorepo-ci.md)가 소유합니다.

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
- Nx affected 뒤 시간(2026-12-01~02 PR run 16개): classify job은 전체 store를 복원한 성공 run 12개 중앙값 104s로, 모든 lane이
  그만큼 늦게 시작했습니다. API integration 두 shard의 step은 중앙값 195.5s·109s(12 run)로 한쪽이 lane 끝을 정했습니다.
  Browser 설치 step은 세 job 중앙값 19~20.5s였지만 apt 구간이 30초를 넘은 job 9개가 69~388s였습니다.

## 2. 측정 방법과 재현 명령

| 신호                     | 방법                                                                                                                                                                                                                                                                                    |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cache 목록               | `gh api --paginate 'repos/woohyun365/dormduri/actions/caches?per_page=100'`을 ref와 key 접두(family)로 셉니다                                                                                                                                                                           |
| Job·step 초              | `gh api repos/woohyun365/dormduri/actions/runs/<run>/jobs`(재실행은 `.../attempts/<n>/jobs`)의 step `started_at`·`completed_at` 차이                                                                                                                                                    |
| pnpm store 복원          | run log의 `Cache restored from key`·`Cache hit for restore-key` 줄. before는 setup-node의 `node-cache-…-pnpm` key, after는 setup action의 `…-pnpm-store-<lockfile hash>` key이고 restore-key 줄이 있으면 접두 복원입니다                                                                |
| setup 초                 | before는 `Setup pnpm`·`Setup Node.js`·`Install dependencies`·`Post Setup Node.js`·`Post Setup pnpm` 합, after는 `Setup workspace`·`Post Setup workspace` 합. pnpm을 설치하는 lane job만 셉니다                                                                                          |
| Web gate                 | `Web static checks`·`Web production build` step 초와 job summary의 `next_build_cache_hit`, Web tsc 복원 줄                                                                                                                                                                              |
| cache-warm 비용          | `gh run list --workflow cache-warm.yml`의 run마다 job 초                                                                                                                                                                                                                                |
| Lane 전후                | 같은 commit 범위(`X^..X`)에 바꾸기 전 분류기(경로 규칙)와 바꾼 분류기(경로 규칙 + `nx show projects --affected`)를 적용합니다. dev first-parent 최근 40 commit과 lockfile만 바꾼 commit, 파일 하나만 바꾼 probe commit을 씁니다                                                         |
| Run job 분·wall          | run(재실행은 attempt)마다 job 초 합과 job마다 분 올림한 합을 셉니다. Wall은 `Classify changed surfaces` 시작부터 마지막 job 끝까지입니다(lane job과 CI summary가 모두 classify 뒤에 돕니다)                                                                                             |
| Run 생성 기준 wall·행    | §6 #1089 뒤 merge 표본·task 단위 행 표의 wall은 run(재실행은 그 attempt) `created_at`부터 마지막 job 끝까지이고, 옛 그래프 run에서는 위 행보다 3~6초 깁니다. 행은 `Plan CI rows`·`Lifecycle gate`·`CI summary` 밖에서 돈 job(plan이 고른 matrix 행)입니다                               |
| Product lane job 분 전망 | Lane 전후와 같은 dev first-parent 40 commit(`dc8bbfbb`부터)마다 두 분류기가 고른 product lane의 lane별 job 분을 더한 추정입니다. Lane별 분은 공통 action 뒤 표본 가운데 product lane 넷이 모두 돈 5 run의 lane job 초 합 중앙값, e2e는 `Cross-app e2e` job 3회 중앙값입니다             |
| Classify 구성            | classify job log 시각으로 `Setup workspace`를 pnpm 설치, Node 설정, store 복원(받기·풀기), root 설치로 나눕니다. root 설치는 pnpm supply-chain 검증 초(`entries in`), `Lockfile is up to date`부터 `Progress: ... done` 줄까지(받기·연결)와 그 줄의 `downloaded` 수, `Done in` 초입니다 |
| Browser 설치             | `Install Playwright Chromium` step 초와 job log의 apt 구간(`Installing dependencies...`부터 첫 `Downloading` 줄까지)·browser 받기 구간(첫 `Downloading`부터 마지막 `downloaded to` 줄까지), 받은 browser 이름, 설치 뒤 Playwright 단계의 `passed`·`flaky` 줄                            |
| API integration shard    | 두 shard job의 `API integration tests` step 초와 Vitest 파일별 `✓ <file> (<n> tests) <ms>ms` 줄(file·case 수)                                                                                                                                                                           |
| 좁은 제품 PR 모양        | run head의 바꾼 경로(`compare/dev...<head>`)가 `apps/api/`·`apps/web/` 아래만이면 API만·Web만(예산 분류는 행 영역)입니다. `docs/`가 섞이면 plan 선택(`nx affected --files`)에 전체·`apps/` 경로를 넣어, 전체 행이 plan 행과 같고 `docs/`가 product 영역 행을 더하지 않은 run만 셉니다   |
| 표본 제외·p95            | Renovate PR run(Renovate 갱신을 모은 catch-up PR 포함), 실패·취소 run, 일부 job 재실행 attempt는 뺍니다. p95는 표본 10개 이상의 nearest-rank입니다                                                                                                                                      |
| 표본 모양                | Product 영역 없는 PR은 바꾼 경로에 `apps/`·`packages/`·`e2e/`·`infra/`·`nx.json`·`pnpm-*`가 없는 fail-open 밖 run입니다. 그 가운데 바꾼 경로가 모두 `docs/`이면 Docs-only, 나머지(이 표본은 모두 agent·도구 script를 바꿈)는 Agent workflow PR입니다                                    |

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

Classify store 복원 빼기·browser headless shell·shard 실행 시간 배정 전(Nx affected 뒤 PR run 16개, 2026-12-01T02:59Z~
12-02T01:37Z, 사람·agent·Renovate·승격 PR. 실패 1 run은 classify가 setup 10분 상한에 걸림):

| 신호                                    | 값                                                                                                                 |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Classify job(store 복원, 성공 12 run)   | 중앙값 104s(60~160), `Setup workspace` 84s(47~131)                                                                 |
| 그 구성 중앙값                          | store 복원 28.15s(풀기 22.6s), root 설치 17.25s(supply-chain 검증 11.35s, 받기·연결 1.1s), pnpm 7.75s, Node 21.05s |
| Classify job(store miss, 승격 PR 2 run) | 45·65s, root 설치 15.8·19.5s(받기·연결 2.7~3.9s, `downloaded 406`)                                                 |
| Browser 설치 step                       | Web 13 run 중앙값 19s(14~388), Cross-app e2e 13 run 20s(15~324), 백오피스 Web 8 run 20.5s(14~243)                  |
| Browser 받기 구간                       | 중앙값 Web 7.2s, Cross-app e2e 8.3s, 백오피스 Web 7.15s(Chrome for Testing·FFmpeg·headless shell)                  |
| API integration step                    | shard 1 중앙값 195.5s(158~253), shard 2 109s(82~135), 차이 90s(26~133), 12 run. file 17·16, case 149·117           |

## 4. 원인

- Cache: 저장이 PR run의 post step(setup-node cache, Next `actions/cache`, Web tsc save)에서 일어났습니다. PR run이 만든 entry는
  그 PR의 재실행만 복원할 수 있어 다른 PR이 쓰지 못하고 한도만 채웠고, 한도를 넘은 동안 마지막 접근 순 삭제가 base branch
  entry도 지웠습니다.
- Lane: 경로 접두는 파일이 어느 디렉터리에 있는지만 보고 project 사이 의존과 lockfile에서 실제로 바뀐 의존을 보지 않습니다.
- Classify(Nx affected 뒤): 1-core `ubuntu-slim`에서 workspace 전체 store(압축 약 365MB)를 받아 푸는 데 중앙값 28초가 들지만,
  root만 설치하는 classify가 그 store로 아낀 것은 받기·연결 약 2초(store 없이 2.7~3.9s, 복원 뒤 1.1s)입니다. supply-chain
  검증은 store와 무관하게 registry에 요청합니다.
- Browser: Playwright config에 `channel`이 없어 test는 headless shell로 도는데, 설치 명령은 쓰지 않는 Chrome for Testing도
  받았습니다. Step 편차는 `--with-deps`의 apt 받기 구간에서 왔습니다.
- Shard: Vitest 기본 shard는 파일 경로 hash 순으로 파일 수만 나눠, 실행 시간과 무관하게 긴 파일이 한쪽에 몰렸습니다.

## 5. 대안과 기각

- setup-node 자동 cache를 두고 PR 저장만 끄기: setup-node 저장은 post step(`post-if: success()`)이라 lane job에서 저장만 끌 수
  없습니다.
- 저장 ref를 `main`·`dev` 둘로: `main` push는 승격 때만이고 PR base는 `dev`라 `main` entry는 승격 PR 말고는 복원되지 않습니다.
- GitHub eviction에 맡기기: 한도를 넘은 동안 base branch entry도 지워지고 저장·삭제가 반복됩니다.
- 분류기 경로 규칙을 더 잘게 나누기: lockfile 안에서 바뀐 의존을 project까지 따라가려면 lockfile을 해석해 project graph를 다시
  만들어야 하고, 그것이 Nx `projectsAffectedByDependencyUpdates: "auto"`가 하는 일입니다. Nx framework plugin·Nx Cloud·remote
  cache는 쓰지 않습니다.
- Classify job만 store 복원 끄기: #1070 때 Classify 첫 시도 취소(§6) 뒤 검토했지만, 원인이 문서로 남은 pnpm bootstrap 지연과
  맞고 복원을 끄면 registry에서 받는 package가 63개에서 406개로 늘어 기각했습니다. 대신 Repository policy gate와 같은 setup
  상한을 뒀습니다. #1089에서 Nx affected 뒤 run을 재니 복원·풀기(중앙값 28.15s)가 받기·연결 차이(약 2초)보다 커 복원을
  뺐습니다(§3, §6).
- Classify용 root store를 따로 저장: root만 설치한 store는 압축 54.5MB·풀린 183.4MB이고 1 CPU container에서 풀기 0.7s, 그
  store로 다시 설치 2.5s였습니다. 이득이 받기·연결 2.7~3.9s와 비슷한데 cache-warm 저장 단계·새 cache family·정리 module
  변경이 붙어 쓰지 않았습니다.
- Classify를 standard runner로: store 복원 없이 classify가 줄면 분 단가가 더 높은 runner로 옮기지 않습니다.
- Browser binary cache: Playwright 문서가 비권장합니다(복원 시간이 받기와 비슷). Playwright container image는 job의 OS·apt
  환경이 바뀌는 변경이라 이번에 재지 않았습니다.
- Integration shard 셋 이상: shard마다 설치·prepare·PostgreSQL service가 되풀이돼 job 분이 늘어납니다. 두 shard를 실행 시간
  표로 고르게 나눴습니다. 2026-12-27에는 통합 test가 87파일로 늘었고, 화면 검사만 나누면 이 행들이 가장 자주 PR CI의 끝을 정한다고 계산되어
  셋으로 늘렸습니다([PR CI 행 shard evidence](./pr-ci-row-shards-evidence.md)).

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

| 표본                        | run                                                                           | job 시간 합                | 분 올림 합       | wall                 | classify        |
| --------------------------- | ----------------------------------------------------------------------------- | -------------------------- | ---------------- | -------------------- | --------------- |
| 사람 PR(Nx 전)              | `46464353920`·`46467982237`                                                   | 30.8·33.4분                | 39·42분          | 312·352s             | 20·20s          |
| Renovate PR(Nx 전)          | `46420974301`·`46451919837`·`46469408451`·`46533358085`·`46533329498`         | 32.5·19.4·18.6·32.0·33.5분 | 41·25·24·39·42분 | 400·299·355·378·399s | 21·27·29·28·32s |
| #1070(Nx affected 판)       | `46487703844` attempt 2·3·4                                                   | 41.2·38.1·39.0분           | 50·47·48분       | 451·412·484s         | 78·65·113s      |
| 사람 PR(Nx affected 뒤)     | `46578541798`(#1073, API·Infra 경로)·`46610485945`(#1078, lockfile로 전 lane) | 19.6·39.5분                | 25·47분          | 341·506s             | 81·160s         |
| Renovate PR(Nx affected 뒤) | `46565235927`(#903, 배포 생성본 불일치 실패)                                  | 18.4분                     | 24분             | 328s                 | 67s             |

- Renovate PR 가운데 observability image 두 run(`46451919837`·`46469408451`)은 바꾸기 전 분류기가 Web·Shared·Backoffice
  lane을 고르지 않아 그 job이 건너뛰어졌고(job 10개), Repository policy gate와 Infrastructure static gate는 실패했습니다.
- Wall은 classify job, 가장 긴 job, CI summary를 차례로 이은 길이에 job 시작 대기 3~9초를 더한 값입니다. #1070의 가장 긴 job은 Web gate 329~365초로 Nx 전
  product lane 넷이 모두 돈 5 run의 가장 긴 job 282~371초와 비슷하고, Cross-app e2e job(246~328초)은 그보다 짧아 wall을
  늘리지 않았습니다. Classify가 20~32초에서 65~113초로 늘어 그 차이만큼 wall이 늘고(#1070 412~484초 대 Nx 전 사람 PR
  312~352초), 가장 긴 job의 run 편차가 더해집니다.
- 실패 job만 다시 돌린 attempt 2는 Lifecycle gate가 앞 attempt 시각을 가져, 첫 job 시작부터 세면 wall이 1,301초가 됩니다.
- Nx affected 뒤(merge 뒤 같은 종류 PR) 표본은 사람 PR 2·Renovate PR 1입니다. API·Infra 경로만 바꾼 #1073은 job 10개로 Nx 전
  사람 PR(job 시간 합 30.8·33.4분)보다 짧고, lockfile로 전 lane을 켠 #1078은 #1070 재실행(38.1~41.2분)과 비슷합니다. 두 run
  모두 classify가 81·160초로 Nx 전 20~32초보다 길었고, 이것이 아래 classify store 복원 빼기의 입력입니다.

### Classify job

- 바꾼 classify는 Nx graph를 읽으려고 root만 설치합니다(406 package). 같은 commit 3회 65·78·113s(store 복원 17~30s, 설치 13~32s,
  Nx affected 5~9s)로 바꾸기 전 중앙값 29s보다 길고, 1-core `ubuntu-slim` runner라 분 단가는 standard runner보다 낮습니다.
- 첫 시도(attempt 1)는 job 상한 5분에서 `Setup workspace`가 7분 51초 뒤 취소되고 뒤 step이 모두 skipped였습니다(job log 없음).
  local 1-core Linux container에서 같은 tree의 root만 cold 설치는 12초였습니다. Repository policy gate가 겪은 pnpm bootstrap 지연과
  같은 경계로 보고 job 15분(single-CPU runner 상한)·`Setup workspace` step 10분 상한을 뒀습니다.

### Classify store 복원 빼기·browser headless shell·shard 실행 시간 배정

PR #1089 run `46808726277` attempt 1·2·3(같은 commit 재실행, 모두 전 lane 16 job 성공). before는 §3의 Nx affected 뒤 표본입니다.

| 신호                 | before                                                    | after(attempt 1·2·3, 표본 3/5)                                      |
| -------------------- | --------------------------------------------------------- | ------------------------------------------------------------------- |
| Classify job         | 중앙값 104s(store 복원 성공 12 run)                       | 58·89·63s                                                           |
| `Setup workspace`    | 중앙값 84s                                                | 40·57·42s                                                           |
| Root 설치            | 17.25s(받기·연결 1.1s)                                    | 17.6·18.7·17.4s(받기·연결 5.4·5.3·3.8s, `downloaded 406`)           |
| Browser 설치 step    | 중앙값 Web 19s·Cross-app e2e 20s·백오피스 Web 20.5s       | Web 12·189·14s, Cross-app e2e 19·12·10s, 백오피스 Web 136·31·188s   |
| Browser 받기 구간    | 중앙값 7.2·8.3·7.15s                                      | Web 3.2·3.8·2.9s, Cross-app e2e 3.9·3·2.4s, 백오피스 Web 3.2·2.8·3s |
| 받은 browser         | Chrome for Testing·FFmpeg·headless shell                  | headless shell·FFmpeg                                               |
| Browser 통과 case    | Web 150·68, Cross-app e2e 48, 백오피스 Web 135·13         | 세 run 모두 같음                                                    |
| API integration step | 중앙값 195.5·109s, 차이 90s(26~133)                       | 163·172s, 191·197s, 198·103s, 차이 9·6·95s                          |
| Shard file·case      | 17·16 file, 149·117 case                                  | 14·19 file, 94·172 case(합 33 file·266 case)                        |
| 전 lane run job 분   | 시간 합 중앙값 39.85분, 분 올림 합 47분, wall 502s(8 run) | 39.9·43.8·39.2분, 47·52·47분, wall 411·581·468s                     |

after는 표본 3/5라 p50을 게시하지 않고 run별 값을 적습니다.

- Classify는 세 run 모두 before 중앙값 104s보다 짧았습니다. Store 복원·풀기가 빠지고 받기·연결은 1.1s에서 3.8~5.4s로
  늘었으며, supply-chain 검증(10.3·12.3·10s)은 복원과 무관하게 남습니다.
- Browser 받기 구간은 세 job 모두 7~8초에서 2.4~3.9초로 줄었고 통과 case 수는 같습니다. Step 초는 apt 구간이 정합니다. Web
  attempt 2(apt 184.7s)와 백오피스 Web attempt 1·3(apt 133.1·185.1s)이 느린 apt run이라 백오피스 Web step은 세 run 가운데
  둘이 before 중앙값보다 깁니다. `--only-shell`이 바꾸는 것은 받기 구간뿐이라, browser 설치 전후는 받기 구간과 통과 case 수로
  판정하고 step 초는 apt 편차를 표시해 기록합니다(Owner 결정).
- Shard 차이는 before 중앙값 90s에서 9·6·95s가 됐습니다. Attempt 3은 shard 2 runner가 같은 19 file을 85.3s에 끝내(attempt
  1·2는 152.3·170.5s) 차이가 95s였습니다. 파일 시간은 표 중앙값으로 나눠도 runner마다 크게 다르고, before의 두 shard 파일 시간
  합도 226.1~340.1s였습니다.
- Lane 끝을 정하는 느린 shard는 before shard 1 step 중앙값 195.5s·job 중앙값 252s(12 run)에서 after step 172·197·198s, job
  233·258·251s였고 두 shard job 합은 458·504·412s였습니다. 표본 3/5이고 attempt 2는 바꾸지 않은 job도 길어, API lane 끝이
  줄었는지는 아직 판정하지 않습니다(§7).
- Job 분 올림 합은 47·52·47분(before 중앙값 47분)입니다. Attempt 2는 이 PR이 바꾸지 않은 job도 길었습니다(API core gate
  242s, Agent workflow gate 245s, before 중앙값 195.5·205s).

### #1089 뒤 merge 표본

#1089 merge 뒤 옛 job 그래프(classify, lane job, Agent workflow gate)의 PR run입니다. 아래 두 표의 wall은 run 생성부터 마지막 job
끝까지입니다(§2 run 생성 기준 wall).

| 표본                 | run                                                     | job 시간 합           | 분 올림 합    | wall               |
| -------------------- | ------------------------------------------------------- | --------------------- | ------------- | ------------------ |
| 전 lane PR(16 job)   | `46929502397`·`47041444085`·`47049029404`·`47050603561` | 38.1·40.0·38.8·50.8분 | 47·49·47·59분 | 404·465·426·1,062s |
| product lane 없는 PR | `47039725163`(#1099)·`47058833486`·`47068083511`(#1103) | 10.4·9.5·5.7분        | 14·14·8분     | 333·278·279s       |

- 전 lane 넷은 사람 PR 둘(#1095·#1101)과 `dev`→`main` 승격 PR 둘(#1100·#1102)의 run이고, Renovate PR run은 넣지 않았습니다. 분
  올림 합 중앙값은 48분으로 #1089 전 8 run(47분)과 비슷합니다. 1,062s run은 Backoffice Web gate가 980s였습니다.
- Product lane 없는 셋은 모두 Agent workflow 회귀 방지선(wall 4m, 분 올림 합 7분)을 넘었습니다. 옛 선은 첫 job 시작부터 잰 wall의
  p95이고 이 표의 wall은 그보다 3초 길지만, 그 차이를 빼도 셋 모두 넘습니다. 가장 긴 job은 셋 다 Agent workflow
  gate(262·204·217s)였고 classify가 59·62·49s였으며, #1099와 #1103 첫 run은 infra lane 둘도 돌았습니다. Owner가 2026-12-03에 이
  초과를 받아들였고, 선은 새 job 그래프 표본으로 다시 썼습니다(아래 task 단위 행 표).

### Task 단위 행과 profile matrix

#1114 뒤 새 job 그래프(plan, profile matrix 행, Lifecycle gate, CI summary)의 run입니다. 행은 plan이 고른 matrix 행이고 plan job과
Lifecycle gate, CI summary는 세지 않습니다.

| 표본                                  | run                                                     |    행 | plan job   | job 시간 합      | 분 올림 합             | wall                  |
| ------------------------------------- | ------------------------------------------------------- | ----: | ---------- | ---------------- | ---------------------- | --------------------- |
| 전 행 PR(#1114 같은 head 재실행)      | `47385927496` attempt 1·2·3                             |    14 | 56·264·51s | 44.7·47.7·44.2분 | 51·55·50분             | 576·738·502s          |
| merge 뒤 전 행 PR(8 run, 아래)        | 아래 bullet                                             |    14 | 46~76s     | 39.9~43.8분      | 47~51분(중앙값 49.5분) | 406~565s(중앙값 466s) |
| 전 행 PR(2026-12-06~, 9 run, 아래)    | 아래 bullet                                             |    14 | 44~77s     | 38.5~49.3분      | 45~58분(중앙값 49분)   | 406~625s(중앙값 481s) |
| `dev` push 전체 실행(merge 뒤 첫 run) | `47393439195`                                           |    14 | 72s        | 41.5분           | 49분                   | 443s                  |
| product lane 없는 PR                  | `47523981292`·`47524582443`(#1128)·`47536625105`(#1132) | 4·4·3 | 65·48·49s  | 8.7·6.2·3.6분    | 13·9·6분               | 357·240·129s          |
| product 영역 없는 PR(20 run, 아래)    | 아래 bullet                                             |   3~6 | 44~126s    | 3.5~9.8분        | 6~14분(중앙값 11.5분)  | 125~477s(중앙값 265s) |
| Agent workflow PR(16 run, 아래)       | 아래 bullet                                             |   4~6 | 44~126s    | 6.2~9.8분        | 9~14분(중앙값 12분)    | 226~477s(중앙값 288s) |
| Docs-only PR(#1132 네 head)           | `47536625105`·`47537204483`·`47539963061`·`47540868535` |     3 | 46~50s     | 3.5~3.7분        | 6·6·6·6분              | 129·141·125·127s      |
| Web만 PR(#1188)                       | `48199923167`                                           |     5 | 79s        | 14.7분           | 18분                   | 423s                  |
| API만 PR(#1186)                       | `48121480740`                                           |     7 | 61s        | 23.3분           | 28분                   | 404s                  |
| API·docs PR(#1177, 참고)              | `47989741921`                                           |     8 | 47s        | 24.3분           | 30분                   | 380s                  |

- #1114 같은 head 재실행 셋의 분 올림 합 중앙값 51분과 merge 뒤 전 행 PR 8 run의 중앙값 49.5분은 #1089 뒤 전 lane 표본 중앙값
  48분보다 3분·1.5분 크고, 그때의 행·profile 구조 상한 52분([Monorepo CI architecture](../../architecture/platform/monorepo-ci.md))
  안입니다. 재실행 셋 모두 가장 긴 job은 Web browser 행(475·443·416s)이었고, attempt 2는 plan job이 264s로 길어 wall이
  738s였습니다.
- Merge 뒤 전 행 PR 8 run(분 올림 합·wall)은 #1118 `47439580683`(48분·427s), #1121
  `47499099993`(49분·435s)·`47500692509`(50분·406s), #1127 `47518844264`(50분·505s), `dev`→`main` 승격 PR #1124
  `47511694072`(51분·565s)·`47520451461`(49분·552s)·`47525014084`(47분·496s)·`47526319675`(50분·419s)입니다. 2026-12-05(UTC)까지
  14행을 모두 돈 성공 run이고, #1089 뒤 전 lane 표본처럼 Renovate PR run과 취소·실패 run은 넣지 않았습니다. 가장 긴 job은 모두 Web
  browser 행(319~480s)입니다.
- `dev` push 전체 실행은 실패한 한 행(API integration 2/2, 간헐 실패)을 누락 0·`dev` 실패 1로 나눴고, 실패 job 재실행이
  통과했습니다. 전체 실행의 분 올림 합 49분은 `dev` merge마다 더해집니다.
- Product lane 없는 PR 가운데 agent code를 바꾼 #1128은 governance profile의 repository policy·repository tools·agent workflow
  행과 project graph 경계 검사만 든 static `e2e` 행을 돌았고 가장 긴 job은 agent workflow 행(259·168s)입니다. 문서만 바꾼 #1132는
  governance 세 행만 돌았고 가장 긴 job은 repository policy 행(58s)입니다. 세 run의 중앙값은 wall 240s·분 올림 합 9분으로 #1089 뒤
  같은 모양 셋(279s·14분)보다 짧습니다. Agent workflow 회귀 방지선은 이 세 run의 최댓값을 올린 wall 6m·분 올림 합 13분으로 다시
  썼고, 표본이 모인 뒤 아래 Agent workflow PR 16 run의 p95로 다시 썼습니다.
- 2026-12-06(UTC)부터 2026-12-09까지 14행을 모두 돈 성공 PR run 9개(분 올림 합·wall)는 `dev`→`main` 승격 PR #1146
  `47620298776`(49분·553s), #1148 `47624471077`(48분·519s), #1152 `47639051672`(45분·480s), #1155 `47652184163`(47분·406s), #1165
  `47729185516`(48분·457s), #1163 `47730467597`(52분·481s), #1170 `47826790584`(51분·453s)·`47829147454`(49분·505s), #1181
  `48081642706`(58분·625s)입니다. #1170 두 run은 Nx input이 없는 계획 root(`.plans/`) 아래 `README.md` 넷 때문에 plan이 fail-open으로
  모든 행을 골랐습니다. 앞 8 run과 같은 기준으로 Renovate PR run(Renovate 갱신을 모은 catch-up PR #1143 포함), 실패 run(#1163·#1178 첫 run), 일부
  job만 다시 돈 재실행 attempt는 넣지 않았습니다. 가장 긴 job은 #1181의 Cross-app e2e 행(516s) 밖에는 모두 Web browser 행(334~482s)입니다.
- Merge 뒤 전 행 PR 17 run(앞 8 run과 위 9 run)의 분 올림 합 중앙값은 49분(45~58분, 17 run 가운데 16이 52분 이하, nearest-rank
  p95 58분)이고 wall 중앙값은 481s입니다. #1089 뒤 전 lane 표본 중앙값 48분보다 1분(+2%) 크고 그때의 행·profile 구조 상한 52분 안이며,
  Owner가 2026-12-09에 이 증가를 받아들였습니다.
- 좁은 제품 PR은 run head의 바꾼 경로로 고릅니다(§2 좁은 제품 PR 모양). Web만 #1188 `48199923167`(18분·423s)은 13 파일이 모두
  `apps/web/` 아래이고 Web·Web unit·Cross-app e2e·Infra tests·Infrastructure checks 다섯 행을 돌았습니다. 바꾼 route 파일이 infra
  target이 읽는 Web ingress 입력(`webIngressSources`)이라 infra 두 행이 골라졌고, 가장 긴 job은 Cross-app e2e 행(286s)입니다. API만
  #1186 `48121480740`(28분·404s)은 `apps/api/` 11 파일과 `docs/` 1 파일을 바꿨습니다. `apps/` 파일만으로 고른 행(API, API
  integration 두 shard, Cross-app e2e, Repository policy, Agent workflow)은 product 행이 CI와 같고 docs 파일은 Repository tools 행(59s,
  분 올림 1분) 하나만 더해, API만 표본으로 셉니다(docs 몫을 빼면 6행·27분). #1177 `47989741921`(30분·380s)은 `docs/` 세 파일이
  Infra tests·Repository tools 행을 더해 참고값이고, `apps/` 파일만이면 6행·27분입니다. S6 전 옛 job 그래프 기간(2026-11-25~12-04
  merge 사람 PR 43개, 그 가운데 #1089 뒤 10개)에는 같은 모양 PR이 없어 S6 전 값은 없습니다.
- Docs-only 표본은 바꾼 경로가 모두 `docs/`인 #1132의 네 head run입니다(그 뒤 2026-12-09까지 문서만 바꾼 PR은 없음). Governance 세
  행만 돌아 분 올림 합은 모두 6분, wall은 125~141s였고 가장 긴 job은 Repository policy 행(52~59s)입니다. Owner가 2026-12-09에
  Docs-only wall 목표를 3m, Docs/config/tooling 분 예산을 6분으로 다시 정했습니다(표본 최댓값을 분 단위로 올림,
  [Monorepo CI architecture](../../architecture/platform/monorepo-ci.md)).
- Product 영역 없는 PR 표본은 #1128 두 run, #1132 네 run과 그 뒤 2026-12-09까지 agent·도구 PR 14 run이고, 14 run(분 올림 합·wall)은
  #1133 `47541079729`(12분·315s)·`47548431205`(14분·348s)·`47549064647`(12분·292s), #1135 `47547363565`(13분·350s)·`47549788653`(14분·477s),
  #1144 `47617761927`(11분·230s), #1150 `47632458068`(10분·246s)·`47633889076`(11분·262s), #1158 `47658535517`(11분·268s)·
  `47663669972`(12분·376s)·`47664838267`(10분·237s), #1175 `47942750283`(12분·292s), #1176 `47953034269`(13분·284s)·`47970843856`(12분·226s)입니다.
  바꾼 경로에 product 영역이 없지만 fail-open으로 모든 행을 돈 #1170 두 run은 넣지 않았습니다. 14 run 가운데 9 run은 그 run의
  plan이 static infra 두 행을 더 고른 6행입니다. 지금 tree의 파일별 행 선택으로 보면 #1133·#1144·#1175는 infra 구성 요소가 import하는
  도구 project 파일이나 `renovate.json`, #1135는 infra가 읽는 `docs/README.md`, #1176은 infra가 읽는 Dockerfile이 그 두 행을
  고릅니다. 14 run의 가장 긴 job은 모두 agent workflow 행(152~274s)입니다.
  20 run의 중앙값은 wall 265s·분 올림 합 11.5분으로 #1089 뒤 같은 모양 셋(279s·14분)보다 짧고,
  nearest-rank p95는 wall 376s·분 올림 합 14분입니다. 문서만 바꾼 4 run을 뺀 Agent workflow PR 16 run(#1128 둘과 위 14 run)은
  중앙값 wall 288s·분 올림 합 12분, p95 wall 477s(#1135 `47549788653`)·분 올림 합 14분입니다. Agent workflow 분류는 바꾼 경로로
  고르고 문서만 바꾼 PR은 Docs-only 선으로 보므로, Owner가 2026-12-09에 Agent workflow 회귀 방지선을 이 16 run p95를 분 단위로
  올린 wall 8m·분 올림 합 14분으로 다시 썼습니다.

## 7. 한계와 재측정 조건

- 표본이 작습니다. 공통 action after는 사람 PR 2 run·Renovate PR 5 run이고, Cross-app e2e는 같은 commit의 재실행 3회입니다.
  p50·p95는 게시하지 않습니다.
- Classify store 복원 빼기·browser headless shell·shard 배정의 after는 한 PR의 같은 commit 재실행 3회(표본 3/5)입니다. product
  lane 없는 PR(agent workflow·문서)의 wall·job 분은 merge 뒤 표본으로 보고, 회귀 방지선을 넘으면 classify 몫과 Agent workflow gate
  몫을 나눠 판정합니다. #1089 뒤 셋은 선을 넘었고, 가장 긴 job은 Agent workflow gate(204~262s), classify는 49~62s였습니다(§6 #1089
  뒤 merge 표본). Agent workflow gate job은 2026-12-01~02 PR run 15개에서 138~261초였습니다. 전 lane PR run이 merge 뒤 5개 모이면
  classify, 느린 shard의 step·job과 API lane 끝을 같은 방법으로 다시 잽니다.
- Browser 설치 전후는 `--only-shell`이 바꾸는 받기 구간과 통과 case 수로 판정합니다. Step 초는 apt 받기 편차가 받기 구간
  감소(약 4초)보다 커 기록만 합니다.
- Shard 실행 시간 표는 CI shard log 12 run의 파일별 중앙값입니다. 새 spec은 기본 배정이라 빠지지 않지만, spec이 늘거나 바뀌어
  차이가 다시 벌어지면 `pnpm --dir apps/api test:integration:durations`로 표를 다시 씁니다. Local 확인에서 shard 2 첫 실행의
  DB 연결 timeout 1건은 새 DB 재실행에서 통과했고, CI 세 run에서는 재현되지 않았습니다.
- Nx affected의 after(merge 뒤 같은 종류 PR의 job 분·wall)는 사람 PR 2·Renovate PR 1입니다(§6 run 단위 표). PR마다 켜지는
  lane이 달라 바뀐 경로가 비슷한 run끼리만 맞대고, Renovate 표본은 실패 run 하나라 성공 run과 같은 값으로 보지 않습니다.
  agent-only 표본은 그때 0이었고 #1089 뒤 셋입니다(§6 #1089 뒤 merge 표본).
- Product lane job 분 전망은 lane별 중앙값을 더한 추정이고, 실제 run의 cache 상태·runner 편차를 반영하지 않습니다. #1070 run은
  모든 lane을 켠 한 PR의 같은 commit 재실행이라 wall 비교도 참고값입니다.
- cache-warm 대 Web gate 절감 비교는 `dev` push 3번 구간입니다. `dev` push가 쌓이면 같은 방법(cache-warm run job 초 합 대
  Web gate가 돈 PR run의 절감 합, 표본용 재실행 제외)으로 다시 세고, 비용이 계속 크면 store family별 저장을 다시 판단합니다.
- Classify job 첫 시도가 멈춘 구간은 log가 없어 확정하지 못했습니다. 상한을 둔 뒤에도 `Setup workspace`가 10분에 걸리면
  troubleshooting 문서의 진단 순서로 bootstrap·설치 단계를 나눕니다.
- Classify 증가분은 product lane이 없는 PR(agent workflow·문서)에도 붙습니다. 그런 PR의 회귀 방지선(wall p95 4m, 기록 당시
  3m 32s, job 분 올림 합 7분, [Monorepo CI architecture](../../architecture/platform/monorepo-ci.md))을 중앙값 +51초·분 올림
  +1분이 넘길 수 있습니다. Owner는 classify 단축 후속까지 이 초과를 받아들였고, merge 뒤 agent-only PR 표본으로 실제 초과를
  잽니다. 그 단축 후속이 #1089(§6 classify store 복원 빼기)이고, 그 뒤 판정은 이 절의 둘째 bullet을 따릅니다.

- 새 job 그래프의 전 행 PR 표본은 #1114 같은 head 재실행 셋과 merge 뒤 PR 17 run, product 영역 없는 PR 표본은 20 run, Docs-only
  표본은 한 PR(#1132)의 네 run입니다. 3 run 이상 표본의 중앙값은 판정 규칙(3 run 이상 중앙값 비교)의 값이고, 분포 p50·p95는 그
  모양의 표본이 5개·10개 모인 뒤에만 적습니다(merge 뒤 전 행 PR, product 영역 없는 PR과 그 가운데 Agent workflow PR의 p95). 전 행 PR 중앙값이 #1089 뒤 전 lane
  중앙값보다 1분 큰 것은 Owner가 받아들였습니다(§6).
- 좁은 제품 PR은 Web만·API만 한 run씩이라 p50·p95를 적지 않습니다. 이 모양(§2 좁은 제품 PR 모양)은 S6 측정 표본을 바꾼 경로로
  고른 것이고, 예산 분류는 [Monorepo CI architecture](../../architecture/platform/monorepo-ci.md)대로 plan이 고른 행의 영역입니다.
  API만 #1186은 행 영역이 API(와 e2e·governance)라 API-only이고 wall 목표(5m)와 분 예산(15분)을 넘지만, 표본 1개라 판정하지
  않습니다. Web만 #1188은 Web 파일이 infra 두 행도 골라 행 영역이 web·infra이므로 Full/shared fan-out(wall 8m·분 30분)으로 세고 그
  안입니다. 그 모양의 표본이 5개·10개 모이면 같은 방법으로 다시 재고, 예산은 행 영역 분류로 판정합니다. App 밖 경로가 product 영역(api·web·infra·shared) 행을 더한 run(#1177)은 그 모양 표본으로 세지 않습니다.

- 문서만 바꾼 #1132 첫 run(wall 129s, 분 올림 합 6분)은 그때의 Docs-only wall 목표(1m 30s)와 Docs/config/tooling 분 예산(5분)을
  넘었습니다. 새 job 그래프에서는 문서만 바꾼 PR도 plan, governance 세 행, Lifecycle gate, CI summary의 6 job을 돌고 job마다 1분
  이상으로 올림되므로 분 올림 합이 6분보다 작아지지 않습니다. 네 run이 모인 뒤 두 값을 3m·6분으로 다시 썼고(§6), 표본이 한 PR의
  네 head라 문서만 바꾼 PR이 10개 모이면 같은 정의로 p95를 다시 잽니다.

- Remote cache 판단 입력(#1089까지의 lane 구조): lane job은 Nx task가 아니라 각 job의 명령을 그대로 돌리므로 Nx local·remote
  cache가 줄일 task가 없습니다. 이번 이득은 affected로 lane을 고르는 데서만 나왔고 product lane job 분 전망은 −4.7%, classify
  증가분을 더하면 40 commit에 +1.0분입니다. Remote cache를 켜려면 lane 명령을 Nx task로 옮기는 변경이 먼저 필요하고, 이 측정은 그
  이득을 재지 않습니다. #1114 뒤 행은 Nx task로 돌지만 local·remote cache를 쓰지 않으며, 그 결정과 재검토 조건은
  [Monorepo CI architecture](../../architecture/platform/monorepo-ci.md)가 소유합니다.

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
