# 알림함 정책

## 문서 범위

이 문서는 사용자 in-app notification inbox, notification writer/outbox payload privacy, delivery channel 경계를 다룬다.

- 시즌 종료/운영 안내: [season-lifecycle.md](./season-lifecycle.md)
- 신고/제재 고지: [incident-enforcement.md](./incident-enforcement.md)
- 지원 문의 알림: [support-communication.md](./support-communication.md)
- 보관 기간과 RRPD: [data-retention.md](./data-retention.md)

이 문서는 **notification inbox와 payload privacy의 최종 소유 문서**다.

## Delivery channel baseline

| 채널                                 | MVP 정책                                            | 비고                                                      |
| ------------------------------------ | --------------------------------------------------- | --------------------------------------------------------- |
| **NI-R21** In-app notification inbox | primary                                             | API/BFF와 realtime sync가 읽기/상태 변경을 소유           |
| **NI-R22** Realtime event            | 보조 동기화                                         | DB 상태가 source of truth. 누락 시 REST snapshot으로 수렴 |
| **NI-R23** Push notification         | 제외                                                | native push/device token/campaign은 후속 이슈             |
| **NI-R24** Email notification        | 이용 정지·영구정지와 그 이의 결과, 조치 풀림에 한정 | marketing/campaign 제외                                   |

## Notification owner matrix

| 이벤트 계열                                             | owner                                | writer 사용                                       | 이동 대상 / payload                                                                              |
| ------------------------------------------------------- | ------------------------------------ | ------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| **NI-R25** chat thread created                          | chat                                 | 알림 writer(`packages/notifications/data-access`) | 대화방 / 시각                                                                                    |
| **NI-R26** match request / active match notice          | matching                             | 알림 writer(`packages/notifications/data-access`) | 매칭 요청 또는 확정 매칭 / season id, occurredAt                                                 |
| **NI-R27** report receipt / status / enforcement notice | social-safety / incident-enforcement | 알림 writer(`packages/notifications/data-access`) | 신고·조치 상세 / 신고는 상태·결과·시각, 조치는 종류·사유 분류·시각, 프로필 안내는 사유 분류·시각 |
| **NI-R28** support ticket update                        | support                              | 알림 writer(`packages/notifications/data-access`) | 문의 / 접수는 상태·분류·시각, 답변·해결은 상태·시각, 이의 결과는 결과·시각                       |
| **NI-R29** season lifecycle notice                      | seasons/lifecycle                    | 알림 writer(`packages/notifications/data-access`) | 시즌 / campus/dormitory id, notice kind, deadline                                                |
| **NI-R30** system notice                                | operations/system                    | 알림 writer(`packages/notifications/data-access`) | 공지 / title key, severity                                                                       |

**NI-R31** Notification writer는 durable `UserNotification` row와 outbox append를 같은 transaction boundary에서 수행한다. 외부 도메인은 notification outbox/repository/dispatcher concrete를 직접 import하지 않는다.

## 알림 한 건의 모양

- **NI-R11** 알림 한 건은 한 회원이 받은 알림 하나다. 받은 회원의 계정이 지워지면 그 알림도 지운다. 보낸 회원의 계정이 지워져도 받은 회원의 알림은 남는다.
- **NI-R12** 보낸 사람은 회원·운영팀·서비스 중 하나다. 문의·신고 접수 안내는 서비스(`돔두리`), 문의 답변·해결, 이의 결과, 신고 결과, 조치 고지, 조치 풀림, 프로필 안내는 운영팀(`돔두리 운영팀`), 채팅 시작은 상대 회원이 보낸다. 화면에는 보낸 사람의 종류와 표시 이름만 주고 회원 id는 주지 않는다. 보낸 회원이 탈퇴했거나 계정이 지워졌으면 탈퇴 표시를 쓴다.
- **NI-R13** 한 사건은 한 회원에게 알림 하나만 남긴다. 사건은 문의 접수, 답변 하나, 문의가 해결되거나 닫힌 한 번, 이의가 결정된 한 번, 신고 접수, 신고가 끝난 한 번, 조치 하나, 조치 하나가 풀린 한 번, 대화방 시작이다. 프로필 안내도 조치 하나로 센다. 이의 결정으로 조치를 취소하거나 바꾸면 이의 결과로 알리고 조치 풀림 알림은 따로 남기지 않는다. 닉네임을 바꾼 조치를 취소했으면 닉네임이 어떻게 됐는지 알리는 알림(`NICKNAME_RESTORED`)은 함께 남긴다. 해결된 문의가 다시 열렸다가 또 해결되면 새 알림이 생기고, 이미 해결된 문의를 다시 해결해도 알림은 늘지 않는다. 해결되거나 추가 정보를 요청한 뒤 14일 동안 회원 글이 없어 저절로 닫힌 문의는 알림을 남기지 않고, 닫힌 상태는 내 문의에서 보인다. 이미 탈퇴한 회원에게는 신고 결과, 이의 결과, 조치와 조치 풀림 알림을 남기지 않는다([incident-enforcement.md](./incident-enforcement.md) IE-R102).
- **NI-R14** 알림을 누르면 가는 곳은 종류마다 하나(문의·신고·조치 상세·대화방)로 정해져 있고 그 id는 이동 대상에만 둔다. 가는 곳이 지워져도 알림은 남는다. payload에는 상태·분류·시각만 두고 회원 id, 대상 id, 제목, 본문을 넣지 않는다. 알림함을 읽을 때 문의 알림에는 본인 문의의 제목을, 신고 알림에는 본인 신고 기록에 이미 보이는 신고 종류와 상대 이름을 붙인다.
- **NI-R15** 발행 대기열 행에는 알림 id와 발행 상태·시도 횟수·오류만 두고 알림 내용을 복사하지 않는다. 발행할 때 알림 행에서 event를 만들고, 발행이 끝나면 대기열 행을 지운다.
- **NI-R18** 알림함은 같은 문의의 알림을 한 줄로, 같은 신고의 알림을 한 줄로 모은다. 줄은 가장 새 알림의 시각으로 줄을 서고 그 알림의 종류를 보인다. 안 읽은 줄이면 같은 종류의 안 읽은 알림이 몇 개인지, 읽은 줄이면 함께 읽은 같은 종류의 알림이 몇 개인지 함께 준다. 조치·닉네임 안내·대화 알림은 모으지 않는다. 저장된 알림과 메일, 실시간 전달은 사건마다 하나 그대로다.
- **NI-R19** 문의·신고·조치 상세를 알림이 아닌 다른 길로 열어도, 화면이 보여 준 때까지의 그 문의·신고·조치 알림을 읽음으로 한다. 화면에 아직 없는 새 소식의 알림은 안 읽음으로 남는다.
- **NI-R20** 회원은 알림함의 줄을 골라 지울 수 있다(안 읽은 것도). 지우기는 숨기는 것이고 기록은 보관 기간까지 남는다. 모아 보이는 줄은 그 알림까지 통째로 숨기고, 그 뒤에 온 알림은 새 줄로 보인다. 숨긴 알림은 목록과 안 읽은 수에서 빠진다.

## 끌 수 있는 알림과 보낼 채널

| 알림 종류                            | 끌 수 있는지 | 보낼 채널                                         |
| ------------------------------------ | ------------ | ------------------------------------------------- |
| **NI-R32** `SUPPORT_TICKET_CREATED`  | 끌 수 없음   | 알림함                                            |
| **NI-R33** `SUPPORT_TICKET_REPLIED`  | 끌 수 없음   | 알림함                                            |
| **NI-R34** `SUPPORT_TICKET_RESOLVED` | 끌 수 없음   | 알림함                                            |
| **NI-R35** `SUPPORT_APPEAL_RESOLVED` | 끌 수 없음   | 알림함, 메일(이용 정지·영구정지에 대한 이의일 때) |
| **NI-R36** `REPORT_RECEIVED`         | 끌 수 없음   | 알림함                                            |
| **NI-R37** `REPORT_RESOLVED`         | 끌 수 없음   | 알림함                                            |
| **NI-R38** `ENFORCEMENT_APPLIED`     | 끌 수 없음   | 알림함, 메일(이용 정지·영구정지일 때)             |
| **NI-R39** `ENFORCEMENT_LIFTED`      | 끌 수 없음   | 알림함, 메일(계정을 다시 쓸 수 있게 됐을 때)      |
| **NI-R40** `NICKNAME_ENFORCED`       | 끌 수 없음   | 알림함                                            |
| **NI-R41** `NICKNAME_RESTORED`       | 끌 수 없음   | 알림함                                            |
| **NI-R42** `PROFILE_FEEDBACK`        | 끌 수 없음   | 알림함                                            |
| **NI-R43** `CHAT_THREAD_CREATED`     | 끌 수 있음   | 알림함                                            |

- **NI-R16** 알림 종류마다 회원이 끌 수 있는지를 위 표로 정한다. 문의·신고·제재처럼 서비스가 꼭 알려야 하는 알림은 끌 수 없고, 회원 사이 상호작용 알림만 끌 수 있는 종류로 둔다. 끄는 설정은 앱이 나올 때 만들고, 그 전에는 모든 종류를 알림함에 남긴다. 종류를 더하는 변경은 이 표의 행을 함께 더한다.
- **NI-R17** 알림을 어느 채널로 보낼지는 알림 writer 안의 한 자리에서만 정한다. 모든 종류를 알림함에 남기고, 메일은 위 표의 종류만 함께 보낸다. 문의 답변과 해결은 메일로 보내지 않고, 이의 결과 메일은 [SC-R5](./support-communication.md)를 따른다. 이용 정지·영구정지 고지 메일과 조치 풀림 메일도 보낸다. 조치 풀림 메일은 그 풀림으로 계정을 다시 쓸 수 있게 됐을 때만 보내고, 보내기 직전에 계정이 다시 제한돼 있으면 보내지 않는다. 이용 정지·영구정지 고지 메일에는 정지 종류와 정지가 끝나는 시각(정해지지 않았으면 운영팀 검토 후 안내한다는 문장), 로그인해 이유를 보는 link, 로그인할 수 없을 때의 고객센터 안내를 담는다. 이유와 신고 내용은 담지 않고, 보내기 직전에 그 조치가 취소됐거나 끝났으면 보내지 않는다. 조치 풀림 메일에는 상태 문장과 서비스 link만 담는다. 메일 대기열 행에는 알림 id와 시도 상태만 두고 주소와 내용을 두지 않는다. push를 더할 때도 그 자리에 더한다.
- **NI-R44** 기기별 push 등록 table은 `UserPushDevice`라는 이름만 예약하고 아직 만들지 않는다.

## Payload privacy baseline

**NI-R45** Notification payload는 allowlist DTO이며, 아래 raw/민감값을 넣지 않는다.

| 금지 payload                                                        | 이유                                                         |
| ------------------------------------------------------------------- | ------------------------------------------------------------ |
| **NI-R46** report detail, raw evidence body, report screenshot body | 신고 원문/증거는 report/support owner와 RRPD 경계에서만 처리 |
| **NI-R47** support body, support reply body 원문                    | 문의 본문은 support ticket detail에서 권한 확인 후 조회      |
| **NI-R48** block note/internal moderation note                      | 운영 내부 판단과 사용자별 relation을 노출하지 않음           |
| **NI-R49** email, nickname, academic identity 원문                  | identity projection은 각 domain read model이 소유            |
| **NI-R50** RRPD/retained vault payload/key/reference                | product notification에 복원 가능 개인정보를 싣지 않음        |
| **NI-R51** stack trace, provider raw error                          | 운영 로그 전용                                               |

**NI-R52** User-facing 알림은 “상태가 바뀌었다/확인할 항목이 있다”를 알려주는 pointer다. 상세 본문과 증거는 각 owner API에서 다시 권한을 확인하고 제공한다.

## Global notice vs inbox

| Surface                            | 의미                                           | payload/body 정책                                                                                                                                                                  | 읽기 경계                                                                                                                        |
| ---------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| **NI-R53** Global notice           | 운영자가 모든 사용자에게 공개하는 1:N 공지사항 | 목록과 띠의 미리보기는 제목·요약·중요도와 게시·점검 시각을 주고, 본문은 상세에서만 준다. 공지 창도 상세를 읽어 본문을 보인다                                                       | 공개 읽기: `GET /api/notices`, `/api/notices/banner`, `/api/notices/:noticeId`. 회원 본인만: 닫기 기록 `/api/notices/dismissals` |
| **NI-R54** User notification inbox | 특정 사용자에게 전달된 개인 알림 pointer       | 알림에는 owner resource id와 상태 pointer만 저장한다. 문의 알림은 본인 문의의 제목을, 신고 알림은 본인 신고 기록에 보이는 이름을 읽을 때 붙이고, 문의·신고·채팅 본문은 넣지 않는다 | `GET /api/notifications*` protected self-only path                                                                               |

**NI-R55** Global notice는 개인 알림함의 알림으로 대체하지 않는다. 개인 알림함은 “내가 확인해야 할 상태 변화”를 소유하고, global notice는 “모든 사용자에게 공개된 운영 공지”를 소유한다. Home 같은 dashboard surface는 두 feed를 UI에서 함께 배치할 수 있지만 contract/API/BFF 경계는 분리한다.

- **NI-R7** 공지의 표시 자리는 중요도가 정한다. 안내(`INFO`)는 목록과 상세에만 있고, 주의·점검·긴급은 화면 위 띠에도 올 수 있다. 공지 창에는 긴급 공지만 뜨고, 로그인한 회원이 서비스에 들어올 때 처음 닿는 도착 화면에서만 열린다. 띠와 창에 주는 공지는 중요한 것부터, 같으면 새것부터 20개까지다. 초안, 시작 전 예약, 내린 공지, 게시가 끝난 공지는 어느 자리에도 없고 없는 공지와 같은 답을 준다.
- **NI-R8** 회원이 띠를 닫거나 창에서 '다시 보지 않기'를 누르면 계정에 적어, 다른 기기에서도 그 공지를 띠와 창에 다시 띄우지 않는다. 목록과 상세에는 남는다. 비회원이 띠를 닫은 기억은 그 기기에만 둔다. 창의 '닫기'와 ✕는 그날(한국 날짜) 그 기기에서만 그 창의 공지를 창으로 다시 열지 않고 띠에는 남긴다. 마지막 공지의 '다시 보지 않기'로 창이 끝나면 앞에서 넘긴 공지도 이와 같다. Esc와 뒤로 가기는 기억하지 않고 그 화면에 있는 동안만 창을 닫는다. 회원의 닫기 기록은 탈퇴 때 지운다([data-retention.md](./data-retention.md) `DR-R21`).
- **NI-R9** 예약한 시작과 게시 끝은 그 시각에 맞춰 보이고 사라진다. 바로 올린 공지, 고친 내용, 내린 공지, 그리고 30초 안에 시작하도록 새로 잡은 예약은 길어야 30초 늦게 반영된다.
- **NI-R10** 공지는 콘텐츠 운영 역할이나 owner가 백오피스에서 쓴다. 게시, 예약, 예약 취소, 게시 중 수정, 내림은 passkey로 다시 확인한 뒤에만 하고, 초안을 쓰고 지우는 것까지 모든 조치를 감사 기록에 남긴다. 공지에는 광고성 정보와 회원 개인정보를 쓰지 않는다. 내렸거나 게시가 끝난 공지는 다시 게시하지 않고 새 공지로 올린다. 새로 쓰거나 고치는 공지의 제목은 50자까지다. 백오피스 화면과 API가 같은 기준을 쓰고, 전에 쓴 더 긴 제목은 자르지 않고 그대로 보인다.

### Matching notification payload

**NI-R56** Matching 알림은 “요청/수락/거절/매칭 확정이 발생했다”는 상태 변화 pointer만 제공한다. 닉네임, 시즌 프로필 요약, 요청 메시지 원문, 채팅 내용은 matching/chat owner API에서 권한 확인 후 조회한다.

| kind                                | 이동 대상 | payload allowlist        | 사용자 의미                             |
| ----------------------------------- | --------- | ------------------------ | --------------------------------------- |
| **NI-R57** `MATCH_REQUEST_RECEIVED` | 매칭 요청 | `seasonId`, `occurredAt` | 새롭게 받은 매칭 요청이 있음            |
| **NI-R58** `MATCH_REQUEST_ACCEPTED` | 확정 매칭 | `seasonId`, `occurredAt` | 보낸 매칭 요청이 수락되어 매칭이 확정됨 |
| **NI-R59** `MATCH_REQUEST_REJECTED` | 매칭 요청 | `seasonId`, `occurredAt` | 보낸 매칭 요청이 거절됨                 |
| **NI-R60** `ACTIVE_MATCH_CREATED`   | 확정 매칭 | `seasonId`, `occurredAt` | 매칭 성공 상태가 생성됨                 |

## Inbox behavior

| 기능                                  | 정책                                                                                                                                                                                                                          |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **NI-R61** list                       | 줄(NI-R18)을 최신순으로 준다. cursor pagination 사용. 안 읽은 줄만 볼 수 있다. 이어 읽는 사이 새 알림이 와도 줄이 빠지지 않는다                                                                                               |
| **NI-R62** unread count               | 안 읽은 알림(`readAt is null`)이 있는 줄의 수                                                                                                                                                                                 |
| **NI-R63** mark read                  | 사용자 본인의 notification만 가능. 여러 알림을 한 번에 읽음 처리할 수 있다(최대 50개). 알림 하나를 읽으면 같은 줄에서 그 알림까지 함께 읽고, 그 뒤에 온 알림은 안 읽음으로 남는다. 상세를 다른 길로 연 읽음은 NI-R19를 따른다 |
| **NI-R64** mark all read              | 사용자 본인의 unread notification만 일괄 read 처리. 반환값은 updatedCount/readAt pointer                                                                                                                                      |
| **NI-R65** duplicate                  | (받는 회원, 원천 사건 키) 단위로 한 번만 쓴다(NI-R13)                                                                                                                                                                         |
| **NI-R66** retention/deletion         | [data-retention.md](./data-retention.md)의 notification inbox 보관 기준을 따른다                                                                                                                                              |
| **NI-R67** deleted/deidentified actor | 보낸 사람 표시는 NI-R12를 따른다                                                                                                                                                                                              |

### Support notification payload

- **NI-R68** `SUPPORT_TICKET_CREATED`는 문의 id를 이동 대상에 두고, payload는 `category`, `status=OPEN`, `occurredAt`만 포함한다.
- **NI-R69** `SUPPORT_TICKET_REPLIED`는 문의 id를 이동 대상에 두고, payload는 `status`, `occurredAt`만 포함한다.
- **NI-R70** `SUPPORT_TICKET_RESOLVED`는 운영자가 답변 없이 해결하거나 닫은 문의의 id를 이동 대상에 두고, payload는 `status`(`RESOLVED`·`CLOSED`), `occurredAt`만 포함한다.
- **NI-R71** `SUPPORT_APPEAL_RESOLVED`는 조치에 대한 이의가 결정됐을 때 그 문의 id를 이동 대상에 두고, payload는 `outcome`(`UPHELD`·`REVOKED`·`CHANGED`), `occurredAt`만 포함한다. `SUPPORT_TICKET_ACTION_REQUIRED`는 쓰지 않고, 추가 정보 요청은 답변 알림으로 알린다.
- **NI-R72** support ticket body, reply body, email, raw appeal detail, RRPD payload는 notification payload에 넣지 않는다.

### Report notification payload

- **NI-R73** `REPORT_RECEIVED`는 신고 접수 직후 receipt pointer다. 신고 id는 이동 대상에 두고 payload는 `status=RECEIVED`, `occurredAt`만 포함하며 신고 상세 원문, 증거 본문, 내부 risk tier, 운영자 메모를 넣지 않는다.
- **NI-R74** `REPORT_RESOLVED`는 운영자가 신고 검토를 끝냈을 때 신고인에게 발행한다. 신고 id는 이동 대상에 두고 payload는 `status=RESOLVED`, `outcome`(조치함·조치 없음 두 가지), `occurredAt`만 포함한다. 상대에게 내린 조치의 종류·사유·기간은 넣지 않는다.
- **NI-R75** 피신고인 개인정보, 세부 제재 기간, 내부 risk tier, 운영자 메모, RRPD/vault payload는 report notification payload에 넣지 않는다.
- **NI-R76** 신고 처리 결과에 대한 이의 신청 CTA가 필요한 경우 notification payload에는 report/support pointer만 두고, support owner가 `APPEAL` + `REPORT_RESULT` ticket 생성 시 `relatedEntityId`로 연결한다.

### Enforcement notification payload

- **NI-R77** `ENFORCEMENT_APPLIED`는 피신고인에게 제재/임시 제한 decision이 적용됐음을 알리는 pointer다.
- **NI-R78** 조치 고지 id는 이동 대상에 두고, payload는 `enforcement`(조치 종류), `reason`(위반 사유 분류), `occurredAt`만 포함한다.
- **NI-R79** `PROFILE_FEEDBACK`은 프로필 정보를 다시 확인해 달라는 안내다. 같은 조치 고지 id를 이동 대상에 두고, payload는 `reason`, `occurredAt`만 포함한다.
- **NI-R80** `ENFORCEMENT_LIFTED`는 운영자가 조치를 취소하거나 가린 글을 되돌렸을 때, 또는 조치를 바꿔 계정을 다시 쓸 수 있게 됐을 때의 pointer다. 풀린 조치의 고지 id를 이동 대상에 두고, payload는 `enforcement`(풀린 조치 종류), `accountReopened`(계정을 다시 쓸 수 있게 됐는지), `occurredAt`만 포함한다. 취소한 사유는 넣지 않는다.
- **NI-R81** `NICKNAME_ENFORCED`는 운영자가 닉네임을 임시 닉네임으로 바꿨음을, `NICKNAME_RESTORED`는 그 조치를 취소했음을 알리는 pointer다. 조치 고지 id를 이동 대상에 둔다. 앞의 payload는 `reason`, `occurredAt`만, 뒤의 payload는 `nickname`(되돌렸는지, 회원이 정한 닉네임이나 다른 회원 때문에 그대로 두었는지)과 `occurredAt`만 포함한다. 닉네임 원문은 넣지 않는다.
- **NI-R82** 알림 copy는 “운영 정책에 따른 조치를 확인해 주세요.”처럼 조치가 있다는 사실만 말한다. 위반 사유와 이의 신청 방법은 조치 상세에서 보인다.
- **NI-R83** 적용 범위/기간과 정책 기준 요약은 social-safety owner의 self-read API와 Support 화면에서 다시 권한 확인 후 제공한다.
- **NI-R84** 신고인 정보, 신고 원문, 증거 원문, 내부 risk tier, 운영자 메모, 세부 제재 산정 기준은 notification payload에 넣지 않는다.

## Realtime/outbox policy

- **NI-R1** 알림과 그 발행 대기열 기록은 알림을 만든 업무 변경과 같은 transaction에 쓴다. 취소(rollback)된 변경은 알림을 남기지 않고 실시간으로도 알리지 않는다.
- **NI-R2** 실시간 event는 보조 전달이고 상태 전이의 원인이 아니다. 놓친 event가 있어도 화면은 알림함 목록과 안 읽은 수를 다시 읽어 같은 상태가 된다.
- **NI-R3** 알림 실시간 event는 받는 회원 자신의 연결에만 보낸다. 알림은 채팅과 다른 전용 연결 이름(`/notifications` namespace)을 쓰고, 채팅이 닫혀 있어도 전달된다.
- **NI-R4** 저장된 알림은 DB 신호를 받아 바로 발행한다. 신호를 놓쳐도 20초마다, 그리고 DB 연결이 다시 붙은 직후에 대기열을 다시 읽어 발행한다.
- **NI-R5** 발행에 실패하면 간격을 늘려 가며 다시 시도한다. 그래서 같은 event가 두 번 갈 수 있고, 받는 화면은 같은 알림을 한 번만 보여야 한다.
- **NI-R6** DB 신호에는 알림 내용이나 받는 사람을 싣지 않는다. 발행 실패 로그에는 payload 원문, 신고·문의 본문, RRPD payload를 출력하지 않는다.
- **NI-R85** Native push/device token과 marketing campaign은 MVP notification inbox와 분리된 후속 범위다.

## 후행 구현

| 구현 항목                | 관련 이슈 |
| ------------------------ | --------- |
| native push/device token | follow-up |

## 변경 이력

| 날짜       | 변경 내용                                                                                                                                                                                                                                                                             | 관련 이슈                 |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| 2026-06-08 | in-app notification primary, Push 제외, generic writer/outbox, payload privacy baseline을 추가했다                                                                                                                                                                                    | #196 / #220               |
| 2026-06-08 | `PROFILE_MISMATCH_FEEDBACK`, read-all, bounded campaign, operator alert 분리/disabled sink baseline을 추가했다                                                                                                                                                                        | #220 / #196               |
| 2026-06-08 | support ticket created/replied pointer-only notification payload 구현 기준을 반영했다                                                                                                                                                                                                 | #79 / #220                |
| 2026-07-03 | global notice와 개인 notification inbox의 API/preview/body 경계를 분리했다                                                                                                                                                                                                            | Home notification surface |
| 2026-07-05 | matching request/status notification kind와 pointer-only payload 기준, Storybook 시나리오를 추가했다                                                                                                                                                                                  | Home matching surface     |
| 2026-07-08 | 신고 접수 receipt와 검토 완료 coarse result 알림의 payload privacy, support appeal pointer 경계를 추가했다                                                                                                                                                                            | #263 / #264               |
| 2026-12-21 | 실시간·대기열 절에 규칙 id `NI-R1`~`NI-R6`을 붙이고, 알림 전용 연결, DB 신호로 바로 발행과 20초 안전망, 신호에 내용을 싣지 않음을 적었다                                                                                                                                              | #1345                     |
| 2026-12-21 | 전역 공지에 표시 자리(`NI-R7`), 닫기 기억(`NI-R8`), 반영 지연(`NI-R9`) 규칙을 더했다                                                                                                                                                                                                  | #1369                     |
| 2026-12-22 | 쓰는 곳이 없던 프로필 불일치 안내, 회원 전체 발송(campaign), 운영자 경보 기록·sink의 절과 표 행을 지웠다                                                                                                                                                                              | #1371                     |
| 2026-12-22 | 전역 공지에 누가 쓰고 게시하는지와 재인증·감사·금지 내용(`NI-R10`) 규칙을 더했다(Owner 확인)                                                                                                                                                                                          | #1393                     |
| 2026-12-22 | 알림 한 건의 모양(`NI-R11`~`NI-R15`)을 더하고, payload의 id를 이동 대상으로 옮기고, 문의 알림의 제목은 읽을 때 붙이며, 안 읽은 알림 목록과 여러 알림 읽음을 적었다(Owner 확인)                                                                                                        | #1372                     |
| 2026-12-22 | 답변 없이 해결하거나 닫은 문의의 알림(`SUPPORT_TICKET_RESOLVED`)을 더하고, 저절로 닫힌 문의는 알림을 남기지 않는다는 예외를 `NI-R13`에 적었다(Owner 확인)                                                                                                                             | #1414                     |
| 2026-12-23 | 공지 창이 마지막 공지의 '다시 보지 않기'로 끝날 때 앞에서 넘긴 공지의 기억(`NI-R8`)을 더했다(Owner 확인)                                                                                                                                                                              | #1439                     |
| 2026-12-23 | 알림 종류마다 끌 수 있는지(`NI-R16`)와 보낼 채널을 정하는 한 자리(`NI-R17`)를 더하고, 기기별 push 등록 table 이름을 예약했다(Owner 확인)                                                                                                                                              | #1432                     |
| 2026-12-23 | 종류마다 보낼 채널을 `NI-R16` 표에 더하고, 문의 답변·해결 알림을 메일로도 보내며 메일 대기열에 주소와 내용을 두지 않는다고 `NI-R17`에 적었다(Owner 확인)                                                                                                                              | #1457                     |
| 2026-12-24 | 신고 결과(`REPORT_RESOLVED`)·조치 고지(`ENFORCEMENT_APPLIED`)·프로필 안내(`PROFILE_FEEDBACK`)를 `NI-R12`~`NI-R14`와 `NI-R16` 표에 더하고, payload 절의 옛 이름을 맞췄다. 이용 정지·영구정지 고지는 메일로도 보내며 상태 문장과 고객센터 link만 담는다고 `NI-R17`에 적었다(Owner 확인) | #263 / #264               |
| 2026-12-24 | 만들거나 읽은 지 1년이 지난 알림을 지우는 정리 작업이 생겨 후행 구현에서 뺐다(보유기간은 [data-retention.md](./data-retention.md) #9로 같음, Owner 확인)                                                                                                                              | #1220                     |
| 2026-12-24 | 조치 풀림(`ENFORCEMENT_LIFTED`)을 `NI-R12`·`NI-R13`·`NI-R16` 표와 payload 절에 더하고, 계정을 다시 쓸 수 있게 됐을 때만 메일로도 보낸다고 `NI-R17`에 적었다(Owner 확인)                                                                                                               | #1482                     |
| 2026-12-25 | 닉네임을 임시 닉네임으로 바꾼 알림(`NICKNAME_ENFORCED`)과 그 조치를 취소한 알림(`NICKNAME_RESTORED`)을 `NI-R16` 표와 payload 절에 더했다(Owner 확인)                                                                                                                                  | #1151                     |
| 2026-12-25 | 이용 정지·영구정지 고지 메일에 정지 종류와 끝 시각, 로그인해 이유를 보는 link를 담고 조치 풀림 메일에는 서비스 link를 담는다고 `NI-R17`을 고쳤다(Owner 확인)                                                                                                                          | #1489                     |
| 2026-12-25 | 이의 결과(`SUPPORT_APPEAL_RESOLVED`)를 `NI-R12`·`NI-R13`·`NI-R16` 표와 payload 절에 더하고, 이의 결정으로 취소하거나 바꾼 조치는 조치 풀림 알림을 따로 남기지 않는다고 적었다(Owner 확인)                                                                                             | #1507                     |
| 2026-12-27 | 공지 창의 ✕가 '닫기'와 같다고 `NI-R8`에, 공지 창이 상세를 읽어 본문을 보인다고 용어 표에 적었다(Owner 확인)                                                                                                                                                                           | #1574                     |
| 2026-12-27 | 새로 쓰거나 고치는 공지의 제목은 50자까지라고 `NI-R10`에 적었다(Owner 확인)                                                                                                                                                                                                           | #1574                     |
| 2026-12-28 | 같은 문의와 같은 신고의 알림을 한 줄로 모으고(`NI-R18`), 안 읽은 수와 목록, 읽음을 줄로 세며, 신고 알림에 본인 신고 기록의 이름을 읽을 때 붙인다고 `NI-R14`에 적었다(Owner 확인)                                                                                                      | #1606                     |
| 2026-12-28 | 문의·신고·조치 상세를 다른 길로 열어도 화면이 보여 준 때까지의 알림을 읽음으로 한다고 `NI-R19`에 적었다(Owner 확인)                                                                                                                                                                   | #1606                     |
| 2027-01-01 | 문의 답변·해결을 메일로 보내지 않고 이의 결과 메일은 이용 정지·영구정지에 대한 이의에만 보낸다고 `NI-R16` 표와 `NI-R17`을 고쳤다. 알림함의 줄을 골라 지우는 `NI-R20`을 두었다(Owner 확인)                                                                                             | #1692                     |
| 2027-01-02 | 번호가 없던 규칙에 `NI-R21`~`NI-R85`를 붙였다. 글과 뜻은 그대로다(Owner 확인)                                                                                                                                                                                                         | #1711                     |
| 2027-01-02 | 문의 알림의 내용, 탈퇴한 회원, 공지 창과 띠, 조치 알림의 글을 지금 동작대로 적고 끝난 후행 구현 행을 지운다(Owner 확인)                                                                                                                                                               | #1711                     |
