# @repo/account-contract

Account domain의 contract library(`type:contract`, `scope:account`)입니다. 인증 요청·응답·정책 상수·session contract(`auth/`)와 회원의
계정·표시 identity·학업 identity, 정보 수정·탈퇴 요청 contract(`user/`)를 담고, 사용자 API·사용자 Web과 공유 package가 씁니다. library
이름·type·tag는 결정 기록
[`infra.arch.code-unit`](../../../docs/architecture/decisions/infra.md#infraarchcode-unit)이 소유하고, 규칙의 원본은
[계정 정책](../../../docs/policies/account.md)·[인증 정책](../../../docs/policies/authentication.md)·
[프로필 모델 정책](../../../docs/policies/profile-model.md)입니다.

## 공개 surface

- `@repo/account-contract` 하나(`src/index.ts`)만 export합니다. 하위 경로 export는 없습니다.
- season·match·기숙사 상태를 합친 현재 사용자 응답과 그것을 담는 정보 수정 응답·onboarding 알림 닫기 요청은 공유 package
  `@repo/shared/current-user`에 있습니다. 그 contract가 season·match contract를 import하므로 여기에 두면 package 순환이 됩니다
  ([#1161](https://github.com/woohyun365/dormduri/issues/1161)).

## 의존 규칙

- dependency는 `zod`, `@repo/profile-contract`(성별·캠퍼스·단과대와 학업 identity의 프로필 field), `@repo/legal-contract`(가입 법적
  동의)입니다. `@repo/shared`를 import하지 않습니다.
- `src`는 renderer 중립 code입니다. `eslint.config.mjs`가 import 허용 목록(package 안 상대 경로, `@repo/legal-contract`,
  `@repo/profile-contract`, `zod`)과 browser·Node 전역·동적 import 금지를 두고, `test/architecture/renderer-neutral-boundary.spec.ts`가
  실제 `src` 전체를 lint합니다. 규칙의 원본은 [화면 계층 README](../../../apps/web/src/screens/README.md)의 model 경계 절입니다.
- project 사이 의존은 `package.json` `nx.tags`와 project graph 검사(`scripts/ci/lanes/project-graph-boundary.mjs`)의 tag 허용 표가
  막습니다. `scope:account`는 account·tooling scope와 profile·Legal contract만, `type:contract`는 contract·config type만 의존합니다.

## 명령

- build: `pnpm --dir packages/account/contract build`. profile·Legal contract 다음, 공유 package·app보다 먼저 build합니다. root
  `pnpm shared:build`와 app의 `ci:prepare`가 이 순서로 build합니다.
- test: `pnpm --dir packages/account/contract test`(build 뒤 Vitest). contract spec은 `test/contracts/`, 경계 spec은
  `test/architecture/`에 있습니다.
- lint·typecheck: `pnpm --dir packages/account/contract lint`, `pnpm --dir packages/account/contract typecheck:test`. root
  `pnpm shared:lint`·`pnpm shared:typecheck`·`pnpm shared:typecheck:test`가 공유 package와 함께 돌리고, CI는 `shared` 행이 돌립니다.
