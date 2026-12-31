# API integration tests

실제 Nest application, Prisma, SQL helper와 disposable PostgreSQL schema가 필요한 product invariant를 검증한다.

## Runner와 격리

- 수집: `test/integration/**/*.integration.spec.ts`
- 실행: `pnpm --dir apps/api test:integration`
- 격리: suite별 disposable schema, case 사이 truncate, `app close → sandbox cleanup`
- side effect 격리: 자동 mail dispatcher는 끄고, worker 동작은 owning test가 명시적으로 호출
- 실행 안전성: local/full command는 `pool: 'forks'`, `fileParallelism: true`, `--maxWorkers=2`; Hosted CI는 독립
  PostgreSQL runner 세 개가 `1/3`, `2/3`, `3/3` shard를 하나씩 소유하고 shard 안에서는 `--maxWorkers=1`을 사용
- shard 배정: CI 실행 시간 표로 나눈다([API test runner guide](../README.md)). 새 spec은 표를 갱신하기 전까지 Vitest 기본 배정이고 shard log가 그 이름을 알린다

## DB role mode

`DORMDURI_API_INTEGRATION_DATABASE_ROLES`가 app client의 DB 접속 방식을 정한다. CI는 `separated`다.

- `separated`(기본): global setup(`test/setup/vitest.integration.global-setup.ts`)이 한 번 production bootstrap SQL로
  group role과 LOGIN user를 만들고 그 user들의 비밀번호를 commit된 test 값으로 맞춘 뒤 database 전역 default privilege를
  적용한다. suite마다 admin 연결이 schema 생성·`migrate deploy`·grant 표 적용·truncate·fixture를 하고, app의 runtime·
  worker·disclosure client는 각 LOGIN user로 접속한다. 표에 없는 권한이 필요한 production 연산은 권한 오류로 드러난다.
- `shared`: 모든 client가 `DATABASE_URL`의 admin user로 접속한다. role을 만들 수 없는 PostgreSQL에서만 쓴다.
- 대상 guard: bootstrap은 cluster 전역 role과 비밀번호를 바꾸므로 admin URL이 loopback(`localhost`·`127.0.0.1`·`::1`)일
  때만 돈다. Docker network 이름처럼 loopback이 아닌 일회용 PostgreSQL이면 `DORMDURI_API_INTEGRATION_DISPOSABLE_DATABASE=yes`를
  준다. 공유·운영 DB URL을 넣지 않는다.
- base user는 role을 만들 수 있어야 한다(superuser 또는 CREATEROLE). bootstrap은 대상 DB의 `public` schema CREATE를
  PUBLIC에서 회수하고 `migration_owner`에 database CREATE를 준다.

## 구조

```text
test/integration/
├── _support/
│   ├── fixtures/              # reference, participant, match, auth context별 좁은 fixture
│   ├── integration-app.ts
│   ├── integration-db.ts
│   └── integration-suite.ts
├── user/
│   ├── auth/
│   │   ├── auth-lifecycle.integration.spec.ts
│   │   ├── auth-service.integration-cases.ts
│   │   ├── auth-users-transaction.integration-cases.ts
│   │   └── verification/
│   └── profiles/display-identity/
├── matching/
│   ├── chat/chat-lifecycle.integration.spec.ts
│   ├── roommate-search/roommate-search-lifecycle.integration.spec.ts
│   └── season-participants/season-registration-lifecycle.integration.spec.ts
├── compliance/retention/retention-lifecycle.integration.spec.ts
└── <context>/<module>/        # 한 책임이면 불필요한 하위 디렉터리를 만들지 않음
```

대형 suite의 공통 setup은 수집되지 않는 `*.integration-cases.ts` registrar가 보존한다. 같은 fixture와
schema lifecycle을 공유할 수 있는 case owner는 domain runner 하나가 함께 등록한다. Access control,
migration status, DB time boundary처럼 격리 자체가 검증 의미인 runner는 독립 schema를 유지한다.
새 테스트는 가능한 한 owning spec에 직접 작성하고 registrar를 다시 거대화하지 않는다.

## Fixture boundary

- `_support`는 test infrastructure이며 product `support/` 도메인과 다르다.
- barrel 없이 필요한 fixture module을 직접 import한다.
- unrelated setup은 production mapper를 재사용할 수 있지만 mapper/persistence 검증의 expected data는 명시적으로 작성한다.
- 표준 lifecycle은 `useIntegrationTestSuite`를 우선하고 custom env/cross-test state가 있으면 직접 hook을 유지하며 이유를 기록한다.
- Suite cleanup은 app close 실패와 DB cleanup 실패를 독립적으로 수집해 한 쪽 오류 때문에 다른 정리가 생략되지 않게 한다.

## Coverage labels

`policy-matrix`, `transaction-atomicity`, `concurrency-race`, `idempotency`, `side-effect-rollback`, `stale-state-recheck`, `db-time-boundary`, `worker-claim`, `security-boundary`, `query-cost-guard`, `retention-archive`, `wrapper-contract`, `transaction-infrastructure`를 사용한다.

Mutation test는 visible preflight 후 authoritative state를 바꾸고, transaction 내부 재검증 결과와 ghost side effect 부재를 함께 검증한다. Query budget은 fixture setup 전체가 아니라 안정적인 product action만 감싼다.

## Targeted commands

```bash
pnpm --dir apps/api exec vitest run --config ./vitest.config.integration.ts --maxWorkers=1 test/integration/user/auth/auth-lifecycle.integration.spec.ts
pnpm --dir apps/api exec vitest run --config ./vitest.config.integration.ts --maxWorkers=1 test/integration/matching/chat/chat-lifecycle.integration.spec.ts
pnpm --dir apps/api exec vitest run --config ./vitest.config.integration.ts --maxWorkers=1 test/integration/matching/roommate-search/roommate-search-lifecycle.integration.spec.ts
```

경로 이동 시 `test/architecture/testing/api-acid-coverage.spec.ts`의 concrete coverage reference와 관련 runbook, shard 실행 시간 표 `test/setup/integration-shard-durations.json`의 key(옮긴 spec은 새 경로로, 지운 spec은 key를 지움)를 함께 갱신한다. 표에 남은 지운 경로는 `test/architecture/testing/integration-shard-sequencer.spec.ts`가 거부하지만, 표에 없는 새 spec은 기본 배정이라 막지 않고 shard log에 이름만 알린다. exact file inventory guard는 만들지 않는다.

## Migration evidence

```bash
DORMDURI_API_INTEGRATION_MIGRATION_EVIDENCE_FILE=/tmp/dormduri-integration-migrations.jsonl \
  pnpm --dir apps/api ci:test:integration
wc -l /tmp/dormduri-integration-migrations.jsonl
```

Evidence opt-in이 없으면 파일이나 product log를 만들지 않는다. Current full suite는 89 files / 914 tests다. Hosted
job에서 같은 runner의 worker 2는 frozen p50 목표를 충족하지 못해 CI는 별도 runner의 Vitest shard 셋을 사용한다. Hosted
shard inventory(2026-12-31, 실행 시간 표 배정)는 27 files / 252 tests, 31 files / 311 tests, 31 files / 351 tests이고
file·test 합계가 full suite와 일치한다. Targeted one-file debugging command는 noise를 줄이기 위해
`--maxWorkers=1`을 유지한다.
