# Moderation API module architecture

이 문서는 `apps/api/src/moderation` 내부 책임 경계, public surface, directory ownership, 수정 위치를 빠르게 찾기 위한 server-side moderation boundary map이다. Moderation은 여러 제품 domain이 사용하는 business capability이며, neutral `common` 또는 `platform` utility가 아니다.

## Public boundary

외부 domain production code는 moderation persistence/policy internals를 직접 재구현하지 않는다. 필요한 surface는 아래로 제한한다.

- `ModerationModule`: moderation provider wiring을 제공하는 non-global module이다. 필요한 domain module이 명시 import한다.
- `ModerationService`: nickname/intro/match request note 같은 public text surface 검증 entrypoint다.
- 판정 규칙·문구·`PublicTextSurface`는 [`@repo/moderation-util`](../../../../packages/moderation/util/README.md), 사전 읽기는 [`@repo/moderation-data-access`](../../../../packages/moderation/data-access/README.md)가 소유한다. 백오피스 API가 같은 library로 사전을 고치고 닉네임을 다시 검사한다. 새 public text surface를 추가할 때는 library 규칙과 test, service caller를 함께 갱신한다.

## Directory responsibilities

- `moderation.module.ts`: `PrismaModule` explicit import, repository/service provider wiring, `ModerationService` export owner. `@Global()`을 사용하지 않는다.
- `moderation.service.ts`: caller가 부르는 판정 진입점. 사전 60초 cache를 두고 판정은 `@repo/moderation-util`에 맡긴다.
- `moderation.repository.ts`: 이 API의 Prisma client로 `@repo/moderation-data-access`의 사전 읽기를 부르는 provider.
- `moderation.service.spec.ts`: cache와 위임의 regression guard. 판정과 사전 조회의 test는 각 library에 있다.

## Hard rules

- Moderation은 `common/` 또는 `platform/`으로 되돌리지 않는다. 제품 public text policy이므로 top-level business capability로 유지한다.
- `ModerationModule`은 non-global module이다. Auth/users/matches 등 caller module은 explicit import로 dependency를 드러낸다.
- User-facing error message를 refactor만으로 변경하지 않는다.
- 정규화·일치 규칙을 이 module에 다시 만들지 않는다. library의 순수 함수만 쓴다.
- Reference term은 `prisma/seeds/reference/moderation` manifest와 전용 seed가 소유한다. `referenceKey`로 동기화하고 제거된 `REFERENCE` row만 비활성화한다.
- 운영자가 추가한 `OPERATIONS` row는 reference seed가 수정·삭제·비활성화하지 않는다.
- 짧은 영문 term은 정상 단어 내부 false positive를 줄이기 위해 `PREFIX` 또는 `EXACT`를 우선한다.
- Short TTL cache는 best-effort optimization이다. Moderation term source-of-truth는 Postgres active terms다.
- Redis/cache 도입은 observed bottleneck 또는 multi-instance cache consistency 요구가 제품 운영 조건으로 확정될 때 moderation ops/cache owner가 다룬다.
- Raw user text를 불필요하게 로그에 남기지 않는다.

## Architecture guard

Moderation boundary는 `apps/api/src/architecture/common-boundary.spec.ts`와 `apps/api/src/architecture/module-boundary.spec.ts`가 고정한다.

- `common/moderation`은 재생성하지 않는다.
- `ModerationModule`은 `@Global()`을 사용하지 않는다.
- `ModerationService`만 public module export surface로 둔다.
- Affected caller modules는 `ModerationModule`을 explicit import한다.
- Platform은 moderation을 import하지 않는다.

## Where to change moderation behavior

- Public text surface union, normalization, exact/includes/prefix matching, error message: `packages/moderation/util/src/text-moderation.ts`.
- Caller-facing validation flow and cache TTL behavior: `moderation.service.ts`.
- Active term DB query and selected columns: `packages/moderation/data-access/src/active-terms.ts`.
- Reference term source: `prisma/seeds/reference/moderation/moderation-reference-data.js`.
- Module import/export boundary: `moderation.module.ts` plus caller module imports.
- Nickname policy integration: users/auth signup validation caller tests.
- Intro/match request note integration: profiles/matches caller tests.
- 운영 금칙어의 추가·수정과 닉네임 재검사: 백오피스 API `src/moderation`([README §14](../../../backoffice-api/README.md#14-금칙어와-닉네임-검토)). 이 API의 DB 권한은 사전 읽기뿐이다.
- Redis/distributed cache: keep outside this module's default path until a dedicated cache owner and contract are defined.

## Useful verification

```bash
pnpm --dir apps/api exec vitest run --config ./vitest.config.unit.ts --maxWorkers=50% \
  src/moderation \
  src/account-lifecycle/registration/signup-nickname-validation.query.spec.ts \
  src/profiles/identity/display/display-identity-nickname-policy.service.spec.ts \
  src/profiles/current-user/current-user.service.spec.ts \
  src/account-lifecycle/account-deletion/request-account-deletion.command.spec.ts \
  src/matches/application/matches.service.spec.ts \
  test/architecture/api-contracts/display-identity-nickname-policy.spec.ts \
  test/architecture/platform/module-boundary.spec.ts
pnpm api:typecheck
pnpm --dir apps/api exec eslint <changed files without apps/api prefix>
git diff --check
```
