# Notifications API module architecture

알림함 도메인의 server-side boundary map이다. 이 문서는 다음 세션이 `apps/api/src/engagement/notifications` 책임, public surface, 수정 위치를 빠르게 파악하기 위한 orientation note다.

## Public boundary

외부 domain은 notification outbox/repository/dispatcher/payload internals를 import하지 않는다. 필요한 기능은 purpose-specific port token으로 사용한다.

- `NotificationsModule`: notification HTTP read model, writer port, chat-specific writer adapter wiring을 제공한다.
- `NOTIFICATION_WRITER`: social-safety/support/system/chat/matching이 durable `UserNotification` + outbox append를 요청할 때 사용하는 generic writer port다. 받는 회원, 보낸 사람(회원·운영팀·서비스), 원천 사건 키(`notificationSourceEventKeys`), 이동 대상 id, 종류별 payload를 받는다. 같은 사건 키가 이미 있으면 새 행·대기열 행·신호 없이 기존 알림 id를 돌려준다(`docs/policies/notification-inbox.md` NI-R13).
- `CHAT_THREAD_NOTIFICATION_WRITER`: chat thread created notification을 위한 adapter token이다. 내부 구현은 `NOTIFICATION_WRITER`를 호출한다.
- `NotificationQueryService`: internal module export가 필요한 read facade다. User-facing HTTP route는 `NotificationsService`와 controller가 소유한다.
- `NOTIFICATION_SUBJECT_READERS`: 알림함이 보이는 문의 제목과 신고 이름을 읽는 reader 등록 port다. safety는 본인 신고의 종류와 상대 이름 reader를 등록하고(`safety/reports/notifications/report-notification-name.registration.ts`), 목록만 이 이름을 읽는다(실시간 event에는 싣지 않음). support가 module 초기화 때 본인 문의 제목 reader를 등록하고(`engagement/support/notifications/support-notification-subject.registration.ts`), 목록과 dispatcher는 이 등록부로만 제목을 읽는다. support가 writer 때문에 notifications를 import하므로 알림 module은 support를 import하지 않는다. reader가 등록되지 않았으면 문의 알림을 제목 없이 내보내지 않고 실패한다.
- `NOTIFICATION_APPEAL_MAILS`: 이의의 결과를 메일로 보내는지 읽는 reader의 등록 port다. 문의 제목과 같은 방식으로 support가 등록하고(`engagement/support/notifications/support-notification-appeal-mail.registration.ts`), 메일 dispatcher가 보내기 직전에 읽는다.
- `NOTIFICATION_ENFORCEMENT_MAILS`: 이용 정지·영구정지 고지 메일이 말할 조치의 종류와 끝 시각을 읽는 reader 등록 port다. 같은 방식으로 social-safety가 등록하고(`safety/enforcements/notifications/enforcement-notification-mail.registration.ts`), 메일 dispatcher가 보내기 직전에 읽는다. 조치가 취소됐거나 바뀌었거나 끝났으면 reader가 없다고 답하고 메일을 보내지 않는다.
- `NOTIFICATION_REALTIME_PUBLISHER`: notification outbox dispatcher가 realtime publish를 요청하는 port다. 구현은 `realtime/`의 `NotificationRealtimePublisher`이고, external domain은 dispatcher concrete를 직접 import하지 않는다.

## Directory responsibilities

- `application/`: controller-facing facade와 public port definitions. `NotificationsService`는 query와 읽음 표시 command에 넘기기만 한다.
- `application/ports/`: external domain이 import할 수 있는 notification writer/realtime/chat adapter/문의 제목·이의 결과 메일·조치 reader 등록 port token과 types.
- `commands/`: durable notification write use case. `create-notification.command.ts`는 두 API가 함께 쓰는 writer(`@repo/notifications-data-access`의 `writeNotification`)에 이 schema의 대기열 channel을 넘기는 adapter이고, chat-specific command는 그 위의 adapter다(보낸 회원이 받는 회원이면 쓰지 않음). 읽음 표시(한 건·여러 건·한 대상·모두)는 `mark-notifications-read.command.ts`가 맡고 `queries/`는 읽기만 한다. 알림 하나나 여러 개를 읽음으로 하면 그 알림까지의 줄이, `POST /api/notifications/read-target`은 대상의 상세가 보여 준 때(`through`)까지가 읽음이 된다. 고른 줄을 목록에서 지우는 일은 `hide-notifications.command.ts`가 맡고([NI-R20](../../../../../docs/policies/notification-inbox.md)), 줄에 드는 알림을 정하는 조건은 둘이 `notification-line.ts`를 함께 쓴다.
- `composition/`: module provider/export summary, dispatcher 등록과 `/notifications` namespace 등록(합성 계정 허용). External module은 outbox concrete가 아니라 composition provider를 사용한다.
- `config/`: 알림 dispatcher 설정(`NOTIFICATION_DISPATCHER_*`). 켜기, 안전망 주기(기본 20초), 한 번에 claim할 수(100을 넘게 정해도 100), lease, 재시도 간격. 켜기·주기·lease는 메일 dispatcher도 함께 쓴다.
- `errors/`: notification user-facing error contract.
- `mail/`: 이용 정지·영구정지에 대한 이의의 결과 알림([SC-R5](../../../../../docs/policies/support-communication.md)), 이용 정지·영구정지 고지, 계정을 다시 쓸 수 있게 된 조치 풀림([NI-R17](../../../../../docs/policies/notification-inbox.md))의 메일 사본. `notification-mail-dispatcher.service.ts`가 `NotificationMailOutboxEvent`를 주기마다 다섯 통씩 claim하고, 알림 행·계정 주소(members의 `findActiveMemberEmail`)·이의의 대상을 보내기 직전에 읽는다(정지 고지는 그때 조치가 취소됐거나 끝났으면, 풀림은 계정이 다시 제한돼 있으면 보내지 않음). 보냈거나 보낼 필요가 없으면 행을 지우고, 실패하면 1분부터 두 배씩(최대 1시간) 늘려 처음 발송을 합쳐 8번까지 시도한 뒤 지운다. 문안은 `notification-mail-content.ts`(말투와 넣지 않을 글의 기준은 [`fe.ds.copy-style`](../../../../../docs/architecture/decisions/fe.md#fedscopy-style)), 발송은 `notification-mail-sender.ts`이고 SES 설정·전송·카드 모양은 `platform/mail`이 소유한다. 한 주기에 한 묶음만 보내 인증 메일과 함께 쓰는 SES 발송률을 넘지 않게 한다. 시간 초과나 재시작 때 같은 메일이 두 번 이상 갈 수 있다. 결과는 `api_notification_mail_dispatch_total{outcome}`과 log(대기열 행 id·시도 횟수·provider message id)로 보고, 주소·제목·본문은 남기지 않는다.
- `mappers/`: 저장된 알림을 `@repo/notifications-contract`의 `notificationSchema`로 내보내는 projection. 보낸 사람 표시 이름은 members의 표시 이름 relation select(`memberDisplayNameRelationSelect`·`toMemberDisplayName`)로, 문의 제목은 support가 등록한 reader를 `NotificationSubjectReaders`(`NOTIFICATION_SUBJECT_READERS`)로 목록 한 번에 읽는다. 알림 module은 문의 table과 계정 열을 직접 읽지 않고 support를 import하지 않는다.
- `outbox/`: notification outbox claim/publish/retry persistence and dispatcher orchestration. External domain import 금지. Writer는 대기열 행을 쓴 transaction에서 NOTIFY를 보내고(고정 값, 내용 없음, channel 이름은 `notification-outbox-signal.ts`), dispatcher는 그 신호·LISTEN 연결이 다시 붙은 때·안전망 timer에서 claim한다. 진행 중에 온 신호는 끝난 뒤 한 번 더 claim하고, 한 묶음이 가득 차면 이어서 claim한다. 대기열 행에는 알림 내용이 없어 dispatcher는 claim한 행의 알림을 한 번에 읽어 event를 만들고, 발행이 끝난 행은 지운다(NI-R15). 실패한 행은 재시도 시각이 지난 뒤 다음 claim 때 다시 발행한다. 묶음의 알림을 읽지 못하면 claim한 행마다 실패로 표시하고, 실패 표시 전에 알림과 함께 사라진 행은 건너뛰고 남은 행을 이어 처리한다.
- `queries/`: notification list/unread query owner and cursor policy. 목록과 안 읽은 수는 줄(NI-R18)로 센다: `findNotificationLines.sql`이 한 쪽의 줄을, `countUnreadNotificationLines.sql`이 안 읽은 줄의 수를 읽고, 모으는 이동 대상은 `@repo/notifications-contract`의 `NOTIFICATION_LINE_TARGET_TYPES` 하나가 정한다. 줄은 가장 새 알림의 id로 부른다. cursor에는 첫 쪽을 읽은 때(`asOf`)가 들어 있어, 다음 쪽은 그때까지의 알림으로 줄을 센다. 그래서 이어 읽는 사이 줄이 맨 위로 옮겨 가도 옛 자리에서 한 번 나오고, 받는 화면이 이미 보인 줄을 접는다. 회원이 지운 알림(`hiddenAt`)은 줄에도 안 읽은 수에도 들지 않는다. 목록은 회원의 알림을 모두 읽어 묶으므로 보관 기간(1년)이 그 크기를 정한다.
- `retention/`: 만들거나 읽은 지 1년이 지난 알림을 지우는 파기 작업(`user-notification-disposal.task.ts`, `docs/policies/data-retention.md` #9). provider가 아닌 상수라 lifecycle이 import한다. 남아 있던 발행·메일 대기열 행은 FK cascade로 함께 지워진다.
- `realtime/`: `/notifications` namespace gateway와 user room publisher. 연결 인증·한도·user room은 `src/platform/realtime`(realtime platform)이 소유한다.

## Hard rules

- `chat`, `social-safety`, `support` production code는 `notifications/outbox`, `notifications/mail`, `notifications/mappers`, `notifications/commands`를 직접 import하지 않는다.
- 외부 domain은 notification 생성 시 `NOTIFICATION_WRITER` 또는 chat-specific writer token만 사용한다.
- `CHAT_THREAD_NOTIFICATION_WRITER`는 chat-specific adapter일 뿐 main writer가 아니다.
- matching notification은 매칭 요청·확정 매칭을 이동 대상으로만 가리킨다. 닉네임, season profile 요약, 요청 note 원문, 채팅 내용은 matching/chat owner API에서 다시 권한 확인 후 조회한다.
- payload는 writer가 `@repo/notifications-contract`의 종류별 payload schema(상태·분류·시각만)로 검사한다. 회원 id, 대상 id, 제목, 본문은 넣지 않는다(NI-R14).
- `UserNotification`·`NotificationOutboxEvent`·`NotificationMailOutboxEvent` 행은 writer library만 만든다(`notifications-boundary.spec.ts`).
- realtime/outbox payload와 support/report raw body를 일반 로그에 출력하지 않는다.
- user-facing notification API route/response contract는 refactor만으로 변경하지 않는다.
- root production TypeScript file은 `notifications.module.ts`, `notifications.controller.ts`만 허용한다.

## Architecture guard

- Root production file boundary는 `apps/api/test/architecture/domains/engagement/notifications-boundary.spec.ts`가 고정한다.
- Cross-domain notification/chat realtime boundary는 `apps/api/test/architecture/cross-domain/chat-boundary.spec.ts`가 고정한다.
- 알림 contract는 `packages/notifications/contract`의 test가, writer·원천 사건 키는 `packages/notifications/data-access`의 test가 고정한다.
- Payload 검사는 library `writer.spec.ts`와 dispatcher spec이 고정한다.

## Where to change

- HTTP route delegation: `notifications.controller.ts`.
- Controller-facing facade delegation: `application/notifications.service.ts`.
- Generic notification append behavior: `packages/notifications/data-access`(`writer.ts`·`source-event-key.ts`), API adapter는 `commands/create-notification.command.ts`.
- Chat thread notification adapter behavior: `commands/create-chat-thread-notification.command.ts`.
- Notification list/unread/read query behavior: `queries/`.
- Notification response projection: `mappers/notification-presenter.ts`.
- 종류·이동 대상·payload schema: `packages/notifications/contract`.
- Outbox claim/publish/retry behavior: `outbox/`.
- 메일 문안·발송·재시도: `mail/`. 어느 종류를 메일로 보낼지는 `packages/notifications/data-access`의 `delivery-policy.ts`.
- Dispatcher 켜기·주기: `config/`.
- Realtime event 이름과 발행: `realtime/`.
- Module provider/export wiring: `composition/`.

## Useful verification

```bash
pnpm --dir apps/api test -- src/engagement/notifications
pnpm --dir apps/api test -- test/architecture/domains/engagement/notifications-boundary.spec.ts test/architecture/cross-domain/chat-boundary.spec.ts test/architecture/platform/module-boundary.spec.ts
pnpm notifications:typecheck
pnpm api:typecheck
git diff --check
```
