# @repo/moderation-data-access

금칙어 사전(`ModerationTerm`)과 닉네임 검토 목록(`NicknameReviewItem`)의 domain data-access library(`type:data-access-api`, `scope:moderation`)입니다. library 이름·type·tag의
기준은 결정 기록 [`infra.arch.code-unit`](../../../docs/architecture/decisions/infra.md#infraarchcode-unit)이 소유하고, 사전 규칙의 원본은
[커뮤니티 안전 정책](../../../docs/policies/community-safety.md)입니다.

## 공개 surface

- `@repo/moderation-data-access` 하나(`src/index.ts`)만 export합니다.
- `active-terms.ts`: 한 자리(닉네임·소개·신청 메시지)를 판정하는, 지금 쓰는 사전 항목 읽기입니다. 사용자 API가 60초 cache를 두고 부릅니다.
- `operations-terms.ts`: 백오피스의 사전 목록·추가·수정입니다. 쓰기는 `OPERATIONS` 행만 바꾸고, 말과 분류는 바꾸지 않습니다. 기본 사전
  (`REFERENCE`) 행이거나 읽은 뒤 저장된 행이면 `conflict`를 돌려줍니다.
- `nickname-review.ts`: 닉네임 재검사가 쓰는 사전 읽기와 판정, 검토 목록 반영·읽기·닫기입니다.
  - `readNicknameTermList`의 `version`은 말·분류·방식·자리·쓰는 항목이 같으면 같습니다. 행의 `updatedAt`은 API를 배포할 때마다 기본 사전
    seed가 바꾸므로 넣지 않습니다.
  - `nicknameJudge`는 한 사전으로 본 닉네임의 판정을 기억합니다. 재검사가 같은 회원을 두 번 읽어도 한 번만 계산합니다.
  - `reconcileNicknameReviews`는 걸린 회원의 행을 열고 더는 걸리지 않는 열린 행을 닫습니다. 운영자가 '문제 없음'으로 닫은 회원은 그 뒤
    닉네임이 바뀌었거나 닫을 때 없던 말에 걸릴 때만 다시 엽니다. 걸린 모든 회원과 열린 행이 있는 모든 회원을 넘겨야 합니다.
  - 여는 행은 SQL 한 문장(`openNicknameReviewItems.sql`)으로 넣습니다. 회원 모두가 걸려도 행과 감사가 transaction 하나에 들어가게 하려는
    것입니다.
  - `closeNicknameReviewAsEnforced`는 운영자가 닉네임을 임시 닉네임으로 바꿀 때 그 회원의 열린 행을 닫습니다. 열린 행이 없으면 아무것도 하지 않습니다.
  - 목록 행에는 닉네임이 없습니다. 회원 id와 상태, 시각만 줍니다.

## 의존 규칙

- dependency는 `@repo/database`(Prisma client type·enum)와 [`@repo/moderation-util`](../util/README.md)(판정 규칙)뿐입니다. framework와
  app을 import하지 않습니다. `eslint.config.mjs`의 import 허용 목록이 이를 막습니다.
- 회원 table은 읽지 않습니다. 닉네임은 부르는 app이 계정 library로 읽어 넘깁니다.
- 부르는 쪽의 client나 transaction을 받고 스스로 transaction을 열지 않습니다. 감사와 권한은 부르는 app이 맡습니다.
- 두 API만 이 library를 의존할 수 있습니다(`scripts/ci/lanes/project-graph-boundary.mjs`).

## 명령

- build: `pnpm --dir packages/moderation/data-access build`. `@repo/database` client와 `@repo/moderation-util` 다음에 build합니다. API
  `ci:prepare`와 root `pnpm moderation:build`가 이 순서로 부릅니다.
- test: `pnpm --dir packages/moderation/data-access test`(spec은 `src` 안 source 옆).
- lint·typecheck: `pnpm --dir packages/moderation/data-access lint`, `pnpm --dir packages/moderation/data-access typecheck:test`. root
  `pnpm lint`·`pnpm typecheck`·`pnpm check`가 함께 돌립니다.
