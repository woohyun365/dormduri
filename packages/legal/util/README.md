# @repo/legal-util

Legal domain의 순수 규칙 library(`type:util`, `scope:legal`)입니다. 판 timeline(시행 시각·상태·적용기간), 조항 대조, digest 입력
정규화를 담고, 사용자 API·백오피스 API·사용자 Web·백오피스 Web과 seed가 함께 씁니다. library 이름·type·tag와 만들지 않은 type의
만들 조건은 결정 기록 [`infra.arch.code-unit`](../../../docs/architecture/decisions/infra.md#infraarchcode-unit)이 소유합니다.

## 공개 surface

- `@repo/legal-util` 하나(`src/index.ts`: `timeline.ts`·`comparison.ts`·`digest.ts`)만 export합니다.
- schema와 type은 [`@repo/legal-contract`](../contract/README.md)에 있습니다.

## 의존 규칙

- dependency는 `@repo/legal-contract`뿐입니다. `@repo/shared`·app·Node·browser API를 쓰지 않습니다. 시각이 필요한 함수는 호출하는
  쪽이 `now`를 인자로 넘깁니다.
- `src`는 renderer 중립 code입니다. `eslint.config.mjs`가 import 허용 목록(package 안 상대 경로, `@repo/legal-contract`, `zod`)과
  browser·Node 전역·동적 import 금지를 두고, `test/architecture/renderer-neutral-boundary.spec.ts`가 실제 `src` 전체를 lint합니다.
  규칙의 원본은 [화면 계층 README](../../../apps/web/src/screens/README.md)의 model 경계 절입니다.
- project 사이 의존은 `package.json` `nx.tags`와 project graph 검사(`scripts/ci/lanes/project-graph-boundary.mjs`)의 tag 허용 표가
  막습니다. `type:util`은 util·contract·config type만 의존합니다. 같은 검사가 이 이름의 `type:util` tag와 외부 runtime 의존
  (`zod`만, 지금은 없음)을 지킵니다.

## 명령

- build: `pnpm --dir packages/legal/util build`. `@repo/legal-contract` 다음, app보다 먼저 build합니다. root `pnpm shared:build`와
  app의 `ci:prepare`가 이 순서로 build합니다.
- test: `pnpm --dir packages/legal/util test`. `src/legal-version-model.spec.ts`는 두 Legal library의 surface를 합쳐 읽어 export가
  빠지면 단언으로 실패합니다.
- lint·typecheck: `pnpm --dir packages/legal/util lint`, `pnpm --dir packages/legal/util typecheck:test`. root `pnpm shared:lint`·
  `pnpm shared:typecheck`·`pnpm shared:typecheck:test`가 공유 package와 함께 돌립니다.
