# @repo/notifications-data-access

회원 알림을 쓰는 domain data-access library(`type:data-access-api`, `scope:notifications`)입니다. 알림 행, 발행 대기열 행, 메일로도 보내는
종류의 메일 대기열 행, 대기열 깨우기 신호(NOTIFY)를 부르는 쪽 transaction 안에서 함께 씁니다. 사용자 API와 백오피스 API(문의 답변·해결·닫기, 신고 결정, 운영자의 직접 조치)가 같은 함수를 씁니다. library 이름·type·tag의 기준은 결정 기록
[`infra.arch.code-unit`](../../../docs/architecture/decisions/infra.md#infraarchcode-unit)이 소유하고, 알림 규칙의 원본은
[알림함 정책](../../../docs/policies/notification-inbox.md)입니다.

## 공개 surface

- `@repo/notifications-data-access` 하나(`src/index.ts`)만 export합니다.
- `writer.ts`: `writeNotification(tx, input, { outboxChannel })`이 알림 하나를 씁니다(`NI-R1`·`NI-R15`).
  - payload는 그 종류의 contract schema(`notificationPayloadSchemaByKind`)로 거릅니다. 상태·분류·시각만 들어가고, 다른 칸은 거절합니다.
  - 이동 대상 종류는 알림 종류에서 정해지고(`NOTIFICATION_TARGET_TYPE_BY_KIND`), 부르는 쪽은 대상 id만 넘깁니다.
  - 보낸 사람은 회원(`userId` 있음)·운영팀·서비스 셋입니다(`NI-R12`). 회원이 아니면 보낸 회원 id 칸이 비고, DB CHECK가 이를 지킵니다.
  - 받는 회원이 이 사건의 알림을 이미 가졌으면 아무것도 쓰지 않고 신호도 보내지 않으며 `created: false`와 그 알림 id를 돌려줍니다(`NI-R13`).
  - 발행·메일 대기열 행에는 알림 id와 전달 상태만 들어가고 알림 내용과 메일 주소는 들어가지 않습니다. 신호 값은 고정 문자열입니다(`NI-R6`).
- `delivery-policy.ts`: 종류마다 회원이 끌 수 있는지(`NOTIFICATION_OPT_OUT_BY_KIND`, `NI-R16`)와 어느 채널로 보낼지(`notificationChannels`, `NI-R17`)를
  정합니다. 종류를 더하면 map에 행이 없어 typecheck가 실패합니다. 모든 종류가 알림함(`INBOX`)으로 가고, 운영팀 답변과 해결·종료
  (`SUPPORT_TICKET_REPLIED`·`SUPPORT_TICKET_RESOLVED`), 이의 결과(`SUPPORT_APPEAL_RESOLVED`), 이용 정지·영구정지 고지(`ENFORCEMENT_APPLIED` 가운데 두 조치), 계정을 다시 쓸 수 있게 된 조치 풀림(`ENFORCEMENT_LIFTED`)은 메일(`EMAIL`)로도 갑니다. 회원이 그 문의의 메일을 켰는지는 여기서 읽지 않고
  사용자 API의 메일 dispatcher가 보낼 때 읽습니다. `writeNotification`은 쓰기 전에 이 함수를 부릅니다. 알림함이 빠진 종류는 아무것도 쓰지 않고 오류를 냅니다.
- `source-event-key.ts`: 원천 사건 키를 만드는 함수 묶음 `notificationSourceEventKeys`입니다. 키 type은 이 함수만 만들 수 있어서 부르는
  쪽이 문자열을 짓지 않습니다. 문의 접수(문의 id), 답변(답변 message id), 해결·닫힘(문의 id·새 상태·바뀐 시각), 이의 결정(문의 id), 신고 접수(신고 id), 신고 결과(신고 id), 조치 고지(고지 id), 조치 풀림(고지 id),
  대화방 시작(대화방 id)입니다.
- `outbox-signal.ts`: 대기열 channel의 기본 이름과 신호 값, DB schema에서 실제 channel 이름을 만드는
  `notificationOutboxChannel(schema)`입니다. 사용자 API는 자기 LISTEN channel 이름 규칙으로 만들어 넘기고, 백오피스 API는 이 함수를
  씁니다. 두 규칙이 같은 이름을 내는지는 사용자 API test가 대조합니다.

## 의존 규칙

- package dependency는 `@repo/notifications-contract`(종류·이동 대상·payload schema)와 `@repo/database`(Prisma client type·TypedSQL)뿐이고, 그 밖에는 `node:crypto`만 씁니다.
  framework와 app을 import하지 않습니다. `eslint.config.mjs`의 import 허용 목록이 이를 막습니다.
- project 사이 의존은 `package.json` `nx.tags`와 project graph 검사(`scripts/ci/lanes/project-graph-boundary.mjs`)의 tag 허용
  표가 막습니다. 두 API만 이 library를 의존할 수 있고 두 Web은 의존할 수 없습니다.
- 알림을 읽고 읽음 표시하는 일, 대기열 발행과 메일 발송(dispatcher), 보낸 사람 표시 이름은 사용자 API 알림 module이 소유합니다.

## 명령

- build: `pnpm --dir packages/notifications/data-access build`. `@repo/database` client와 `@repo/notifications-contract`를 만든
  다음에 build합니다. API `ci:prepare`와 root `pnpm notifications:build`가 이 순서로 부릅니다.
- test: `pnpm --dir packages/notifications/data-access test`(spec은 `src` 안 source 옆).
- lint·typecheck: `pnpm --dir packages/notifications/data-access lint`, `pnpm --dir packages/notifications/data-access typecheck:test`.
  root `pnpm lint`·`pnpm typecheck`·`pnpm check`가 함께 돌립니다.
