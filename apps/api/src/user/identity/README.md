# Identity shared-kernel architecture

이 문서는 `apps/api/src/user/identity`의 shared-kernel 책임 경계와 수정 위치를 빠르게 찾기 위한 server-side boundary map이다. 이 디렉토리는 account/display/academic identity에 대한 공통 vocabulary, pure invariant helper와 그 실패를 HTTP 오류로 바꾸는 함수만 소유한다.

## Public boundary

제품 domain production code는 identity invariant helper를 직접 import할 수 있다. 판정 helper는 pure TypeScript로 유지하고, HTTP 오류로 바꾸는 일은 파일 하나가 따로 맡는다.

- `account-identity-invariant.ts`: account identity projection에서 display/academic identity 필수 조건을 검증하는 shared invariant helper다.
- `account-identity-invariant.error.ts`: invariant 실패를 `ACCOUNT_IDENTITY_INCOMPLETE` 오류로 바꾸는 `accountIdentityIncompleteError`. 응답 형식은 `platform/http/api-error.ts`의 공통 envelope를 쓴다.
- `AccountIdentityInvariantSurface`: invariant failure가 발생한 제품 surface 이름을 제한된 literal로 표현한다.
- `AccountIdentityInvariantCode`: display identity 또는 academic identity 누락 종류를 제한된 literal로 표현한다.

## Directory responsibilities

- `account-identity-invariant.ts`: identity invariant type과 assertion helper. Nest exception, HTTP body, Prisma query를 만들지 않는다.
- `account-identity-invariant.spec.ts`: pure invariant behavior regression.
- `account-identity-invariant.error.ts`와 그 spec: HTTP 상태·code·본문. identity policy를 정하지 않는다.
- `README.md`: shared-kernel boundary와 금지 경계 설명.

## Hard rules

- Nest provider, controller, module, guard, exception class를 두지 않는다. Nest를 import하는 파일은 `account-identity-invariant.error.ts` 하나다.
- Prisma client, repository, DB query, transaction helper를 import하지 않는다.
- HTTP status code와 오류 본문은 `account-identity-invariant.error.ts`만 만든다. 판정 helper는 caller가 넘긴 오류를 던진다.
- Persistence-backed display/academic identity write behavior는 `user/profiles/identity/**`가 소유한다.
- Signup orchestration은 `account-lifecycle/registration`, account authentication은 `auth/credentials`, `auth/sessions`가 소유한다.
- Season registration readiness는 이 invariant vocabulary를 소비할 수 있지만, season-participants route policy와 command transaction은 `matching/season-participants/registration`이 소유한다.

## Architecture guard

- 기능 module은 profiles(현재 사용자 route error 포함)를 import하지 않는다([API README 모듈 경계](../../../README.md#9-모듈-경계)의 context graph test).
- Identity shared-kernel이 platform에서 import하는 것은 `platform/http/api-error.ts`뿐이고, database·auth·profiles 구현은 import하지 않는다. platform은 identity를 import하지 않는다.

## Where to change identity behavior

- Account identity invariant input/type: `account-identity-invariant.ts`.
- Invariant failure code vocabulary: `AccountIdentityInvariantCode`.
- Invariant failure surface vocabulary: `AccountIdentityInvariantSurface`.
- HTTP exception/status/body mapping: `account-identity-invariant.error.ts`.
- User-facing display/academic identity mutation: `profiles/identity/display`, `profiles/identity/academic`.
- Registration readiness consumption: `matching/season-participants/registration/season-registration-readiness.evaluator.ts`.

## Useful verification

```bash
pnpm --dir apps/api exec vitest run --config ./vitest.config.unit.ts --maxWorkers=50% \
  src/user/identity \
  src/matching/season-participants/registration
pnpm --dir apps/api exec eslint src/user/identity
pnpm exec prettier --check apps/api/src/user/identity/README.md
pnpm api:typecheck
git diff --check
```
