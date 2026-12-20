# 데이터 보유기간 정책

## 문서 범위

이 문서는 서비스가 수집하는 데이터의 보유기간, 탈퇴 시 처리, 채팅/로그 분리 보관 원칙을 다룬다.

- 시즌 전환 시 데이터 처리 대상(초기화/유지/보존): [season-lifecycle.md](./season-lifecycle.md)
- 채팅 thread 상태와 read-only/archive: [chat-lifecycle.md](./chat-lifecycle.md)
- 신고/제재 기록: [community-safety.md](./community-safety.md)
- 지원/문의 기록: [support-communication.md](./support-communication.md)
- 알림함 payload: [notification-inbox.md](./notification-inbox.md)
- 수사기관 협조: [service-boundary.md](./service-boundary.md)

## 보유기간 총괄

| #   | 데이터 분류                                                                                                                                                                                      | 보유 기간                                                                                                                                                                                | 파기/처리 시점                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | 근거                                                                                 |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| 1   | 계정 데이터 (탈퇴 후)                                                                                                                                                                            | 5일 이내                                                                                                                                                                                 | 탈퇴 요청 수락 즉시 active 식별 정보 비식별화, 정상 탈퇴 anchor는 5일이 되기 1시간 전을 기한으로 둬 5일 안에 폐기(`DR-R7`)                                                                                                                                                                                                                                                                                                                                                                                                                                                  | 개인정보보호법 제21조, 서비스 정책                                                   |
| 2   | 초기화 데이터 (건물 배정, 북마크, 재신청 제한)                                                                                                                                                   | 시즌성                                                                                                                                                                                   | 캠퍼스 `seasonEndDate`에 초기화. 생활관 건물 배정은 다음 시즌으로 이어지지 않으며, 지난 시즌 기록의 생활관은 지난 시즌 프로필과 함께 시즌 종료 3년 뒤 삭제(`DR-R17`)                                                                                                                                                                                                                                                                                                                                                                                                        | 서비스 정책 (season-lifecycle)                                                       |
| 3   | **DR-R5** 운영 로그 (제재, 관리자 조치)                                                                                                                                                          | 3년                                                                                                                                                                                      | 생성일로부터 3년 경과 후 파기. 백오피스 관리자 감사(`AdminAuditEvent`: 접속·행위·권한 부여·회수 내역)는 발생 시각부터 3년 뒤, 결정·취소·만료된 승인 요청과 회수된 역할 부여는 결정·회수 시각부터 3년이 지나고 그 행을 가리키는 감사 행이 모두 폐기된 뒤 백오피스 API 정리 작업(`backoffice_retention`)이 지운다. 결정되지 않은 채 만료 시각이 3년 지난 요청도 같다. 비활성 관리자 계정은 지우지 않고, 그 계정의 마지막 감사 행이 폐기되면 이메일·이름을 익명 값으로 바꾼다. 제한 보존 개인정보 열람 기록(`RetentionAccessLog`)은 남긴 뒤 3년에 retention 정리 작업이 지운다 | 내부 방침, 분쟁 대응, 안전성 확보조치 기준 제5조③(권한 내역 3년)·제8조(LB-R7)        |
| 4   | **DR-R18** 채팅 데이터 (대화와 메시지 본문)                                                                                                                                                      | 보관 전환 뒤 3년                                                                                                                                                                         | 대화는 다음 시즌이 시작될 때 보관으로 바뀐다. 보관으로 바뀐 대화의 메시지 원문은 탈퇴 여부와 관계없이 모두 100건 묶음으로 암호화해 제한 보관소(`RetainedVaultObject`)로 옮기고 화면 본문은 tombstone으로 바꾼다. 보관 전환 3년 뒤 대화·메시지·원문 묶음을 함께 지운다. 끝나지 않은 신고나 풀리지 않은 법적 보존이 가리키는 대화는 그 끝까지 둔다                                                                                                                                                                                                                            | 서비스 정책, 처리방침 고지                                                           |
| 5   | 유지 데이터 (`UserDisplayIdentity`, current/past season profile, 생활패턴)                                                                                                                       | 계정 활성 기간                                                                                                                                                                           | 탈퇴 요청 수락 즉시 user-facing 식별/생활패턴 필드 비식별화. 성별·캠퍼스(`UserProfileBasics`)는 같은 transaction에서 지운다. 지난 시즌 프로필의 끝은 `DR-R17`                                                                                                                                                                                                                                                                                                                                                                                                               | 서비스 이용 목적 존속                                                                |
| 6   | 매칭·신고 이력                                                                                                                                                                                   | 3년                                                                                                                                                                                      | 생성일로부터 3년 경과 후 파기. 사용자 차단은 `DR-R16`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | 부정이용 방지 + 사용자 이력 열람                                                     |
| 7   | **DR-R4** 접속 로그 (개인정보처리시스템)                                                                                                                                                         | 2년(백오피스 앱 감사는 #3의 3년)                                                                                                                                                         | 생성일로부터 2년 경과 후 파기. DB의 pgAudit log와 SSM 세션 시작 기록(CloudTrail trail)이 2년이고, 관리자 접속·행위의 앱 기록(백오피스 관리자 감사)은 #3(`DR-R5`)대로 3년 둔다. 둘 다 기준(2년 이상)을 채운다                                                                                                                                                                                                                                                                                                                                                                | 개인정보보호법 안전성 확보조치 기준 제8조([legal-basis.md LB-R7](./legal-basis.md))  |
| 8   | 지원/문의 ticket                                                                                                                                                                                 | 일반 문의: 종결 후 1년, 신고/제재/이의 신청 연계 ticket: 3년                                                                                                                             | closure 또는 관련 case 종료 기준으로 파기. 신고/제재 증거·appeal은 #6 retention과 동기화                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | 문의 처리, 분쟁 대응, 사용자 이력 확인                                               |
| 9   | 사용자 알림함 (`UserNotification`)                                                                                                                                                               | 기본 1년                                                                                                                                                                                 | 생성일 또는 읽음 처리 후 1년 경과 시 user-facing inbox에서 정리. 원천 event/audit는 각 owner 보관 기간을 따름. 알림 발송 outbox는 알림과 함께 지운다(`DR-R22`)                                                                                                                                                                                                                                                                                                                                                                                                              | 서비스 운영 안내와 사용자 확인 이력                                                  |
| 10  | **DR-R1** 서비스 밖 문의 이메일(처리방침·이용약관에 공개한 문의 이메일 주소로 받은 메일과 회신)                                                                                                  | 일반 문의: 종결 후 1년, 신고/제재/이의 신청과 연결된 문의: 3년(#8과 같은 기간)                                                                                                           | 운영자가 월 1회 메일함을 점검해 다음 점검 전에 보유 기간이 끝나는 메일까지 미리 지우고 휴지통도 비운다(보유 기간이 끝난 메일을 남기지 않음, [legal-basis.md](./legal-basis.md) "지체 없이"의 해석)                                                                                                                                                                                                                                                                                                                                                                          | 문의 처리, 분쟁 대응, 처리방침 고지(위탁·국외 이전)                                  |
| 11  | **DR-R2** Landing(`/`) 방문 통계(Cloudflare Web Analytics)                                                                                                                                       | 서비스가 저장하지 않고 Cloudflare 기준을 따른다(원본 7일 뒤 약 10% 표본 집계, Cloudflare 화면 조회 6개월, 집계 자료 보존은 Cloudflare 정책)                                              | 서비스 쪽 파기 대상 없음. Cloudflare가 수집 항목·보존·처리 위치를 바꾸면 처리방침과 이 행을 함께 고친다                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 처리방침 고지(위탁·국외 이전, 자동 수집 장치)                                        |
| 12  | **DR-R3** Web 요청 log(nginx·Next.js 접속 기록: 요청 시각, IP, user agent, 경로, 상태)                                                                                                           | 운영 관측 저장소(Loki) 30일, host json-file은 저장 용량 한도(10MB × 3)                                                                                                                   | Loki에는 가린 IP(IPv4 /24·IPv6 /48)만 저장하고 30일 뒤 삭제한다. host json-file은 크기 rotation으로 오래된 기록부터 자동 삭제한다. Loki 수집은 API 단계 배포부터이고, ingress가 IP를 가린 형식으로 쓰기 전의 배포와 옛 형식으로 되돌린 rollback 동안에는 host json-file에 원본 IP가 있다. Loki로 보내는 필드는 [operational-observability.md OO-R1](./operational-observability.md)이 정한다. 원본 IP를 따로 저장하지 않으며, 채팅을 실제 사용자에게 여는 변경이 이용자 로그기록 3개월([legal-basis.md LB-R8](./legal-basis.md))의 저장 위치와 방식을 정한다                | 서비스 운영, 장애 대응                                                               |
| 13  | **DR-R6** 백오피스 인증 운영 기록(관리자 session·WebAuthn challenge·초대)                                                                                                                        | 끝난 뒤 7일                                                                                                                                                                              | 철회·absolute 만료·마지막 활동 가운데 하나가 7일 전보다 이른 session, 쓰였거나 만료된 challenge, 쓰였거나 만료·취소된 초대를 백오피스 API 정리 작업(`backoffice_retention`)이 지운다. 접속 사실은 #3의 감사 행이 3년 남긴다                                                                                                                                                                                                                                                                                                                                                 | 서비스 운영(인증 상태 유지)                                                          |
| 14  | **DR-R8** SES 발송 결과 알림(운영 메일함으로 오는 반송·스팸 신고·거부·지연·렌더링 실패 알림)                                                                                                     | 받은 뒤 30일                                                                                                                                                                             | 운영자가 월 1회 메일함을 점검해 다음 점검 전에 30일이 지나는 알림까지 지우고 휴지통도 비운다(#10과 같은 방식). 알림에는 받는 사람 주소와 원래 메일 머리글·실패 사유가 담긴다                                                                                                                                                                                                                                                                                                                                                                                                | 메일 발송 실패 확인, 반송·스팸 신고 대응, 처리방침 고지(위탁·국외 이전)              |
| 15  | **DR-R9** 서비스 오류·성능 기록(Sentry로 보내는 오류 event와 표본 span)                                                                                                                          | 받은 뒤 30일                                                                                                                                                                             | 서비스가 따로 저장하지 않고 Sentry(EU 지역, Developer 요금제) 보존 기준대로 받은 뒤 30일에 삭제된다. 접속 IP는 저장하지 않도록 Sentry 조직 설정을 끄고, Sentry가 접속 IP로 계산하는 지역 정보는 조직 가림 규칙으로 지우며, 보내는 항목은 [operational-observability.md OO-R3·OO-R4](./operational-observability.md)가 정한다. 요금제나 보존 설정을 바꾸면 처리방침과 이 행을 함께 고친다                                                                                                                                                                                    | 장애 감지, 오류 원인 분석, 성능 저하 확인, 처리방침 고지(위탁·국외 이전)             |
| 16  | **DR-R10** 계정 변경 기록(`AccountChangeEvent`: 사건 종류·행위자 종류·시각)                                                                                                                      | 계정 row와 같은 기간                                                                                                                                                                     | 계정 row(탈퇴 뒤 비식별 계정 row 포함)가 남는 동안 고치거나 지우지 않고, 계정 row를 지우면 함께 지운다. 메일·비밀번호·닉네임은 담지 않는다([account.md AC-R21](./account.md))                                                                                                                                                                                                                                                                                                                                                                                               | 계정 변경 경위와 비밀번호 변경·탈퇴 요청 시점 확인                                   |
| 17  | **DR-R11** 이메일 주소로 찾는 인증 기록(로그인 실패, 인증 code, code 요청)                                                                                                                       | 로그인 실패는 마지막 실패 뒤 30일, 인증 code는 쓰이거나 만료된 뒤 7일, code 요청은 생긴 뒤 7일. 탈퇴하면 즉시                                                                            | auth 정리 작업이 기간이 지난 행을 지운다. 탈퇴 요청을 수락하는 transaction은 그 이메일 주소의 행을 남은 기간과 관계없이 모두 지운다. 탈퇴한 주소로 다시 가입할 수 있어, 행을 남기면 앞 회원의 실패 횟수와 잠금이 다음 회원에게 이어지기 때문이다                                                                                                                                                                                                                                                                                                                            | 계정 도용 방지, 이메일 소유 확인                                                     |
| 18  | **DR-R12** 로그인 세션·실시간 연결 ticket·계정 보안 기록(`AuthSession`·`AuthRealtimeTicket`·`AuthSecurityEvent`)                                                                                 | 세션은 만료·종료 뒤 30일, 쓰지 않은 실시간 연결 ticket은 만료(발급 뒤 60초) 뒤 첫 정리 작업까지, 보안 기록은 생긴 뒤 90일. 탈퇴한 계정은 식별 anchor와 같은 기한(`DR-R7`의 5일 또는 3년) | auth 정리 작업이 기간이 지난 행을 지운다. 실시간 연결 ticket은 원문 없이 hash만 두고, 연결할 때 한 번 쓰면서 지우며 그 세션이나 계정이 지워지면 함께 지운다. 탈퇴하면 `AUTH_SECURITY_RECORD` archive job이 그 회원의 행을 모두 지우면서 세션(기기 이름, 시작·만료·종료 시각)과 로그인 성공·실패·잠금, 비밀번호 변경, 세션 종료, token 재사용 기록만 제한 보관소로 옮기고, anchor가 폐기될 때 함께 폐기한다. 이메일과 IP는 대조용 HMAC만 담는다. Token hash·user agent·metadata와 그 밖의 보안 기록은 옮기지 않고 지운다                                                     | 계정 보호, 신고·분쟁 대응, 수사기관 협조                                             |
| 19  | **DR-R13** 약관 동의 기록·안내 메일 발송 기록(`LegalAcceptanceRecord`, `AuthMailOutboxEvent`)                                                                                                    | 계정 row와 같은 기간                                                                                                                                                                     | 안내 메일은 비밀번호 변경과 문서 개정 안내다. 탈퇴하면 이메일·닉네임을 지운 비식별 계정 row에만 이어진다. 인증 code 메일의 발송 행은 회원 id가 없어 이 규칙에 들지 않는다. 메일을 보내려고 둔 암호화된 이메일 사본은 종류와 관계없이 발송이 끝나면 지운다. 탈퇴 때 아직 나가지 않은 개정 안내 메일은 보내지 않고 사본을 바로 지우며, 비밀번호 변경 안내는 그대로 보낸다                                                                                                                                                                                                     | 동의를 받은 사실의 증명, 메일 발송 확인                                              |
| 20  | **DR-R15** 탈퇴한 계정의 비식별 기록(`UserAccount` 행과 거기 딸린 약관 동의·계정 변경·안내 메일·닉네임·학적 변경 기록)                                                                           | 탈퇴 3년 뒤, 이어진 기록의 보관이 더 남았으면 그 끝                                                                                                                                      | 탈퇴 뒤 3년(365일 × 3)이 지나고 그 계정의 시즌 참여, 문의, 그 계정이 신고자나 대상인 신고(종결과 관계없이 남아 있는 것), 식별 anchor, 법적 보존 case가 모두 없을 때 계정 행을 지운다. 딸린 기록은 함께 지워지고, FK로 이어지지 않는 안내 메일 발송 행(`AuthMailOutboxEvent`)은 같은 transaction에서 먼저 지운다. 성별·캠퍼스와 닫은 첫 안내는 탈퇴 transaction이 바로 지운다(#5, `DR-R21`)                                                                                                                                                                                  | 개인정보보호법 제21조, 신고·분쟁 대응                                                |
| 21  | **DR-R16** 사용자 차단(`UserBlock`·`UserBlockEvent`)                                                                                                                                             | 차단을 풀거나 둘 중 한 명이 탈퇴한 때부터 3년                                                                                                                                            | 차단이 유지되는 동안은 지우지 않는다. 푼 시각이나 먼저 탈퇴한 사람의 탈퇴 시각에서 3년이 지난 차단과 그 사건 기록을 지운다. 차단 메모도 행과 함께 지워진다                                                                                                                                                                                                                                                                                                                                                                                                                  | 부정이용 방지, 신고·분쟁 대응                                                        |
| 22  | **DR-R17** 지난 시즌 기록(시즌 참여·시즌 프로필·프로필 변경 이력·참여 상태 기록, 생활관 건물 배정)                                                                                               | 시즌 종료 뒤 3년                                                                                                                                                                         | 캠퍼스 `seasonEndDate`에서 3년이 지나고 그 참여와 이어진 대화·매칭·매칭 이력이 남지 않았을 때 지운다. 3년이 지난 시즌은 본인도 보거나 불러올 수 없다. 생활관 건물 배정은 다음 시즌으로 이어지지 않는다                                                                                                                                                                                                                                                                                                                                                                      | 사용자 이력 열람, 분쟁 대응(#6과 같은 기간)                                          |
| 23  | **DR-R19** 인증 코드 메일 발송 기록(`AuthMailOutboxEvent`의 가입·비밀번호 재설정·비밀번호 변경 인증 메일)                                                                                        | 발송이 끝난 뒤 90일(끝나지 않았으면 메일 발송 기한 뒤 90일)                                                                                                                              | retention 정리 작업이 지운다. 회원 id가 없어 계정 행 규칙(`DR-R13`)에 들지 않는다. 메일을 보내려고 둔 암호화된 이메일 사본은 발송이 끝나면 지운다                                                                                                                                                                                                                                                                                                                                                                                                                           | 메일 발송 확인, 인증 남용 대응                                                       |
| 24  | **DR-R20** 공지 발송 작업·운영자 경보(`NotificationCampaign`·`OperatorAlert`)                                                                                                                    | 만든 뒤 1년                                                                                                                                                                              | 회원 전체 공지 알림의 발송 작업 기록과 신고 접수 때 운영자에게 보낸 경보 기록이다. 신고 자체는 #6의 3년이다                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | 서비스 운영 안내, 신고 대응                                                          |
| 25  | **DR-R21** 닫은 첫 안내 표시 기록(`UserDismissedNotice`)                                                                                                                                         | 계정 활성 기간                                                                                                                                                                           | 탈퇴 transaction이 바로 지운다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | 서비스 이용 목적 존속                                                                |
| 26  | **DR-R22** 내부 전달 기록(채팅 실시간 전달 `ChatRealtimeOutboxEvent`·`ChatRealtimeEventRecipient`, 알림 발송 `NotificationOutboxEvent`, API instance 사이 실시간 전달 첨부 `SocketIoAttachment`) | 채팅 전달 기록은 생긴 뒤 7일, 알림 발송 기록은 그 알림과 같은 기간, 실시간 전달 첨부는 생긴 뒤 30초                                                                                      | 채팅 전달 기록은 다시 받기 창(7일)이 지나면 chat dispatcher가 지운다. 알림 발송 기록은 알림(#9)을 지울 때 함께 지워진다. 실시간 전달 첨부는 8000 bytes 이상이거나 binary인 실시간 event를 다른 instance에 넘기려고 둔 사본이고, Socket.IO adapter가 30초마다 30초가 지난 행을 지운다                                                                                                                                                                                                                                                                                        | 서비스 제공(실시간 전달)                                                             |
| 27  | **DR-R23** 파기 기록(`DataDisposalRecord`: 작업, 파기일, 지운 건수, batch 수, 가장 이른 기준 시각, 마지막 실행 시각)                                                                             | 파기일 뒤 3년                                                                                                                                                                            | 기한이 지난 행을 지우는 문장이 같은 문장에서 작업·파기일(한국 시각)마다 한 행을 늘린다. 지운 행의 내용과 회원 id는 담지 않는다. 개인정보 보호책임자가 월 1회 지난달 작업별 기록과 기한 지남·실패 경보를 확인한다. 3년이 지난 기록은 retention 정리 작업이 지운다                                                                                                                                                                                                                                                                                                            | 표준 개인정보 보호지침 제10조 제3항·제4항([legal-basis.md LB-R12](./legal-basis.md)) |

## RRPD / retained vault 용어

서비스는 탈퇴·비식별화 이후에도 신고·분쟁·제재·수사기관 협조·법적 보존처럼 제한된 목적을 위해 복원 가능 payload를 별도 보관할 수 있다. 이 내부 보관 payload를 **제한 보존 개인정보(Restricted Retained Personal Data, RRPD)** 로 부른다.

| 용어                          | 의미                                                               | 사용자-facing 노출         |
| ----------------------------- | ------------------------------------------------------------------ | -------------------------- |
| `tombstone`                   | product row에 남기는 삭제/보존 표시 문구                           | 노출 가능                  |
| `DEIDENTIFIED`                | 원 사용자를 직접 식별할 수 없도록 축소된 상태값                    | 노출 가능                  |
| `RRPD retained vault payload` | 암호화·접근통제·접근로그 아래 제한 보존되는 복원 가능 원문 payload | product app 노출 금지      |
| `RetainedVaultObject`         | RRPD payload의 기술 저장 단위                                      | product app 직접 조회 금지 |
| `RetainedIdentity`            | 탈퇴 계정 식별 anchor                                              | product app 직접 조회 금지 |

RRPD는 복원 가능한 키와 연결 정보를 전제로 하므로 “익명정보”가 아니다. 문서와 코드에서는 `anonymous`/`anonymized profile` 표현을 피하고, user-facing은 `탈퇴한 사용자`/`DEIDENTIFIED`/tombstone으로, 내부 보존 payload는 RRPD/retained vault로 구분한다.

## 보존 이벤트 구분

서비스는 아래 이벤트를 같은 것으로 보지 않는다.

| 이벤트                         | 기본 의미                              | 비고                                                   |
| ------------------------------ | -------------------------------------- | ------------------------------------------------------ |
| `seasonEndDate`                | 현재 시즌 운영 종료 / snapshot 전환    | 곧바로 계정 삭제나 비식별화를 뜻하지 않음              |
| account delete                 | 요청 수락 즉시 계정 식별 정보 비식별화 | 정상 탈퇴 identifier anchor만 5일 제한 보존 후 폐기    |
| report / enforcement / dispute | 별도 보존 근거 발생                    | 일반 삭제보다 우선할 수 있음                           |
| legal hold / 수사기관 요청     | 법적 보존 필요                         | 일반 삭제 흐름보다 우선                                |
| retention period end           | 보존 사유 종료                         | identifier anchor 폐기 또는 irreversible anonymization |

### 보존 우선순위

보존 사유가 충돌할 때는 아래 순서로 해석한다.

1. legal hold / 적법한 수사기관 요청
2. 신고 / 제재 / 분쟁 대응 보존
3. 접속 로그 등 별도 법령상 보존 의무
4. 일반 탈퇴 계정 삭제 흐름

즉, 일반 탈퇴 요청이 있어도 **법적 보존·신고·분쟁 대응 사유가 있으면 일반 삭제 흐름보다 우선**한다.

## 탈퇴 시 데이터 처리

### 기본 원칙

탈퇴 시에는 계정 식별 정보를 요청 수락 transaction 안에서 즉시 삭제/비식별화한다. 그 회원에게 아직 나가지 않은 개정 안내 메일도 같은 transaction에서 끝내면서 암호화된 이메일 사본과 이메일 주소로 찾는 인증 기록(`DR-R11`)을 지운다. 세션과 보안 기록(`DR-R12`)은 이어서 도는 archive job이 제한 보관소로 옮긴다. 정상 탈퇴의 식별 복원 anchor는 `RetainedIdentity` restricted vault에만 5일 제한 보존하고, 만료 시 `originalUserId`, `emailHash`, encrypted identifier payload, key version을 폐기한다. 성별·캠퍼스(`UserProfileBasics`)와 닫은 첫 안내(`UserDismissedNotice`)도 같은 transaction에서 지운다. 다만 채팅 데이터는 상대방과의 공동 이력, 분쟁 대응, 사용자 과거 이력 제공을 고려해 **thread 전체를 일괄 삭제하지 않는다**.

계정 삭제 요청은 현재 시즌 참여 상태와 분리해서 처리한다. current season에 등록 중인 사용자는 삭제 요청이 수락되지 않으며, 가능한 경우 시즌 참여 철회(de-registration)를 먼저 안내하거나 시즌 종료 후 다시 삭제를 요청해야 한다. 철회 등으로 삭제 요청이 수락되면 별도 pending/cancel 기간 없이 즉시 비식별화가 완료된다. 5일은 사용자 복구 유예가 아니라 **정상 탈퇴 identifier anchor의 제한 보존 기간**이다. 시즌 종료, 시즌 참여 철회, 계정 삭제 요청은 서로 다른 이벤트이며, 법적 보존·신고·분쟁 대응 사유가 있으면 일반 삭제보다 보존이 우선한다.

프로필 데이터는 아래처럼 구분해서 본다.

| 구분                   | 정책                                                                                                                                                                                                                                                                  |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 표시 identity          | 계정 활성 기간 동안 `UserDisplayIdentity`가 nickname을 소유하고, 탈퇴 요청 수락 즉시 비식별 표시명으로 대체                                                                                                                                                           |
| current season profile | `SeasonParticipantProfile`이 current draft/final aggregate를 소유하고, 탈퇴 요청 수락 시 user-facing search/detail/chat/profile-tab 경로에서 제거 또는 비식별화                                                                                                       |
| season profile history | `SeasonParticipantProfileHistory`가 registration/retention snapshot을 소유한다. history라는 이유만으로 user-facing full detail을 계속 노출하지 않으며, 탈퇴 요청 수락 후에는 tombstone/pseudonymized read model로 degrade하거나 restricted retention scope로 분리한다 |
| 과거 시즌 결과 스냅샷  | 사용자-facing 과거 이력 정책에 따라 별도 보관 범주로 본다                                                                                                                                                                                                             |

### Season profile / 시즌 결과 보존 경계

구현 정합성 메모:

- `UserProfile` / `UserProfileHistory`는 #195 profile cleanup 이후 retention/archive canonical target이 아니다.
- current/past season profile audit owner는 `SeasonParticipantProfileHistory`다.
- `SeasonParticipantProfile`은 current season draft/final aggregate row이며, `seasonEndDate`는 current row 삭제 이벤트가 아니다. 다음 시즌은 새 `SeasonParticipant` + 새 `SeasonParticipantProfile` draft로 시작한다.
- `SeasonParticipantProfileHistory`는 registration snapshot(`source = SEASON_REGISTRATION`, `registeredAtSnapshot != null`)과 retention snapshot을 구분한다.
- Registration 전 current draft는 history row로 만들지 않으며, self read model에서 “등록 안 함” 상태로 합성한다.
- 변경이 없는 저장 요청은 의미 없는 중복 history를 만들지 않는 방향으로 정합성을 유지한다.
- Account delete 이후 식별 정보 분리/보존 anchor는 `RetainedIdentity`를 기준으로 잡고, 초기 archive tier는 same-DB hot archive(`HOT_DB`)를 기본으로 둔다.
- 정상 탈퇴 path에서는 `RetainedIdentity` 생성 자체가 full `SeasonParticipantProfileHistory` retention snapshot을 자동 생성하지 않는다. 신고·분쟁·제재·legal hold 같은 별도 보존 사유가 있을 때만 호출자가 명시적으로 snapshot 보존을 선택한다.
- #212 matched partner profile history read보다 account deletion/de-identification 정책이 우선한다. target participant/user가 탈퇴·비식별 상태이면 user-facing history/detail은 full profile이 아니라 tombstone/minimal result로 degrade한다.

| 구분                   | 기본 처리                                                                                    | 비고                                                                                            |
| ---------------------- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| 표시 identity          | 탈퇴 요청 수락 즉시 식별 정보 정책과 함께 비식별화                                           | `UserDisplayIdentity`                                                                           |
| current season profile | 현재 시즌 공개/탐색/매칭 기준으로 사용, 탈퇴 요청 수락 시 user-facing 경로에서 제거/비식별화 | `seasonEndDate` 자체가 즉시 비식별화를 뜻하지 않음                                              |
| season profile history | 시즌 결과/분쟁 대응과 연결될 수 있는 보존 범주                                               | registration snapshot / retention snapshot 구분. 정상 탈퇴 후 user-facing full detail 노출 금지 |
| 과거 시즌 결과 스냅샷  | 사용자-facing 과거 이력 정책에 따라 보존                                                     | 상대가 탈퇴/비식별화된 경우 tombstone/minimal result로 degrade                                  |

### 5일 이내 삭제/분리 대상

| 데이터                 | 처리 방식                                                                                                                                                                                                                                |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 이메일                 | 탈퇴 요청 수락 즉시 active `UserAccount`에서 삭제/비식별 대체. 정상 탈퇴 anchor의 encrypted payload/email hash는 5일 후 폐기                                                                                                             |
| 닉네임                 | 탈퇴 요청 수락 즉시 `UserDisplayIdentity`를 `탈퇴한 사용자` 등 비식별 표시명으로 대체                                                                                                                                                    |
| current season profile | 탈퇴 요청 수락 즉시 user-facing 프로필 필드 null/empty 또는 비식별화 처리                                                                                                                                                                |
| season profile history | 탈퇴 요청 수락 후 user-facing full detail로 계속 노출하지 않음. past history는 `탈퇴한 사용자`, season result/status/date, 필요한 minimal summary만 제공하고 `intro`, optional additional, lifestyle/condition detail은 기본 숨김/마스킹 |
| 캠퍼스/기숙사 정보     | 탈퇴 요청 수락 transaction에서 성별·캠퍼스 행(`UserProfileBasics`)을 지운다. 시즌 참여 때 고정한 값은 지난 시즌 기록(`DR-R17`)을 따름                                                                                                    |
| 계정 연결 키           | `RetainedIdentity` restricted vault에만 5일 제한 보존하고 채팅/로그 보관 구조와 분리                                                                                                                                                     |
| 이메일별 인증 기록     | 탈퇴 요청 수락 transaction에서 그 주소의 로그인 실패·인증 code·code 요청 행을 모두 삭제(`DR-R11`)                                                                                                                                        |
| 세션·보안 기록         | archive job이 원래 행을 지우고 제한 보관소에 줄인 사본만 둔다. 정상 탈퇴는 anchor와 함께 5일 후 폐기(`DR-R12`)                                                                                                                           |

**DR-R14** 지우거나 폐기한 행은 장애 복구용 데이터베이스 자동 백업에 최대 14일 더 남는다. 처리방침 제6조가 같은 기간을 알린다. 수동
snapshot도 14일을 넘겨 두지 않는다. 자동 백업 보존 기간을 늘리면 처리방침과 이 규칙을 함께 고친다. 백업에서 복원한 DB를 운영에 쓰려면 트래픽을 열기 전에 복원 시점 뒤의 탈퇴를 원래 탈퇴 시각으로 다시 적용하고, 모든 session을
끝내고, 나가지 않은 인증 code 메일을 버리고, 기한이 지난 행을 다시 지운다. 절차는
[backup-restore.md](../../infra/database/runbooks/backup-restore.md#운영을-복원본으로-바꿀-때)가 소유하고 분기 복원 훈련에서
연습한다. 사고 전 DB를 읽을 수 없어 알 수 없는 탈퇴(복구 목표 10분 안)와 복원본에서 이번 시즌 등록 참여자로 남은 계정은 운영
사고 기록에 건수만 남기고, 회원이 다시 탈퇴할 수 있게 둔다.

### 채팅 관련 탈퇴 처리

| 항목                       | 정책                                           |
| -------------------------- | ---------------------------------------------- |
| thread 전체 삭제           | 기본 정책으로 두지 않음                        |
| 메시지 본문                | 유지 가능                                      |
| 사용자 표시명              | `탈퇴한 사용자` 등 비식별 표시명으로 대체 가능 |
| 계정 식별 정보             | 삭제 또는 비식별화                             |
| 본문 내 자가 입력 개인정보 | 운영/정책 기준에 따라 별도 처리                |

서비스는 한 사용자의 탈퇴를 이유로 **상대방이 포함된 채팅 이력 전체를 자동 삭제하지 않는다**. 탈퇴 시점에는 계정 식별 정보와 메시지 본문을 분리해, 필요한 이력은 유지하되 개인 식별 연결은 약화시키는 방향을 기본으로 한다.

### ArchiveJob / retention transformation 처리

계정 삭제 요청이 수락되는 transaction 안에서 계정 식별 정보 분리의 anchor인 `RetainedIdentity`를 만들고, 보존 사유와 기간은 `RetentionCase` + `RetainedIdentityHold`로 기록한다. `RetainedIdentity` 자체는 더 이상 `ArchiveJobTarget`이 아니며, `ArchiveJob`은 user-facing hot row에서 원문 payload를 분리·최소화해야 하는 domain payload transformation만 표현한다.

Retention core는 queue, retention case, retained vault, access log, disclosure boundary를 소유한다. 각 `ArchiveJob` target의 source row 의미, redaction, tombstone, minimization 규칙은 users identity, season-participants, matches, chat, account-lifecycle 같은 owner domain handler가 소유하며, retention root가 외부 domain의 product semantics를 흡수하지 않는다.

| 대상                     | 정책                                                                                                                                                                                  |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NICKNAME_AUDIT`         | 닉네임 감사 이력의 이전/다음 닉네임과 운영 metadata를 retained vault로 이동하고 hot row를 redaction 처리                                                                              |
| `SEASON_PROFILE_HISTORY` | 시즌 참여 프로필 변경 이력의 full snapshot을 retained vault로 이동하고 hot history row를 minimal evidence로 축소                                                                      |
| `MATCH_HISTORY`          | 과거 시즌 결과/관계 이력의 role별 sensitive snapshot을 retained vault로 이동하고 event fact/count/result는 유지                                                                       |
| `THREAD_RETENTION`       | 채팅 thread archive 이후 메시지 원문을 `RetainedVaultObject(target = CHAT_MESSAGE_BODY)`로 이동하고 사용자-facing `ConversationMessage.body`는 tombstone 문구로 대체하는 pipeline job |
| `AUTH_SECURITY_RECORD`   | 탈퇴한 회원의 세션·보안 기록을 줄인 사본으로 retained vault에 옮기고 원래 행을 지움(`DR-R12`)                                                                                         |

`ArchiveJob`은 `PENDING` / `WAITING_CONDITION` / `SUCCEEDED` / `RETRY_SCHEDULED` / `FAILED_MANUAL_REVIEW` 상태로 관리한다. `THREAD_RETENTION`은 thread가 아직 사용자-facing `ARCHIVED` 상태가 아니면 `WAITING_CONDITION`으로 대기하며 retry 횟수를 소비하지 않는다. 실패한 job은 재시도 횟수와 다음 실행 시각을 남기며, 키 누락·무결성 충돌·지원하지 않는 target handler처럼 자동 처리로 안전하게 분류할 수 없는 경우 `manualReviewRequired = true`와 함께 수동 검토 상태로 남긴다. 성공한 job은 그 anchor와 함께 지우고, 끝나지 않은 job은 anchor가 지워지면 연결만 끊긴 채 끝날 때까지 남는다(`DR-R7`의 기한). 그 job이 성공하면 다음 파기 실행이 지운다. 수동 검토로 멈춘 job은 남아 경보가 부른다.

`ConversationThreadLifecycleEvent`는 채팅 thread가 read-only/archive로 전이된 사실과 source pointer를 남기는 audit/debug trace이며, retention workflow state가 아니다. `THREAD_RETENTION`의 대기, 재시도, 실패, 수동 검토, 성공 여부는 `ArchiveJob`과 retained vault/access log 경계가 소유한다. 따라서 별도 `ConversationThreadRetentionState` model은 현재 만들지 않으며, 단일 thread retention dashboard나 partial archive workflow state를 한 row에서 조회해야 하는 운영 요구가 확인될 때 재검토한다.

메시지 본문에 사용자가 직접 입력한 개인정보/민감정보가 포함될 가능성은 자동 NLP/regex 부분 마스킹으로 처리하지 않는다. thread가 archive 단계에 들어가면 원문 전체를 암호화된 retained body vault로 이동하고, 사용자-facing 본문은 전체 tombstone 문구로 대체한다. 복원은 신고·분쟁·수사·법적 보존 workflow에서 승인 사유와 접근 로그가 있을 때만 허용한다.

### RetainedVaultObject restricted vault

`RetainedVaultObject`는 `RetainedIdentity`와 별개의 RRPD payload 저장 단위다. `RetainedIdentity`가 삭제 계정 식별 anchor라면, `RetainedVaultObject`는 닉네임 감사 이력, 학업 identity 변경 감사 이력, 시즌 프로필 히스토리, 매칭 히스토리 스냅샷, 채팅 메시지 본문, 탈퇴한 회원의 세션·보안 기록 같은 domain payload를 암호화 보존한다.

이름이 비슷한 reason enum은 아래처럼 책임을 분리한다. `RetentionCaseReason`은 삭제 계정 식별 anchor hold(`RetainedIdentityHold`)와 retained vault payload hold(`RetainedVaultObjectHold`)가 함께 참조하는 canonical 보존 사유다. 예를 들어 일반 탈퇴 identity anchor는 `ACCOUNT_DELETION` hold로 5일 후 폐기될 수 있지만, 같은 thread의 chat payload는 survivor 공동 이력/신고 가능성을 이유로 별도 `CHAT_THREAD_ARCHIVE` case에 묶일 수 있다.

| 대상                    | hot row 처리                                                                                                                       | retained vault 처리                                                                    |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| nickname audit          | 이전/다음 닉네임을 tombstone/redacted 값으로 최소화                                                                                | 본인 변경 사실(이전·다음 닉네임, 바뀐 시각, 본인 변경 여부)만 보존(`DR-R24`)           |
| academic identity audit | hot audit row의 이전/다음 `collegeCode`/`birthYear`와 직접 식별 가능한 actor detail을 redaction marker로 최소화                    | 본인 변경 사실(이전·다음 단과대·출생 연도, 바뀐 시각, 본인 변경 여부)만 보존(`DR-R24`) |
| season profile history  | registration evidence는 유지, lifestyle/condition/intro/additional detail은 null/empty로 최소화                                    | 원 시즌 프로필 snapshot 보존                                                           |
| match history           | event fact/count/result는 유지, 삭제 subject의 nickname/profile/score/public compatibility snapshot과 schema version은 함께 최소화 | role별(`VIEWER`/`COUNTERPART`) 원 snapshot 보존                                        |
| chat message body       | `ConversationMessage`는 tombstone event shell만 유지                                                                               | `CHAT_MESSAGE_BODY` payload로 원문 보존                                                |
| session·security event  | 원래 행 삭제                                                                                                                       | 시각·기기 이름·대조용 HMAC만 담은 사본 보존(`DR-R12`)                                  |

일반 product/user-facing read path와 사용자 API는 `RetainedVaultObject`를 복원하지 않는다(사용자 API는 공개키로 봉인만 한다, `DR-R24`). 운영 disclosure는 `accessedBy`, `accessReason`, `approvalReference`, `purpose`를 요구하고 `RetentionAccessLog`를 남긴다. 보관 객체는 풀리지 않은 hold의 가장 늦은 끝(`disposeAfter`, 끝없는 hold가 있으면 비어 있음)이 지나면 행째 지우고, 같은 문장이 파기 기록(`DR-R23`)을 남긴다.

`UserAcademicIdentityChangeAllowance`는 retained vault 대상이 아니다. correction allowance는 감사 원문이 아니라 live self-service 가능 횟수/주기 상태이므로 계정 삭제 시 삭제/cascade하며, user-facing tombstone이나 retained vault hot marker를 만들지 않는다.

### RetainedIdentity restricted vault

`RetainedIdentity`는 user-facing 표시용 테이블이 아니라 **탈퇴 후 식별 복원 가능성을 제한적으로 보존하는 restricted vault anchor**다. 일반 운영 화면에서 자유 조회하는 대상이 아니며, 백오피스 UI가 구현되기 전에도 아래 base 규칙을 따른다.

| 항목                                                                                                                                                          | 정책                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| active `UserAccount`·`UserPasswordCredential` / `UserDisplayIdentity` / `SeasonParticipantProfile` / user-facing `SeasonParticipantProfileHistory` projection | 탈퇴 요청 수락 즉시 이메일·비밀번호·표시 identity·프로필 식별 정보를 삭제 또는 `탈퇴한 사용자`로 비식별 대체. history storage는 보존 사유에 따라 남을 수 있으나 user-facing full detail projection은 닫는다 |
| `RetainedIdentity.originalUserId` / `emailHash`                                                                                                               | 정상 탈퇴는 5일 제한 보존 anchor. 신고·분쟁·제재·legal hold로 승격되면 해당 보존 사유 기간을 따른다                                                                                                         |
| encrypted identifier payload                                                                                                                                  | 식별 용도 공개키로 봉인해 저장하고, 여는 개인키는 사용자 API 밖(오프라인 사본·백오피스 묶음)에만 둔다(`DR-R24`)                                                                                             |
| 접근 승인                                                                                                                                                     | `accessReason`, `approvalReference`, `purpose`, `accessedBy`가 없는 식별 복원은 허용하지 않음                                                                                                               |
| 접근 로그                                                                                                                                                     | 식별 복원 성공·거부를 `RetentionAccessLog`로 남기고 3년 뒤 지운다(`DR-R5`). 폐기 사실은 파기 기록(`DR-R23`)이 남긴다                                                                                        |
| 보존 만료                                                                                                                                                     | 풀리지 않은 hold의 가장 늦은 끝(`disposeAfter`)이 지나면 anchor 행을 hold·성공한 archive job과 함께 지우고 같은 문장이 파기 기록(`DR-R23`)을 남긴다. 끝없는 hold(법적 보존)가 있으면 지우지 않는다          |

이 구조는 개인정보보호법 제21조의 파기/분리 보관 원칙과 제28조·제29조의 접근자 제한/안전조치 요구를 API base 계층에서 먼저 반영하기 위한 최소 구조다. 실제 운영자 권한 매트릭스, 승인 워크플로, 수사기관 공문 접수/반출 절차는 별도 backoffice workflow에서 구현한다.

### RRPD 봉투와 key

- **DR-R24** 사용자 API는 RRPD payload(식별 anchor의 식별자와 보관 객체 payload)를 용도별 X25519 공개키로 봉인하고 여는 개인키를 갖지 않는다. 봉투(schema version 2)는 임시 key와 받는 공개키의 ECDH 값을 HKDF-SHA256으로 펼친 AES-256-GCM key로 payload를 암호화하고, 행에 적힌 aad와 key version 이름을 함께 묶는다. 개인키는 Owner가 오프라인 사본과 백오피스 secret 묶음에만 두고(`scripts/ops/retention-keys/generate.mjs`가 0600 파일로 만들고 값을 화면에 내지 않음), 옛 대칭 key 봉투(schema version 1)는 열기만 한다. key version 이름은 봉투와 행에 남으므로 운영 환경은 `local-` 이름을 받지 않고, 새 version 이름은 옛 대칭 version 이름과 겹치지 않는다. 정리 작업은 key version마다 payload가 남은 행 수를 낸다(`api_retention_backlog_total`의 `identity_key_version`·`vault_key_version`). `emailHash`(정규화한 이메일)·`anonymizedActorKey`·`payloadDigest`는 용도 접두로 나눈 식별 HMAC key로 만든다. 닉네임·학업 변경 기록의 보관 payload는 본인 변경 사실(이전·다음 값, 바뀐 시각, 본인 변경 여부)만 담고 운영자·승인·신고·제재 id는 담지 않는다.

운영 환경 사용자 API 묶음은 용도별 공개키·key version(`RETENTION_IDENTITY_PUBLIC_KEY_BASE64`·`RETENTION_IDENTITY_KEY_VERSION`, `RETENTION_VAULT_<용도>_PUBLIC_KEY_BASE64`·`_KEY_VERSION`)과 식별 HMAC key(`RETENTION_IDENTITY_HMAC_KEY_BASE64`·`RETENTION_IDENTITY_HMAC_KEY_VERSION`)를 DB 밖의 secret store에서 받고, 하나라도 없으면 시작하지 않는다.

### 채팅 보관과 3년 뒤 삭제

채팅 메시지는 상대방 공동 이력, 신고/분쟁 대응, 과거 대화 맥락 보존 목적 때문에 탈퇴만으로 thread 전체를 즉시 파기하지 않는다. 대화가 보관으로 바뀌면 원문을 모두 제한 보관소로 옮기고, 보관 전환 3년 뒤 대화와 함께 지운다(`DR-R18`).

| 시점                      | 처리                                                                                                                                                                        |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 계정 삭제 요청 수락       | 계정 식별 정보는 active user/profile에서 제거하고, thread archive job을 생성                                                                                                |
| 다음 시즌 시작(보관 전환) | 대화를 보관으로 바꾸고 메시지 원문을 100건 묶음으로 암호화해 `RetainedVaultObject`로 옮긴 뒤 사용자-facing 본문을 tombstone 처리한다. 탈퇴 여부와 관계없이 모든 대화가 같다 |
| 보관 전환 3년 뒤          | 대화·메시지·원문 묶음을 함께 지우고 파기 기록(`DR-R23`)을 남긴다                                                                                                            |
| legal hold / 신고 / 분쟁  | 끝나지 않은 신고나 풀리지 않은 법적 보존이 가리키는 대화는 끝날 때까지 지우지 않으며, 열람은 접근 로그와 승인 근거를 남김                                                   |

국내 개인정보보호법은 일반 채팅 메시지에 대해 일률적인 “최대 보유기간 N년”을 직접 정하지 않는다. 따라서 서비스는 처리방침에 목적·보유기간·파기/분리 절차를 명확히 공개하고, 보유기간(보관 전환 3년)이 끝나면 파기한다.

### 신고 접수 계정 예외

신고가 접수된 계정은 탈퇴 시 정상 탈퇴 5일 anchor 폐기 대상에서 분리하고, 별도 보관한다. "신고가 접수된 계정"은 탈퇴
시각에 그 계정을 신고 대상(`targetUserId`)으로 하는 열린 신고가 있는 계정이다. 열린 신고는 status가 `SUBMITTED`·`EVIDENCE_ONLY`인
신고이고 신고 중복 판정과 같은 정의다. 신고 종결 상태가 아직 없으므로 지금은 받은 모든 신고가 열린 신고다. 탈퇴 판정은 `DR-R7`이다.

| 항목           | 정책                                                                               |
| -------------- | ---------------------------------------------------------------------------------- |
| 분리 보관 대상 | 내부 user ID, 이메일(암호화·해시), 로그인·세션·보안 기록(`DR-R12`), 신고 관련 기록 |
| 보관 기간      | 신고 이력 보관 기간(3년)과 동일                                                    |
| 접근 제한      | 관리자 전용. 외부 미공개                                                           |
| 보관 근거      | 분쟁 대응 및 서비스 운영 정책                                                      |

### 법적 보존 / 신고 / 분쟁 대응 우선 원칙

- 신고 접수, 제재, 분쟁 대응, 법적 보존 필요가 발생하면 **일반 삭제보다 보존이 우선**할 수 있다.
- 이 경우 current season profile, 과거 시즌 결과, 관련 채팅/로그는 분리 보관 또는 비식별화된 상태로 유지될 수 있다.
- 다만 이런 예외 보존도 무기한 자유 보존을 뜻하지 않으며, 적용 근거와 보유 기간은 별도 법적 근거와 처리방침에 따라 제한된다.
- **DR-R7** 탈퇴 요청을 수락하는 transaction은 탈퇴 시각에 아래 입력을 조회해 식별 anchor의 보존 사유 하나를 정한다. 우선순위는
  법적 보존 > 분쟁 대응 > 신고 > 제재 기록 > 일반 탈퇴이고, 분쟁 대응(`DISPUTE_RESPONSE`)·신고(`REPORT_REVIEW`)·제재 기록
  (`ENFORCEMENT_RECORD`)은 탈퇴 시각부터 3년, 일반 탈퇴(`ACCOUNT_DELETION`)는 5일 보존한다. 탈퇴 응답은 정한 보존 기한을 싣지
  않는다. 5일보다 긴 기한이 결정 전 신고의 존재를 피신고인에게 알리기 때문이다([incident-enforcement.md](./incident-enforcement.md)
  피신고인 고지).
  - 분쟁 대응: 탈퇴자가 낸 이의 신청(지원 문의 category `APPEAL`)이 해결·종료 전 상태(`OPEN`·`WAITING_USER`·`WAITING_OPERATOR`)다.
  - 신고: 위 "신고 접수 계정 예외"의 열린 신고가 있다.
  - 제재 기록: 탈퇴 시각 전 3년(#3 `DR-R5`의 제재 기록 보관 기간) 안에 제재로 숨기거나 비활성한 시즌 참여(`hiddenByAdminAt`·
    `deactivatedAt`, [season-participation.md](./season-participation.md#participant-visibility--safety-projection-소비-원칙)),
    정책 집행 닉네임 강제 변경,
    탈퇴자가 보낸 메시지의 운영 삭제 표시(정책 위반·운영자 조치) 가운데 하나가 있다. 아직 쓰는 경로가 없는 기록도 조회한다.
  - 법적 보존: 탈퇴 전에 법적 보존 기록을 남기는 경로가 없어 탈퇴 판정 입력이 아니다. 그런 경로나 새 제재 기록 종류가 생기면 그
    기능이 같은 transaction의 판정 입력에 더한다.

### 5일 anchor 폐기 후 늦은 신고

정상 탈퇴 후 5일이 지나 `RetainedIdentity` identifier anchor가 폐기된 뒤 신고가 접수되면, 서비스는 이미 폐기한 `originalUserId`, email hash, encrypted identifier payload를 복구하지 않는다.

| 시점                                                           | 처리                                                                                                                                                             |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 탈퇴 전 또는 5일 anchor 폐기 전 신고/분쟁/제재/legal hold 발생 | `RetentionCase` + `RetainedIdentityHold`를 `REPORT_REVIEW` / `DISPUTE_RESPONSE` / `ENFORCEMENT_RECORD` / `LEGAL_HOLD` 보존 사유로 추가하고 해당 보존 기간을 적용 |
| 5일 anchor 폐기 후 최초 신고 접수                              | 남아 있는 비식별 actor key, thread/message id, timestamp, 사용자 제출 evidence, retained chat body vault 등으로 evidence-only review를 수행                      |
| 수사기관 협조 요청                                             | 폐기된 account identifier anchor는 제공하지 않고, 법적 절차와 보유 중인 비식별/증거 데이터 범위 안에서만 협조                                                    |

모든 정상 탈퇴 계정의 identifier anchor를 향후 신고 가능성만으로 장기 보존하지 않는다.

## 채팅 데이터 분리 보관

채팅 데이터는 계정 데이터와 **동일한 층으로 취급하지 않는다**.

| 층위                  | 정책                                                                                                                       |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| 계정 식별 정보        | 탈퇴 시 삭제/비식별화 대상                                                                                                 |
| 메시지 본문           | archive 전에는 user-facing 본문 유지, archive 후에는 `RetainedVaultObject(target = CHAT_MESSAGE_BODY)` + tombstone display |
| 운영/접속 로그        | 일반 채팅과 분리 보관                                                                                                      |
| 사용자-facing 상태    | `read-only/archive`                                                                                                        |
| 내부 retention anchor | `RetentionCase`/`RetainedVaultObjectHold`로 보존 사유와 기간을 관리하고 승인/로그/키 기반으로만 복원                       |

### 분리 원칙

1. `read-only/archive`는 **사용자-facing 상태**이지 내부 파기 기준이 아니다.
2. 메시지 본문과 계정 식별 정보는 분리해 설계한다.
3. 사용자가 본문에 직접 입력한 개인정보/민감정보는 일반 텍스트와 동일하게 보지 않고 운영/신고 정책으로 다룬다.
4. 채팅 보관 구조와 접속 로그 보관 구조는 분리한다.
5. retained vault payload는 product application에서 복원하지 않으며, 운영 disclosure service만 접근 로그와 승인 근거를 남기고 복원한다.

## RRPD DB 접근 통제와 운영 관측

RRPD retained vault는 application owner guard만으로 보호하지 않고 DB credential 경계도 분리한다. 일반 product runtime은 `RetainedVaultObject` 원문 payload와 `RetainedIdentity` 식별 복원 payload를 직접 조회하지 않는 것을 원칙으로 하며, retention worker/disclosure 경로만 별도 credential과 승인·로그 요구사항을 통해 접근한다.

| DB 역할                | 책임                               | RRPD 접근 원칙                                                                                                                                                                                                                                                   |
| ---------------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app_runtime`          | 일반 API/user-facing runtime       | 일반 서비스 테이블만 사용. retained vault/identifier payload 직접 SELECT/WRITE 금지. 신고 접수가 보존 anchor `RetentionCase`를 INSERT하고 `id` 열만 읽는다                                                                                                       |
| `retention_worker`     | archive, disposal, retention sweep | payload 이동과 기한이 지난 RRPD 행 삭제·파기 기록에 필요한 RRPD read/write 허용. 일반 table은 계정 삭제·archive·대화 보존·auth 정리가 쓰는 연산과, 보존 목록의 파기 작업이 지우기 시작하는 table의 DELETE·고르는 meta 열 SELECT를 더 받는다(표 아래 문단)        |
| `retention_disclosure` | 승인된 disclosure owner            | 승인 근거가 있는 retained payload/identifier read, `RetentionAccessLog` 기록(INSERT)만 허용. 일반 서비스 table 권한 없음                                                                                                                                         |
| `app_readonly`         | 운영자별 사람 조회                 | RRPD는 `RetentionCase`의 `id` 열 읽기만(복원 훈련의 행 수 대조). 일반 table도 secret·content 열은 읽지 않는다                                                                                                                                                    |
| `backoffice_runtime`   | 백오피스 API                       | 관리자 table과 공개 법적 문서 table만 쓴다(감사는 SELECT·INSERT, 게시 판은 SELECT·INSERT와 철회 시각만). 사용자 table은 권한이 없고(중대 판 승인 검사의 회원 수 view는 사용자 API의 개정 안내 메일로 대신했다), RRPD 열람은 `retention_disclosure` 경계를 거친다 |
| `backoffice_retention` | 백오피스 관리자 기록 정리 작업     | 관리자 table의 #3·#13 폐기·익명화·정리만 한다. RRPD와 사용자 table 권한 없음                                                                                                                                                                                     |
| `migration_owner`      | schema/grant 관리                  | 모든 객체를 소유하고 DDL, grant/revoke만 한다. 접속은 migration LOGIN user가 이 role로 한다                                                                                                                                                                      |

`retention_worker`의 파기 권한은 보존 목록의 파기 작업마다 지우기 시작하는 table의 DELETE와 고르는 데 읽는 meta 열의 SELECT이고,
파기 code가 아직 없는 table도 같은 migration에서 미리 받는다. 본문 열(문의 본문·신고 상세·알림 payload·메모)은 읽지 못하고 딸린 행은
FK cascade가 table 소유자 권한으로 지운다. 신고·문의는 계정 삭제 보존 판정(`DR-R7`)과 파기 대상 고르기에 쓰는 열(id·신고한 회원·문의한
회원·대상·분류·상태·닫힌 시각·만든 시각)만 읽는다.

role별 table 권한의 원본은 grant 표(`packages/database/prisma/role-grants/role-grant-matrix.csv`)이고, 접속은 서비스·사람마다
따로 둔 LOGIN user가 group role의 member로 한다([Database operator scripts](../../infra/database/README.md#credential-boundary)).
`retention_worker`의 메일 outbox(`AuthMailOutboxEvent`) 권한은 탈퇴 transaction이 그 회원의 아직 나가지 않은 개정 안내 메일을
끝내는 일과 retention 정리 작업이 인증 코드 메일 행을 `DR-R19` 기한 뒤 지우는 일에만 쓴다. id·대상 회원·메일 종류·상태·완료 시각·
발송 기한 열만 읽고 상태·암호화 사본·완료 시각 열만 고치며 사본은 읽지 못한다.

PostgreSQL 일반 trigger는 SELECT를 감사할 수 없으므로 retained payload 조회 감사는 application disclosure path의 `RetentionAccessLog`와 DB role 차단을 기준으로 한다. RRPD SELECT 객체 감사는 하지 않는다. DB에 직접 들어온 사람의 열람·변경은 사람 LOGIN user의 pgAudit 모든 문장 기록이 남긴다([Security and privacy 결정 기록](../architecture/decisions/security-privacy.md#sectrustdb-privilege-audit)).

운영 관측은 외부 monitoring vendor에 종속하지 않는 structured signal을 먼저 기준으로 둔다. retention sweep은 파기 작업마다 지운 건수, 마지막 성공 시각, 실패 횟수, 기한이 지난 가장 오래된 행의 나이를 metric으로 남기고(작업별 경보 `RetentionTaskOverdue`·`BackgroundJobTaskRepeatedFailures`, 탈퇴 anchor는 `RetentionWithdrawalAnchorOverdue`), archive job의 재시도 소진·수동 검토·key 없음도 신호로 남긴다. 이 signal은 admin/backoffice UI와 별개로 production logic 운영성에 해당한다.

## 법적 근거 정리

| 근거                                      | 적용 항목                                                                | 비고                                                                                                  |
| ----------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| 개인정보보호법 제21조                     | #1, #5, #17, #18, #20, #25 (계정 식별 정보, 표시 이름, 프로필·인증 기록) | 탈퇴 시 지체 없이 삭제/분리                                                                           |
| 개인정보보호법 제21조 단서                | 신고/분쟁/제재/legal hold 예외                                           | 별도 보존이 필요한 경우 다른 개인정보와 분리 저장·관리                                                |
| 개인정보보호법 제28조·제29조              | `RetainedIdentity` 및 `RetainedVaultObject` 접근 통제/감사               | 접근자 최소화, 접근권한 제한, 접속기록/접근로그 보관                                                  |
| 개인정보보호법 제30조                     | 처리방침 공개                                                            | 보유기간, 파기절차, 예외 보존 항목 공개                                                               |
| 개인정보보호법 안전성 확보조치 기준       | #3 (관리자 감사·권한 내역), #7 (접속 로그)                               | 접속기록 1년 이상(각 호면 2년 이상), 권한 내역 최소 3년. 서비스는 접속 로그 2년, 백오피스 앱 감사 3년 |
| 통신비밀보호법 제15조의2, 시행령 제41조   | 이용자 로그기록                                                          | 채팅을 실제 사용자에게 여는 단계부터 3개월([legal-basis.md LB-R8](./legal-basis.md))                  |
| 표준 개인정보 보호지침 제10조 제3항·제4항 | #27 (파기 기록)                                                          | 파기 사항 기록·관리, 개인정보 보호책임자의 파기 결과 확인([legal-basis.md LB-R12](./legal-basis.md))  |
| 서비스 정책 및 처리방침                   | #4 (채팅 데이터), RRPD retained vault                                    | 계정 식별 정보와 메시지 본문 분리 보관, 보관 전환 3년 뒤 삭제(`DR-R18`)                               |
| 내부 방침 및 분쟁 대응                    | #3, #6 (운영 로그, 신고/이력)                                            | 증거 보존과 사용자 이력 열람                                                                          |

### 적용되지 않는 법령

| 법령               | 사유                                         |
| ------------------ | -------------------------------------------- |
| 전자상거래법 제6조 | 돔두리는 금전 거래가 없으므로 적용 대상 아님 |

## 연동 정책

| 문서                     | 연동 내용                                                             |
| ------------------------ | --------------------------------------------------------------------- |
| season-lifecycle.md      | `roomSelectionDate`와 `seasonEndDate` 기준 초기화/유지/보존 대상 정의 |
| chat-lifecycle.md        | read-only/archive와 내부 보관을 분리하는 thread 정책                  |
| community-safety.md      | 본문 내 개인정보/민감정보, 신고/제재 기록 보관                        |
| service-boundary.md      | 수사기관 협조 시 제공 가능한 로그/이력 범위                           |
| incident-enforcement.md  | 증거 보관, 사용자 제출 자료, 탈퇴 계정 신고 처리                      |
| support-communication.md | support ticket/appeal/email optional consent 보관 경계                |
| notification-inbox.md    | user-facing notification payload와 source owner audit 분리            |

## 후행 구현

이 정책의 구체적 구현(식별 정보 분리, 비식별화/retained vault key 구조, soft/hard delete, 로그 계층 분리 등)은 BE 데이터 모델 설계와 탈퇴/파기 설계에서 다룬다. 보관 전환 대화의 100건 묶음 이동, 1년·3년이 지난 자료(대화, 지난 시즌 기록, 차단, 매칭·신고, 문의, 알림, 공지·경보, 시즌 운영 감사)와 탈퇴한 계정 기록을 지우는 작업은 아직 없고, 각 규칙의 첫 기한 전에 들어온다. 보존 목록 test가 지우는 code가 없는 규칙을 작업 이슈와 함께 고정한다.

## 변경 이력

> Superseded note: 아래 변경 이력의 legacy 용어(`UserProfile`, base profile, `messageToRoommate`, `LIMITED/FULL`, `full/gated`, 자동 `UNASSIGNED`, `ArchiveTier.HOT_DB` 등)는 historical record다. 현재 정책은 이 문서의 본문과 최신 변경 이력 행을 따른다.

| 날짜       | 변경 내용                                                                                                                                                                                                                                                                                                                                                                                   | 관련 이슈                |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| 2026-03-14 | 신규 작성                                                                                                                                                                                                                                                                                                                                                                                   | #145                     |
| 2026-03-17 | Landing FAQ 파기 안내에 예외 보관 존재 고지 추가, 처리방침 유도 문구 반영                                                                                                                                                                                                                                                                                                                   | #147                     |
| 2026-03-17 | 법적 근거 표현 정밀화: "내부 방침"→민법 근거, "5일" 역일 추정 명시, "법률"→"법령" 원문 반영                                                                                                                                                                                                                                                                                                 | #154                     |
| 2026-03-20 | #6 "차단" → "사용자 차단(Block)"으로 용어 명확화 (재신청 제한과 구분)                                                                                                                                                                                                                                                                                                                       | Sprint 6                 |
| 2026-03-29 | #6 보관 목적에 "사용자 이력 열람" 추가. season-lifecycle.md 과거 이력 열람 정책 연동                                                                                                                                                                                                                                                                                                        | #186                     |
| 2026-03-30 | #2 초기화 데이터 범위 명확화: "건물, 매칭, 북마크" → "건물 배정, 북마크, 재신청 제한". 진행 중 매칭/대화 상태는 삭제가 아닌 터미널 전이(season-lifecycle.md)이므로 #2 범위에서 제외. 이력 레코드는 #6 보관                                                                                                                                                                                  | #186                     |
| 2026-04-22 | 매칭 종료(`roomSelectionDate`)와 시즌 종료(`seasonEndDate`)를 분리. 채팅 보관 기간은 매칭 종료 기준, 시즌성 운영 데이터 초기화는 시즌 종료 기준으로 정리                                                                                                                                                                                                                                    | #194                     |
| 2026-04-30 | 채팅 데이터 90일 파기 정책을 기본 유지 + 탈퇴 시 식별 정보 삭제/비식별화 구조로 전환하고, 계정 식별 정보·메시지 본문·로그를 분리 보관하는 방향으로 전면 갱신                                                                                                                                                                                                                                | #195                     |
| 2026-05-04 | 보존 이벤트 구분, 보존 우선순위, 기본 프로필/시즌 참여 프로필/과거 시즌 결과 스냅샷의 보존 경계를 추가 정리                                                                                                                                                                                                                                                                                 | #195                     |
| 2026-05-13 | 계정 삭제 처리 시 `RetainedIdentity` 기준 deletion archive job을 생성하고, `HOT_DB` logical archive·retry·manual review 상태로 관리하는 정책을 추가. 메시지 본문 PII는 자동 마스킹하지 않고 수동 검토 job으로 분류한다고 명시                                                                                                                                                               | #76 / #148 / #211 / #212 |
| 2026-05-13 | current season 참여 중 계정 삭제 요청을 수락하지 않고, 시즌 참여 철회와 계정 삭제를 별도 이벤트로 분리하며, 5일 삭제/분리 기준을 실제 삭제 요청 수락 시점으로 명시                                                                                                                                                                                                                          | #76 / #148               |
| 2026-05-13 | `UserProfileHistory` / `SeasonParticipantProfileHistory`를 append-only 변경 이력으로 해석하되, 동일 owner의 최신 row를 최종 snapshot으로 읽는 규칙과 변경 없는 저장 요청의 no-op history 원칙을 추가                                                                                                                                                                                        | #195                     |
| 2026-05-14 | 채팅 `THREAD_RETENTION`을 manual review ticket이 아니라 archive 대기→encrypted retained body vault→전체 tombstone pipeline으로 정리                                                                                                                                                                                                                                                         | #76 / #148 / #195        |
| 2026-05-14 | `RetainedIdentity`를 restricted vault anchor로 정의하고, 접근 권한 분리·접근 로그·승인 사유·암호키 기반 임시 식별 복원·보존 만료 폐기 base 규칙을 추가. 채팅 메시지는 기본 무기한 archive를 유지하되 2년 후 식별 연결 검토 기준을 명시                                                                                                                                                      | #76 / #148 / #195        |
| 2026-05-14 | account deletion의 5일을 삭제 대기/복구 유예가 아니라 삭제 요청 수락 즉시 비식별화 후 정상 탈퇴 identifier anchor를 5일 제한 보존하는 파기 SLA로 재정의. 삭제 대기·취소·사후 확정 흐름을 제거하고, 5일 후 늦은 신고는 evidence-only review로 처리하되 5일 전 신고·분쟁·제재·legal hold는 보존 사유로 승격한다고 명시                                                                        | #76 / #148               |
| 2026-05-20 | #195 2026-05-20 결정에 맞춰 `UserProfileHistory`/`ArchiveJobTarget.USER_PROFILE_HISTORY`를 retention canonical target에서 제거하고, `SeasonParticipantProfileHistory` registration/retention snapshot 중심으로 보존 경계를 정리했다. 정상 탈퇴/비식별화는 current profile뿐 아니라 user-facing history full detail에도 우선하며, `ArchiveTier.HOT_DB`는 same-DB logical archive 경계로 유지 | #195 / #148              |
| 2026-05-25 | RRPD(제한 보존 개인정보)와 `RetainedVaultObject` 공통 vault를 canonical 용어/구조로 추가하고, nickname audit / season profile history / match history / chat body 원문을 hot DB marker가 아니라 retained vault + user-facing minimization으로 처리하도록 정책 baseline을 갱신                                                                                                               | #195                     |
| 2026-05-26 | BE/DB 최종 retention 구조에 맞춰 `ArchiveTier`, `ArchiveJobTarget.RETAINED_IDENTITY`, `RetainedIdentityRetentionReason`, 구 access log 이원화 표현을 제거하고, `RetentionCase`/`RetainedIdentityHold`/`RetentionAccessLog` 중심 구조로 정합화                                                                                                                                               | #195                     |
| 2026-05-26 | RRPD DB role 기반 접근 통제(`app_runtime`/`retention_worker`/`retention_disclosure`)와 retention lifecycle observability/alert signal 원칙을 추가                                                                                                                                                                                                                                           | #195                     |
| 2026-05-29 | Academic identity 변경 감사 이력을 retained vault 대상에 추가하고, `UserAcademicIdentityChangeAllowance`는 계정 삭제 시 삭제/cascade되는 live operational state로 정리했다                                                                                                                                                                                                                  | #195                     |
| 2026-05-29 | 정책 문서의 날짜 고정/시간 의존 표현을 문서 본문, 날짜, 맥락 기준 표현으로 정리했다                                                                                                                                                                                                                                                                                                         | #195                     |
| 2026-06-08 | support ticket과 notification inbox 보관 기준을 추가하고 신고/제재/이의 신청 연계 ticket은 #6 retention과 동기화한다고 명시했다                                                                                                                                                                                                                                                             | #79 / #220 / #196        |
| 2026-06-09 | Retention core와 source owner domain archive handler의 책임 경계를 명시하고, retained payload transformation semantics를 retention root가 흡수하지 않는다는 기준을 추가했다                                                                                                                                                                                                                 | #230 / #229              |
| 2026-06-12 | `ConversationThreadLifecycleEvent`는 retention workflow state가 아니라 read-only/archive 전이 trace이며, `THREAD_RETENTION`의 대기·재시도·manual review·성공 상태는 `ArchiveJob`/retained vault/review/access log 경계가 소유한다고 명시했다                                                                                                                                                | #228                     |
| 2026-11-01 | 적용되지 않는 법령 표의 옛 제품 이름을 서비스 이름 돔두리로 바꿨다(규칙 변경 없음)                                                                                                                                                                                                                                                                                                          | #803                     |
| 2026-11-03 | 보유기간 총괄에 서비스 밖 문의 이메일(#10), Landing 방문 통계(#11), Web 요청 log(#12) 행과 첫 규칙 id(`DR-R1`~`DR-R3`)를 더했다. 기존 #1~#9는 바꾸지 않았다                                                                                                                                                                                                                                 | #288 / #289              |
| 2026-11-07 | RRPD DB 역할 표를 grant 표 하나와 서비스·사람별 LOGIN user 구조에 맞췄다: `migrator`를 `migration_owner`로 바꾸고, 신고 접수의 `RetentionCase` anchor INSERT·`id` 열 읽기, worker의 계정 삭제·archive 연산, `app_readonly`·`backoffice_runtime` 행, disclosure의 검토 job 생성·갱신, worker의 auth 정리 연산, RRPD SELECT 객체 감사를 하지 않고 사람 접속은 pgAudit로 남기는 기준을 더했다  |
| 2026-11-08 | 사람 조회 role이 RRPD 가운데 `RetentionCase`의 `id` 열만 읽게 했다. 복원 훈련이 원본과 복원본의 보존 사유 anchor 행 수를 사람 조회 계정으로 대조한다. 다른 열과 다른 RRPD table은 계속 닫혀 있다.                                                                                                                                                                                           |
| 2026-11-08 | `DR-R3`에 운영 관측 저장소(Loki) 30일·가린 IP와 host json-file 크기 rotation의 구분을 적고, #7 접속 로그를 2년으로 바꿔 `DR-R4` id를 붙였다. 적용되지 않는 법령 표에서 통신비밀보호법을 뺐다. #3 운영 로그·관리자 조치 3년은 바꾸지 않았다                                                                                                                                                  | #759 / #869              |
| 2026-11-21 | #3 운영 로그 행에 `DR-R5` id를 붙이고 백오피스 관리자 감사·끝난 승인 요청·회수된 역할 부여의 3년 폐기와 비활성 관리자 계정 익명화(주체: 백오피스 API 정리 작업)를 적었다. #13 백오피스 인증 운영 기록 7일 정리(`DR-R6`)를 더하고, `DR-R4`에 pgAudit·CloudTrail 2년과 백오피스 앱 감사 3년의 구분을 적었다. RRPD DB 역할 표에 `backoffice_retention`을 더했다                                | #949                     |
| 2026-11-25 | RRPD DB 역할 표의 `backoffice_runtime` 행에 공개 법적 문서 table(초안, 게시 판 추가·철회 시각)과 사용자 table에서 읽는 회원 수 view 하나를 적었다. 사용자 table 자체의 권한은 그대로 없다                                                                                                                                                                                                   | #996                     |
| 2026-12-06 | 탈퇴 보존 판정 입력(`DR-R7`)을 더했다: 열린 이의 신청·열린 신고·탈퇴 전 3년 안 제재 기록을 탈퇴 transaction이 조회하고 법적 보존은 탈퇴 전 기록 경로가 없어 입력이 아니다. "신고 접수 계정 예외"에 열린 신고 정의(`SUBMITTED`·`EVIDENCE_ONLY`, 신고 중복 판정과 같음)를 적고, RRPD 역할 표 `retention_worker` 행에 신고·문의의 id·대상·분류·상태 열 읽기를 적었다                           | #585                     |
| 2026-12-06 | `DR-R7`에 탈퇴 응답은 보존 기한을 싣지 않는다는 문장을 더하고, 제재 기록의 시즌 참여를 제재로 숨기거나 비활성한 시즌 참여(`hiddenByAdminAt`·`deactivatedAt`)로 고쳤다                                                                                                                                                                                                                       | #585                     |
| 2026-12-08 | 보유기간 총괄에 SES 발송 결과 알림(#14, `DR-R8`)을 더했다: 운영 메일함에 받은 뒤 30일, 월 1회 점검. 처리방침 둘째 개정 초안이 같은 기준을 위탁·국외 이전 표에 적는다                                                                                                                                                                                                                        | #289                     |
| 2026-12-09 | DB 역할 표의 `backoffice_runtime` 행에서 회원 수 view 읽기를 지웠다: 중대 판 승인의 회원 0명 검사를 사용자 API의 개정 안내 메일로 대신하고 view를 지웠다(Owner 확인)                                                                                                                                                                                                                        | #721                     |
| 2026-12-09 | 탈퇴 transaction이 그 회원의 아직 나가지 않은 개정 안내 메일을 끝내고 암호화된 이메일 사본을 지운다는 문장을 기본 원칙에 더하고, `retention_worker`가 그 일에 메일 outbox의 대상·종류·상태 열을 읽고 상태·사본 열을 고친다는 문장을 RRPD DB 접근 통제에 더했다(Owner 확인)                                                                                                                  | #721                     |
| 2026-12-11 | 보유기간 총괄에 서비스 오류·성능 기록(#15, `DR-R9`)을 더했다: Sentry(EU 지역, Developer 요금제)가 받은 뒤 30일, 접속 IP 저장 끔, 보내는 항목은 운영 관측 정책 `OO-R3`·`OO-R4`. 처리방침 둘째 개정 초안이 같은 기준을 보유 기준·위탁·국외 이전 표에 적는다                                                                                                                                   | #289                     |
| 2026-12-11 | 계정 row가 `UserAccount`와 비밀번호 자격 증명(`UserPasswordCredential`)으로 나뉜 것에 맞춰 탈퇴 처리 표의 table 이름을 고치고, 보유기간 총괄에 계정 변경 기록(#16, `DR-R10`)을 더했다: 계정 row와 같은 기간, append-only, 식별 내용 없음                                                                                                                                                    | #1194                    |
| 2026-12-12 | 보유기간 총괄에 이메일 주소로 찾는 인증 기록(#17, `DR-R11`), 로그인 세션·계정 보안 기록(#18, `DR-R12`), 약관 동의·안내 메일 발송 기록(#19, `DR-R13`)을 더하고, 탈퇴 때 지우는 것과 제한 보관소로 옮기는 것을 적었다. 지운 행이 자동 백업에 최대 14일 남는 것(`DR-R14`)을 더했다(Owner 확인). 처리방침 둘째 개정 초안이 같은 기준을 적는다                                                   | #289 / #1202             |
| 2026-12-13 | 보유기간 총괄에 #20~#27(`DR-R15`~`DR-R17`, `DR-R19`~`DR-R23`: 탈퇴 계정 기록·차단·지난 시즌·인증 코드 메일·공지와 경보·닫은 안내·내부 전달·파기 기록)을 더하고 채팅을 보관 전환 3년 뒤 삭제(`DR-R18`)로 바꿨다. 검토 job을 지우고, 보존 행은 hold 끝이 지나면 파기 기록과 함께 지운다(Owner 확인)                                                                                           | #1218                    |
| 2026-12-13 | 백업 복원 뒤 트래픽 전에 복원 시점 뒤의 탈퇴를 원래 시각으로 다시 적용하고 session·인증 code 메일·기한 지난 행을 정리하는 절차를 `DR-R14`에 이었다(`backup-restore.md`, Owner 확인)                                                                                                                                                                                                         | #1218                    |
| 2026-12-13 | RRPD DB 접근 통제의 `retention_worker` 메일 outbox 권한 문장에 인증 코드 메일 행을 `DR-R19` 기한 뒤 지우는 일과 그 일이 읽는 id·완료 시각·발송 기한 열을 더했다(Owner 확인)                                                                                                                                                                                                                 | #1218                    |
| 2026-12-13 | RRPD DB 접근 통제 표의 `retention_worker` 행을 grant 표에 맞췄다. 일반 table은 쓰는 연산과 파기 작업이 지우기 시작하는 table의 DELETE·고르는 meta 열 SELECT를 받고(파기 code가 아직 없는 table 포함), 신고·문의는 보존 판정과 파기 대상 고르기에 쓰는 열만 읽는다(Owner 확인)                                                                                                               | #1218                    |
| 2026-12-13 | anchor가 지워질 때 끝나지 않아 연결만 끊긴 archive job이 뒤에 성공하면 다음 파기 실행이 지우고, 수동 검토로 멈춘 job은 남아 경보가 부른다고 적었다(Owner 확인)                                                                                                                                                                                                                              | #1218                    |
| 2026-12-15 | `DR-R19` 인증 코드 메일에 비밀번호 변경 인증 메일([authentication.md AU-R157](./authentication.md))을 더했다(Owner 확인)                                                                                                                                                                                                                                                                    |                          |
| 2026-12-18 | `DR-R9`의 접속 IP 저장 끔을 실제 자리인 Sentry 조직 설정으로 바로잡고, Sentry가 접속 IP로 계산하는 지역 정보를 조직 가림 규칙으로 지운다고 더했다(Owner 확인)                                                                                                                                                                                                                               | #1269                    |
| 2026-12-20 | `DR-R24` RRPD 봉투와 key를 더했다: 사용자 API는 용도별 공개키로 봉인만 하고 개인키는 오프라인 사본과 백오피스 묶음에만 두며, 옛 대칭 봉투는 열기만 한다. 식별 hash·행위자 key·payload digest는 식별 HMAC key로 만들고, 닉네임·학업 변경 기록 보관 payload는 본인 변경 사실만 담는다. 보관 객체 표와 식별 payload 행을 그에 맞췄다                                                           | #950, #1312              |
| 2026-12-20 | `DR-R12`에 실시간 연결 ticket(`AuthRealtimeTicket`)을 더했다: 원문 없이 hash만 두고 연결할 때 한 번 쓰면서 지우며, 쓰지 않은 ticket은 만료 뒤 첫 정리 작업이, 세션·계정이 지워지면 함께 지운다                                                                                                                                                                                              | #1138                    |
| 2026-12-20 | `DR-R22` 내부 전달 기록에 API instance 사이 실시간 전달 첨부(`SocketIoAttachment`)를 더했다: 8000 bytes 이상이거나 binary인 실시간 event의 사본이고, Socket.IO adapter가 30초마다 30초가 지난 행을 지운다                                                                                                                                                                                   | #1180                    |
