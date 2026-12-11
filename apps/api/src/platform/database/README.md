# platform/database

Database infrastructure boundary for API modules.

## Public boundary

Product domains may import database platform services when they need runtime Prisma access or a configured worker/disclosure client. Platform database code must remain product-neutral.

- `PrismaModule`: consumer가 명시적으로 import하는 Prisma provider/export surface.
- `PrismaService`: runtime database client, database clock, retryable transaction helper (a caller whose transaction grows with the data may pass its own time limit instead of Prisma's 5 s default), pool budget helper.
- `RetentionWorkerPrismaService`: worker credential boundary for retention/auth cleanup execution.
- `RetentionDisclosurePrismaService`: restricted disclosure credential boundary.
- `prisma-error.ts`: Prisma error helper.

모든 Prisma PostgreSQL connection session timezone은 `UTC`로 고정한다. 제품의 KST
날짜 표현은 `platform/time`에서 명시적으로 변환하며, `timestamptz` transport를 DB
session timezone에 맡기지 않는다. `getDatabaseNow()`도 adapter의 timestamp 문자열
해석에 의존하지 않도록 epoch seconds를 UTC `Date`로 변환한다.

## Directory responsibilities

- `prisma.module.ts`: Prisma provider wiring and exports.
- `prisma.service.ts`: runtime/worker/disclosure Prisma services and database utilities. Each service opens its own pool with its own max (`DATABASE_POOL_MAX`, `RETENTION_WORKER_DATABASE_POOL_MAX`, `RETENTION_DISCLOSURE_DATABASE_POOL_MAX`) so it stays under its LOGIN user's CONNECTION LIMIT (`infra/database/README.md` Connection budget).
- `prisma-metric.definitions.ts`: PrismaModule이 등록하는 pool/retry와 table 통계 metric definition catalog.
- `database-table-stats.service.ts`, `database-table-stats.module.ts`: 삭제·갱신이 잦은 table(`DATABASE_MAINTENANCE_TABLES`, `infra/database/README.md` 유지보수 절)의 `pg_stat_user_tables` 값을 15분마다 읽어 `api_db_table_*` gauge로 낸다. Prometheus adapter가 label 값을 소문자로 바꾸므로 exported `table` 값은 `archivejob`처럼 소문자다. Prisma client가 끊기기 전에 멈추도록 PrismaModule 밖의 module이고, 종료 때 진행 중 읽기는 상한 5초까지 기다린다.
- `prisma-error.ts`: Prisma error classification helper.
- `test/operations/database/role-grant-matrix.spec.ts`, `column-classes.spec.ts`: grant 표·열 분류가 `schema.prisma` 전체를 덮고 최소 권한 불변 조건을 지키는지 막는 guard.
- `test/operations/database/migration-baseline.spec.ts`: migration baseline guard.
- `test/operations/database/updated-at-ownership.spec.ts`: `updatedAt` ownership guard.

## SQL / TypedSQL boundary

Product-owned SQL lives under `packages/database/prisma/sql/*.sql` and is consumed through the generated TypedSQL exports of the shared database package entry `@repo/database/sql`. This keeps SQL review, generated result typing, and ownership in one place.

- Add or move a SQL asset only with `prisma:generate` and `test/architecture/testing/api-sql-boundary.spec.ts` inventory updates.
- Use `pg_advisory_xact_lock` for transaction-scoped advisory locks; session-scoped advisory locks are not allowed.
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

- `PrismaModule`은 global module이 아니다. Runtime/worker/disclosure client consumer는 owning module에서 명시적으로 import한다.
- AppModule은 Prisma를 직접 소비하지 않으므로 root fallback import를 두지 않는다.
- DB role, migration, and updated-at ownership specs guard infrastructure drift.

## Where to change database behavior

- Runtime Prisma client and transaction helper: `prisma.service.ts`.
- Worker/disclosure Prisma clients: `prisma.service.ts`.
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
