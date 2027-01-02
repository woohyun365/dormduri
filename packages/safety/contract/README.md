# @repo/safety-contract

Safety domain의 contract library(`type:contract`, `scope:safety`)입니다. 회원이 보는 신고 contract(신고하기 요청·접수 응답,
신고 빈도 제한 429 본문, 내 신고 목록·하나 읽기, `report.ts`), 조치 고지 contract(목록·하나 읽기, `enforcement.ts`), 기록 요약
(`records.ts`)과 신고·조치를 가리키는 본인 이의 문의 칸(`appeal.ts`)을 담고, 사용자 API·사용자 Web이 씁니다. library 이름·type·tag는 결정 기록
[`infra.arch.code-unit`](../../../docs/architecture/decisions/infra.md#infraarchcode-unit)이 소유하고, 규칙의 원본은
[신고·제재 정책](../../../docs/policies/incident-enforcement.md)입니다. 차단·북마크 contract는 `@repo/shared/social-safety`에 남습니다.

## 공개 surface

- `@repo/safety-contract` 하나(`src/index.ts`)만 export합니다. 하위 경로 export는 없습니다. 날짜 schema(`src/date.ts`)와 시즌 밖 거름
  (`src/season.ts`)은 package 안에서만 씁니다.
- 회원 응답은 상대에게 내린 조치의 종류·기간, 위험 등급, 운영자 메모, 운영 결과 `DISMISSED`를 담지 않습니다. 처리 결과는
  `ACTION_TAKEN`·`NO_ACTION` 둘로만 보입니다.
- 신고 목록과 상세의 단계 시각·처리 결과 칸은 값이 없으면 `null`이고 빠지지 않습니다. 조치 종류는 제재 장부 다섯과 임시조치
  둘(`CONTENT_HIDDEN`·`NICKNAME_REPLACED`)뿐입니다.
- 조치 고지의 범위(`scope`)와 근거(`policyBasis`)는 code입니다. 문장은 사용자 Web이 code마다 하나씩 갖고, `seasonLabel`은 범위와
  따로 보입니다. 규칙은 결정 기록 [`fe.ds.copy-authority`](../../../docs/architecture/decisions/fe.md#fedscopy-authority)에 있습니다.
- 조치 고지의 `closure`(`REVOKED`·`REPLACED`·`RESTORED`)는 운영자가 취소하거나 바꾸거나 되돌린 고지에만 있습니다. 취소한 사유는 없습니다.
- 조치 상세의 이의 칸은 최종 결정이 난 뒤에만 `appealDecision`(결과와 시각)을, 이의의 결정으로 생긴 조치의 상세는 `fromAppealDecision: true`를 싣습니다. 둘 다 운영자가 결정하기 전에는 응답에 없습니다. 운영자의 이유는
  없습니다.
- 사용자 Web은 응답을 strict schema로 읽고 배포는 API가 먼저입니다. 칸이나 값을 더할 때는 그 값을 받는 Web을 먼저 배포한 뒤 API가
  냅니다. 줄일 때는 API가 이미 내지 않는 값만 지웁니다. 사용자 release 선언 전에는 Owner가 확인한 변경만 API와 Web을 한 번에 바꿀 수 있습니다. 그
  PR에는 배포하는 동안 열리지 않는 화면과 되돌리는 순서를 적습니다.
- 두 목록 query의 시즌 거름은 `seasonId`(시즌 하나)와 `seasonScope=OUTSIDE_SEASON`(기록 요약의 시즌 밖 줄) 가운데 하나만 받습니다.
  함께 보내면 거절합니다. 기록 요약의 수는 끝난 신고와 끝난 조치만 셉니다.
- 두 목록 query의 `year`는 한국 시간의 네 자리 해 하나입니다. 신고는 접수한 날, 조치는 시작한 날로 거릅니다. 기록이 있는 해는
  `safetyRecordYearsSchema`가 최신부터 줍니다.

## 의존 규칙

- dependency는 `zod`뿐입니다. `@repo/shared`를 import하지 않습니다(src·test 모두). 신고 접수 알림 payload case는 알림 contract
  spec(`packages/shared/test/contracts/notifications/`)이 소유합니다.
- `src`는 renderer 중립 code입니다. `eslint.config.mjs`가 import 허용 목록(package 안 상대 경로, `zod`)과 browser·Node 전역·동적
  import 금지를 두고, `test/architecture/renderer-neutral-boundary.spec.ts`가 실제 `src` 전체를 lint합니다. 규칙의 원본은
  [화면 계층 README](../../../apps/web/src/screens/README.md)의 model 경계 절입니다.
- project 사이 의존은 `package.json` `nx.tags`와 project graph 검사(`scripts/ci/lanes/project-graph-boundary.mjs`)의 tag 허용 표가
  막습니다. `scope:safety`는 safety·tooling scope, database package, account contract만 의존하고, `type:contract`는 contract·config
  type만 의존합니다. account contract는 safety를 의존하지 못합니다.

## 명령

- build: `pnpm --dir packages/safety/contract build`(tsc로 `dist`, `exports`가 `dist`를 가리킴). app보다 먼저 build합니다. root
  `pnpm shared:build`와 사용자 API·Web의 `ci:prepare`가 build합니다.
- test: `pnpm --dir packages/safety/contract test`(build 뒤 Vitest). contract spec은 `test/contracts/`, 경계·export spec은
  `test/architecture/`에 있고 package 이름(`@repo/safety-contract`, build된 `dist`)으로 import합니다.
- lint·typecheck: `pnpm --dir packages/safety/contract lint`, `pnpm --dir packages/safety/contract typecheck:test`. root
  `pnpm shared:lint`·`pnpm shared:typecheck`·`pnpm shared:typecheck:test`가 함께 돌리고, CI는 `shared` 행이 돌립니다.
