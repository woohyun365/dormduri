# @repo/profile-util

Profile domain의 순수 규칙 library(`type:util`, `scope:profile`)입니다. 생활 습관 두 사람의 방향별 점수, 공개 프로필 궁합 결과 계산,
점수 계산 가능 여부(`compatibility-scoring.ts`)를 담고, 사용자 API의 매칭 점수 projection과 사용자 Web이 같은 규칙을 씁니다. library
이름·type·tag와 만들지 않은 type의 만들 조건은 결정 기록
[`infra.arch.code-unit`](../../../docs/architecture/decisions/infra.md#infraarchcode-unit)이 소유합니다.

## 공개 surface

- `@repo/profile-util` 하나(`src/index.ts`)만 export합니다.
- schema와 type은 [`@repo/profile-contract`](../contract/README.md)에 있습니다.

## 의존 규칙

- dependency는 `@repo/profile-contract`뿐입니다. `@repo/shared`·`@repo/account-contract`·app·Node·browser API를 쓰지 않습니다.
- `src`는 renderer 중립 code입니다. `eslint.config.mjs`가 import 허용 목록(package 안 상대 경로, `@repo/profile-contract`, `zod`)과
  browser·Node 전역·동적 import 금지를 두고, `test/architecture/renderer-neutral-boundary.spec.ts`가 실제 `src` 전체를 lint합니다.
  규칙의 원본은 [화면 계층 README](../../../apps/web/src/screens/README.md)의 model 경계 절입니다.
- project 사이 의존은 `package.json` `nx.tags`와 project graph 검사(`scripts/ci/lanes/project-graph-boundary.mjs`)의 tag 허용 표가
  막습니다. `type:util`은 util·contract·config type만 의존합니다. 같은 검사가 이 이름의 `type:util` tag와 외부 runtime 의존
  (`zod`만, 지금은 없음)을 지킵니다.
- 공유 package와 백오피스 app은 이 package를 쓰지 않아, 이 package만 바꾼 변경은 백오피스 CI 행을 고르지 않습니다.

## 명령

- build: `pnpm --dir packages/profile/util build`. `@repo/profile-contract` 다음, app보다 먼저 build합니다. root `pnpm shared:build`와
  app의 `ci:prepare`가 이 순서로 build합니다.
- test: `pnpm --dir packages/profile/util test`. 이 package의 spec은 경계 spec(`test/architecture/`)이고, 점수 규칙의 동작 test는
  사용자 API(`apps/api/src/matches/scoring/match-score.shared-algorithm.spec.ts`)와 사용자 Web
  (`apps/web/src/screens/landing/model/comparePairs.test.ts`)에 있습니다.
- lint·typecheck: `pnpm --dir packages/profile/util lint`, `pnpm --dir packages/profile/util typecheck:test`. root `pnpm shared:lint`·
  `pnpm shared:typecheck`·`pnpm shared:typecheck:test`가 공유 package와 함께 돌립니다.
