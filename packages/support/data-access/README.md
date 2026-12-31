# @repo/support-data-access

문의 상태 규칙과 운영자 처리(답변·해결·닫기, 이의의 최종 결정)를 담은 domain data-access library(`type:data-access-api`, `scope:support`)입니다. 사용자
API는 상태 규칙과 이의 판정을, 백오피스 API는 상태 규칙과 운영자 처리 함수를 씁니다. library 이름·type·tag의 기준은 결정 기록
[`infra.arch.code-unit`](../../../docs/architecture/decisions/infra.md#infraarchcode-unit)이 소유하고, 문의 규칙의 원본은
[Support Center 정책](../../../docs/policies/support-communication.md)입니다.

## 공개 surface

- `@repo/support-data-access` 하나(`src/index.ts`)만 export합니다.
- `ticket-status.ts`: 회원 글·운영자 답변·해결·닫기가 허용되는 상태, 열린 상태 목록과 운영자가 답할 상태 목록, 자동 닫힘 대상 상태(답을 기다리는 이의는 닫지 않음. 닫기까지의 날 수는 `@repo/shared/support`의 `SUPPORT_TICKET_AUTO_CLOSE_DAYS`), 상태를 쓴 시각을 앞
  값보다 늘 늦게 정하는 `nextStatusChangedAt`입니다.
- `operator-actions.ts`: `replyToSupportTicket(tx, …)`과 `resolveSupportTicket(tx, …)`이 부르는 쪽 transaction 안에서 문의와 메시지를
  씁니다.
  - 부르는 쪽은 같은 transaction에서 운영 감사 행을 먼저 쓰고 그 id를 `actor.auditEventId`로 넘깁니다. 운영자 계정 id는 회원 서비스
    table에 남지 않습니다.
  - 읽은 상태와 `statusChangedAt`이 그대로일 때만 씁니다. 그 사이 다른 처리가 있었으면 메시지를 쓰지 않고
    `TICKET_ALREADY_HANDLED`로 끝납니다. 이 거절이 살아 있으려면 부르는 쪽이 직렬화 재시도로 감싸지 않아야 합니다(재시도는 새 상태를 읽고
    두 번째 처리를 넣음).
  - 부르는 쪽이 `expectedStatusChangedAt`(운영자가 본 문의의 `statusChangedAt`)을 넘기면 지금 값과 다를 때도 같은 오류로 끝납니다. 운영자가
    읽지 않은 회원 글 뒤에 답변이 붙지 않게 합니다.
  - 알림과 감사는 쓰지 않습니다. 결과로 받는 회원·상태·바뀐 시각·메시지 id를 돌려주고 부르는 쪽이 이어 씁니다.
  - 조치에 대한 이의는 `decideSupportAppeal(tx, …)`만 끝냅니다. 답변과 결정 열 셋(`appealOutcome`·`appealDecidedAt`·`appealAuditEventId`)을 쓰고 문의를 닫습니다. 조치를 바꾸는
    일은 부르는 쪽이 같은 transaction에서 합니다. 이런 이의에 `WAITING_USER`가 아닌 답변이나 해결·닫기를 부르면 `APPEAL_NEEDS_DECISION`, 다른 문의를 결정하려 하면
    `APPEAL_NOT_DECIDABLE`로 끝납니다. 결정은 `expectedStatusChangedAt`이 필수라 직렬화 재시도 안에서도 두 번 들어가지 않습니다.
- `appeal.ts`: 문의가 조치에 대한 이의인지 답하는 `isMeasureAppeal`과, 어떤 조치가 이의의 결정으로 생겼는지 답하는 `cameFromAppealDecision(tx, …)`입니다. 사용자 API는 그런 조치에
  이의를 받지 않습니다([IE-R9](../../../docs/policies/incident-enforcement.md)). `readMeasureAppeals(tx, …)`는 회원이 조치마다 보낸 이의를 읽고, `recordMailedMeasureAppeal(tx, …)`은 메일로 온
  이의를 회원의 첫 글로 접수합니다. 조치가 그 회원의 것이고 이의를 받을 수 있는지는 부르는 쪽이 같은 transaction에서 먼저 확인합니다.
- `open-ticket.ts`: 회원의 그 분류·대상 문의 가운데 해결되거나 닫히지 않은 것을 읽는 `readOpenSupportTickets(tx, …)`와, 그 문의들의 상태를 두고 시각만
  한 값으로 옮기는 `moveOpenSupportTickets(tx, …)`입니다. 백오피스 API는 탈퇴를 실행할 때 열린 탈퇴 요청의 시각을 옮겨, 그 전에 문의를 읽은 철회가
  닫지 못하게 합니다. 옮기는 쪽은 읽기와 쓰기를 한 Serializable transaction에서 합니다.
- `withdrawal-request-policy.ts`: 운영자가 탈퇴를 실행할 수 있는지와 회원이 요청을 철회할 수 있는지를 함께 정하는 순수 함수
  `judgeWithdrawalRequest`입니다([IE-R8](../../../docs/policies/incident-enforcement.md)). DB를 읽지 않습니다.
- `ticket-state-error.ts`: 상태 때문에 거절된 쓰기 `SupportTicketStateError`입니다. HTTP 응답으로 바꾸는 일은 각 app이 합니다.

## 의존 규칙

- dependency는 `@repo/database`(Prisma client type·enum)뿐입니다. framework와 app을 import하지 않습니다. `eslint.config.mjs`의
  import 허용 목록이 이를 막습니다.
- project 사이 의존은 `package.json` `nx.tags`와 project graph 검사(`scripts/ci/lanes/project-graph-boundary.mjs`)의 tag 허용
  표가 막습니다. 두 API만 이 library를 의존할 수 있고 두 Web은 의존할 수 없습니다.
- 문의 작성·회원 글·자동 닫힘·파기는 사용자 API 문의 module이, 문의 목록·상세·열람 감사는 백오피스 API가 소유합니다.

## 명령

- build: `pnpm --dir packages/support/data-access build`. `@repo/database` client를 만든 다음에 build합니다. API `ci:prepare`와 root
  `pnpm support:build`가 이 순서로 부릅니다.
- test: `pnpm --dir packages/support/data-access test`(spec은 `src` 안 source 옆).
- lint·typecheck: `pnpm --dir packages/support/data-access lint`, `pnpm --dir packages/support/data-access typecheck:test`. root
  `pnpm lint`·`pnpm typecheck`·`pnpm check`가 함께 돌립니다.
