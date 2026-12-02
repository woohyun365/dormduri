# @repo/legal-contract

Legal domain의 contract library(`type:contract`, `scope:legal`)입니다. 법적 문서·판·동의의 zod schema와 type을 담고, 사용자
Web·API와 백오피스 Web·API가 함께 씁니다. library 이름·type·tag와 만들지 않은 type의 만들 조건은 결정 기록
[`infra.arch.code-unit`](../../../docs/architecture/decisions/infra.md#infraarchcode-unit)이 소유합니다.

## 공개 surface

- `@repo/legal-contract` 하나(`src/index.ts`)만 export합니다. 하위 경로 export는 없습니다.
- 판 timeline·조항 대조·digest 같은 순수 규칙은 [`@repo/legal-util`](../util/README.md)에 있습니다.

## 의존 규칙

- dependency는 `zod`뿐입니다. `@repo/shared`를 import하지 않습니다. 공유 package의 가입 요청 contract와 백오피스 Legal API
  contract가 이 package를 import하므로, 거꾸로 import하면 package 순환이 됩니다. 그래서 ISO 시각 schema는 공유
  `isoDateTimeStringSchema`와 같은 규칙(`z.iso.datetime({ offset: true })`)을 이 package 안에 두고, 공유 package의 date contract
  spec이 두 schema의 판정이 같은지 지킵니다([date-only 정규화 규칙](../../../docs/architecture/data/date-only-normalization-rule.md)).
- `src`는 renderer 중립 code입니다. `eslint.config.mjs`가 import 허용 목록(package 안 상대 경로, `zod`)과 browser·Node 전역·동적
  import 금지를 두고, `test/architecture/renderer-neutral-boundary.spec.ts`가 실제 `src` 전체를 lint합니다. 규칙의 원본은
  [화면 계층 README](../../../apps/web/src/screens/README.md)의 model 경계 절입니다.
- project 사이 의존은 `package.json` `nx.tags`와 project graph 검사(`scripts/ci/lanes/project-graph-boundary.mjs`)의 tag 허용 표가
  막습니다. `type:contract`는 contract·config type만 의존합니다. 같은 검사가 이 이름의 `type:contract` tag와 외부 runtime
  의존(`zod`만)을 지킵니다.

## 명령

- build: `pnpm --dir packages/legal/contract build`(tsc로 `dist`, `exports`가 `dist`를 가리킴). 공유 package와 app보다 먼저
  build합니다. root `pnpm shared:build`와 app의 `ci:prepare`가 이 순서로 build합니다.
- test: `pnpm --dir packages/legal/contract test`(build 뒤 Vitest). spec은 source 옆 `src/*.spec.ts`와 `test/architecture/`에
  있습니다.
- lint·typecheck: `pnpm --dir packages/legal/contract lint`, `pnpm --dir packages/legal/contract typecheck:test`. root
  `pnpm shared:lint`·`pnpm shared:typecheck`·`pnpm shared:typecheck:test`가 공유 package와 함께 돌리고, CI는 Shared contract gate가
  돌립니다.
