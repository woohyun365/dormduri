# @repo/notifications-contract

알림 domain의 contract library(`type:contract`, `scope:notifications`)입니다. 회원 알림함의 종류·이동 대상·payload와 서버가 내보내는
알림(`notification.ts`), 클라이언트가 받는 알림(`received.ts`), 목록·안 읽은 수·읽음의 요청·응답(`api.ts`), 실시간 event와 namespace·event
이름(`realtime.ts`)을 담습니다. library 이름·type·tag는 결정 기록
[`infra.arch.code-unit`](../../../docs/architecture/decisions/infra.md#infraarchcode-unit)이 소유하고, 규칙의 원본은
[알림함 정책](../../../docs/policies/notification-inbox.md)입니다.

사용자 API(목록·읽음 응답과 실시간 event), 두 API가 함께 쓰는 알림 writer(`@repo/notifications-data-access`), 사용자 Web(알림함과 안
읽은 수, `apps/web/src/notifications`)이 이 library를 의존합니다.

## 공개 surface

- `@repo/notifications-contract` 하나(`src/index.ts`)만 export합니다. 하위 경로 export는 없습니다. 날짜 schema(`src/date.ts`)는 package
  안에서만 씁니다.
- 내보내는 schema와 받는 schema가 따로 있습니다.
  - 서버는 `notificationSchema`와 이름에 `received`가 없는 응답·event schema로 내보냅니다. 모두 strict라서 회원 id, 저장 칸, 이 contract에
    없는 새 칸이 새면 실패합니다.
  - Web·앱은 `received…Schema`로 읽습니다. 모르는 칸은 버리고, 모르는 종류의 알림은 `{ id, kind: 'UNKNOWN', readAt, createdAt }`로 바꿉니다.
    그래서 모르는 종류 하나가 섞여도 목록과 event를 읽습니다. 아는 종류인데 칸이 빠지거나 값이 틀리면 거절합니다. 바꾼 값을 다시 읽어도(BFF
    다음 화면) 결과가 같습니다.
- 알림의 대상 id는 `target` 한 곳에만 있고, 보낸 사람은 종류와 표시 이름(`sender`)만 있습니다. 회원 id 칸은 없습니다.
- `payload`는 상태·분류·시각만 담고, 저장하는 쪽도 `notificationPayloadSchemaByKind`의 같은 schema를 씁니다. 문의 분류는 문자열입니다. 여기에 분류
  값 목록을 두면 분류가 늘 때 옛 Web이 아는 종류를 거절합니다.
- `subject`는 문의 알림에 붙는 본인 문의의 제목입니다. payload에 저장하지 않고 내보낼 때 읽어 붙이는 칸이며, 제목이 없는 종류와 문의가 없는
  경우는 null입니다.
- 목록의 항목은 알림함의 한 줄(`NI-R18`)입니다. 가장 새 알림의 모양 그대로에 `line`(`line.ts`)이 붙습니다. `line.count`는 가장 새 알림과 같은 종류의
  안 읽은 알림 수이고, 읽은 줄이면 함께 읽은 수입니다. `line.report`는 본인 신고 기록의 종류, 상대의 닉네임, 탈퇴했는지이며 신고 줄에만 있습니다. `readAt`은 줄의 값이라 하나라도
  안 읽었으면 null입니다. 줄로 모으는 이동 대상은 `NOTIFICATION_LINE_TARGET_TYPES`가 정합니다. 실시간 event의 알림에는 `line`이 없습니다.
- 종류를 더하는 변경은 `notificationKindSchema`, 이동 대상(`NOTIFICATION_TARGET_TYPE_BY_KIND`), payload, 두 알림 schema를 함께 고칩니다. 이동
  대상과 payload는 `NotificationKind`를 key로 하는 record라서 빠지면 typecheck가 실패하고, 두 schema는 종류마다 견본을 읽는 test가 실패합니다.
- 여러 알림 읽음의 응답은 바뀐 수와 읽은 시각뿐입니다. 다른 회원의 id와 없는 id를 이미 읽은 id와 구분해 알리지 않습니다.
- 알림 하나를 읽으면 그 줄에서 그 알림까지 읽습니다. `markNotificationTargetReadRequestSchema`는 상세를 바로 연 화면이 보여 준 때(`through`)까지의 알림을 읽습니다.
- 같은 event가 두 번 올 수 있으므로 받는 쪽은 알림 id로 접습니다.

## 의존 규칙

- dependency는 `zod`뿐입니다. `@repo/shared`를 import하지 않습니다(src·test 모두).
- `src`는 renderer 중립 code입니다. `eslint.config.mjs`가 import 허용 목록(package 안 상대 경로, `zod`)과 browser·Node 전역·동적
  import 금지를 두고, `test/architecture/renderer-neutral-boundary.spec.ts`가 실제 `src` 전체를 lint합니다. 규칙의 원본은
  [화면 계층 README](../../../apps/web/src/screens/README.md)의 model 경계 절입니다.
- project 사이 의존은 `package.json` `nx.tags`와 project graph 검사(`scripts/ci/lanes/project-graph-boundary.mjs`)의 tag 허용 표가
  막습니다. `scope:notifications`는 notifications·tooling scope와 database package만 의존하고, `type:contract`는 contract·config type만
  의존합니다. 두 API와 두 Web은 이 library를 의존할 수 있습니다.

## 명령

- build: `pnpm --dir packages/notifications/contract build`(tsc로 `dist`, `exports`가 `dist`를 가리킴). root `pnpm shared:build`, 두 API와 cross-app e2e의
  `ci:prepare`가 build합니다. 그 filter는 정확한 package 이름입니다. `@repo/notifications-*` glob은 database client가 필요한 data-access
  library까지 고릅니다.
- test: `pnpm --dir packages/notifications/contract test`(build 뒤 Vitest). contract spec은 `test/contracts/`, 경계·export spec은
  `test/architecture/`에 있고 package 이름(`@repo/notifications-contract`, build된 `dist`)으로 import합니다.
- lint·typecheck: `pnpm --dir packages/notifications/contract lint`, `pnpm --dir packages/notifications/contract typecheck:test`. root
  `pnpm shared:lint`·`pnpm shared:typecheck`·`pnpm shared:typecheck:test`가 함께 돌리고, CI는 `shared` 행이 돌립니다.
