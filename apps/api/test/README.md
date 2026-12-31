# API test runner guide

`apps/api`의 테스트 runner source of truth다. Unit은 production source와 colocate하고, cross-cutting architecture와 별도 환경이 필요한 검증은 `test/`에 둔다.

## Command matrix

| Lane                             | 명령                                   | 수집 범위 / 책임                                                                     |
| -------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------ |
| Unit + architecture + operations | `pnpm --dir apps/api test`             | `src/**/*.spec.ts`, `test/architecture/**/*.spec.ts`, `test/operations/**/*.spec.ts` |
| Integration                      | `pnpm --dir apps/api test:integration` | disposable PostgreSQL을 사용하는 `test/integration/**/*.integration.spec.ts`         |
| E2E                              | `pnpm --dir apps/api test:e2e`         | 실제 HTTP 경계의 `test/e2e/**/*.e2e-spec.ts`                                         |
| Stress harness                   | `pnpm --dir apps/api test:stress`      | K6/Artillery/Docker 실행기가 아닌 parser·fixture·redaction·static contract           |
| Local aggregate                  | `pnpm api:test:ci`                     | 준비 작업 후 위 네 lane을 순차 실행                                                  |
| Prepared aggregate               | `pnpm api:test:ci:prepared`            | Shared/Prisma 준비를 마친 뒤 위 네 lane만 실행(CI 행은 lane별 `ci:test:*` target)    |
| Coverage                         | `pnpm --dir apps/api test:cov`         | unit V8 coverage                                                                     |
| Product typecheck                | `pnpm --dir apps/api typecheck`        | production source                                                                    |
| Test typecheck                   | `pnpm --dir apps/api typecheck:test`   | test support와 별도 runner source                                                    |
| Shared contract                  | `pnpm shared:test`                     | Shared build 후 schema behavior와 public export surface 검증                         |

K6, Artillery, Docker load는 일반 CI aggregate에 포함하지 않는다. 승인된 로컬 rehearsal 또는 운영 evidence 수집에서 `stress:*` 명령을 별도로 실행한다.

Shared contract lane의 public 명령 `pnpm shared:test`는 fresh checkout에서 단독 실행할 수 있도록 build를 선행한다. CI `shared` 행은 Shared build를 한 번 한 뒤 각 package의 `ci:test`와 test source까지 보는 `ci:typecheck` target을 돌리고, local prepare-once 경계는 Shared build 후 `pnpm shared:test:prepared`·`pnpm shared:typecheck:test`다. `packages/shared/**` 변경은 그 production input을 `^production`으로 읽는 API·Web·백오피스 target도 고른다.

API public 명령은 fresh checkout에서 단독 실행할 수 있도록 `ci:prepare`를 포함한다. CI 행과 root aggregate는 `pnpm api:prepare`를 한 번 실행한 뒤 준비 없는 명령(CI는 `ci:*` target, root는 `*:prepared`)만 호출한다. prepared 명령은 Shared build나 Prisma generate를 암묵적으로 다시 실행하지 않는다.

## Authoring rules

- Vitest API는 `vitest`에서 명시적으로 import한다.
- 제품 behavior spec은 production source와 함께 두고 실제 함수·서비스·repository의 관찰 가능한 결과를 검증한다. 자기 구현 파일을 `node:fs`로 다시 읽어 문자열을 비교하지 않는다.
- import 방향·public surface·purity 같은 정적 invariant는 `test/architecture`(context 층은 `test/architecture/contexts`), SQL·migration과 API code를 쓰는 운영·release 계약은 `test/operations`가 소유한다. API code 없이 저장소 파일만 읽는 배포·관측·release evidence 계약은 그 infra 구성 요소의 `test/`(`infra/<구성 요소>/test/`)가 소유한다.
- `@repo/shared` schema behavior와 package export surface는 `packages/shared/test`가, Legal contract·순수 규칙(`@repo/legal-contract`·`@repo/legal-util`)의 schema behavior와 export surface는 그 library의 source 옆 spec(`packages/legal/*/src/*.spec.ts`)이, account·profile·safety·notifications·product-metrics contract와 점수·신고 상태·금칙어 판정 규칙(`@repo/account-contract`·`@repo/profile-contract`·`@repo/profile-util`·`@repo/safety-contract`·`@repo/safety-util`·`@repo/moderation-util`·`@repo/notifications-contract`·`@repo/product-metrics-contract`)은 그 library의 `test/`(`packages/{account,profile,safety,moderation,notifications,product-metrics}/*/test/**`)가 소유한다. API는 transport/presenter 또는 API-local orchestration만 검증한다.
- Integration spec 하나는 하나의 user journey 또는 transaction invariant를 소유하고, 공통 DB seed와 app lifecycle은 `test/integration/_support`에서 재사용한다.
- Integration의 local/full command는 suite별 UUID schema ownership을 전제로 `pool: 'forks'`, `fileParallelism: true`,
  `--maxWorkers=2`를 사용한다. Hosted CI는 세 runner가 각각 독립 PostgreSQL service와 Vitest `1/3`, `2/3`, `3/3` shard를
  소유하고 shard 안에서는 `--maxWorkers=1`을 유지한다. E2E는 `fileParallelism: false`, `--maxWorkers=1`을 유지한다.
- Integration shard는 파일을 path hash 대신 CI 실행 시간 표 `test/setup/integration-shard-durations.json`으로 나눈다
  (`test/setup/integration-shard-sequencer.ts`). 표에 없는 새 spec은 Vitest 기본 path hash로 배정되고 shard를 나눌
  때마다 그 이름이 `integration shard durations:` 한 줄로 log에 나온다(실패는 아니다). 그 줄이 보이면 표를 다시 쓴다. 표에만 남은
  지운 spec은 `test/architecture/testing/integration-shard-sequencer.spec.ts`가 거부한다. 표는 CI shard job log
  (`gh run view --job <id> --log`) 여러 run의 파일별 시간 중앙값으로 `pnpm --dir apps/api test:integration:durations -- <log>...`가
  다시 쓴다.
- `test/operations`는 API code·schema·seed를 import하거나 실행하는 DB·reference data·운영 계약과 외부 provider/release smoke의 bounded contract를 검증한다. 실제 side effect 실행은 명시적 script와 env guard를 사용한다. API code 없이 infra·문서·workflow·배포 입력만 읽는 계약(배포 image·compose·SSM, secret bundle parity, backup drill, 관측 stack·경보, release evidence 문서, DB script TLS)은 그 infra 구성 요소의 `test/`([`infra/README.md`](../../../infra/README.md#test))에 두고 CI `infra-tests` 행이 실행한다.
- Stress raw artifact는 `test/stress/reports/.tmp-*`에 mode `0600`으로 만들고 종료 시 제거한다. parser와 renderer source는 `test/stress/evidence`가 소유한다.
- `jest` runner/dependency를 재도입하지 않는다.
- TypeScript CLI·stress 도구를 build 없이 실행하는 `package.json` script는 `node --import ./test/support/ts-esm-loader.mjs <file>.ts`를 쓴다. Loader는 `apps/api/tsconfig.json`의 compiler option으로 변환하고 `#…` import를 `src`로 풀며, type은 `src`도 포함하는 test tsconfig로 `typecheck:test`가 검사한다.

## BE test 기준

사용자 API와 백오피스 API(`apps/backoffice-api`)가 함께 따르는 값이다. 원칙은
[swe S12](../../../docs/development/agent-workflows/review-criteria/swe.md#s12-동작계약을-고정하는-test)와
[S6](../../../docs/development/agent-workflows/review-criteria/swe.md#s6-보호-test)이다.

- 동작은 가장 가까운 층에서 검사한다: unit은 domain 규칙·순수 판정과 빠른 route 계약, integration은 DB·transaction·grant, e2e는
  실제 HTTP 경계의 journey.
- Test 위치: unit은 source 옆 `src/**/*.spec.ts`, DB integration은 `test/integration/**/*.integration.spec.ts`, 실제 HTTP e2e는
  `test/e2e/**/*.e2e-spec.ts`, 정적 계약은 `test/architecture/`·`test/operations/`다. 배치 값은
  [binding의 고른 값](../../../docs/development/agent-workflows/domain/knu-binding.md#고른-값) `infra.arch.test-placement` 행이 소유한다.
- Route 계약: 빠른 route·command 계약은 그 module의 `contracts/*.spec.ts`(사용자 API는 `src/<context>/<module>/contracts/`, 백오피스 API는
  `src/<domain>/contracts/`. unit lane, 저장소 대역. HTTP 응답까지 보는
  계약은 Nest test module과 supertest)이고, 실제 HTTP·DB를 잇는 journey는 `test/e2e`나 integration이다. 백오피스 API는 e2e lane이
  없어 integration이 HTTP·DB journey를 맡는다.
- 두 API의 import 방향·공개 entry·좁은 금지는 각 app의 `test/architecture/contexts/context-graph.spec.ts`가 `context-manifest.json`으로 판정하고
  ([사용자 API 모듈 경계](../README.md#9-모듈-경계), [백오피스 API 모듈](../../backoffice-api/README.md#2-모듈)), 그 판정을 import 줄에 보이는 lint 규칙과 graph가 필요 없는 금지는 각 app의 `eslint.config.mjs`가
  지킨다. 같은 규칙을 module별 spec으로 복제하지 않는다.
- 지운 module·옛 이름이 없다는 test는 두지 않는다.
- negative는 인증·권한·입력 검증·fail-closed 경로에 둔다. route마다의 접근 규칙은 route 전수 표
  (`test/architecture/security/auth-access-route-matrix.spec.ts`, 백오피스 API `test/architecture/route-access-table.spec.ts`)가 고정한다.
- DB 권한 경계는 운영과 같은 LOGIN user로 접속한 integration이 확인한다(`DORMDURI_API_INTEGRATION_DATABASE_ROLES=separated`,
  백오피스 API는 늘 자기 LOGIN user들로 접속).

## Runner owner

- 공통 transform: `vitest.config.base.ts`
- lane config: `vitest.config.{unit,integration,e2e,stress}.ts`. `vitest run`을 직접 부를 때는 늘 `--config`로 하나를 준다. 없으면 `#…` import가 `src`가
  아니라 전에 build한 `dist`로 풀려 지금 code와 다른 것을 검사한다.
- semantic collection guard: `test/architecture/testing/api-test-runner-boundary.spec.ts`
- Integration guide: `test/integration/README.md`
- Stress guide: `test/stress/README.md`

## Auth release evidence

Password reset HTTP transaction evidence는 `test/e2e/auth/password-reset-recovery.e2e-spec.ts`, SES sandbox operation은 `test/operations/release/auth/`, 실행 경계는 `infra/release/runbooks/components/auth/password-reset-evidence.md`를 따른다.
