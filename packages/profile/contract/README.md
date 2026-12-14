# @repo/profile-contract

Profile domain의 contract library(`type:contract`, `scope:profile`)입니다. 프로필 기본 정보의 성별·캠퍼스 enum(`primitives.ts`), 단과대
목록과 조회(`college/`), 생활 습관 선택지·schema·표시 문구(`lifestyle/`), 시즌 프로필 field(`fields.ts`), 공개 프로필과 궁합 결과
schema(`public.ts`·`compatibility.ts`)를 담고, 사용자 API·사용자 Web과 공유 package·account contract가 씁니다. library 이름·type·tag는 결정 기록 [`infra.arch.code-unit`](../../../docs/architecture/decisions/infra.md#infraarchcode-unit)이
소유하고, 규칙의 원본은 [프로필 모델 정책](../../../docs/policies/profile-model.md)입니다.

## 공개 surface

- `@repo/profile-contract` 하나(`src/index.ts`)만 export합니다. 하위 경로 export는 없습니다.
- 궁합 점수 계산 같은 순수 규칙은 [`@repo/profile-util`](../util/README.md)에 있습니다.

## 의존 규칙

- dependency는 `zod`뿐입니다. `@repo/shared`와 `@repo/account-contract`를 import하지 않습니다. 공유 package(현재 사용자·home·season·
  roommate search·campus·dormitory contract)와 account contract(가입 요청·학업 identity)가 이 package를 import하므로, 거꾸로
  import하면 package 순환이 됩니다([#1161](https://github.com/woohyun365/dormduri/issues/1161)).
- `src`는 renderer 중립 code입니다. `eslint.config.mjs`가 import 허용 목록(package 안 상대 경로, `zod`)과 browser·Node 전역·동적
  import 금지를 두고, `test/architecture/renderer-neutral-boundary.spec.ts`가 실제 `src` 전체를 lint합니다. 규칙의 원본은
  [화면 계층 README](../../../apps/web/src/screens/README.md)의 model 경계 절입니다.
- project 사이 의존은 `package.json` `nx.tags`와 project graph 검사(`scripts/ci/lanes/project-graph-boundary.mjs`)의 tag 허용 표가
  막습니다. `scope:profile`은 profile·tooling scope만, `type:contract`는 contract·config type만 의존합니다.

## 명령

- build: `pnpm --dir packages/profile/contract build`(tsc로 `dist`, `exports`가 `dist`를 가리킴). account contract·공유 package·app보다
  먼저 build합니다. root `pnpm shared:build`와 app의 `ci:prepare`가 이 순서로 build합니다.
- test: `pnpm --dir packages/profile/contract test`(build 뒤 Vitest). contract spec은 `test/contracts/`, 경계 spec은
  `test/architecture/`에 있고 package 이름(`@repo/profile-contract`, build된 `dist`)으로 import합니다.
- lint·typecheck: `pnpm --dir packages/profile/contract lint`, `pnpm --dir packages/profile/contract typecheck:test`. root
  `pnpm shared:lint`·`pnpm shared:typecheck`·`pnpm shared:typecheck:test`가 공유 package와 함께 돌리고, CI는 `shared` 행이 돌립니다.
