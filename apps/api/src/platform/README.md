# Platform API module architecture

이 문서는 `apps/api/src/platform` 내부 책임 경계, public surface, directory ownership, 수정 위치를 빠르게 찾기 위한 server-side platform boundary map이다. Platform은 제품 domain이 아니라 API 제품을 지탱하는 neutral infrastructure/shared primitive 계층이다.

## Public boundary

제품 domain production code는 platform primitive를 직접 import할 수 있지만, platform production code는 제품 domain을 import하지 않는다.

- `database/PrismaModule`: runtime/retention Prisma client wiring을 제공한다. 모든 consumer module이 명시적으로 import하는 non-global module이다.
- `database/PrismaService`: runtime DB access, database clock, retryable transaction helper, connection pool budget 계산을 제공한다.
- `database/RetentionWorkerPrismaService`: retention worker 전용 DB credential boundary다.
- `database/DatabaseTableStatsModule`: AppModule이 import하는 watched table 통계 gauge reader다. 공통 작업 metric을 쓰려고 제품 module을 import하지 않는 `background-jobs`에 의존한다.
- `http/`: controller/filter/error/request parsing 공통 primitive다. 제품별 error code/schema는 owning domain 또는 pure shared vocabulary가 소유한다.
- `security/`: opaque HMAC token, stable JSON serialization 같은 reusable crypto/serialization primitive다. 제품별 token lifecycle/state machine은 owning domain이 소유한다. `security/access/`는 모든 context의 controller가 쓰는 인증 접근 선언(접근 표시·capability·현재 사용자·요청 정보 decorator, actor type)이다. 선언을 읽어 요청을 막는 guard는 `user/auth/access`에 있다.
- `time/`: KST local-date helper 같은 domain-neutral date primitive를 제공한다.
- `cache/SharedReadCache`: 공개 답을 process memory에 정한 시간만 다시 쓰고 같은 key의 겹친 읽기를 합치는 저장 class다. 무엇을 얼마나 담는지는 owning domain의 cache class가 정한다.
- `mail/`: 메일 provider 층이다. SES 설정·자격 증명·client·오류 분류·배포 전 확인(`ses-*.ts`, `email.*.ts`), provider 선택(`mail-provider.ts`), 메일 카드 HTML·글자 모양(`mail-*.ts`)을 두고, auth 메일과 알림 메일이 함께 쓴다. 문구, 대기열, 발송 기록은 각 owning domain이 소유한다.
- `composition/`: 아래 context가 정하고 위 context가 구현하는 port의 공용 registry `RequiredPort`와, 구현이 없는 port가 있으면 시작을 멈추는
  `RequiredPortsCheckModule`을 제공한다. 어떤 port가 있는지는 각 owning domain이 정한다.
- `domain-context/`: route metadata key/setter/narrowing helper만 제공한다. 실제 requirement vocabulary와 guard behavior는 owning domain이 소유한다.

## Directory responsibilities

- `background-jobs/`·`health/`·`realtime/`: platform 폴더 안에 있지만 manifest의 module이 따로다. 책임과 수정 위치는 각 폴더의 README가 소유한다.
- `config/`: 설정 slice·env key 정의 helper와 secret reader다. owner별 slice를 모으는 registry는 `app/config/`에 있다.
- `database/`: Prisma module/service, Prisma error helper, DB role grant guard, migration guard, updated-at ownership guard, connection pool budget logic. Domain SQL/query business owner는 이 디렉토리에 두지 않는다.
- `http/`: API exception filter, normalized API error factory, Zod request issue/extras/types/helper. Controller-facing request/response contract는 owning domain 또는 shared contract package가 소유한다.
- `security/`: domain-neutral security primitive와 인증 접근 선언(`access/`). Raw secret/logging 정책이나 auth session semantics를 소유하지 않는다.
- `time/`: KST date helper. Product lifecycle/schedule/TTL policy를 소유하지 않는다.
- `domain-context/`: generic metadata primitive. `current-season-participant`, `chat-thread-member`, `active-match-participant` 같은 product vocabulary를 소유하지 않는다.

## Hard rules

- Platform production code는 `auth`, `chat`, `matches`, `season-participants`, `accounts`, `members`, `account-lifecycle`, `profiles`, `notifications`, `moderation`, `lifecycle`, `retention` 등 제품 domain을 import하지 않는다.
- Business capability module은 platform에 두지 않는다. Moderation은 `moderation/`, lifecycle sweep orchestration은 `app/lifecycle/`가 canonical owner다.
- `@Global()` module을 두지 않는다. Prisma를 포함한 모든 dependency는 consumer module metadata에 명시한다.
- 새 `forwardRef()`로 module graph 문제를 봉합하지 않는다.
- Platform helper는 product behavior, user-facing response/error code, route policy를 바꾸지 않는다.
- Domain-specific TypedSQL/raw query는 해당 domain repository/query owner에 둔다. DB infra guard나 role/migration guard만 `platform/database`에 둔다.
- Crypto primitive는 raw token/password/code/IP/UA를 로그에 남기지 않는 상위 domain 정책을 전제로 제공한다. 민감값 저장/마스킹 정책은 owning domain에서 고정한다.

## Architecture guard

Platform boundary는 `apps/api/test/architecture/platform/`의 module, Prisma, metrics spec이 고정한다.

- `platform`은 product-domain import를 하지 않는다.
- `common/http`, `common/prisma`, `common/security`는 재생성하지 않는다.
- `common/domain-context`는 재생성하지 않고 `platform/domain-context`가 generic primitive만 소유한다.
- `@Global()` module은 0건이어야 한다.
- Affected module graph는 `CommonModule` 같은 business dependency fallback 없이 explicit owner imports를 사용한다.

## Where to change platform behavior

- Prisma client/connection role/pool budget/database clock/retryable transaction: `database/prisma.service.ts`.
- Prisma provider/export와 explicit import surface: `database/prisma.module.ts` 및 각 consumer module.
- DB role grant and migration/updated-at architecture guards: `database/*.spec.ts`.
- API error shape and exception filter mapping: `http/api-error.ts`, `http/api-exception.filter.ts`.
- Zod request validation issue formatting: `http/zod-request*.ts`.
- Opaque HMAC token primitive or stable JSON serialization: `security/opaque-hmac-token.ts`, `security/stable-json.ts`.
- Route auth access declarations and actor types: `security/access/`.
- KST local-date helper: `time/kst-date.ts`.
- Process memory read cache storage: `cache/shared-read.cache.ts`.
- Required port registry and its start check: `composition/required-port.ts`, `composition/required-ports-check.module.ts`.
- Generic route context metadata primitive: `domain-context/domain-context.decorator.ts`.
- Domain requirement type/guard behavior: owning domain under `matching/chat/context`, `matching/matches/context`, `matching/season-participants/context`; not platform.

## Useful verification

```bash
pnpm --dir apps/api exec vitest run --config ./vitest.config.unit.ts --maxWorkers=50% \
  test/architecture/contexts/context-graph.spec.ts \
  test/architecture/platform/module-boundary.spec.ts \
  src/platform/http \
  src/platform/database/prisma.service.spec.ts \
  test/operations/database/role-grant-matrix.spec.ts \
  test/operations/database/column-classes.spec.ts \
  test/operations/database/migration-baseline.spec.ts \
  test/operations/database/updated-at-ownership.spec.ts \
  src/platform/domain-context \
  src/platform/time/kst-date.spec.ts
pnpm api:typecheck
pnpm --dir apps/api exec eslint src/platform
pnpm exec prettier --check apps/api/src/platform/README.md apps/api/src/platform/*/README.md
git diff --check
```
