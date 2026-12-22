# 알림함 정책

## 문서 범위

이 문서는 사용자 in-app notification inbox, notification writer/outbox payload privacy, delivery channel 경계를 다룬다.

- 시즌 종료/운영 안내: [season-lifecycle.md](./season-lifecycle.md)
- 신고/제재 고지: [incident-enforcement.md](./incident-enforcement.md)
- 지원 문의 알림: [support-communication.md](./support-communication.md)
- 보관 기간과 RRPD: [data-retention.md](./data-retention.md)

이 문서는 **notification inbox와 payload privacy의 최종 소유 문서**다.

## Delivery channel baseline

| 채널                      | MVP 정책                                                | 비고                                                      |
| ------------------------- | ------------------------------------------------------- | --------------------------------------------------------- |
| In-app notification inbox | primary                                                 | API/BFF와 realtime sync가 읽기/상태 변경을 소유           |
| Realtime event            | 보조 동기화                                             | DB 상태가 source of truth. 누락 시 REST snapshot으로 수렴 |
| Push notification         | 제외                                                    | native push/device token/campaign은 후속 이슈             |
| Email notification        | support ticket별 optional consent 또는 운영 고지에 한정 | marketing/campaign 제외                                   |
| Operator alert sink       | 내부 운영 handoff                                       | 사용자 알림함이 아니며 local/test 기본 sink는 disabled    |

## Notification owner matrix

| 이벤트 계열                                  | owner                                | writer 사용                                | payload 허용 범위                                                           |
| -------------------------------------------- | ------------------------------------ | ------------------------------------------ | --------------------------------------------------------------------------- |
| chat thread created                          | chat                                 | chat compatibility writer → generic writer | thread id, actor/recipient id, occurredAt                                   |
| match request / active match notice          | matching                             | generic writer                             | match request id, active match id, season id, occurredAt                    |
| report receipt / status / enforcement notice | social-safety / incident-enforcement | generic writer                             | report/support id, status category, coarse result code, generic reason code |
| profile mismatch feedback                    | social-safety → notifications        | generic writer                             | report id, feedback prompt code, occurredAt                                 |
| support ticket update                        | support                              | generic writer                             | support ticket id, category, status/action code                             |
| season lifecycle notice                      | seasons/lifecycle                    | generic writer                             | season id/campus/dormitory id, notice kind, deadline                        |
| system notice                                | operations/system                    | generic writer                             | notice id, title key, severity                                              |

Notification writer는 durable `UserNotification` row와 outbox append를 같은 transaction boundary에서 수행한다. 외부 도메인은 notification outbox/repository/dispatcher concrete를 직접 import하지 않는다.

## Payload privacy baseline

Notification payload는 allowlist DTO이며, 아래 raw/민감값을 넣지 않는다.

| 금지 payload                                             | 이유                                                         |
| -------------------------------------------------------- | ------------------------------------------------------------ |
| report detail, raw evidence body, report screenshot body | 신고 원문/증거는 report/support owner와 RRPD 경계에서만 처리 |
| support body, support reply body 원문                    | 문의 본문은 support ticket detail에서 권한 확인 후 조회      |
| block note/internal moderation note                      | 운영 내부 판단과 사용자별 relation을 노출하지 않음           |
| email, nickname, academic identity 원문                  | identity projection은 각 domain read model이 소유            |
| RRPD/retained vault payload/key/reference                | product notification에 복원 가능 개인정보를 싣지 않음        |
| stack trace, provider raw error                          | 운영 로그 전용                                               |

User-facing 알림은 “상태가 바뀌었다/확인할 항목이 있다”를 알려주는 pointer다. 상세 본문과 증거는 각 owner API에서 다시 권한을 확인하고 제공한다.

## Global notice vs inbox

| Surface                 | 의미                                           | payload/body 정책                                                                         | 읽기 경계                                                                                                                        |
| ----------------------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Global notice           | 운영자가 모든 사용자에게 공개하는 1:N 공지사항 | 목록과 띠의 미리보기는 제목·요약·중요도와 게시·점검 시각을 주고, 본문은 상세에서 조회한다 | 공개 읽기: `GET /api/notices`, `/api/notices/banner`, `/api/notices/:noticeId`. 회원 본인만: 닫기 기록 `/api/notices/dismissals` |
| User notification inbox | 특정 사용자에게 전달된 개인 알림 pointer       | support/report/chat 본문 원문 없이 owner resource id와 상태 pointer만 포함한다            | `GET /api/notifications*` protected self-only path                                                                               |

Global notice는 개인 알림함의 `SEASON_SYSTEM_NOTICE` filter로 대체하지 않는다. 개인 알림함은 “내가 확인해야 할 상태 변화”를 소유하고, global notice는 “모든 사용자에게 공개된 운영 공지”를 소유한다. Home 같은 dashboard surface는 두 feed를 UI에서 함께 배치할 수 있지만 contract/API/BFF 경계는 분리한다.

- **NI-R7** 공지의 표시 자리는 중요도가 정한다. 안내(`INFO`)는 목록과 상세에만 있고, 주의·점검·긴급은 화면 위 띠에도 올 수 있다. 공지 창에는 긴급 공지만 뜨고, 로그인한 회원에게만 보인다. 초안, 시작 전 예약, 내린 공지, 게시가 끝난 공지는 어느 자리에도 없고 없는 공지와 같은 답을 준다.
- **NI-R8** 회원이 띠를 닫거나 창에서 '다시 보지 않기'를 누르면 계정에 적어, 다른 기기에서도 그 공지를 띠와 창에 다시 띄우지 않는다. 목록과 상세에는 남는다. 비회원이 띠를 닫은 기억은 그 기기에만 둔다. 창의 '닫기'는 그날(한국 날짜) 그 기기에서만 그 창의 공지를 창으로 다시 열지 않고 띠에는 남긴다. 회원의 닫기 기록은 탈퇴 때 지운다([data-retention.md](./data-retention.md) `DR-R21`).
- **NI-R9** 예약한 시작과 게시 끝은 그 시각에 맞춰 보이고 사라진다. 바로 올린 공지, 고친 내용, 내린 공지, 그리고 30초 안에 시작하도록 새로 잡은 예약은 길어야 30초 늦게 반영된다.
- **NI-R10** 공지는 콘텐츠 운영 역할이나 owner가 백오피스에서 쓴다. 게시, 예약, 예약 취소, 게시 중 수정, 내림은 passkey로 다시 확인한 뒤에만 하고, 초안을 쓰고 지우는 것까지 모든 조치를 감사 기록에 남긴다. 공지에는 광고성 정보와 회원 개인정보를 쓰지 않는다. 내렸거나 게시가 끝난 공지는 다시 게시하지 않고 새 공지로 올린다.

### Matching notification payload

Matching 알림은 “요청/수락/거절/매칭 확정이 발생했다”는 상태 변화 pointer만 제공한다. 닉네임, 시즌 프로필 요약, 요청 메시지 원문, 채팅 내용은 matching/chat owner API에서 권한 확인 후 조회한다.

| kind                     | sourceType      | payload allowlist                                           | 사용자 의미                             |
| ------------------------ | --------------- | ----------------------------------------------------------- | --------------------------------------- |
| `MATCH_REQUEST_RECEIVED` | `MATCH_REQUEST` | `matchRequestId`, `seasonId`, `occurredAt`                  | 새롭게 받은 매칭 요청이 있음            |
| `MATCH_REQUEST_ACCEPTED` | `MATCH_REQUEST` | `matchRequestId`, `activeMatchId`, `seasonId`, `occurredAt` | 보낸 매칭 요청이 수락되어 매칭이 확정됨 |
| `MATCH_REQUEST_REJECTED` | `MATCH_REQUEST` | `matchRequestId`, `seasonId`, `occurredAt`                  | 보낸 매칭 요청이 거절됨                 |
| `ACTIVE_MATCH_CREATED`   | `ACTIVE_MATCH`  | `activeMatchId`, `seasonId`, `occurredAt`                   | 매칭 성공 상태가 생성됨                 |

## Inbox behavior

| 기능                       | 정책                                                                                          |
| -------------------------- | --------------------------------------------------------------------------------------------- |
| list                       | 최신순 기본. cursor pagination 사용                                                           |
| unread count               | `readAt is null` 기준                                                                         |
| mark read                  | 사용자 본인의 notification만 가능                                                             |
| mark all read              | 사용자 본인의 unread notification만 일괄 read 처리. 반환값은 updatedCount/readAt pointer      |
| duplicate                  | `(recipientUserId, kind, sourceType, sourceId)` 단위 idempotent append                        |
| retention/deletion         | [data-retention.md](./data-retention.md)의 notification inbox 보관 기준을 따른다              |
| deleted/deidentified actor | notification payload의 actor 표시를 직접 신뢰하지 않고 owner read model에서 tombstone/degrade |

### Support notification payload

- `SUPPORT_TICKET_CREATED` payload는 `supportTicketId`, `category`, `status=OPEN`, `occurredAt`만 포함한다.
- `SUPPORT_TICKET_REPLIED` payload는 `supportTicketId`, `status`, `occurredAt`만 포함한다.
- `SUPPORT_TICKET_ACTION_REQUIRED`와 `SUPPORT_APPEAL_RESOLVED`는 contract/policy allowlist로 남기되, 실제 action-required/appeal-result delivery는 해당 owner 구현 시점에 연결한다.
- support ticket body, reply body, email, raw appeal detail, RRPD payload는 notification payload에 넣지 않는다.

### Report notification payload

- `REPORT_RECEIVED`는 신고 접수 직후 receipt pointer다. payload는 `reportId`, `status=RECEIVED`, `occurredAt`만 포함하고 신고 상세 원문, 증거 본문, 내부 risk tier, 운영자 메모를 넣지 않는다.
- `REPORT_STATUS_UPDATED`는 review/decision owner가 검토 상태 또는 완료 결과를 확정한 뒤 발행한다. 검토 완료 알림은 신고자에게 검토 완료, 정책 위반 확인, 추가 조치 없음, 서비스 이용 제한 또는 경고 조치 같은 coarse result까지만 전달할 수 있다.
- 피신고인 개인정보, 세부 제재 기간, 내부 risk tier, 운영자 메모, RRPD/vault payload는 report notification payload에 넣지 않는다.
- 신고 처리 결과에 대한 이의 신청 CTA가 필요한 경우 notification payload에는 report/support pointer만 두고, support owner가 `APPEAL` + `REPORT_RESULT` ticket 생성 시 `relatedEntityId`로 연결한다.

### Enforcement notification payload

- `ENFORCEMENT_NOTICE`는 피신고인에게 제재/임시 제한 decision이 적용됐음을 알리는 pointer다.
- payload는 `enforcementNoticeId`, `actionType`, `reasonCategory`, `occurredAt`만 포함한다.
- 알림 copy는 “서비스 이용 제한이 적용됐어요”, “위반 사유: {category}”, “이의가 있으면 고객센터에서 재검토를 요청할 수 있어요” 수준으로 제한한다.
- 적용 범위/기간과 정책 기준 요약은 social-safety owner의 self-read API와 Support 화면에서 다시 권한 확인 후 제공한다.
- 신고인 정보, 신고 원문, 증거 원문, 내부 risk tier, 운영자 메모, 세부 제재 산정 기준은 notification payload에 넣지 않는다.

### Profile mismatch feedback

허위 프로필 신고 중 생활패턴/주관적 필드 불일치는 제재 알림이 아니라 다음 시즌 프로필 재검토를 유도하는 feedback/prompt pointer다.

- `PROFILE_MISMATCH_FEEDBACK` payload는 `reportId`, `promptCode`, `occurredAt`만 포함한다.
- reporter id, 신고 detail, 증거 본문, mismatch 원문은 notification payload에 넣지 않는다.
- 실제 prompt rendering/hook/page는 Web 후속 범위이며, backend inbox는 delivery pointer만 소유한다.

### Campaign and operator alert separation

- `NotificationCampaign`은 season/system notice를 bounded chunk로 per-user inbox에 fanout하는 내부 operations state다.
- Campaign fanout은 idempotent append와 cursor/progress를 사용하며, marketing/native push campaign은 이 문서 범위가 아니다.
- `OperatorAlert`는 high-risk report 등 운영자 확인이 필요한 내부 alert다. 사용자-facing notification row를 만들지 않는다.
- External Discord/Slack류 sink는 adapter seam만 두고, 실제 webhook/secret 값은 배포 환경에서 주입한다. local/test 기본 sink는 disabled/noop로 동작한다.

## Realtime/outbox policy

- **NI-R1** 알림과 그 발행 대기열 기록은 알림을 만든 업무 변경과 같은 transaction에 쓴다. 취소(rollback)된 변경은 알림을 남기지 않고 실시간으로도 알리지 않는다.
- **NI-R2** 실시간 event는 보조 전달이고 상태 전이의 원인이 아니다. 놓친 event가 있어도 화면은 알림함 목록과 안 읽은 수를 다시 읽어 같은 상태가 된다.
- **NI-R3** 알림 실시간 event는 받는 회원 자신의 연결에만 보낸다. 알림은 채팅과 다른 전용 연결 이름(`/notifications` namespace)을 쓰고, 채팅이 닫혀 있어도 전달된다.
- **NI-R4** 저장된 알림은 DB 신호를 받아 바로 발행한다. 신호를 놓쳐도 20초마다, 그리고 DB 연결이 다시 붙은 직후에 대기열을 다시 읽어 발행한다.
- **NI-R5** 발행에 실패하면 간격을 늘려 가며 다시 시도한다. 그래서 같은 event가 두 번 갈 수 있고, 받는 화면은 같은 알림을 한 번만 보여야 한다.
- **NI-R6** DB 신호에는 알림 내용이나 받는 사람을 싣지 않는다. 발행 실패 로그에는 payload 원문, 신고·문의 본문, RRPD payload를 출력하지 않는다.
- Native push/device token과 marketing campaign은 MVP notification inbox와 분리된 후속 범위다.

## 후행 구현

| 구현 항목                             | 관련 이슈                      |
| ------------------------------------- | ------------------------------ |
| report/support notification kind 추가 | #196 / #220                    |
| operator alert external channel value | #220 follow-up                 |
| native push/device token              | follow-up                      |
| notification retention cleanup        | operations/retention follow-up |

## 변경 이력

| 날짜       | 변경 내용                                                                                                                                | 관련 이슈                 |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| 2026-06-08 | in-app notification primary, Push 제외, generic writer/outbox, payload privacy baseline을 추가했다                                       | #196 / #220               |
| 2026-06-08 | `PROFILE_MISMATCH_FEEDBACK`, read-all, bounded campaign, operator alert 분리/disabled sink baseline을 추가했다                           | #220 / #196               |
| 2026-06-08 | support ticket created/replied pointer-only notification payload 구현 기준을 반영했다                                                    | #79 / #220                |
| 2026-07-03 | global notice와 개인 notification inbox의 API/preview/body 경계를 분리했다                                                               | Home notification surface |
| 2026-07-05 | matching request/status notification kind와 pointer-only payload 기준, Storybook 시나리오를 추가했다                                     | Home matching surface     |
| 2026-07-08 | 신고 접수 receipt와 검토 완료 coarse result 알림의 payload privacy, support appeal pointer 경계를 추가했다                               | #263 / #264               |
| 2026-12-21 | 실시간·대기열 절에 규칙 id `NI-R1`~`NI-R6`을 붙이고, 알림 전용 연결, DB 신호로 바로 발행과 20초 안전망, 신호에 내용을 싣지 않음을 적었다 | #1345                     |
| 2026-12-21 | 전역 공지에 표시 자리(`NI-R7`), 닫기 기억(`NI-R8`), 반영 지연(`NI-R9`) 규칙을 더했다                                                     | #1369                     |
| 2026-12-22 | 전역 공지에 누가 쓰고 게시하는지와 재인증·감사·금지 내용(`NI-R10`) 규칙을 더했다(Owner 확인)                                             | #1393                     |
