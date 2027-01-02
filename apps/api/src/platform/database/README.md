# platform/database

Database infrastructure boundary for API modules.

## Public boundary

Product domains may import database platform services when they need runtime Prisma access or the configured retention worker client. Platform database code must remain product-neutral.

- `PrismaModule`: consumer가 명시적으로 import하는 Prisma provider/export surface.
- `PrismaService`: runtime database client, database clock, retryable transaction helper (a caller whose transaction grows with the data may pass its own time limit instead of Prisma's 5 s default), pool budget helper.
- `SerializableTransactionRetryExhaustedError`(`serializable-transaction-retry.ts`): what the transaction helper throws when every attempt met a conflict ([Serializable transaction 재시도](#serializable-transaction-재시도)).
- `RetentionWorkerPrismaService`: worker credential boundary for retention/auth cleanup execution.
- `prisma-error.ts`: Prisma error helper.

모든 Prisma PostgreSQL connection session timezone은 `UTC`로 고정한다. 제품의 KST
날짜 표현은 `platform/time`에서 명시적으로 변환하며, `timestamptz` transport를 DB
session timezone에 맡기지 않는다. `getDatabaseNow()`도 adapter의 timestamp 문자열
해석에 의존하지 않도록 epoch seconds를 UTC `Date`로 변환한다.

## Directory responsibilities

- `prisma.module.ts`: Prisma provider wiring and exports.
- `prisma.service.ts`: runtime/worker Prisma services and database utilities. Each service opens its own pool with its own max (`DATABASE_POOL_MAX`, `RETENTION_WORKER_DATABASE_POOL_MAX`) so it stays under its LOGIN user's CONNECTION LIMIT (`infra/database/README.md` Connection budget). A transaction waits for a free connection as long as any other query (`DATABASE_ADAPTER_CONNECT_TIMEOUT_MS`, default 5 s), not Prisma's own 2 s.
- `serializable-transaction-retry.ts`: 재시도 사이의 대기 시간과 재시도 소진 오류.
- `prisma-metric.definitions.ts`: PrismaModule이 등록하는 pool/retry와 table 통계 metric definition catalog.
- `database-table-stats.service.ts`, `database-table-stats.module.ts`: 삭제·갱신이 잦은 table(`DATABASE_MAINTENANCE_TABLES`, `infra/database/README.md` 유지보수 절)의 `pg_stat_user_tables` 값을 15분마다 읽어 `api_db_table_*` gauge로 낸다. Prometheus adapter가 label 값을 소문자로 바꾸므로 exported `table` 값은 `archivejob`처럼 소문자다. Prisma client가 끊기기 전에 멈추도록 PrismaModule 밖의 module이고, 종료 때 진행 중 읽기는 상한 5초까지 기다린다.
- `prisma-error.ts`: Prisma error classification helper.
- `test/operations/database/role-grant-matrix.spec.ts`, `column-classes.spec.ts`: grant 표·열 분류가 `schema.prisma` 전체를 덮고 최소 권한 불변 조건을 지키는지 막는 guard.
- `test/operations/database/migration-baseline.spec.ts`: migration baseline guard.
- `test/operations/database/updated-at-ownership.spec.ts`: `updatedAt` ownership guard.

## Serializable transaction 재시도

`runSerializableTransaction`은 직렬화 충돌(SQLSTATE 40001)이나 deadlock(40P01)으로 취소된 transaction을 처음부터 다시 실행한다. 기본은 모두
4번이고, 충돌이 아닌 오류는 다시 시도하지 않고 그대로 던진다.

- 대기: 충돌 뒤 25~50ms 안에서 무작위로 기다리고, 충돌할 때마다 범위가 두 배가 된다(50~100ms, 100~200ms). PostgreSQL은 이긴 transaction이
  commit을 끝내기 전에 진 쪽을 취소하므로, 기다리지 않으면 같은 commit과 다시 충돌해 시도를 다 쓴다. 기다리는 동안에는 DB 연결을 잡지 않는다.
- 소진: 모든 시도가 충돌하면 `SerializableTransactionRetryExhaustedError`를 던진다. 그 transaction은 아무것도 저장하지 않았다(같은 요청이
  먼저 끝낸 다른 transaction의 저장은 남는다). HTTP 응답은 503, code `TRANSACTION_RETRY_EXHAUSTED`, `Retry-After: 1`(본문
  `retryAfterSeconds: 1`)이고, `cause`는 마지막 충돌이다.
- 호출부: 소진 오류를 검증 실패나 재인증 요구 같은 다른 실패로 바꾸지 않고 그대로 던진다. 신고의 함께 차단하기는 실패를 결과 값으로
  돌려주므로 결과에 이 code를 적는다. 보관 작업과 보관 검토 작업은 오류 message로 만든
  `SERIALIZABLE_TRANSACTION_RETRY_EXHAUSTED_ERROR`를 `lastErrorCode`에 적고, 다른 실패와 같은 재시도·수동 검토 규칙을 따른다.
- metric: `api_prisma_transaction_retries_total`의 `retry`는 충돌마다, `exhausted`는 소진마다 1씩 는다.

## Lock으로 순서를 지키는 Read Committed transaction

`runReadCommittedTransaction`은 한 대상의 일이 이미 lock이나 unique 제약으로 한 줄로 서는 transaction에 쓴다. Serializable은 읽은 행이 아니라 읽은 index
page까지 기억하므로, 서로 다른 사람의 행이 같은 page에 있으면 겹치지 않는 요청끼리도 충돌한다
([evidence](../../../../../docs/evidence/backend/verification-concurrency-evidence.md)).

- 첫 문장에서 lock을 잡는다(advisory lock이나, 조건부 갱신이 잡는 행 lock). Read Committed는 문장마다 snapshot을 새로 잡으므로 lock을 얻은 뒤의 읽기가 앞 transaction이 commit한 값을 본다.
- 판단에 쓰는 행은 다음 넷 가운데 하나여야 한다. 어느 것도 아니면 `runSerializableTransaction`을 쓴다.
  - 같은 lock을 잡는 transaction만 그 행을 바꾼다.
  - 갱신 조건(`updateMany`의 `where`)이 상태를 다시 확인한다.
  - 그 행을 바꾸는 transaction이 끝나기를 기다리게 하는 문장 뒤에 읽는다. 가입은 계정 행을 넣으면서 같은 이메일의 탈퇴를 기다리고, 그 뒤에
    재가입 제한을 읽는다. 이 차례를 바꾸면 겹친 탈퇴가 남긴 제한을 놓친다.
  - 읽은 뒤에 바뀌어도 결과가 이 transaction이 먼저 끝난 것과 같다. 그 행을 바꾸는 transaction이 이 transaction이 쓰는 행을 읽고 판단하지
    않을 때만 그렇다. 가입이 읽는 단과대와 약관 판이 이 경우다. 약관 게시와 철회는 회원 행을 읽지 않는다.
- deadlock은 위 재시도 규칙대로 다시 시도하고, metric과 소진 응답도 같다.
- 쓰는 파일은 `test/architecture/testing/api-acid-coverage.spec.ts`에 lock과 동시 요청 test를 등록한다.

## SQL / TypedSQL boundary

Product-owned SQL lives under `packages/database/prisma/sql/*.sql` and is consumed through the generated TypedSQL exports of the shared database package entry `@repo/database/sql`. This keeps SQL review, generated result typing, and ownership in one place.

- Add or move a SQL asset only with `prisma:generate` and `test/architecture/testing/api-sql-boundary.spec.ts` inventory updates.
- Use `pg_advisory_xact_lock` for transaction-scoped advisory locks; session-scoped advisory locks are not allowed on pooled connections. The one session lock is the background job lock, held by the LISTEN connection outside the pools (`../background-jobs/README.md`).
  The outer query must consume the lock operation: an unreferenced SELECT CTE can be skipped even when the result marker is returned.
  `test/integration/platform/transaction-advisory-lock.integration.spec.ts` verifies the generated helper's acquisition, independent-session waiting and commit/rollback release against PostgreSQL.
- Worker claim SQL that uses `FOR UPDATE SKIP LOCKED` must stay bounded with `LIMIT`, deterministic `ORDER BY`, and explicit lease/update semantics.
- SQL time functions such as `CURRENT_TIMESTAMP` and `NOW()` must be registered with owner/rationale in the SQL boundary guard.
- Product code should call generated TypedSQL helpers via `$queryRawTyped(...)`; do not spread direct `$queryRaw` / `$executeRaw` string queries through product domains.

## Hard rules

- Do not place domain SQL/read-model ownership here. Domain query/repository files live in the owning product module.
- Do not import product domain services from platform database code.
- New DB credential boundaries must account for RDS connection pool budget.
- Migration and role grant guards describe infrastructure invariants, not user-facing policy.
- Production migration/role grant execution scripts live in `infra/database`; operation specs guard their invariants outside the runtime source tree.

## Architecture guard

- `PrismaModule`은 global module이 아니다. Runtime/worker client consumer는 owning module에서 명시적으로 import한다.
- AppModule은 Prisma를 직접 소비하지 않으므로 root fallback import를 두지 않는다.
- DB role, migration, and updated-at ownership specs guard infrastructure drift.

## Where to change database behavior

- Runtime Prisma client and transaction helper: `prisma.service.ts`.
- Transaction retry wait and exhausted error: `serializable-transaction-retry.ts`.
- Worker Prisma client: `prisma.service.ts`.
- Prisma provider exports: `prisma.module.ts`.
- Prisma metric definition: `prisma-metric.definitions.ts`.
- Prisma pool/retry metric recording adapter: `../observability/metrics/prisma-pool-metrics.service.ts`.
- DB role grant: `packages/database/prisma/role-grants/role-grant-matrix.csv`(table별 권한), `column-classes.csv`(열 분류). 실제 권한 확인은 `test/integration/platform/database-role-grants.integration.spec.ts`와 role 분리 integration mode.
- Role별 pool max: `database.config.ts`, `database.env.ts`.
- Migration baseline or updated-at ownership guards: `test/operations/database/`의 corresponding spec files.

## Useful verification

```bash
pnpm --dir apps/api exec vitest run --config ./vitest.config.unit.ts --maxWorkers=50% \
  src/platform/database/prisma.service.spec.ts \
  src/platform/database/serializable-transaction-retry.spec.ts \
  test/operations/database/role-grant-matrix.spec.ts \
  test/operations/database/column-classes.spec.ts \
  test/operations/database/migration-baseline.spec.ts \
  test/operations/database/updated-at-ownership.spec.ts \
  test/architecture/platform/prisma-module-import-boundary.spec.ts
pnpm --dir apps/api exec eslint src/platform/database
pnpm exec prettier --check apps/api/src/platform/database/README.md
pnpm api:typecheck
git diff --check
```
