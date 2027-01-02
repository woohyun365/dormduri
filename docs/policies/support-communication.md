# 지원/문의 커뮤니케이션 정책

## 문서 범위

이 문서는 사용자 문의, 신고/제재 이의 신청, FAQ, 지원 알림 경계를 다룬다.

- 신고 사유와 제재 판단: [incident-enforcement.md](./incident-enforcement.md)
- 콘텐츠 안전 기준: [community-safety.md](./community-safety.md)
- 알림함 payload/privacy: [notification-inbox.md](./notification-inbox.md)
- 보관 기간과 RRPD 접근: [data-retention.md](./data-retention.md)

이 문서는 **support ticket / inquiry / appeal communication의 최종 소유 문서**다.

## 용어와 owner

| 용어                                   | 의미                                                                           | owner                                        |
| -------------------------------------- | ------------------------------------------------------------------------------ | -------------------------------------------- |
| **SC-R10** support ticket              | 사용자가 서비스 운영자에게 보내는 일반 문의/버그/계정/시즌/매칭/신고 관련 요청 | support                                      |
| **SC-R11** appeal                      | 제재, 임시조치, 신고 처리 결과에 대한 이의 신청                                | support intake + incident-enforcement review |
| **SC-R12** FAQ                         | 반복 문의를 줄이기 위한 공개 도움말 콘텐츠                                     | support                                      |
| **SC-R13** in-app support notification | 답변 등록, 상태 변경, 추가 정보 요청을 알리는 알림함 항목                      | notifications via support writer             |

## 지원 카테고리 baseline

| 카테고리                 | 예시                                     | 연결 policy                                     |
| ------------------------ | ---------------------------------------- | ----------------------------------------------- |
| **SC-R14** 계정/인증     | 로그인, 이메일 인증, 비밀번호, 탈퇴      | authentication.md / data-retention.md           |
| **SC-R15** 시즌/기숙사   | 시즌 등록, 기숙사 선택, 참여 철회        | season-lifecycle.md / season-participation.md   |
| **SC-R16** 매칭/채팅     | 요청, 확정, 대화, read-only 전환         | matching-lifecycle.md / chat-lifecycle.md       |
| **SC-R17** 신고/차단     | 신고 접수 상태, 차단 관리                | incident-enforcement.md / matching-lifecycle.md |
| **SC-R18** 이의 신청     | 제재/임시조치/신고 처리 결과 재검토 요청 | incident-enforcement.md                         |
| **SC-R19** 개인정보 요청 | 열람, 정정, 삭제, 처리정지               | 이 문서 SC-R4                                   |
| **SC-R20** 기타/버그     | 위 카테고리에 속하지 않는 운영 문의      | support                                         |

## Support ticket lifecycle

| 상태                          | 의미                                                                        | 사용자-facing 동작                                           |
| ----------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------ |
| **SC-R21** `OPEN`             | 접수 완료, 아직 답변 없음                                                   | 접수 확인 알림 가능                                          |
| **SC-R22** `WAITING_USER`     | 추가 정보 요청                                                              | 사용자가 답변/첨부 보완 가능                                 |
| **SC-R23** `WAITING_OPERATOR` | 사용자가 보완했고 운영자 확인 대기                                          | 중복 제출을 막고 기존 ticket thread에 누적                   |
| **SC-R24** `RESOLVED`         | 답변 또는 처리 완료                                                         | 답변이나 해결 알림. 이어 쓰면 `WAITING_OPERATOR`로 다시 열림 |
| **SC-R25** `CLOSED`           | 운영자가 닫았거나 저절로 닫힘(SC-R2), 또는 회원이 탈퇴 요청을 철회함(SC-R4) | read-only                                                    |

**SC-R26** 지원 ticket은 신고/제재 결정을 직접 수행하지 않는다. 신고 사유 판단, 제재 단계, 임시조치, 외부기관 이관은 [incident-enforcement.md](./incident-enforcement.md)가 소유한다.

## API/access baseline

| API                                                                         | access    | 정책                                                                                                                                                                                                                                      |
| --------------------------------------------------------------------------- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **SC-R27** `GET /api/support/faq`, `GET /api/support/faq/:articleId`        | public    | `published=true` FAQ만 반환하고 unpublished article은 숨긴다. 목록은 `surface` query의 노출 위치(`SUPPORT_CENTER`·`LANDING`, 없으면 `SUPPORT_CENTER`)에 배치된 FAQ만 그 위치의 순서로 반환하고, 질문 하나는 고객센터에 배치된 FAQ만 연다. |
| **SC-R28** `POST /api/support/tickets`                                      | protected | 본인 ticket 생성 + 첫 사용자 메시지를 같은 transaction으로 기록한다. 작성 한도와 FAQ 출발 기록은 SC-R3을 따른다.                                                                                                                          |
| **SC-R29** `GET /api/support/tickets`, `GET /api/support/tickets/:ticketId` | protected | 본인 ticket만 list/detail 조회할 수 있다. 합성 계정은 목록만 읽는다([account.md](./account.md) AC-R19).                                                                                                                                   |
| **SC-R30** `POST /api/support/tickets/:ticketId/messages`                   | protected | `CLOSED`가 아니면 본인 follow-up을 append하고 `WAITING_OPERATOR`로 전환한다. 한도는 SC-R3을 따른다.                                                                                                                                       |
| **SC-R31** `PATCH /api/support/tickets/:ticketId/email-reply-consent`       | protected | 본인 ticket에 저장한 이메일 회신 값을 바꾼다. 회원 화면에서는 쓰지 않고, 저장한 값은 어떤 메일에도 쓰지 않는다.                                                                                                                           |
| **SC-R32** `POST /api/support/tickets/hide`                                 | protected | 본인의 닫힌 ticket을 목록에서 숨긴다(SC-R9).                                                                                                                                                                                              |
| **SC-R33** `POST /api/users/me/withdrawal-request`                          | protected | 이용이 정지된 회원의 탈퇴 요청. 비밀번호를 확인하고 개인정보 요청 문의를 만든다. 작성 한도는 SC-R3을 따른다. 일반 문의 만들기(`POST /api/support/tickets`)는 탈퇴 요청을 받지 않는다.                                                     |
| **SC-R34** `POST /api/users/me/withdrawal-request/cancel`                   | protected | 그 요청의 철회(SC-R4).                                                                                                                                                                                                                    |

**SC-R1** 운영 queue 조회·답변·해결은 사용자 API route가 없다. 사용자 session은 운영 권한을 주지 않고, 운영 경로는 백오피스가
운영자 신원·권한·감사와 함께 둔다. 그 경로에서 운영자 답변은 답변 메시지를 append하고 ticket을 `WAITING_USER`·`RESOLVED`·`CLOSED`
가운데 하나로 전환하며, 해결은 메시지 없이 `RESOLVED`·`CLOSED`로 수렴한다.

**SC-R2** 문의를 끝내는 규칙은 다음과 같다.

- 운영자가 답변·해결·닫기를 하는 동안 다른 처리가 먼저 끝났으면 뒤의 것은 '이미 처리됨'으로 거절하고 답변·알림·감사를 남기지 않는다.
  닫힌 문의의 답변·해결·닫기와 이미 해결된 문의의 해결도 같은 거절이다. 해결된 문의에 더 답하거나 그 문의를 닫는 것은 된다.
- 운영자가 문의를 연 뒤 회원이 글을 썼거나 다른 운영자가 처리했으면 답변·해결·닫기와 그 문의로 하는 탈퇴 실행(IE-R8)을 거절하고,
  바뀐 내용을 보인 뒤 다시 보내게 한다. 운영자가 읽지 않은 글 뒤에 답변이 붙거나 문의가 닫히거나 탈퇴가 실행되지 않게 한다. 화면이
  새 글을 스스로 보여도 운영자에게 알리고 확인을 거치기 전에는 답변·해결·닫기·탈퇴 실행을 보내지 않는다.
- 해결되거나 추가 정보를 요청한 뒤 14일 동안 회원 글이 없는 문의는 저절로 닫힌다. 다만 추가 정보를 요청한 이의는 저절로 닫지 않고,
  운영자가 있는 자료로 결정해 끝낸다. 다시 답하면 14일을 새로 센다. 운영자의 답을 기다리는 문의(`OPEN`·`WAITING_OPERATOR`)는 저절로
  닫히지 않는다. 저절로 닫힐 때는 알림을 보내지 않는다([notification-inbox.md](./notification-inbox.md) NI-R13).
- 조치에 대한 이의는 운영자의 최종 결정으로만 끝난다. 그 전의 답변은 추가 정보 요청만 할 수 있고, 해결·닫기는 거절한다. 신고 처리 결과에
  대한 이의는 다른 문의처럼 답변으로 끝낸다.
- 회원은 자기 문의를 스스로 닫지 못한다. 다만 탈퇴 요청을 철회하면 그 요청 문의가 닫힌다(SC-R4). 이때는 알림을 보내지 않는다.
- 닫힌 문의는 다시 열 수 없다. 보관 기간은 닫힌 때부터 세고, 해결된 뒤 저절로 닫힌 문의는 해결된 때부터 센다
  ([data-retention.md](./data-retention.md) #8).

**SC-R3** 회원 한 명은 문의를 최근 1시간에 5건, 최근 24시간에 10건까지 새로 만들 수 있다. 이의 신청과 개인정보 요청도 같은 한도에
들어가고, 이어 쓰기는 세지 않는다. 이어 쓰기에는 회원의 모든 문의를 합쳐 세는
한도를 따로 두고 같은 방법으로 거절한다. 한도를 넘으면 `SUPPORT_TICKET_RATE_LIMITED`(429)와 다시 보낼 수 있는 시각(`retryAt`,
`Retry-After` header)으로 거절하고 문의를 만들지 않는다. 두 한도가 함께 차면 더 늦은 시각을 알린다. 시각은 DB 시계로 재고, 셈과
생성을 한 Serializable transaction에서 해 겹쳐 보낸 요청도 한도를 넘지 못한다. FAQ를 읽고 온 문의는 마지막으로 연 FAQ의 id를 함께
기록하며, 없거나 내린 FAQ면 비워 두고 문의는 받는다.

**SC-R4** 열람·정정·삭제·처리정지 요청은 개인정보 요청 분류로 받고, 받은 날부터 10일 안에 결과를 답변 메시지로 알린다. 기한은 한국
시각으로 받은 날의 10일 뒤 날이 끝날 때다. 백오피스 문의 목록이 요청마다 기한을 보이고, 끝나지 않은 요청의 가장 이른 기한이 3일
안으로 남으면(지난 것도 같음) 운영 경보가 울린다. 10일 안에 열람하게 할 수 없으면 그 이유를, 요구를 받지 않으면 이유와 이의를
제기하는 방법을 답변 메시지로 알린다(개인정보 보호법 제35조 제3항, 시행령 제41조 제4항·제43조 제3항·제44조 제2항). 운영 절차는
[백오피스 runbook](../../infra/release/runbooks/backoffice-stage-deploy.md#개인정보-요청-처리)이다. 이용이 정지된 회원의 탈퇴 요청도
이 분류로 받는다. 운영자는 실행하기 전에 처리를 시작한다고 답하고, 실행하지 못하면 이유를 답하며, 끝나면 해결로 끝낸다. 로그인해서
보낸 요청은 회원이 요청한 문의 화면에서 철회하고, 그러면 그 회원의 열린 탈퇴 요청 문의가 모두 닫힌다. 이메일로 온 요청은 회원이 같은
학교 이메일로 철회한다고 알리면 운영자가 실행하지 않는다. 문의 화면에서 철회하면 그 전에 이메일로 온 요청도 철회한 것으로 본다.
처리는 [incident-enforcement.md](./incident-enforcement.md) IE-R8을 따른다.

**SC-R7** 이용이 정지된 회원은 이의 신청과 개인정보 요청만 새로 쓴다. 이미 있는 문의는 읽고, 닫히지 않았으면 글을 더할 수 있다.
다른 분류의 새 문의는 `SUPPORT_TICKET_CATEGORY_RESTRICTED`(403)로 거절한다. 작성 한도는 SC-R3과 같다.

**SC-R8** 새로 쓰는 문의의 제목은 50자까지다. 운영자가 메일로 온 이의를 옮겨 적는 제목도 같다. 화면과 API가 같은 기준을 쓴다. 전에 쓴
더 긴 제목은 자르지 않고 그대로 보인다. 새로 쓰는 문의와 추가 문의의 내용은 1,000자, 이의 신청의 내용은 2,000자까지다. 운영자의 답변과
메일로 온 이의를 옮겨 적는 내용은 4,000자까지다. 전에 쓴 더 긴 글은 그대로 보인다. 문의 상세는 회원 화면과 백오피스 모두 처음 글을
본문으로 두고, 그 뒤의 답변과 추가 문의를 쓴 차례로 보인다. 답변 수는 운영팀의 답변만 센다.

**SC-R9** 회원은 자기의 닫힌 문의를 골라 내 문의 목록에서 지울 수 있다. 지우기는 목록에서 숨기는 것이고 되돌리는 기능은 없다. 기록은 보관
기간까지 남고, 문의 주소·알림·신고와 조치 기록에서 여는 길과 백오피스는 그대로다. 닫히지 않은 문의는 지울 수 없다. 이용이 정지된 회원과 합성
계정은 쓰지 않는다.

## Appeal policy

- **SC-R35** 이의 신청은 support ticket의 category로 접수하되, 판단 owner는 incident-enforcement review다.
- **SC-R36** 신고자가 신고 처리 결과에 이의가 있는 경우 `category=APPEAL`, `appealCategory=REPORT_RESULT`, `relatedEntityId=reportCaseId`로 접수한다.
- **SC-R37** 피신고자가 제재나 임시 제한에 이의가 있는 경우 `category=APPEAL`, `appealCategory=SANCTION` 또는 `TEMPORARY_RESTRICTION`, 본인 고지의 `relatedEntityId=enforcementNoticeId`로 접수한다. 횟수는 [incident-enforcement.md](./incident-enforcement.md) IE-R9를 따르고, 이미 이의를 낸 조치면 `SUPPORT_APPEAL_ALREADY_SUBMITTED`(409)로 거절한다.
- **SC-R38** 연결 ID는 본인에게 노출 가능한 제재/제한 pointer이며 신고 원장, 신고인 정보, 내부 심사 메모를 대체하지 않는다.
- **SC-R39** 현재 사용자-facing 이의 신청은 텍스트 설명만 받는다. 이미지 파일이나 추가 자료 제출은 별도 attachment owner와 검토/보관 정책이 확정될 때까지 제외한다.
- **SC-R40** user-facing reply에는 신고인 정보, 내부 심사 메모, RRPD payload, 운영자 개인 식별 정보를 포함하지 않는다.
- **SC-R41** 조치에 대한 이의의 결과는 알림함으로 알린다. 이용 정지·영구정지에 대한 이의의 최종 결정만 메일로도 한 번 알린다.

## 문의 메일

| 항목                        | 정책                                                                               |
| --------------------------- | ---------------------------------------------------------------------------------- |
| **SC-R42** 기본 채널        | in-app support inbox / notification                                                |
| **SC-R43** 메일을 보내는 때 | 이용 정지·영구정지에 대한 이의의 최종 결정 하나뿐(SC-R5)                           |
| **SC-R44** 이메일 payload   | 상태 문장과 문의 상세 link만 담는다(SC-R5). 문의 제목·분류와 답변 내용은 담지 않음 |
| **SC-R45** 운영 로그        | 이메일 발송 성공/실패, provider message id, retry 상태를 민감값 없이 기록          |

**SC-R5** 문의의 메일은 이용 정지·영구정지에 대한 이의의 최종 결정 하나뿐이고 한 번 보낸다. 답변·해결·종료는 알림함으로만 알린다.

- 받을 주소(로그인 이메일)는 보내기 직전에 읽는다.
- 탈퇴한 계정과 합성 계정에는 이 메일도 보내지 않는다. 이용이 정지된 회원에게는 보낸다.
- 발송에 실패하면 약 두 시간 동안 다시 시도한 뒤 그만둔다. 메일 업체의 응답이 늦으면 드물게 같은 메일이 두 번 이상 갈 수 있다. 서버가 멈춘 동안 밀린 메일은 다시 켜진 뒤에 보낸다.
- 알림함에는 메일과 상관없이 언제나 남는다.

## FAQ policy

- **SC-R46** FAQ는 공개 도움말 콘텐츠이며 개인 사건/신고 결과를 포함하지 않는다.
- **SC-R47** FAQ 항목은 `question`, `answer`, `category`, `published`, `updatedAt`을 기본 속성으로 본다.
- **SC-R48** FAQ 공개 노출 위치는 article content와 분리해 관리한다. Landing 같은 공개 위치는 `published=true` article 중 해당 surface placement가 있는 항목만 노출한다.
- **SC-R49** FAQ는 support ticket을 대체하지 않는다. 사용자가 해결하지 못한 경우 ticket 생성으로 이어져야 한다.
- **SC-R50** 신고/제재/개인정보/탈퇴 FAQ는 각 official policy 문서의 source-of-truth를 요약해야 하며, 정책 owner와 충돌하면 policy 문서를 우선한다.

**SC-R6** FAQ의 원본, 편집, 게시 규칙은 다음과 같다.

- 원본은 DB 하나다. 처음 문안 11건은 migration이 한 번 넣었고, 그 뒤에는 콘텐츠 운영 권한이 있는 운영자가 백오피스에서 쓰고 고친다
  ([operator-access.md](./operator-access.md) OA-R9). 사용자 API는 읽기만 한다.
- 새 FAQ는 초안이고 공개되지 않는다. 게시, 게시 중인 FAQ 고치기, 내리기는 게시 권한과 passkey 재인증이 있어야 한다. 승인 요청은 없다.
- 게시 중인 FAQ에는 초안이 따로 없어, 고치면 공개된 내용이 바로 바뀐다. 내린 FAQ는 초안으로 돌아가고 다시 게시할 수 있다. FAQ를 지우는
  기능은 없다.
- 다른 운영자가 먼저 저장했으면 뒤의 저장·게시·내리기를 거절한다.
- 게시하거나 고치거나 내린 FAQ는 최대 30초 안에 공개 화면에 반영된다(사용자 API가 읽은 답을 instance마다 30초까지 다시 쓴다).
- 제품 사실(기능·기간·대상)을 적은 질문과 답은 게시하기 전에 그 규칙을 소유한 정책 문서의 줄, 실제 화면의 이름과 맞춘다.
- 백오피스는 최근 7·30·90일의 문의 수를 분류와 출발 FAQ(SC-R3)마다 보인다. 건수만 세고 회원과 문의 내용은 읽지 않는다.

## Notification handoff

**SC-R51** 지원 도메인은 notification outbox나 realtime dispatcher를 직접 소유하지 않는다.

| 이벤트                         | notification kind 후보    | payload 원칙                                                                          |
| ------------------------------ | ------------------------- | ------------------------------------------------------------------------------------- |
| **SC-R52** ticket 접수         | `SUPPORT_TICKET_CREATED`  | ticket id, category, 상태, 발생시각                                                   |
| **SC-R53** 답변 등록           | `SUPPORT_TICKET_REPLIED`  | ticket id, 상태, 답변 존재 여부. 답변 본문 원문 제외                                  |
| **SC-R54** 답변 없이 해결·닫기 | `SUPPORT_TICKET_RESOLVED` | ticket id, 상태(`RESOLVED`·`CLOSED`), 발생시각. 저절로 닫힌 문의는 알리지 않음(SC-R2) |
| **SC-R55** 추가 정보 요청      | `SUPPORT_TICKET_REPLIED`  | 답변 등록과 같음. `SUPPORT_TICKET_ACTION_REQUIRED`는 쓰지 않음                        |
| **SC-R56** 이의 결과           | `SUPPORT_APPEAL_RESOLVED` | ticket id, 결과(유지·철회·변경), 발생시각. 운영자의 답변과 이유 제외                  |

**SC-R57** MVP의 사용자 통지는 in-app notification이 primary다. Push와 native email marketing/campaign은 이 문서 범위가 아니며 [notification-inbox.md](./notification-inbox.md)의 제외 범위를 따른다.

## 보관/개인정보 경계

- **SC-R58** support ticket 본문은 운영 문의 처리 목적의 개인정보가 될 수 있다. 파일/이미지 첨부는 별도 attachment owner 전까지 사용자-facing support intake 범위에서 제외한다.
- **SC-R59** 신고/제재 관련 ticket은 incident/report retention과 같은 3년 보관 기준에 맞춘다.
- **SC-R60** 일반 support ticket은 처리 완료 후 운영상 필요한 기간만 보관하고, 구체 기간은 [data-retention.md](./data-retention.md)가 소유한다.
- **SC-R61** support notification payload에는 raw support body, 이메일 주소, 첨부 원문, RRPD payload를 넣지 않는다.

## 후행 구현

| 구현 항목                   | 관련 이슈                            |
| --------------------------- | ------------------------------------ |
| support ticket API backend  | #79                                  |
| FAQ API backend             | #220                                 |
| support notification writer | #220 / #196                          |
| appeal review workflow      | #79 / incident-enforcement follow-up |

## 변경 이력

| 날짜       | 변경 내용                                                                                                                                                                                             | 관련 이슈         |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| 2026-06-08 | support ticket, appeal, FAQ, email optional consent, notification handoff baseline을 추가했다                                                                                                         | #79 / #220 / #196 |
| 2026-06-08 | support ticket/FAQ backend route, capability, self-only access, notification writer 구현 기준을 반영했다                                                                                              | #79 / #220        |
| 2026-06-22 | FAQ 공개 surface placement 기준을 추가해 Landing 노출과 support center 노출을 분리했다                                                                                                                | Landing FAQ       |
| 2026-07-08 | 신고 처리 결과 이의 경로를 `APPEAL` + `REPORT_RESULT`로 명시하고, 텍스트-only 이의 신청 범위를 추가했다                                                                                               | #263 / #264       |
| 2026-12-08 | 운영 문의 route 행을 API 표에서 빼고 SC-R1(운영 경로는 백오피스, 답변·해결 상태 전환)을 두었다                                                                                                        | #1151             |
| 2026-12-21 | SC-R3(문의 작성 한도 1시간 5건·24시간 10건, FAQ 출발 기록)을 두고, FAQ 노출 위치에 Landing을 더해 처음 문안과 30초 반영을 적었다. 이메일 회신은 언제든 끌 수 있게 하고 합성 계정의 목록 읽기를 적었다 | #1358             |
| 2026-12-22 | 이메일 회신을 끈 뒤에도 다시 켤 수 있게 하고, 켜고 끈 시각과 이력은 남기지 않는다고 적었다                                                                                                            | #1386             |
| 2026-12-22 | SC-R2(동시 처리 거절, 14일 뒤 저절로 닫힘)와 SC-R4(개인정보 요청 분류, 10일 기한, 3일 전 경보)를 두고, 답변 없이 해결하거나 닫은 문의의 알림을 더했다                                                 | #1414             |
| 2026-12-23 | SC-R2에 문의를 연 뒤 회원이 글을 썼거나 다른 운영자가 처리했으면 답변·해결·닫기를 거절한다는 규칙을 더했다                                                                                            | #1425             |
| 2026-12-23 | SC-R6(FAQ의 원본, 백오피스 편집·게시·내리기, 게시 전 정책 대조, 문의 수)을 두고 FAQ policy의 원본·30초 줄을 옮겼다                                                                                    | #1445             |
| 2026-12-23 | SC-R5(답변·해결·종료 메일을 보내는 조건, 보내기 직전에 읽는 동의와 주소, 다시 시도)를 두고, 메일에는 답변 요약 대신 상태 문장과 문의 상세 link만 담는다고 고쳤다(Owner 확인)                          | #1457             |
| 2026-12-24 | SC-R7(정지된 회원의 새 문의)을 두고, SC-R2의 닫지 않는 이의, SC-R4의 정지된 회원 탈퇴 요청, 조치 이의의 본인 고지 연결과 IE-R9 횟수를 적었다(Owner 확인)                                              | #1489             |
| 2026-12-25 | 조치 이의를 끝내는 방법(SC-R2), 이어 쓰기의 한도(SC-R3), 이의 결과의 알림과 메일(SC-R5)을 더하고 추가 정보 요청은 답변 알림으로 알린다고 고쳤다(Owner 확인)                                           | #1507             |
| 2026-12-26 | SC-R8(새 문의와 메일 이의의 제목 50자, 문의 상세의 본문과 답변·추가 문의, 답변 수)을 두었다(Owner 확인)                                                                                               | #1529             |
| 2026-12-26 | SC-R2에 화면이 스스로 보인 새 글도 운영자의 확인을 거친 뒤에만 답변·해결·닫기를 보낸다고 적었다(Owner 확인)                                                                                           | #1557             |
| 2026-12-29 | SC-R8에 내용의 글자 수(문의와 추가 문의 1,000자, 이의 신청 2,000자, 운영자가 쓰는 글 4,000자)를 두었다(Owner 확인)                                                                                    | #1606             |
| 2026-12-31 | SC-R2에 읽지 않은 글이 있으면 탈퇴 실행도 거절하는 것과 회원이 탈퇴 요청을 철회할 때만 문의가 닫히는 것을, SC-R4에 철회하는 방법을, API 표에 탈퇴 요청과 철회를 더했다(Owner 확인)                    | #1642             |
| 2027-01-01 | 문의마다 답변을 메일로도 받는 선택을 없애고 문의의 메일을 이용 정지·영구정지에 대한 이의의 최종 결정 하나로 줄였다(SC-R5). 닫힌 문의를 회원의 목록에서 지우는 SC-R9를 두었다(Owner 확인)              | #1692             |
| 2027-01-02 | 번호가 없던 규칙에 `SC-R10`~`SC-R61`를 붙였다. 글과 뜻은 그대로다(Owner 확인)                                                                                                                         | #1711             |
