# @repo/moderation-util

Moderation domain의 순수 규칙 library(`type:util`, `scope:moderation`)입니다. 공개 글(닉네임·자기소개·매칭 신청 메시지)의 정규화, 금칙어 일치
판정, 회원에게 보이는 거절 문구(`text-moderation.ts`)를 담고 두 API가 같은 규칙을 씁니다. library 이름·type·tag는 결정 기록
[`infra.arch.code-unit`](../../../docs/architecture/decisions/infra.md#infraarchcode-unit)이 소유하고, 규칙의 원본은
[커뮤니티 안전 정책](../../../docs/policies/community-safety.md)입니다.

## 공개 surface

- `@repo/moderation-util` 하나(`src/index.ts`)만 export합니다.
- `getNicknamePolicyError`: 가입과 회원의 닉네임 변경이 쓰는 판정입니다. 거절 문구나 null을 돌려줍니다.
- `findNicknameTerms`: 같은 판정으로 걸린 사전 항목을 돌려줍니다. 백오피스의 닉네임 재검사가 씁니다.
- `getPublicTextError`: 자기소개와 매칭 신청 메시지의 판정입니다. 예약어는 보지 않습니다.
- `allowReservedTerms`는 합성 계정에만 씁니다. 예약어만 건너뛰고 금칙어는 그대로 막습니다.
- 사전 항목은 부르는 쪽이 넘깁니다. 읽기는 [`@repo/moderation-data-access`](../data-access/README.md)에 있습니다.

## 의존 규칙

- workspace dependency가 없습니다. app·`@repo/database`·Node·browser API와 시계를 쓰지 않습니다.
- `src`는 renderer 중립 code입니다. `eslint.config.mjs`가 import 허용 목록(package 안 상대 경로, `zod`)과 browser·Node 전역·동적 import
  금지를 두고, `test/architecture/renderer-neutral-boundary.spec.ts`가 실제 `src` 전체를 lint합니다. 규칙의 원본은
  [화면 계층 README](../../../apps/web/src/screens/README.md)의 model 경계 절입니다.
- project 사이 의존은 `package.json` `nx.tags`와 project graph 검사(`scripts/ci/lanes/project-graph-boundary.mjs`)의 tag 허용 표가
  막습니다.

## 명령

- build: `pnpm --dir packages/moderation/util build`. root `pnpm shared:build`와 app의 `ci:prepare`가 app보다 먼저 build합니다.
- test: `pnpm --dir packages/moderation/util test`. 규칙의 동작 test는 `test/`, 경계 spec은 `test/architecture/`에 있습니다.
- lint·typecheck: `pnpm --dir packages/moderation/util lint`, `pnpm --dir packages/moderation/util typecheck:test`. root
  `pnpm shared:lint`·`pnpm shared:typecheck`·`pnpm shared:typecheck:test`가 공유 package와 함께 돌립니다.
