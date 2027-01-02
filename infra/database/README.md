# Database operator scripts

`infra/database`는 API container startup 밖에서 실행하는 role bootstrap, migration, reference data, role grant, credential smoke
**operator script**와 그 입력 계약을 소유한다. 실제 release 순서, 승인, backup·restore evidence는
`infra/release/runbooks/`·`infra/database/runbooks/`가 소유하며 API image와 user host Compose(`infra/user-host/`)는 migration이나 role grant를 자동
실행하지 않는다.

## 책임 경계

- Script interface와 fail-fast 규칙: 이 문서와 `infra/database/*.sh`
- Grant 표·열 분류·bootstrap·grant·smoke SQL: [`packages/database/prisma/role-grants/`](../../packages/database/prisma/role-grants/)
- 반복 가능한 backup·restore 절차: `infra/database/runbooks/backup-restore.md`
- 실제 release 준비와 최종 판정: `infra/release/runbooks/`
- AWS RDS target 입력: `infra/aws/rds-setup-checklist.md`

아래 release order는 script 호출 순서를 빠르게 찾기 위한 요약이며 승인·증거 owner를 대체하지 않는다.

## Credential boundary

권한은 NOLOGIN group role이 갖고, 접속은 서비스·사람마다 따로 둔 LOGIN user가 그 group의 member로 한다.
LOGIN user는 group 권한을 상속하고(INHERIT) 다른 app group의 member가 아니다.

| Group role(NOLOGIN)    | LOGIN user                                        | 쓰는 곳                                                       | Env key                              | CONNECTION LIMIT |
| ---------------------- | ------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------ | ---------------- |
| `migration_owner`      | `dormduri_migrator`(`SET role = migration_owner`) | migration·reference data·grant·smoke one-off                  | `MIGRATION_DATABASE_URL`             | 3                |
| `app_runtime`          | `dormduri_api`                                    | 사용자 API                                                    | `DATABASE_URL`                       | 16               |
| `retention_worker`     | `dormduri_retention_worker`                       | 사용자 API의 정리·파기·계정 삭제                              | `RETENTION_WORKER_DATABASE_URL`      | 8                |
| `retention_disclosure` | `dormduri_backoffice_disclosure`                  | 백오피스 API의 RRPD 제한 열람과 보존 걸기·해제(백오피스 host) | `BACKOFFICE_DISCLOSURE_DATABASE_URL` | 4                |
| `backoffice_runtime`   | `dormduri_backoffice`                             | 백오피스 API(백오피스 host)                                   | `BACKOFFICE_DATABASE_URL`            | 12               |
| `backoffice_retention` | `dormduri_backoffice_retention`                   | 백오피스 API의 관리자 기록 정리 작업(백오피스 host)           | `BACKOFFICE_RETENTION_DATABASE_URL`  | 4                |
| `app_readonly`         | `dormduri_ro_<운영자 별칭>`                       | 사람 조회(SSM 포트 포워딩)                                    | 사람 접속                            | 4                |
| (master)               | RDS master user                                   | bootstrap·비상(break-glass)                                   | Secrets Manager, 일상 사용 안 함     | —                |

- `migration_owner`가 schema의 모든 객체를 소유한다. `dormduri_migrator`는 접속하면 `migration_owner`가 되므로
  Prisma가 만드는 객체도 그 소유다. `migration_owner`는 대상 schema의 USAGE·CREATE와 database CREATE를 받는다
  (initial baseline의 `CREATE SCHEMA IF NOT EXISTS`·`CREATE EXTENSION IF NOT EXISTS`가 database CREATE를 먼저
  검사한다). app role은 그 role이 만들 수 있는 다른 schema에 USAGE가 없다.
- 사람 LOGIN user와 master는 `pgaudit.log = 'all'`이다. master session은 그 설정을 끌 수 있어 접속·종료 log와
  break-glass 기록(아래)으로 보완한다.
- CONNECTION LIMIT는 서비스 user가 pool × 2 + 2(rollout 때 옛·새 container 겹침), one-off·사람 user가 pool + 1이다.
  `dormduri_api`는 pool 밖에 instance마다 실시간 LISTEN 연결 하나를 더 잡으므로 (runtime pool + LISTEN 1) × 2 + 2다.
- `DIRECT_URL`은 Prisma CLI direct connection 후보다. Local/dev에서는 `DATABASE_URL` fallback이 가능하지만 production
  deploy에서는 migration credential과 같은 값이다.

Secret value는 command output, CI log, issue, report에 남기지 않는다. 스크립트는 env key name과 LOGIN user 이름만
출력한다.

## Grant 표

`packages/database/prisma/role-grants/role-grant-matrix.csv`가 table마다 허용 권한의 유일한 원본이다. 적용
(`apply-role-grants.sql`)과 smoke(`smoke-role-grants.sql`)가 같은 입력 정의(`role-grant-inputs.sql`)로 이 표와
`column-classes.csv`를 읽으므로 둘이 표를 다르게 해석할 수 없다.

- 행 형식: `table,role,privileges,columns`. `privileges`는 공백으로 나눈 `SELECT INSERT UPDATE DELETE`, `columns`는
  비우면 table 단위, 열 이름을 쓰면 그 열만, `-secret -content`처럼 `-<class>`를 쓰면 그 class를 뺀 분류된 열
  전부다. 표에 없는 조합은 모두 거부다. role 칸의 `none`은 "표에 있지만 권한 없음"이다.
- `column-classes.csv`는 모든 열의 개인정보 class(`secret`·`identifier`·`pseudonymous`·`quasi`·`content`·
  `reference`·`operational`)다. 사람 조회 권한은 secret·content 열을 빼고 RRPD는 `RetentionCase.id`(복원 훈련 행 수 대조)만 읽으며, 백오피스 열 단위 권한과 log·경보 payload
  가림이 같은 분류를 쓴다.
- 적용은 fail closed다. schema에 표에 없는 table·view, 분류되지 않은 열, 표에만 있는 table·열, sequence, routine이
  하나라도 있으면 아무 권한도 바꾸지 않고 실패한다. extension 소유 객체(`pg_stat_statements` view, `pgaudit` 함수)는
  extension의 것이라 판정하지 않는다. 지금 sequence·routine은 없다(id는 앱이 만드는 문자열). 생기면 이 pipeline에
  규칙을 먼저 더한다(sequence는 그 table에 INSERT하는 role이 USAGE를 받는다).
- 적용은 PUBLIC과 관리 role 여섯의 table 권한을 모두 지운 뒤(table REVOKE는 열 권한도 지움) 표의 권한만 준다.
  schema USAGE와 enum type USAGE는 관리 role 모두가 받는다.
- default privilege는 `ALTER DEFAULT PRIVILEGES FOR ROLE migration_owner`의 전역 형태로 새 함수의 PUBLIC EXECUTE를
  막는다(`database-defaults.sql`). 앱 role에 자동 grant는 없어서 새 table은 표에 넣고 같은 release의 grant 단계가
  돌아야 열린다.
- `apps/api/test/operations/database/role-grant-matrix.spec.ts`와 `column-classes.spec.ts`가 `schema.prisma`의 모든
  model·열이 표·분류에 있는지와 최소 권한·append-only 불변 조건을 CI에서 막는다.

묶음별 요약(원본은 CSV):

| 묶음                                        | runtime                                             | worker                                   | disclosure                                | readonly            |
| ------------------------------------------- | --------------------------------------------------- | ---------------------------------------- | ----------------------------------------- | ------------------- |
| 일반 기능·outbox                            | DML                                                 | 대화 보존·탈퇴가 쓰는 outbox·구성원 연산 | —                                         | secret·content 제외 |
| 계정 삭제·archive가 고치는 사용자 table(13) | DML                                                 | 계정 삭제·archive가 쓰는 연산            | —                                         | secret·content 제외 |
| 상태 전이·보안·신고·차단 기록(8)            | SELECT·INSERT(append-only)                          | 탈퇴 archive가 쓰는 연산                 | —                                         | secret·content 제외 |
| 기한 파기가 지우기 시작하는 table           | DML                                                 | 고르는 meta 열 SELECT, DELETE            | —                                         | secret·content 제외 |
| auth 정리(5)                                | DML                                                 | SELECT·DELETE(`AuthSession` UPDATE)      | —                                         | secret·content 제외 |
| 시즌 운영 감사                              | SELECT·INSERT(append-only)                          | `id`·`createdAt` SELECT, DELETE(3년)     | —                                         | content 제외        |
| 파기 기록 `DataDisposalRecord`              | —                                                   | DML                                      | —                                         | SELECT              |
| RRPD 열람 기록 `RetentionAccessLog`         | —                                                   | SELECT·INSERT·DELETE(3년)                | SELECT·INSERT                             | —                   |
| RRPD anchor `RetentionCase`                 | INSERT, `id` 열 SELECT                              | DML                                      | SELECT·INSERT, 검토 기한 UPDATE           | `id` 열 SELECT      |
| RRPD 그 밖(5)                               | —                                                   | DML                                      | `ArchiveJob` 밖 SELECT, 보존 걸기·해제 열 | —                   |
| `_prisma_migrations`                        | `finished_at`·`rolled_back_at` 열 SELECT(readiness) | —                                        | —                                         | SELECT              |
| 관리자 table(12, `Admin*`)                  | —                                                   | —                                        | —                                         | secret·content 제외 |

관리자 table은 백오피스 role 둘만 쓰고 사용자 API role 둘(`app_runtime`·`retention_worker`)과 `retention_disclosure`는 권한이 없다.

- `retention_worker`: 메일 outbox `AuthMailOutboxEvent`는 탈퇴 transaction이 그 회원의 대기 중 개정 안내 메일을 끝내는 열과
  인증 code 메일 행을 90일 뒤에, 그 회원의 메일 행을 탈퇴한 계정 행과 함께 지우는 열만 받는다(id·대상 회원·메일 종류·상태·완료·만료 시각 SELECT, 상태·암호화 사본·완료
  시각 UPDATE, DELETE). 암호화 사본은 읽지 못한다. 기한 파기는 작업마다 지우기 시작하는 table의 DELETE와 고르는 데 읽는
  meta 열의 SELECT만 받고 본문 열(문의 본문, 신고 상세, 알림 payload, 메모)은 읽지 못한다. 딸린 table의 행은 FK cascade가
  table 소유자 권한으로 지우므로 권한을 주지 않는다. UPDATE가 없는 table은 `FOR UPDATE`로 잠글 수 없어 DELETE 문장이
  기한 조건을 다시 적어 스스로 고른다([data-retention.md](../../docs/policies/data-retention.md)). 제재·임시조치 장부(`Sanction`·`ContentMeasure`)도
  3년 뒤 이 role이 지우고, 재가입 제한 `RegistrationBlock`은 신고가 끝나거나 조치가 풀린 뒤 다시 맞추는 열(`reason`·`sanctionId`·`blockedUntil`)만 UPDATE한다.
  다시 가입한 계정에 이을 기록 `AccountCarryover`는 이 role이 만들고 지우고 고치지는 않는다. 회원 의견은 기간(`MemberFeedbackPeriod`)의 id·끝 날짜 SELECT와 DELETE만 받고, 딸린
  건수(`MemberFeedbackCount`)는 cascade로 지워지므로 권한이 없다. 글(`MemberFeedbackNote`)은 id·기간 id SELECT와 DELETE만 받는다. 제품 분석 합계(`ProductMetricCount`·`ProductMetricCohort`·`ProductMetricPeriod`)와 가입 경로(`SignupAttribution`)는
  SELECT와 DELETE만 받는다. 가입 경로는 탈퇴 transaction도 이 role로 지운다.
- `app_runtime`: 보안 사건·신고 사건·차단 사건·닉네임·학적 변경·시즌 참여·매칭·대화 상태 전이 기록은 SELECT·INSERT만 받는다.
  고치거나 지우는 제품 code는 worker 연결의 탈퇴 archive뿐이다. 공개 FAQ(`SupportFaqArticle`·`SupportFaqPlacement`)는 SELECT만
  받는다. 처음 문안은 migration이 넣고 쓰는 것은 백오피스 API이며 사용자 API는 읽기만 한다. 공지(`GlobalNotice`)도 SELECT만, 회원이 닫은 공지 기록
  (`NoticeDismissal`)은 SELECT·INSERT만 받는다. 금칙어 사전(`ModerationTerm`)도 SELECT만 받는다. 기본 사전은 배포의 reference 단계가 넣고 운영 금칙어는
  백오피스 API가 쓴다. 닉네임 검토 기록(`NicknameReviewItem`) 권한은 없다. 탈퇴할 때 `retention_worker`가 지운다.
  `AccountCarryover`는 대조하는 열의 SELECT와 새 계정 id·이은 시각의 UPDATE만 받는다. 회원 의견은 기간과 건수의 SELECT·INSERT와 기간의 끝 날짜, 건수의 UPDATE를 받고
  DELETE는 없다. 회원 의견 글(`MemberFeedbackNote`)은 INSERT만 받아 읽지 못한다. 제품 분석 합계 셋과 가입 경로 `SignupAttribution`은 SELECT·INSERT와 합계의 `count` 열 UPDATE만 받고, 홍보 링크 `PromotionLink`는 SELECT만 받는다.
- `retention_disclosure`: 백오피스 API의 disclosure 연결(`dormduri_backoffice_disclosure`)만 쓴다. `ArchiveJob` 밖 RRPD table을 읽고
  열람 기록을 더한다(append-only). 보존을 걸고 풀려고 case와 hold 둘을 INSERT하고 case의 `reviewDueAt`, hold의 `holdReason`·
  `holdUntil`·`releasedAt`·`releaseReason`, 식별 anchor·보관 객체의 `disposeAfter`(그리고 `updatedAt`)만 UPDATE한다. DELETE와 RRPD 밖
  table 권한은 없다. 지우기는 `retention_worker`만 한다([data-retention.md](../../docs/policies/data-retention.md)).
- `backoffice_runtime`: 자격 증명 table 넷은 SELECT·INSERT·DELETE(비활성화 때 지움)와 쓰는 열만 UPDATE(passkey 서명
  counter·마지막 사용 시각, TOTP 비밀·확인·마지막 시간 단계, 복구 code 사용 시각. 비밀번호 hash는 UPDATE 없음), 계정·초대·
  비밀번호 재설정 code·session·WebAuthn challenge·역할 부여·승인 요청은 SELECT·INSERT와 결정·회수·운영 열만 UPDATE(계정 이메일·이름·익명화 시각은
  없음), 감사 `AdminAuditEvent`는 SELECT와 `occurredAt`을 뺀 열의 INSERT(append-only, 감사 시각은 늘 DB 시계). 백오피스가
  소유하는 콘텐츠인 공지 `GlobalNotice`는 SELECT·INSERT·UPDATE·DELETE(초안을 버릴 때 지움)이고, 회원의 닫기 기록 `NoticeDismissal`
  권한은 없다. 초안에 딸린 닫기 기록은 FK cascade가 table 소유자 권한으로 지운다. 역시 백오피스가 소유하는 FAQ는 글
  `SupportFaqArticle`의 SELECT·INSERT·UPDATE(지우는 기능이 없어 DELETE 없음)와 노출 위치 `SupportFaqPlacement`의
  SELECT·INSERT·UPDATE·DELETE(위치를 뺄 때 지움)다. 금칙어 사전 `ModerationTerm`은 SELECT·INSERT와 방식·자리·사용 여부·`updatedAt` 열의 UPDATE,
  닉네임 검토 기록 `NicknameReviewItem`은 SELECT·INSERT와 상태·닫을 때 적는 열의 UPDATE다. 둘 다 DELETE는 없다.
- `backoffice_retention`: 정리 조건에 쓰는 열만 SELECT(secret·content·identifier 없음), 감사·역할 부여·승인 요청·session·
  challenge·초대·비밀번호 재설정 code DELETE(3년 폐기, 끝난 인증 상태 7일 정리), 비활성 계정 익명화 열(`email`·`displayName`·`anonymizedAt`·
  `updatedAt`)만 UPDATE. INSERT는 없다. 감사 FK `Restrict`는 감사가 가리키는 관리자 계정·승인 요청을, 역할 부여의 FK는 승인
  요청을 먼저 지우지 못하게 한다. 감사가 역할 부여를 가리키는 것은 값(`targetType`·`targetId`)이라 DB가 막지 않으므로 정리
  작업이 그 감사 행을 먼저 폐기한 뒤 역할 부여를 지운다([data-retention.md DR-R5](../../docs/policies/data-retention.md)).
- `backoffice_runtime`의 문의 처리 권한: `SupportTicket`은 문의 처리와 FAQ별 문의 수 집계에 쓰는 열의 SELECT, 상태·시각 열(`status`·`statusChangedAt`·
  `closedAt`·`lastMessageAt`·`updatedAt`)과 이의 결정 열(`appealOutcome`·`appealDecidedAt`·`appealAuditEventId`)의 UPDATE, 메일로 온 이의를 접수하는 데
  필요한 열만의 INSERT(결정 열·`closedAt`·`sourceFaqArticleId`는 뺀다)이고 DELETE는 없다. `SupportTicketMessage`는 SELECT·INSERT다. 회원 알림은 `UserNotification`·
  `NotificationOutboxEvent`·`NotificationMailOutboxEvent`의 INSERT와, 알림 writer가 겹친 알림을 가리는 데 쓰는 id·받는 회원·원천 사건 키
  열의 SELECT뿐이다. 문의의 메일 회신 칸, 알림의 내용·읽음 열은 읽지 않는다.
- `backoffice_runtime`의 회원 조회 권한: 회원 찾기·상세, 코드 메일 조회, 인증 사건 목록·집계(`@repo/account-data-access`)가 조건과 응답에 쓰는 열의 SELECT뿐이다. 대상은
  `UserAccount`·`UserDisplayIdentity`·`LoginAttempt`·`AuthSecurityEvent`·`AccountChangeEvent`와 닉네임·학업 변경 기록,
  `VerificationCodeRequestLog`·`VerificationCode`·`AuthMailOutboxEvent`다. 코드 hash·메일 본문·요청 IP(`requestIpKey`) 열은 열지 않는다. 보안
  기록의 요청 IP·browser hash(`requestIpHash`·`userAgentHash`)·session·metadata와 학업 변경 기록의 단과대·출생 연도 열은 열지 않는다.
  Prisma는 고르지 않아도 행 `id`를 함께 읽으므로 `id`도 넣는다. `UserDisplayIdentity.updatedAt`은 닉네임 재검사가 닉네임이 바뀌었는지 볼 때 쓴다.
  다시 가입한 회원의 전 계정을 찾는 `AccountCarryover`는 두 계정 id와 보관 끝 열만 읽고 이메일 hash는 열지 않는다. 회원 의견의 기간과 건수(`MemberFeedbackPeriod`·`MemberFeedbackCount`)는
  회원을 가리키지 않아 SELECT를 받는다. 제품 분석 합계 셋도 같다. 회원 의견 글(`MemberFeedbackNote`)은 SELECT와, 소유자가 한 건씩 지울 때 쓰는 DELETE를 받는다. 회원마다 있는 가입 경로 `SignupAttribution`은 권한이 없다.
- `backoffice_runtime`의 홍보 링크 권한: `PromotionLink`는 SELECT·INSERT와 끝낸 때(`endedAt`)의 UPDATE다. 지우지 않으므로 DELETE는 없다.
  지난 시즌의 같은 주를 맞추는 데 쓰는 `Season`의 `campusCode`·`semester`·`matchingStartDate`도 SELECT를 받는다.
- `backoffice_runtime`의 회원 접속 끝내기 권한: `AuthSession`은 끝나지 않은 session을 고르는 열(`id`·`userId`·`revokedAt`·`expiresAt`)의 SELECT와
  종료 시각 열(`revokedAt`·`updatedAt`)의 UPDATE, `AuthSecurityEvent`·`AccountChangeEvent`는 쓰는 열의 INSERT다. token hash와 기기 이름 열은 열지
  않는다.
- `backoffice_runtime`의 정보 변경 기회 열기 권한: `UserAcademicIdentityChangeAllowance`는 남은 기회 두 열과 `userId`의 SELECT, 새 행의 INSERT, 남은 기회
  두 열과 `resetReason`·`updatedAt`의 UPDATE다. 캠퍼스·성별의 기회는 `UserProfileBasics`의 남은 기회 두 열(`campusCorrectionRemaining`·
  `genderCorrectionRemaining`)의 SELECT와, 그 두 열과 `updatedAt`의 UPDATE다. 계정 변경 기록은 위의 INSERT를 함께 쓴다. 회원이 시즌에 등록한 적이 있는지와 그 학년도를 보려고
  `SeasonParticipant`(`id`·`userId`·`seasonId`)·`SeasonParticipantProfileHistory`(`id`·`participantId`·`source`)·`Season`(`id`·`academicYear`)을
  읽는다. 이 기능은 시즌 프로필 내용을 읽지 않고, 단과대·출생 연도·캠퍼스·성별도 읽지 않는다.
- `backoffice_runtime`의 신고·제재 처리 권한(`@repo/safety-data-access`와 백오피스 API `src/safety/reports`·`src/safety/sanctions`가 쓰는 것뿐):
  - 신고: `ReportCase`는 목록·상세에 쓰는 열의 SELECT와 상태 열(`status`·`reviewStartedAt`·`closedAt`·`resolution`·`updatedAt`)의 UPDATE,
    `ReportCaseEvent`는 INSERT, 시즌 이름과 종료일은 `Season`의 열 SELECT다. 신고 없이 내린 조치와 닉네임 바꾸기에 적을 진행 중인
    시즌을 찾으려고 `preparationStartDate`와, `UserProfileBasics`의 `userId`·`campus`도 읽는다. 성별(`gender`)은 열지 않는다.
  - 제재 장부: `Sanction`·`ParticipantVisibilityHold`·`ContentMeasure`는 SELECT·INSERT와 끝낼 때 쓰는 열의 UPDATE다. 제재는 철회 열
    (`revokedAt`·`revokeReason`·`revokeAuditEventId`·`replacedBySanctionId`), 참여 숨김은 `releasedAt`, 임시조치는 `status`·`closedAt`과 복원 열
    (`restoreReason`·`restoreAuditEventId`)이다. 제재의 종류·기간·대상은 고치지 못한다.
  - 신고된 글: `SeasonParticipantProfile`·`SeasonParticipantProfileHistory`의 소개와 `MatchRequest`의 메모는 본문·숨긴 시각 열의 SELECT·UPDATE,
    소개 사본이 보관소로 옮겨졌는지 보는 `retainedVaultObjectId`·`redactedAt`은 SELECT만,
    `ConversationMessage`는 본문·상태·시각 열의 SELECT다. 프로필의 다른 내용 열은 열지 않는다.
  - 회원: `SeasonParticipant`는 숨김·비활성 시각 열, `UserAccount`는 `status`·`suspendedUntil`·`updatedAt`의 UPDATE다. 탈퇴한 피신고인의 보존은 풀지
    않고 탈퇴도 직접 하지 않으며 요청 행 `SafetyRetentionRequest`만 INSERT한다. 탈퇴 요청의 결과를 보이려고 이 행의 `id`·`kind`·`targetUserId`·`requestedAt`·`skippedAt`·
    `skipReason`·`seasonEndDate`만 SELECT한다. 처리는 `retention_worker`가 하고, 건너뛴 결과 세 열(`skippedAt`·`skipReason`·`seasonEndDate`)만 UPDATE한다.
- `backoffice_runtime`의 닉네임 바꾸기 권한(`CS-R9`·`CS-R10`): `UserDisplayIdentity`의 닉네임 세 열과 `updatedAt` UPDATE,
  `UserDisplayIdentityNicknameChangeEvent`의 SELECT·INSERT(고치거나 지우지 못함), `SeasonParticipantProfile`·`SeasonParticipantProfileHistory`의 닉네임 사본 두 열과
  `SeasonMatchHistoryEntry`의 상대 닉네임 사본 UPDATE다. 매칭 이력은 id·상대 참여 id·상대 닉네임만 SELECT하고 점수와 생활 습관 사본은 열지 않는다.
- 사용자 table은 백오피스 API의 production 호출부가 쓰는 table·열·행동만 `backoffice_runtime`에 더한다. 읽기는 열 단위 SELECT,
  쓰기는 domain 함수가 쓰는 행동과 열 단위 UPDATE이고, 백오피스가 소유하는 콘텐츠 table과 회원 의견 글(`MemberFeedbackNote`) 밖 DELETE(지우기는 `retention_worker`)와
  append-only 기록 table의 UPDATE·DELETE는 주지 않는다. 행은 `role-grant-matrix.csv`에 더하고 백오피스 정확 목록 test로 고정한다.
  RRPD table과 secret class 열에는 두 role 모두 권한이 없고(백오피스의 RRPD 열람은 `retention_disclosure` 연결만), `backoffice_retention`은 관리자 table 밖
  권한이 없다.
- Grant 표는 LISTEN·NOTIFY를 막지 못한다. PostgreSQL에는 channel 권한이 없어 database에 login하는 모든 role이 어느 channel이든
  듣고 보낼 수 있다. 그래서 channel payload에는 다른 role이 읽어도 되는 값(id·신호)만 싣거나, 실시간 platform의 Socket.IO adapter처럼
  전용 key로 봉인해 받는 쪽이 인증한다([apps/api/src/platform/realtime/README.md](../../apps/api/src/platform/realtime/README.md)).

## Release order

0. RDS를 만든 뒤 한 번(그리고 role을 더할 때마다) master user로 role을 bootstrap한다. 관리 role(grant 표의 role)을 더한
   commit은 처음 승격하기 전에 bootstrap을 다시 실행해야 한다. 그 role이 없으면 4의 grant가
   `role … does not exist (run bootstrap-roles.sql first)`로 아무 권한도 바꾸지 않고 멈추고 rollout도 하지 않는다. 그 전에 parameter group의
   `shared_preload_libraries`에 `pgaudit`를 두고 reboot한 뒤 `CREATE EXTENSION pgaudit`를 실행한다.

   ```bash
   BOOTSTRAP_DATABASE_URL='postgresql://...' DB_READONLY_OPERATOR_ALIASES='<별칭>' pnpm api:db:bootstrap-roles
   ```

   bootstrap은 비밀번호를 정하지 않는다. 만든 LOGIN user마다 psql의 `\password`로 비밀번호를 정하고 Secrets
   Manager에 넣은 뒤 권한 내역을 기록한다(아래 "권한 내역과 break-glass").

1. `infra/aws/rds-setup-checklist.md` 기준으로 RDS automated backup/PITR 설정을 확인하고
   `infra/database/runbooks/backup-restore.md` 기준의 최근 restore drill evidence를 확인한다.
2. App rollout 전에 migration credential로 Prisma migration을 적용한다. 시작 시각(UTC)을 단계 기록에 남긴다.
   데이터가 망가졌을 때 PITR 기준 시각이다.

   ```bash
   MIGRATION_DATABASE_URL='postgresql://...' pnpm api:db:deploy:migrate
   ```

3. 같은 migration credential로 제품 reference data(캠퍼스·생활관·단과대·moderation term)를 적용한다. 가입이 활성 단과대를
   찾으므로(`signupCollegeUnavailable`) 빈 DB에 Auth를 열기 전에 반드시 지나야 한다. 아래 "Reference data"를 본다.

   ```bash
   node apps/api/prisma/seeds/reference/export-sql.js --out <reference-seed.sql>
   MIGRATION_DATABASE_URL='postgresql://...' sh infra/database/apply-reference-seed.sh --file <reference-seed.sql>
   ```

4. 같은 migration credential로 grant 표를 적용한다.

   ```bash
   MIGRATION_DATABASE_URL='postgresql://...' pnpm api:db:deploy:role-grants
   ```

5. LOGIN user별 credential boundary를 smoke하고, auth mail outbox를 Auth 단계에 맞춰 본다(읽기 전용).
   - Auth 닫힌 단계(`AUTH_MAIL_OUTBOX_STAGE=closed`): 가입·로그인·비밀번호 재설정이 닫혀 있어 메일 행이 생기면 안 된다.
     닫힌 시각(`AUTH_MAIL_OUTBOX_CLOSED_SINCE`, UTC) 뒤에 만든 행이 하나라도 있으면 실패한다. 발신하지 못한 dispatcher는
     행을 `FAILED`·`UNKNOWN`으로 끝내므로 상태와 관계없이 센다. 그 전(Auth가 열려 있던 때)의 행은 상태별 수만 출력하고
     막지 않는다.
   - Auth 열린 단계(`AUTH_MAIL_OUTBOX_STAGE=open`): 행은 가입·로그인의 정상 결과라 메일 종류·상태·provider 오류 분류별 수만
     출력하고 통과한다.

   운영 배포 document는 host의 ingress가 `/api/auth/session/resolve`에 '준비 중' JSON 503을 내면 닫힌 단계로, 그 밖의 응답이면
   열린 단계로 정하고, 닫힌 시각은 Web 배포 document가 적은 전환 시각(`auth-closed-since`)으로, 그 기록이 없으면 Web 기록(`current`)이 마지막으로 바뀐
   시각으로 정한다. 출력에는 수와 enum 값만 있다.

   ```bash
   MIGRATION_DATABASE_URL='postgresql://...' \
   DATABASE_URL='postgresql://...' \
   RETENTION_WORKER_DATABASE_URL='postgresql://...' \
     pnpm api:db:deploy:smoke
   MIGRATION_DATABASE_URL='postgresql://...' AUTH_MAIL_OUTBOX_STAGE=closed AUTH_MAIL_OUTBOX_CLOSED_SINCE=2026-12-16T00:00:00Z \
     sh infra/database/check-auth-mail-outbox.sh
   ```

6. API/nginx를 rollout한다. 새 API container를 옛 container 옆에 띄우므로 옛 code가 새 schema 위에서 잠깐 돈다. 정리
   작업·outbox dispatcher는 [작업 잠금](../../apps/api/src/platform/background-jobs/README.md#작업-잠금)을 쥔 한쪽만 돌린다.
7. `/health/ready`를 확인한다.
8. CloudWatch `DatabaseConnections`, `CPUUtilization`, `FreeableMemory`, `ReadIOPS`, `WriteIOPS`, `DiskQueueDepth`,
   `FreeStorageSpace`를 확인한다.

운영 user host에서는 2~7을 API 배포 SSM document(`dormduri-api-deploy`, 본문 `infra/user-host/api/ssm/deploy-api.sh`)가
한 번에 실행한다. migrate image의 one-off 다섯(`migrate` → `reference` → `grant` → `smoke` → `outbox`,
`apps/api/docker/migrate-entrypoint.sh`)이 모두 통과해야 API container를 바꾼다. 바꾸는 순서와
새 container가 실패한 때의 상태는 [API 단계 배포](../release/runbooks/api-stage-deploy.md#api를-바꾸는-순서)가 소유한다. 2의 시작 시각은 root 전용 host log
(`/opt/dormduri/state/deploy-api.log`)에 남는다. 위 `pnpm api:db:*` 명령은 같은 script의 local·CI 진입점이다.

실패 처리:

- 2~5 어느 단계든 실패하면(outbox 확인 포함) rollout하지 않고 이전 container가 계속 돈다. 자동 복원은 없다. 사람이 원인을 본다.
- migration 실패: `_prisma_migrations`의 실패 행과 log, 부분 적용 여부를 확인한다. Prisma는 migration을 transaction으로 감싸지
  않아 실패한 문장 앞의 변경이 남는다(PostgreSQL 18.7과 Prisma 7.10.1에서 확인). 실패 행이 남은 동안 API의 `/health/ready`는
  503(`MIGRATION_BASELINE_INCOMPLETE`)이고, 그대로 다시 배포해도 P3009로 멈춘다. 손으로 되돌렸으면
  `prisma migrate resolve --rolled-back`, 손으로 끝냈으면 `--applied`를 실행하고 고친 migration으로 다시 배포한다
  (forward-fix). 데이터가 망가졌을 때만 2의 시각으로 PITR한다.
  - 표시하면 `/health/ready`가 바로 200으로 돌아오고, 고친 migration을 적용한 뒤에도 200이다. 표시한 실패 행은 기록으로 남고
    readiness는 세지 않는다.
  - readiness는 표시만 보고 실제 schema는 보지 않는다. 남은 변경을 다 되돌리지 않고 `--rolled-back`으로 표시하면 200이 되지만 다음
    배포가 같은 migration에서 다시 멈출 수 있다. 표시하기 전에 schema를 앞 판과 대조한다.
- reference data 실패: 한 transaction이라 실패하면 아무 행도 바뀌지 않는다. 원인(대개 같은 commit의 migration과 seed SQL의
  불일치)을 고쳐 다시 배포한다. 적용된 뒤 다시 돌려도 같은 행이 된다.
- grant·smoke 실패: SQL이나 표를 고쳐 같은 run을 다시 돌린다. grant 적용은 한 transaction이라 실패하면 아무 권한도
  바뀌지 않는다.
- 사용자 release 선언 전에는 이전 image가 새 schema에서 깨질 수 있음을 받아들인다. 선언 뒤에는 expand-contract가
  필수다.

## Commands

### Role bootstrap

```bash
pnpm api:db:bootstrap-roles
```

- `packages/database/prisma/role-grants/bootstrap-roles.sql`을 master user(`BOOTSTRAP_DATABASE_URL`)로 한 transaction에서
  실행한다. 다시 실행하면 이미 있는 role·user·membership은 그대로 두고 role 속성(NOLOGIN/LOGIN, CONNECTION LIMIT)과
  user별 설정을 위 표 값으로 맞춘다.
- `DB_READONLY_OPERATOR_ALIASES`(쉼표로 나눈 `[a-z0-9_]` 별칭)마다 `dormduri_ro_<별칭>`을 만든다.
- `DB_BOOTSTRAP_SCHEMA`(default `public`)는 `migration_owner`가 객체를 만들 schema다.
- `pgaudit` extension이 없으면 실패한다. `DB_BOOTSTRAP_PGAUDIT=off`는 pgaudit가 없는 일회용 rehearsal
  PostgreSQL에서만 쓴다.

### Migration deploy

```bash
pnpm api:db:deploy:migrate
```

- 내부적으로 `MIGRATION_DATABASE_URL`을 Prisma CLI의 `DIRECT_URL`과 `DATABASE_URL`로 주입한다.
- `packages/database`에서 `prisma migrate deploy --schema prisma/schema.prisma`만 실행한다.
- Production deploy path에서 `prisma db push`, development migration, 개발·test seed(`apps/api/prisma/seed.js`·fixture)를
  실행하지 않는다. 운영 reference data는 아래 "Reference data"의 `reference` 단계만 적용한다.

### Reference data

```bash
node apps/api/prisma/seeds/reference/export-sql.js --out <reference-seed.sql>
MIGRATION_DATABASE_URL='postgresql://...' sh infra/database/apply-reference-seed.sh --file <reference-seed.sql>
```

- 대상 표: `CampusMaster`·`Dormitory`·`CollegeMaster`·`ModerationTerm`(`REFERENCE` 행). 값과 SQL의 원천은 로컬 seed와 같은
  `apps/api/prisma/seeds/reference/`이고 단과대는 `packages/profile/contract` catalog다(책임과 의미는
  [Product reference data seeding](../../apps/api/prisma/seeds/reference/README.md)). 저장소에는 SQL을 두지 않는다.
- `export-sql.js`는 seed 함수를 기록용 client로 돌려 query와 값을 `PREPARE`·`EXECUTE` 문으로 옮긴다. API Dockerfile의
  `reference-seed` stage가 build 때 만들어 migrate image의 `/app/reference-seed/reference-seed.sql`에 싣는다. 같은 commit의
  migration과 한 image에 있으므로 schema와 seed가 어긋나지 않는다.
- `apply-reference-seed.sh`는 migration credential(`dormduri_migrator`, 표 소유자 `migration_owner`)로 psql
  `--single-transaction`에서 적용한다. TLS는 다른 script와 같은 형식 C다. runtime role(`app_runtime` 등)로는 돌리지 않는다.
- 모든 문은 reference code·`referenceKey`로 upsert하고, reference에서 빠진 생활관·단과대·`REFERENCE` term은 지우지 않고
  비활성으로 둔다. 운영자가 더한 `OPERATIONS` term은 바꾸지 않고, 그 term이 manifest 항목과 정규화 term·category·matchMode·
  surface가 같으면 그 항목을 넣지 않는다([Community safety](../../docs/policies/community-safety.md)). advisory lock으로 로컬 seed와
  동시 실행을 막는다.
- 개발·test seed(`apps/api/prisma/seed.js`의 시즌·사용자·FAQ·법적 문서 판, fixture)는 싣지 않는다. 운영 법적 문서 판은
  백오피스 가져오기·승인으로만 생긴다([Legal basis](../../docs/policies/legal-basis.md)).
- 옛 묶음을 `deploy`로 다시 올리면 그 image의 reference SQL이 다시 적용된다(그 묶음 catalog에 없는 code는 비활성). 뒤 단계에서
  멈춰도 이 단계의 commit은 남으므로 지금 묶음을 다시 `deploy`해 맞춘다. 이 단계 전에 build한 migrate image에는 SQL이 없어
  deploy document가 확인한 뒤 건너뛰고 `MIGRATE step=reference skipped image-without-reference-data`를 남긴다.
- 운영 one-off는 API 배포 document의 `reference` 단계다. rollback은 이 단계를 다시 돌지 않으며 이미 넣은 reference 행을 되돌리지
  않는다(지운 code는 비활성 행으로 남아 이전 image도 읽을 수 있다).

### Role grant apply

```bash
pnpm api:db:deploy:role-grants
```

`role-grant-inputs.sql`을 실행하고 `role-grant-matrix.csv`·`column-classes.csv`를 psql `\copy`로 적재한 뒤
`database-defaults.sql`과 `apply-role-grants.sql`을 `psql -v ON_ERROR_STOP=1 --single-transaction`으로 같은
migration credential에 적용한다. `DB_GRANT_SCHEMA`(default `public`, identifier-like 값만)로 대상 schema를 바꾼다.
Role 이름은 바꾸지 않는다. Group role이 없으면 실패하므로 먼저 bootstrap한다.

### Role grant smoke

```bash
pnpm api:db:deploy:smoke
```

Smoke는 읽기 전용이다(`default_transaction_read_only = on`). 다음을 확인한다.

- 세 app URL이 각자 LOGIN user로 접속하고, 허용 table 하나는 읽고 거부 table 하나는 `permission denied`다.
- migration URL은 `DB_EXPECTED_TABLE_OWNER`(default `migration_owner`)로 동작한다.
- schema의 모든 table·열에 대해 PUBLIC, group role 여섯, 세 LOGIN user의 table 권한 여덟 가지(PostgreSQL 17+의
  `MAINTAIN` 포함)와 열 권한 네 가지가 grant 표와 같다. 감사 table의 append-only와 `_prisma_migrations` 권한도 이
  비교에 든다.
- LOGIN user는 자기 group만 상속하고 superuser·CREATEROLE·CREATEDB·BYPASSRLS가 없다.
- 모든 객체의 소유자, app role의 schema·database CREATE 없음, `migration_owner` default privilege(PUBLIC 함수 실행
  없음, 어느 role에도 자동 부여 없음).

사람 조회 user처럼 host에 credential을 두지 않는 LOGIN user도 group 하나의 직접 member이면 같은 table·열 비교에 들어간다
(권한은 role 이름으로 계산하므로 credential이 필요 없다). 그래서 predefined role(`pg_read_all_data` 등)이나 표 밖 role을
거친 권한도 걸린다. group 둘 이상의 직접 member, superuser·CREATEROLE·CREATEDB·BYPASSRLS, group을 거치지 않은 직접
grant(table·열)는 migration 연결의 구조 검사가 거부한다.

### Restore drill smoke

```bash
pnpm api:db:restore-drill:smoke
```

Restore drill smoke는 migration 연결로 PostgreSQL major(기본 18), 마지막 적용 migration(저장소
`packages/database/prisma/migrations`의 마지막 디렉터리와 같아야 함), `pgaudit` extension과 preload를 먼저 본 뒤
`RESTORE_DRILL_*` credential을 기존 role grant smoke의 `MIGRATION_DATABASE_URL`, `DATABASE_URL`,
`RETENTION_WORKER_DATABASE_URL`로 매핑해 재사용한다. 이 smoke는 temporary restored DB에서
실행하며 production source DB를 수정하지 않는다. 실제 실행 전에는 `infra/database/runbooks/backup-restore.md`에
따라 restore source와 cleanup evidence를 준비한다. Production drill은 user host에서 배포한 migrate image의 `restore-drill`
명령으로 부른다. 그 명령이 host role이 쓴 secret 파일 셋을 읽고, URL 셋의 host가 `RESTORE_DRILL_EXPECTED_HOST`(복원 endpoint)이며
`RESTORE_DRILL_SOURCE_HOST`(원본 endpoint)와 다른지 본 뒤 아래 이름으로 넘긴다(`apps/api/docker/migrate-entrypoint.sh`).

Required env for real smoke:

- `RESTORE_DRILL_MIGRATION_DATABASE_URL`
- `RESTORE_DRILL_DATABASE_URL`
- `RESTORE_DRILL_RETENTION_WORKER_DATABASE_URL`

Secret value는 출력하지 않고 env key name과 pass/fail status만 남긴다.

## 새 role 추가

별도 worker·지표 읽기처럼 새 용도가 생기면 같은 구조로 더한다. 백오피스 API의 role 둘(`backoffice_runtime`·`backoffice_retention`)이 첫 사례다.

1. `bootstrap-roles.sql`에 group role(NOLOGIN)·LOGIN user·membership·`ALTER ROLE … SET`(사람 user면
   `pgaudit.log = 'all'`) 줄을 더하고 master user가 bootstrap을 다시 실행한다(이미 있는 것은 건너뜀).
2. `role-grant-matrix.csv`에 그 role의 행을 table마다 더한다. 근거는 production 호출부다. 관리 role이면
   `role-grant-inputs.sql`의 관리 role 목록과 test의 목록에도 더한다.
3. 아래 connection budget을 다시 계산하고 CONNECTION LIMIT을 정한다.
4. smoke가 그 LOGIN user(또는 host에 credential이 없으면 group role)로 표 전체를 확인한다.
5. env·secret 위치를 그 서비스 owner가 정한다.

## 권한 내역과 break-glass

사람 DB 계정의 권한 부여·변경·말소 내역은 3년, break-glass 사용은 그때마다 전용 운영 GitHub 이슈
(`DB 사람 계정 권한 내역·break-glass 기록`, 닫지 않음)의 댓글로 남긴다. pgAudit log는 이 기록을 대신하지 않는다.

- 권한 내역: 날짜(UTC), 대상 LOGIN user 종류와 운영자 별칭, 부여·변경·말소한 role, 승인자, 적용한 bootstrap·grant
  SQL의 commit. 처음 bootstrap이 만든 master·사람 조회 user가 첫 기록이다.
- break-glass: 시각(UTC), 이유, 쓴 LOGIN user 종류, 비밀번호 교체 여부. master는 쓴 뒤 비밀번호를 교체한다.
- 회원이 가입 경로의 처리를 멈춰 달라고 하면 Owner가 break-glass로 그 회원의 `SignupAttribution` 행을 지운다. 이 행은 가입할 때만
  생겨서 다시 생기지 않는다. 이 표를 모르는 앞 판 API로 되돌린 동안 탈퇴한 회원의 행도 같은 방법으로 지운다. 새 판이 돌아오면 파기 작업이
  남은 행을 지운다([data-retention.md](../../docs/policies/data-retention.md)). 이런 요청이 한 해에 셋을 넘으면 백오피스 기능을 다시 견준다.
- 회원이 접속·탈퇴·신고·차단 같은 기록을 이용 통계에 쓰지 말아 달라고 하면 Owner가 break-glass로 그 회원의 `UserAccount.uncountedAt`에 그때 시각을
  적고 가입 경로 행도 지운다. 그 뒤에 세는 수에서 빠지고, 이미 센 합계는 회원을 가리키는 값이 없어 그대로 둔다.
- 두 기록 모두 식별자·query 내용·데이터 값·비밀번호를 적지 않는다.

## Dry-run

DB 접속 없이 script shape와 required env boundary만 확인할 수 있다.

```bash
BOOTSTRAP_DATABASE_URL='postgresql://redacted@example/db' pnpm --dir apps/api db:bootstrap-roles -- --dry-run
MIGRATION_DATABASE_URL='postgresql://redacted@example/db' pnpm --dir apps/api db:deploy:migrate -- --dry-run
MIGRATION_DATABASE_URL='postgresql://redacted@example/db' pnpm --dir apps/api db:deploy:role-grants -- --dry-run
pnpm --dir apps/api db:deploy:smoke -- --dry-run
pnpm --dir apps/api db:restore-drill:smoke -- --dry-run
```

Dry-run output도 secret value를 출력하지 않는다.

## RDS SSL / CA bundle

RDS parameter group의 `rds.force_ssl = 1`이 평문 연결을 거부하고, 모든 client가 서버 인증서와 host 이름을 검증한다.

- CA: API·migrate image와 백오피스 API image(`apps/backoffice-api/docker/Dockerfile`의 같은 `rds-ca` stage)가 AWS RDS 서울 regional CA 묶음(`ap-northeast-2-bundle.pem`)에서 꺼낸 단일 루트를 `/etc/dormduri/rds-ca/root.pem`(0444)에 둔다.
  `apps/api/docker/Dockerfile`의 `rds-ca` stage가 묶음을 받아 `apps/api/docker/rds-ca-bundle.sha256`(묶음과 꺼낸
  루트)으로 대조하므로 묶음이 바뀌면 build가 멈춘다. CA 파일은 repo에 넣지 않는다. 여러 인증서 묶음은 Prisma CLI가
  읽지 못해 단일 루트를 쓴다.
- Secret에 저장하는 URL 형식:

  | 연결                                                                                                              | client                              | TLS 인자                                                                 |
  | ----------------------------------------------------------------------------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------ |
  | runtime 셋(`DATABASE_URL`, `RETENTION_*`)                                                                         | `@prisma/adapter-pg`(node-postgres) | `sslmode=verify-full&sslrootcert=/etc/dormduri/rds-ca/root.pem`          |
  | 백오피스 셋(`BACKOFFICE_DATABASE_URL`, `BACKOFFICE_RETENTION_DATABASE_URL`, `BACKOFFICE_DISCLOSURE_DATABASE_URL`) | `@prisma/adapter-pg`(node-postgres) | runtime 셋과 같음                                                        |
  | migration(`MIGRATION_DATABASE_URL`)                                                                               | Prisma CLI(`migrate deploy`)        | `sslmode=require&sslcert=/etc/dormduri/rds-ca/root.pem&sslaccept=strict` |
  | `infra/database/*.sh`의 psql(위 두 URL을 그대로 받음)                                                             | libpq(`infra/database/psql-tls.sh`) | URL의 TLS 인자를 떼고 `PGSSLMODE=verify-full`·`PGSSLROOTCERT`로 준다     |

- Prisma CLI는 `sslmode=verify-full&sslrootcert`로는 서버 인증서를 검증하지 않았다(잘못된 CA·다른 host에도 붙음).
  migration URL의 형식에서 Prisma는 `sslcert`를 신뢰할 CA로 읽고 `sslaccept=strict`로 인증서와 이름을 검증한다. libpq는
  `sslcert`를 client 인증서로 읽으므로 psql에는 `psql-tls.sh`가 형식을 바꿔 준다.
- `psql-tls.sh`는 검증하지 않는 설정(CA 없는 `require`·`prefer`, `strict`가 아닌 `sslaccept`, client key)을 psql 실행
  전에 exit 64로 거부하고, libpq가 모르는 Prisma 전용 인자(`schema` 등)를 뗀다. CA 없는 `sslmode=require`는 쓰지 않는다.
  TLS 인자가 없는 URL(local·CI)은 호출자 libpq env 그대로 넘기지만, migrate image entrypoint(운영 one-off)는 secret을 읽을 때
  세 URL이 위 표의 검증 형식인지 보고(migration은 형식 B만) 아니면 어느 client도 부르지 않고 exit 64로 끝난다.
- 노트북에서 SSM 포트 포워딩으로 붙을 때는 URL host를 RDS endpoint 그대로 두고 연결 주소만 바꾼다(psql은 libpq
  `hostaddr=127.0.0.1`, Prisma CLI는 Linux container의 `--add-host <endpoint>:host-gateway`). 이름 검증이 endpoint로
  이루어진다.

## Connection budget

Pool은 Prisma role마다 따로다(#238).

| 접속                                     | pool max  | Env key                                                                                 |
| ---------------------------------------- | --------- | --------------------------------------------------------------------------------------- |
| 사용자 API runtime / LISTEN / worker     | 6 / 1 / 3 | `DATABASE_POOL_MAX` / 고정 1(실시간 LISTEN 연결) / `RETENTION_WORKER_DATABASE_POOL_MAX` |
| 백오피스 API runtime / 정리 / disclosure | 5 / 1 / 1 | `BACKOFFICE_DATABASE_POOL_MAX` / `BACKOFFICE_RETENTION_DATABASE_POOL_MAX` / 고정 1      |
| migration(one-off)                       | 2         | —                                                                                       |
| 사람 조회                                | 3         | —                                                                                       |

규칙: 배포하는 동안 옛·새 container가 함께 떠 있으므로 서비스 pool 합을 2배로 센다(사용자 API는 새 API를 띄운 때부터 옛 API를
멈출 때까지 1분 안팎).

```txt
(사용자 API 10 + 백오피스 7) × 2 + migration 2 + 사람 3 + RDS 예약 연결 5 ≤ max_connections × 0.6
```

Target(RDS PostgreSQL 18, `db.t4g.micro`)은 `max_connections` 78, 예약 연결 5(`superuser_reserved_connections` 3 +
`reserved_connections` 2)다(2026-11-09 실측, #238). 합은 44이고 상한은 46.8이다(사용자 API는 봉투를 열지 않아 disclosure pool 1을 뺐다). 사용자 API runtime pool이 10이면 합이
52라 넘치므로 instance class는 그대로 두고 runtime pool을 7로 줄였다(Owner 결정, 2026-11-09). 실시간 LISTEN
연결 하나가 runtime user에 더해질 때 runtime pool을 6으로 줄여 사용자 API 합 10과 이 식을 그대로 두었다(Owner 결정,
2026-12-14, #1180).

`× 0.6`은 계획 상한이고 경보 기준이 아니다. CloudWatch `DatabaseConnections` 경보는 `max_connections × 0.8`(78이면
62)이다(`infra/aws/rds-setup-checklist.md` Alarms 절). 계획 합과 경보 사이가 순간 증가·사람 break-glass·RDS 관리
연결의 여유다. 경보가 울리면 실제 연결이 계획을 넘은 것이므로 pool과 class를 다시 본다. Class나 parameter group을
바꾸면 `SHOW max_connections`와 두 예약 값을 다시 읽어 이 식과 경보 기준을 함께 고친다.

## 유지보수

분기 점검은 restore drill과 같은 날 한다. 결과는 식별자 없이 restore drill evidence에 남긴다.
restore drill에는 복원본에서 restore replay one-off를 한 번 돌리는 연습이 들어간다([backup-restore.md](./runbooks/backup-restore.md)
Procedure 14).

- autovacuum: 삭제·갱신이 잦은 table(outbox 3개, auth 정리 5개, `ArchiveJob`·`RetentionAccessLog`·
  `DataDisposalRecord`)의 `pg_stat_user_tables` dead tuple 비율과 마지막 autovacuum 시각을 본다. 사용자 API가 같은 값을
  15분마다 `api_db_table_*` gauge로 낸다(`table` label은 소문자 table 이름, `apps/api/src/platform/database/README.md`). 백오피스 API는
  관리자 기록 정리 작업이 지우거나 고치는 관리자 table 여덟(`AdminAuditEvent`·`AdminRoleAssignment`·`AdminApprovalRequest`·
  `AdminAccount`·`AdminSession`·`AdminWebAuthnChallenge`·`AdminInvitation`·`AdminPasswordReset`)의 같은 값을 15분마다 `backoffice_db_table_*` gauge로
  낸다(`table` label은 PostgreSQL이 저장한 table 이름, `apps/backoffice-api/src/platform/observability/backoffice-table-stats.ts`). dead tuple이 live의
  20%를 넘는 상태가 하루 넘게 이어지는 table만 table별 storage parameter(낮은 `autovacuum_vacuum_scale_factor`)를
  migration으로 둔다.
- bloat: 위 table의 `pg_total_relation_size`와 live 행 수 추세를 본다. 크기가 live 추정의 2배를 넘으면
  `REINDEX CONCURRENTLY`·`VACUUM` 계획을 세운다. `VACUUM FULL`은 잠금 때문에 쓰지 않는다.
- index: 통계 초기화 뒤 한 분기 넘게 `idx_scan = 0`인 index는 제거 후보로 기록하고, 지우는 일은 migration PR이 한다.
- 통계: autovacuum analyze가 기본이다. 큰 data migration 뒤에는 그 table에 `ANALYZE`를 실행한다.
- `pg_stat_statements`: `total_exec_time` 상위 query를 기록한다.

월 1회 파기 확인: 개인정보 보호책임자가 자기 사람 조회 user로 지난달 파기 기록(`DataDisposalRecord`의 작업·파기일·지운 건수·가장 이른
기준 시각)을 읽고 retention 기한 지남·실패 경보와 함께 본다([data-retention.md](../../docs/policies/data-retention.md) `DR-R23`).
기록이 빠진 작업이나 기한 지남이 남은 작업은 원인을 찾는다.

## Rollback / restore

Prisma migration은 production에서 자동 down migration으로 되돌리지 않는다. 판단 순서는 다음과 같다.

1. migration 단계가 실패했으면 rollout하지 않았으므로 이전 container가 그대로다. forward-fix한다(위 실패 처리).
2. rollout 뒤 실패면 application image를 이전 digest로 rollback한다. migration은 되돌리지 않는다.
3. 데이터가 망가졌을 때만 migration 시작 시각으로 RDS PITR restore한다.
4. restored DB에서 migration baseline, role grant smoke, `/health/ready` smoke를 재검증한다.
5. 트래픽을 열기 전에 복원 시점 뒤의 탈퇴와 파기를 다시 적용한다([backup-restore.md](./runbooks/backup-restore.md) 운영을 복원본으로
   바꿀 때).

Backup/restore drill은 `infra/database/runbooks/backup-restore.md` 기준으로 수행하고, RDS setup baseline은
`infra/aws/rds-setup-checklist.md` 기준으로 확인한다. Restore drill evidence 없이 production ready로 표시하지 않는다.

## Verification

```bash
pnpm --dir apps/api exec vitest run --config ./vitest.config.unit.ts --maxWorkers=50% \
  test/operations/database/role-grant-matrix.spec.ts \
  test/operations/database/column-classes.spec.ts \
  test/operations/database/migration-baseline.spec.ts
pnpm --dir infra exec vitest run --project database
pnpm --dir apps/api exec vitest run --config ./vitest.config.integration.ts \
  test/integration/platform/database-role-grants.integration.spec.ts
sh -n infra/database/*.sh
node infra/tooling/scripts/check/validate-shell-db.mjs
git diff --check
```

`database-role-grants.integration.spec.ts`는 일회용 PostgreSQL에서 bootstrap → `dormduri_migrator`의
`migrate deploy` → grant → LOGIN user별 smoke를 production 순서로 한 번 돌리고, 표 밖 권한·표에 없는 table·
분류되지 않은 열이 실패하는지 본다. 마지막 case는 build 때 만드는 reference seed SQL을 migrator로 두 번 적용해 행 수가 그대로이고
runtime role이 활성 단과대를 읽는지 본다. API integration 전체도 role마다 다른 LOGIN user로 접속하는 mode에서 돈다
(`apps/api/test/integration/_support/integration-db-roles.ts`).
