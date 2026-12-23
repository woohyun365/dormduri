# @repo/moderation-data-access

금칙어 사전(`ModerationTerm`)의 domain data-access library(`type:data-access-api`, `scope:moderation`)입니다. library 이름·type·tag의
기준은 결정 기록 [`infra.arch.code-unit`](../../../docs/architecture/decisions/infra.md#infraarchcode-unit)이 소유하고, 사전 규칙의 원본은
[커뮤니티 안전 정책](../../../docs/policies/community-safety.md)입니다.

## 공개 surface

- `@repo/moderation-data-access` 하나(`src/index.ts`)만 export합니다.
- `active-terms.ts`: 한 자리(닉네임·소개·신청 메시지)를 판정하는, 지금 쓰는 사전 항목 읽기입니다. 사용자 API가 60초 cache를 두고 부릅니다.

## 의존 규칙

- dependency는 `@repo/database`(Prisma client type·enum)와 [`@repo/moderation-util`](../util/README.md)(판정 규칙)뿐입니다. framework와
  app을 import하지 않습니다. `eslint.config.mjs`의 import 허용 목록이 이를 막습니다.
- 회원 table은 읽지 않습니다. 닉네임은 부르는 app이 계정 library로 읽어 넘깁니다.
- 부르는 쪽의 client나 transaction을 받고 스스로 transaction을 열지 않습니다.
- 두 API만 이 library를 의존할 수 있습니다(`scripts/ci/lanes/project-graph-boundary.mjs`).

## 명령

- build: `pnpm --dir packages/moderation/data-access build`. `@repo/database` client와 `@repo/moderation-util` 다음에 build합니다. API
  `ci:prepare`와 root `pnpm moderation:build`가 이 순서로 부릅니다.
- test: `pnpm --dir packages/moderation/data-access test`(spec은 `src` 안 source 옆).
- lint·typecheck: `pnpm --dir packages/moderation/data-access lint`, `pnpm --dir packages/moderation/data-access typecheck:test`. root
  `pnpm lint`·`pnpm typecheck`·`pnpm check`가 함께 돌립니다.
