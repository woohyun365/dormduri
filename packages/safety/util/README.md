# @repo/safety-util

Safety domain의 순수 규칙 library(`type:util`, `scope:safety`)입니다. 신고 상태 목록(전체·열린 상태·끝난 상태), 허용하는 상태 전이,
회원에게 보이는 단계와 큰 범위 결과(`report-status.ts`), 제재 단계 제안과 정지 기간(`sanction-step.ts`), 조치의 상태와 이의 기간(`enforcement-record.ts`)을 담습니다. 두 API가 쓰고, 백오피스 Web은 정지 기간(`SUSPENSION_DAYS`), 이의
기간(`CONTENT_MEASURE_APPEAL_DAYS`)과 단계 제안에 세는 기간(`SANCTION_HISTORY_DAYS`)만 읽어 글로 보입니다. library 이름·type·tag는 결정 기록
[`infra.arch.code-unit`](../../../docs/architecture/decisions/infra.md#infraarchcode-unit)이 소유하고, 규칙의 원본은
[신고·제재 정책](../../../docs/policies/incident-enforcement.md)입니다.

## 공개 surface

- `@repo/safety-util` 하나(`src/index.ts`)만 export합니다.
- 회원 응답 schema와 type은 [`@repo/safety-contract`](../contract/README.md)에 있습니다.
- 열린 상태 목록은 여기 하나입니다. 사용자 API의 `report-open-status.policy.ts`가 DB enum 값인지 type으로 확인해 내보내고, 중복 접수와 탈퇴
  보존 판정이 그것을 읽습니다. DB의 partial unique index 조건은 `report-open-status.spec.ts`가 같은 목록인지 대조합니다.

## 의존 규칙

- dependency는 `@repo/safety-contract`뿐입니다. `@repo/shared`·`@repo/database`·app·Node·browser API를 쓰지 않습니다.
- `src`는 renderer 중립 code입니다. `eslint.config.mjs`가 import 허용 목록(package 안 상대 경로, `@repo/safety-contract`, `zod`)과
  browser·Node 전역·동적 import 금지를 두고, `test/architecture/renderer-neutral-boundary.spec.ts`가 실제 `src` 전체를 lint합니다.
  규칙의 원본은 [화면 계층 README](../../../apps/web/src/screens/README.md)의 model 경계 절입니다.
- project 사이 의존은 `package.json` `nx.tags`와 project graph 검사(`scripts/ci/lanes/project-graph-boundary.mjs`)의 tag 허용 표가
  막습니다. `type:util`은 util·contract·config type만 의존합니다. 같은 검사가 이 이름의 `type:util` tag와 외부 runtime 의존
  (`zod`만, 지금은 없음)을 지킵니다.

## 명령

- build: `pnpm --dir packages/safety/util build`. `@repo/safety-contract` 다음, app보다 먼저 build합니다. root `pnpm shared:build`와
  app의 `ci:prepare`가 이 순서로 build합니다.
- test: `pnpm --dir packages/safety/util test`. 규칙의 동작 test는 `test/report-status.spec.ts`·`test/sanction-step.spec.ts`, 경계 spec은 `test/architecture/`에 있습니다.
- lint·typecheck: `pnpm --dir packages/safety/util lint`, `pnpm --dir packages/safety/util typecheck:test`. root `pnpm shared:lint`·
  `pnpm shared:typecheck`·`pnpm shared:typecheck:test`가 공유 package와 함께 돌립니다.
