# apps/backoffice-api

백오피스 관리자 화면(BFF)이 부르는 NestJS API다. 관리자 계정·로그인·session·권한·승인 요청·감사, 관리자 기록 정리
작업, 공개 법적 문서의 초안·게시·철회 승인, 공지 작성·게시, 문의 처리, FAQ 편집·게시, 회원 의견의 건수와 글, 제품 분석 보고서와 홍보 링크, 회원 찾기·상세와 접속 끝내기·정보 변경 기회 열기, 신고 검토와 결정, 회원별 제재 이력과 신고 없는 조치·취소·변경·복원, 이용이 제한된 회원의 탈퇴 요청, 조치에 대한 이의의 최종 결정, 제한 보존 개인정보(RRPD)의 찾기·열람 승인·한 번
열기·보존 걸기와 풀기, 운영 요약·처리 대기 지표를 소유한다. 운영자 접근 규칙의 원본은 [운영자 접근 정책](../../docs/policies/operator-access.md)(`OA-R*`)이고, 이
문서는 그 규칙을 code에서 어디가 지키는지와 실행·test 방법을 설명한다.

## 1. 경계

- 사용자 API(`apps/api`)와 같은 DB(`@repo/database`)를 쓰지만 code를 import하지 않는다(ESLint `no-restricted-imports`가
  막는다). 둘이 함께 쓰는 server code는 domain data-access library(`packages/<domain>/data-access`, `@repo/<domain>-data-access`)에
  둔다. 여러 domain을 묶는 운영자 조치는 이 API의 command가 한 transaction에서 ① 감사 행 ② domain 함수 ③ 다른 domain writer 순서로
  조립하고 library는 이 API code를 import하지 않는다([BE 결정 `be.domain.owner-unit/backoffice`](../../docs/architecture/decisions/be.md#bedomainowner-unitbackoffice),
  의존 표와 검사는 [infra 결정 `infra.arch.code-unit`](../../docs/architecture/decisions/infra.md#infraarchcode-unit)). 계약은 `@repo/shared/backoffice`다.
- DB에는 LOGIN user 셋으로 접속한다. API 요청은 `dormduri_backoffice`(`backoffice_runtime`), 정리 작업은
  `dormduri_backoffice_retention`(`backoffice_retention`), 제한 보존 개인정보(RRPD) 열람·보존은
  `dormduri_backoffice_disclosure`(`retention_disclosure`)다. 사용자 table은 이 API의 production 호출부가 쓰는 table·열·행동만
  `backoffice_runtime`에 grant 행으로 더하고, RRPD table에는 앞의 둘 다 권한이 없다. Disclosure 연결은
  RRPD를 읽고 열람 기록과 보존 걸기·풀기 열만 쓰며 관리자 table과 사용자 table 권한이 없다. 관리자 table 밖 `backoffice_runtime` 권한은 공개
  법적 문서의 초안·판 table(판은 철회 시각만 고침, §8), 공지 table(§9), 문의 처리(§10), 회원 조회와 운영 조치(§11), FAQ table 둘(§13), 금칙어 사전과 닉네임 검토 기록(§14), 신고 검토와 결정(§15), 신고 없는 조치(§16), 이의 결정(§17), 회원 의견의 기간·건수·글(§18), 제품 분석 합계와 홍보 링크(§19)와 그렇게 더한 행이다([grant 표](../../infra/database/README.md#grant-표)). 운영
  요약은 `SupportTicket`의 상태·시각·분류 열과 `ReportCase`(`status`·`riskTier`·`receivedAt`) 열만 읽는다.
- 관리자 감사(`AdminAuditEvent`)는 이 API만 추가한다. `backoffice_runtime`은 `occurredAt` 열에 INSERT 권한이 없어 감사 시각은
  늘 DB 시계다. 감사 행은 그 행동과 같은 transaction에서 쓰므로 감사 기록이 실패하면 행동도 rollback된다(`OA-R7`).
- 화면(`apps/backoffice-web`)은 이 API가 준 session token을 `dormduri_bo_session` cookie에 두고 `Authorization: Bearer`로
  넘긴다. CSRF·Origin 대조와 cookie 속성은 BFF가 소유한다. 이 API는 SSM 포트 포워딩 안의 BFF만 부른다.

## 2. 모듈

`src/`의 module은 업무 context로 묶이고 context는 한 방향 층이다. 구조 결정은
[BE 결정 기록 `be.domain.owner-unit/backoffice`](../../docs/architecture/decisions/be.md#bedomainowner-unitbackoffice)이고, module 소속·공개 entry·좁은 금지의 값은
[`context-manifest.json`](./context-manifest.json)이 소유한다. 판정은 unit lane의 `test/architecture/contexts/context-graph.spec.ts`가 한다. 이름이 `policy.ts`로 끝나는 파일은 DB와 Nest를 쓰지 않으며, 옆의 `policy-purity.spec.ts`가 import를 검사한다. 검사하는 범위는 [BE 결정 기록 `be.arch.pure-policy`](../../docs/architecture/decisions/be.md#bearchpure-policy)가 적는다.

```text
platform ← operator ← compliance ← moderation ← user ← engagement ← safety ← operations ← app
```

- 위 context는 아래 context의 공개 entry만 import하고, 아래 context는 위 context를 import하지 않는다. 위반을 적어 두는 기준선 파일은 없다. 위반은 모두 실패다.
- 다른 context의 파일은 `#<context>/<module>/….js`로, 같은 context 안은 상대 경로로 적는다. 적는 방법과 `#…`를 푸는 조건, 새 파일·module을 더하는
  순서는 [사용자 API README 9절](../api/README.md#9-모듈-경계)과 같고 명령만 `pnpm --dir apps/backoffice-api context:specifiers`다. 이 명령이 import 줄과
  `package.json`의 `imports`를 manifest대로 고친다.
- operator 안의 순서는 `audit` ← `access-control/roles`·`access-control/permissions.ts` ← `admin-identity` ← `access-control`이다. route 접근 규칙
  decorator는 `platform/security/route-access.ts`에 있어 모든 module의 controller가 쓴다.
- 승인 정책과 역할 store는 승인 요청이 있는 `legal`·`retention`만 쓴다. 재인증이 유효한지 보는 순수 함수(`admin-identity/session/session-policy.ts`)는
  조치를 결정하는 `reports`·`sanctions`·`appeals`만 쓴다.
- safety 안의 순서는 `sanctions` ← `reports` ← `appeals`다. `reports`와 `appeals`는 `sanctions`의 조치 읽기·결정 함수를 쓴다.
- `support`의 글 읽기와 상태 규칙은 `appeals`만, 개인정보 요청 기한 계산(`support/privacy-request-deadline.ts`)은 `appeals`와 `operations`만 import할 수 있다.
  `operations`는 그 계산과 `platform`만 쓴다. `retention`은 어느 module도 import하지 않는다.
- app 층은 `src/app`의 조립 root(`app.module.ts`·`app.factory.ts`)이고 그 위에 진입 파일 `main.ts`와 `cli/`가 있다. 둘은 모든 context를 조립한다. 진입 파일의 경로는
  배포 document가 부르므로 옮기지 않는다.

| 모듈                                                | 책임                                                                                                                                                                              |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app`                                           | 조립 root. 모든 context의 module을 묶는 `BackofficeAppModule`과 HTTP app을 만드는 `app.factory.ts`                                                                                |
| `src/platform`                                      | 설정·시계·Prisma client 셋·DB 접속 smoke·조회 비밀 확인·HTTP 오류 형식·log 가림·metric                                                                                            |
| `src/operator/audit`                                | 감사 기록(`AdminAuditWriter`)·조회·점검 기록과 관리자 기록 정리 작업(`retention/`)                                                                                                |
| `src/operator/access-control/roles`                 | 역할 부여·회수 행(`RoleAssignmentStore`). 초대 등록의 bootstrap 부여와 승인 결과가 같은 store를 쓴다                                                                              |
| `src/operator/admin-identity`                       | 비밀번호·passkey·TOTP·복구 code, 로그인·잠금, session·재인증, 비밀번호 변경·재설정 code(`password/`), 초대·등록·비활성화, `bootstrap-owner`와 앱 밖 owner 명령(`owner-recovery/`) |
| `src/operator/access-control`                       | 권한 상수와 역할 묶음, 전역 guard, 승인 요청과 직무 분리                                                                                                                          |
| `src/compliance/legal`                              | 공개 법적 문서 초안·가져오기·게시와 철회 요청·결정 검사(§8)                                                                                                                       |
| `src/engagement/notices`                            | 공지의 초안·예약·게시·수정·내림(§9)                                                                                                                                               |
| `src/engagement/support`                            | 문의 목록·상세·답변·해결·닫기(§10)                                                                                                                                                |
| `src/user/users`                                    | 회원 찾기·상세, 코드 메일 조회, 접속 모두 끝내기, 정보 변경 기회 열기, 인증 사건 목록·집계(§11)                                                                                   |
| `src/compliance/retention`                          | 제한 보존 개인정보(RRPD)의 대상 찾기, 열람·보존 요청과 결정, 한 번 열기, 보존 반영과 목록, 거부·실패의 열람 기록 짝(§12)                                                          |
| `src/engagement/faq`                                | FAQ 목록·초안·게시·게시 중 수정·내림과 문의 수(§13)                                                                                                                               |
| `src/engagement/member-feedback`                    | 회원 의견의 끝난 기간별 건수와 적은 수 합치기, 직접 쓴 글 읽기와 지우기(§18)                                                                                                      |
| `src/engagement/product-metrics`                    | 제품 분석 보고서와 홍보 링크의 목록·만들기·끝내기(§19)                                                                                                                            |
| `src/moderation`                                    | 금칙어 사전의 목록·추가·수정, 닉네임 재검사와 검토 목록(§14)                                                                                                                      |
| `src/safety/reports`                                | 신고 목록·상세·검토 시작·결정, 끝난 정지 풀기와 임시조치 글 삭제 주기 작업(§15)                                                                                                   |
| `src/safety/sanctions`                              | 회원별 제재 이력과 전 계정의 제재 이력, 단계 제안, 신고 없는 조치·취소·변경, 가린 글 복원, 이용이 제한된 회원의 탈퇴 요청(§16)                                                    |
| `src/safety/appeals`                                | 이의 목록·상세, 메일 이의와 결정(§17)                                                                                                                                             |
| `src/operations`                                    | 운영 요약(`GET /operations/overview`), 처리 대기 지표 수집(1분마다), 앱 밖 owner 명령의 감사 행 수(1분마다)와 관리자 table 유지 지표(15분마다), 경보 기준 상수                    |
| `src/platform/health`, `src/platform/observability` | `GET /health/live`·`/health/ready`, `GET /internal/metrics`                                                                                                                       |

## 3. 인증과 session

- 로그인은 두 단계다. `POST /auth/login/password`가 맞으면 5분짜리 1회용 challenge를 주고, `POST /auth/login/passkey`가
  passkey 응답을 확인하면 전체(`FULL`) session을 낸다(`OA-R2`). 같은 challenge로 TOTP(`/auth/login/totp`)나 복구
  code(`/auth/login/recovery-code`)를 내면 `RECOVERY` session이 된다. 이 session은 자기 session 보기, 새 passkey 등록,
  로그아웃만 할 수 있고 권한이 비어 있다. 이 로그인은 `backoffice_security_events_total{event="recovery_login"}`을 올린다.
- 계정이 없거나, 비활성이거나, 잠겼거나, 비밀번호가 틀려도 같은 `authentication_failed`를 준다. 비밀번호와 2단계 인증을
  합쳐 연속 5번 틀리면 15분 잠그고 그 계정의 session을 끝낸다(`OA-R5`). 한 계정의 시도는 계정 행을 잠근 transaction 안에서
  차례로 돌아, 동시에 온 시도도 앞 시도가 남긴 실패 수와 잠금을 본다. 잠금은 `FOR NO KEY UPDATE`라 그 계정을 가리키는
  감사·session 행의 FK 검사는 기다리지 않는다(credential 행을 잡고 감사 행을 쓰는 재인증과 엇갈려도 deadlock이 없다). 로그인 route 전체는 process 안에서 분당 30번으로 막는다.
- Session token은 32 byte 불투명 값이고 DB에는 SHA-256 hash만 둔다. 15분 동안 요청이 없거나 로그인 뒤 8시간이 지나면
  끝나고, 끝난 session은 감사에 한 번 `SESSION_EXPIRED`로 남는다(`OA-R3`). 로그아웃·잠금·비활성화·역할
  회수와 비밀번호 변경·재설정은 바로 끝낸다. 요청마다 마지막 활동 시각을 옮기되, 화면이 스스로 보내는 요청의 route
  (`@RequirePermission(…, { background: true })`)는 옮기지 않는다. 만료 판정과 권한은 다른 route와 같다.
- 재인증(`POST /auth/reauthentication/options` → `POST /auth/reauthentication`)은 passkey로 하고 5분 동안 유효하다.
  승인·거절, 역할 요청, 법적 문서 게시·철회 요청, 공지의 게시·예약 취소·게시 중 수정·내림, FAQ의 게시·게시 중 수정·내림, 금칙어의 추가·수정, 회원의 정보 변경 기회 열기, 보존 정보의 대상 찾기·열람과 보존 요청·취소·열기, 계정 비활성화, TOTP·복구 code 재발급, 비밀번호 변경, 비밀번호 재설정
  code 발급, 로그인한(`FULL`) session의 passkey 추가, 신고 결정과 신고 없는 조치 가운데 이용 정지·영구정지, 제재의 취소·변경(이의의 결정으로 하는 것도 같음), 이용이 제한된 회원의 탈퇴 실행은 재인증을 요구한다(`OA-R4`).
  신고 결정, 신고 없는 조치, 이의 결정은 본문에 따라 갈리므로 route 선언이 아니라 `ReportsService`·`SanctionsService`·`AppealsService`가 확인한다. passkey 추가는 route 선언이 아니라
  `AdminSelfService`가 등록 선택지와 등록에서 각각 확인하고, `RECOVERY` session은 재인증 없이 새 passkey를 등록한다(`OA-R2`).
- WebAuthn은 `@simplewebauthn/server`로 origin `http://localhost:4300`, RP ID `localhost`를 확인하고 user verification을
  요구한다. TOTP(RFC 6238, SHA-1, 30초, 6자리, 앞뒤 1단계)는 직접 구현하며 비밀은 AES-256-GCM(계정 id를 AAD로)으로 저장한다.
  같은 시간 단계의 code는 다시 받지 않는다. 복구 code 10개는 hash로만 두고 한 번씩 쓴다. 비밀번호는 argon2id다.
- 비밀번호 변경(`POST /auth/password`)은 지금 session을 뺀 자기 session을 끝낸다. 재설정은 owner가 다른 활성 계정에 낸 code
  (`POST /accounts/:accountId/password-reset`, `admin:account:password-reset`)를 session 없는 `POST /auth/password-reset`이 받아
  비밀번호를 바꾸고 그 계정의 session을 모두 끝낸다. 이 route는 로그인 route와 같은 분당 상한을 쓰고, 없는·쓰인·만료·취소된 code에 같은
  거절을 준다. code는 15분·1회용이고 `password-reset:` 접두를 붙인 hash만 `AdminPasswordReset`에 둔다. 같은 계정에 새 code를 내거나 계정을
  비활성화하거나 비밀번호를 바꾸면 대기 code를 같은 transaction에서 취소한다. 비밀번호가 바뀌면 옛 비밀번호로 받아 둔 로그인 challenge도 쓸 수
  없다. 비밀번호 교체는 로그인 시도와 같은 계정 행 잠금을 먼저 잡고 로그인은 잠근 뒤 hash를 읽으므로, 둘이 겹쳐도 옛 비밀번호로 연
  로그인은 남지 않는다(`OA-R13`, `src/operator/admin-identity/password`).

## 4. 권한과 직무 분리

- 세부 권한(`admin:<자원>:<행동>`)은 `@repo/shared/backoffice`, 역할 묶음은 `src/operator/access-control/permissions.ts`가 정한다.
  DB에는 계정별 역할 부여(`AdminRoleAssignment`)만 둔다. `admin:restricted:*`(RRPD 열람·반출·hold)는
  `RETENTION_OFFICER` 하나만 갖고 다른 권한은 없다. 그 요청의 승인 권한 `admin:retention:approve`는 owner가 갖는다(`OA-R11`).
- 역할은 owner·`AUDITOR`·`LEGAL_EDITOR`·`LEGAL_APPROVER`·`CONTENT_EDITOR`(공지(§9)·FAQ(§13) 편집·게시)·`SUPPORT_OPERATOR`(문의·신고·이의·
  회원 운영, 운영 요약과 회원 의견의 건수 보기)·`RETENTION_OFFICER`(RRPD 열람·반출·보존 요청)다. `CONTENT_EDITOR`에는 회원 개인정보를 여는 권한(`admin:support:*`·`admin:report:*`·`admin:appeal:*`·
  `admin:user:*`·`admin:moderation:*`·`admin:operations:read`)이 없고 owner는 모든 운영 권한을 갖는다(`OA-R9`, `permissions.spec.ts`). 운영 권한에 route를 붙이는 것은
  그 업무 module이다.
- 회원 개인정보(`column-classes.csv`의 content 열과 회원 메일·닉네임)를 응답에 담는 route는 `TargetViewAudit.open`(`src/operator/audit/target-view-audit.ts`) 안에서
  대상을 읽고, 받은 기록 함수를 응답 전에 부른다. 감사 행(`TARGET_VIEW`, 대상 종류·id, 업무 목적 code)이
  실패하면 읽기도 rollback되고 응답하지 않는다. 같은 운영자의 열람은 한 번에 하나씩 세고, 지난 1시간에 연 서로 다른 대상(대상 id가 없는 행은 하나씩)이 30건을 넘으면 그 뒤 열람마다 commit이 끝난 다음
  `backoffice_security_events_total{event="bulk_target_view"}`가 늘고 경보 `BackofficeBulkTargetView`가 울린다(`OA-R12`). 대상
  종류는 `SUPPORT_TICKET`·`REPORT_CASE`·`USER_ACCOUNT`이고 다른 종류는 그것을 여는 module이 enum과 함께 더한다. RRPD 열람은 `TARGET_VIEW` 대신 자기
  감사 행과 `RetentionAccessLog`로 남고, 같은 1시간 30건 event를 연 대상 수로 센다(§12).
- 전역 guard(`AdminAccessGuard`)는 접근 규칙(`@PublicRoute`·`@SessionRoute`·`@RequirePermission`)이 없는 route를 거부한다.
  모든 route와 규칙은 `test/architecture/route-access-table.spec.ts`의 표와 같아야 한다. 새 route는 규칙과 표 행을 함께 더한다.
- 역할 부여·회수는 승인 요청(`/access/requests`)을 거친다. 이 경로는 역할 요청(`ROLE_GRANT`·`ROLE_REVOKE`)만 내고 결정하며,
  같은 table의 법적 문서 요청은 `/legal/requests`(§8), 보존 정보 열람·보존 요청은 `/retention/requests`(§12)만 다룬다. 결정자는 요청자와 달라야 하고, 승인 권한을 가진 활성 계정이
  요청자 하나뿐일 때만 사유를 적어 자기 요청을 승인할 수 있다(`OA-R9`). 그 수는 결정 때 센다. 승인자는 화면에서 본 내용
  digest를 보내고, 결정은 digest와 대기 상태를 조건으로 한 UPDATE라 한 번만 된다. 요청은 7일 뒤 만료되고, 목록은 기한이
  지난 대기 요청을 결정·취소 시도 전에도 `EXPIRED`로 보인다. 취소는 요청자만 하고 다른 운영자의 요청이면 `permission_denied`다. 기한이 지난 요청의
  승인·거절·취소는 먼저 만료로 닫고, 이미 닫힌 요청의 것과 같이 `conflict`로 답한다. 마지막 승인 계정의 owner 역할 회수와 비활성화는 거부한다. 역할 변경,
  법적 문서(§8), 보존 정보 열람·보존(§12) 가운데 어느 종류든 그 종류의 승인 계정을 요청자 하나만 남기는 비활성화도 거부하고, 그 승인 역할(owner·`LEGAL_APPROVER`)은
  승인 요청으로 먼저 회수한다(owner 역할은 대상 운영자도 결정할 수 있다). DB CHECK가 상태·결정자·자기 승인 표시의 짝을 지킨다.
- 승인 요청 세 종류(역할, 법적 문서, 보존 정보)가 대기를 떠나는 일은 `src/operator/access-control/approval/approval-request-flow.ts` 하나가
  한다. 요청을 읽고, 기한이 지났으면 결정의 transaction을 열기 전에 닫고, 요청자·내용 digest·승인자 수를 본 뒤 조건부 UPDATE와 감사 행을
  쓴다. 그 transaction 안에서 함께 할 일(역할 부여, 판 게시, 초안 상태)과 종류마다 다른 조건은 각 종류의 service가 넘긴다. 새 종류는 자기
  service에서 이 흐름을 부르고, 흐름에 종류를 가르는 분기를 더하지 않는다.
- 감사 목록과 승인 요청 목록은 최신순이고 한 번에 `limit`(최대 100)행이다. 다음 page는 응답 `nextPage`의 마지막 행 시각과
  id(`beforeTime`·`beforeId`)로 받는다. 한 transaction의 감사 행은 시각이 같아 id가 순서를 정한다.
- 첫 owner는 `bootstrap-owner` 명령이 만든다(`OA-R10`). 활성 계정이 하나라도 있으면 거부하고, 15분 동안 한 번 쓰는 등록
  code를 낸다. 그 code로 등록하면 owner 역할 부여가 system actor의 감사 행으로 남는다.

```sh
# SSM Run Command로 백오피스 container 안에서(BACKOFFICE_DATABASE_URL만 필요)
node dist/cli/bootstrap-owner.js --email <owner email> --display-name <이름>
```

- 앱 안의 절차로 풀 수 없을 때는 `owner-recovery` 명령을 쓴다(`OA-R14`). `revoke-owner`는 대상이 활성 owner이고 다른 활성 owner가 남을
  때만 owner 역할을 회수하고 session을 끝낸다. `issue-password-reset`은 대상 밖의 활성 owner가 없을 때만 재설정 code를 낸다. 조건에
  맞지 않으면 아무것도 바꾸지 않고 exit 2와 고정 이유(`no_active_account`·`not_an_owner`·`last_owner`·`another_owner_active`)로
  끝난다. 명령 process는 지표를 내지 않으므로 API가 system 행위자의 그 감사 행 수를 1분마다 gauge
  `backoffice_out_of_band_owner_action_rows`로 내고 경보 `BackofficeOutOfBandOwnerAction`이 그 증가를 본다. 보내는 절차는
  [백오피스 단계 배포](../../infra/release/runbooks/backoffice-stage-deploy.md#앱-밖-owner-명령)에 있다.

```sh
node dist/cli/owner-recovery.js --action <revoke-owner|issue-password-reset> --email <대상 email>
```

## 5. 관리자 기록 정리 작업

`AdminRecordsRetention`이 `dormduri_backoffice_retention`으로 1시간마다(첫 실행은 기동 30초 뒤) 아래 순서로 돈다. 기준
시각은 DB 시계다. 앞 단계가 실패하면 뒤 단계는 그 회차에 돌지 않는다. 단계마다 500행씩 대상 선택과 삭제·익명화를 한
문장으로 하고, 고르는 상태(기준 시각 전·끝남·닫힘·회수됨·감사 행 없는 비활성)는 되돌아가지 않으므로 다시 돌리거나 rollout
때 옛·새 container가 겹쳐 돌아도 결과가 같다. 익명화 UPDATE는 비활성·미익명 조건을 다시 건다.

1. 3년이 지난 감사 행 폐기([DR-R5](../../docs/policies/data-retention.md))
2. 3년 전에 회수됐고 가리키는 감사 행이 없는 역할 부여 폐기
3. 3년 전에 끝났거나(대기인 채 만료 포함) 가리키는 감사 행·역할 부여가 없는 승인 요청 폐기
4. 가리키는 감사 행이 없는 비활성 계정의 email·이름 익명화(행과 id는 남김)
5. 끝난 지 7일이 지난 session, 6. WebAuthn challenge, 7. 초대, 8. 비밀번호 재설정 code 폐기([DR-R6](../../docs/policies/data-retention.md))

단계별 처리 행 수·실패와 마지막 성공 시각은 `backoffice_retention_*` metric으로 낸다. DB 시계를 읽지 못한 회차는 실패
`step="start"`로 센다. Production에서 기본으로 켜지고
`BACKOFFICE_RETENTION_JOB_ENABLED`로 끌 수 있다.

## 6. 환경변수

| 이름                                      | 뜻                                                                                                                   |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `BACKOFFICE_DATABASE_URL`                 | `dormduri_backoffice` 접속 URL(필수)                                                                                 |
| `BACKOFFICE_RETENTION_DATABASE_URL`       | `dormduri_backoffice_retention` 접속 URL(필수, 위와 달라야 함)                                                       |
| `BACKOFFICE_DISCLOSURE_DATABASE_URL`      | `dormduri_backoffice_disclosure` 접속 URL(위 둘과 달라야 함, production 필수)                                        |
| `RETENTION_OPEN_KEYS_JSON`                | 보존 봉투를 여는 용도별 개인키 목록 JSON(production 필수, [만드는 법](../../infra/aws/secrets-manager-checklist.md)) |
| `RETENTION_IDENTITY_HMAC_KEY_BASE64`      | 식별 HMAC key, 사용자 API와 같은 값(production 필수)                                                                 |
| `RETENTION_IDENTITY_HMAC_KEY_VERSION`     | 그 key의 version 이름(production 필수)                                                                               |
| `AUTH_PERSISTENCE_HMAC_SECRET`            | 메일 주소를 찾는 HMAC 비밀, 사용자 API와 같은 값(production 필수, local 기본값 거부)                                 |
| `AUTH_PERSISTENCE_HMAC_KEY_VERSION`       | 그 비밀의 version 이름, 사용자 API와 같은 값(production 필수)                                                        |
| `CODE_REQUEST_BACKSTOP_WINDOW_SECONDS`    | 코드 요청 제한을 세는 창, 기본 600. 사용자 API에 이 env를 두면 여기에도 같은 값을 둔다                               |
| `CODE_REQUEST_BACKSTOP_LIMIT`             | 그 창의 상한, 기본 production 5·그 밖 20. 사용자 API에 이 env를 두면 여기에도 같은 값을 둔다                         |
| `BACKOFFICE_TOTP_ENCRYPTION_KEY`          | TOTP 비밀 암호화 key, base64 32 byte(필수)                                                                           |
| `BACKOFFICE_METRICS_BEARER_TOKEN`         | `/internal/metrics` bearer token, 32자 이상(production 필수)                                                         |
| `BACKOFFICE_API_PORT`                     | 기본 4310                                                                                                            |
| `BACKOFFICE_DATABASE_POOL_MAX`            | 기본 5                                                                                                               |
| `BACKOFFICE_RETENTION_DATABASE_POOL_MAX`  | 기본 1                                                                                                               |
| `BACKOFFICE_RETENTION_JOB_ENABLED`        | 정리 작업 실행 여부(기본: production만)                                                                              |
| `BACKOFFICE_RETENTION_JOB_INTERVAL_MS`    | 기본 3600000                                                                                                         |
| `BACKOFFICE_OPERATIONS_COLLECTOR_ENABLED` | 처리 대기·table 유지 지표 수집 여부(기본: production만)                                                              |
| `BACKOFFICE_LOG_LEVEL`                    | `debug`·`info`·`warn`·`error`, 기본 `info`                                                                           |

Disclosure 설정 넷(접속 URL·개인키 목록·HMAC key·그 version)은 모두 있거나 모두 없어야 하고, 없으면 disclosure client를 만들지
않는다(production은 넷 모두 필수). Production은 저장소에 있는 local HMAC key와 그 version 이름을 거부한다. Disclosure pool은 1로
고정이다.

설정 오류는 값이 아니라 이름만 출력한다. Log는 pino JSON이고 비밀번호·code·token·passkey 응답·email·사유를 key와 문자열
pattern으로 가린다.

## 7. Test

Test를 어느 층에 둘지는 [BE test 기준](../api/test/README.md#be-test-기준)을 따른다.

| 명령(root)                                      | 범위                                                                                                                                                            |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm backoffice-api:check`                     | 준비(shared·Prisma client·TypedSQL build) 뒤 lint와 typecheck                                                                                                   |
| `pnpm backoffice-api:test:prepared`             | unit(`src/**/*.spec.ts`: TOTP RFC 6238 vector, 복구 code, 권한, 직무 분리, session, 정리 순서, log 가림), route 전수 표, context 구조 판정(`test/architecture`) |
| `pnpm backoffice-api:test:integration:prepared` | 실 PostgreSQL integration(`test/integration`)                                                                                                                   |
| `pnpm backoffice-api:build:prepared`            | `nest build`                                                                                                                                                    |

Integration은 global setup이 운영과 같은 `bootstrap-roles.sql`로 group role과 LOGIN user를 만들고, suite마다 새 schema에
migration과 grant 표를 적용한 뒤 앱을 백오피스 LOGIN user로 띄운다. 그래서 모든 query가 운영 권한 아래에서 돈다. Admin URL은
`DORMDURI_BACKOFFICE_INTEGRATION_ADMIN_DATABASE_URL`, 없으면 `DATABASE_URL`이고 loopback이 아니면
`DORMDURI_BACKOFFICE_INTEGRATION_DISPOSABLE_DATABASE=yes`가 있어야 돈다. Passkey는 `test/support/software-authenticator.ts`의
software authenticator(ES256, `none` attestation)가 응답한다. 보존 정보 suite(`retention-disclosure`·`retention-holds`)는 `test/support/retained-data.ts`가 그
실행에서 만든 key로 봉투를 만들어 넣고 disclosure LOGIN user로 연다. CI는 `.github/workflows/ci.yml`의 db profile job이 `backoffice-api` 행으로 이 순서를 돌린다(schema migrate와 준비 뒤 각 target을 Nx task로).

```sh
pnpm db:up
pnpm backoffice-api:prepare
pnpm backoffice-api:test:integration:prepared
```

## 8. 공개 법적 문서

공개 법적 문서의 규칙 원본은 [legal basis](../../docs/policies/legal-basis.md)(`LB-R6`·`LB-R10`·`LB-R11`)이고, 사용자 API의 공개
열람은 [legal README](../api/src/compliance/legal/README.md)가 소유한다. 이 API는 백오피스 쪽의 초안·요청·결정을 맡는다(`src/compliance/legal`).

- 권한: 초안 편집·가져오기·게시와 철회 요청은 `admin:legal:edit`(`LEGAL_EDITOR`), 승인·거절은 `admin:legal:approve`
  (`LEGAL_APPROVER`)다. `OWNER` 역할도 둘을 갖는다. 결정 때 세는 승인 권한 계정은 `LEGAL_APPROVER`나 `OWNER`를 가진 활성
  계정이고, 직무 분리와 1인 예외(재인증·사유·자기 승인 표시·`self_approval` 경보), 승인 계정을 요청자 하나만 남기는 비활성화
  거부(§4)는 역할 요청과 같다(`OA-R9`).
- 초안: `POST /legal/drafts`는 편집기와 JSON 파일(`source`)이 같은 공유 가져오기 schema(`legalDocumentDraftImportSchema`)를
  통과한다. 저장(`PUT`)과 버림은 읽은 판 번호(`revision`)를 조건으로 한 UPDATE이고, 게시 요청이 대기 중인 초안은 저장하지
  않는다. 초안의 `basedOnVersionId`와 미리보기(`GET /legal/drafts/:draftId`)의 바로 앞 판은 제안 시행일 앞의 철회되지 않은 판이고,
  미리보기는 그 판과의 공유 조항 대조표(`compareLegalSections`)도 낸다. 목록은 만든 순서의 최신순이라 page 사이에 저장된 초안도
  빠지지 않는다.
- 요청: 게시 요청 digest는 그 판 번호의 초안 내용 digest(공유 `legalContentDigestInput`의 sha256)이고, 철회 요청 digest는 대상
  판의 digest다. 요청은 7일 뒤 만료된다. 거절·취소된 게시 요청의 초안은 같은 transaction에서, 만료된 요청의 초안은 다음 저장·
  요청·결정·취소 시도 때 편집 중으로 돌아간다. 관리자 기록 정리가 오래 만료된 대기 요청 행을 지운 초안도 다음 저장·요청 때 편집 중으로
  돌아간다. 읽기와 목록 filter는 그 전에도 만료된 요청을 `EXPIRED`, 그 초안을 편집 중으로 본다.
  요청 상세의 검사 결과(`check`)는 아직 결정할 수 있는 요청에만 있고, 닫힌 요청은 대상을 지금 상태로 보인다.
- 결정: 승인은 serializable transaction 안에서 kind마다 advisory lock을 잡고 요청의 조건부 UPDATE, 검사
  (`legal-publication-policy.ts`), 판 INSERT 또는 철회 UPDATE, 초안 상태, 감사 행을 함께 쓴다. 하나라도 실패하면 모두
  rollback이다. Lock을 기다린 승인은 먼저 commit한 승인과의 직렬화 충돌로 새 snapshot에서 다시 실행돼 그 판을 보고 검사한다.
  거절은 lock 없이 요청·초안·감사 행을 함께 쓴다. 검사는 고지 등급별 시행일 하한(공유 상수 `LEGAL_NOTICE_DAYS`, 누구나 가입하게 열기 전에는 둘 다 승인 다음 날, 승인일은 KST), kind의 시행 예정 판 하나, 이전 판 기록과 첫
  게시의 날짜 규칙이다. 중대 판의 개정 안내 메일은 사용자 API가 승인 뒤 보내므로(`LB-R10`) 회원 수를 보지 않고, 재동의 필요 판은 사용자 API 재동의 gate가 동의 전 회원을 막으므로 회원 수를 보지 않는다. 공지 시작·철회
  시각·승인일은 공개 열람과 같은 DB 시계, 요청 만료는 역할 요청과 같은 앱 시계다.
- 철회: 시행 시각 전의 일반·중대 판만이고, 철회 시각이 비어 있을 때만 쓰는 조건부 UPDATE라 한 번만 되며 되돌리는 경로가 없다.
- 관측: `backoffice_legal_decisions_total{kind, notice_class, decision}`(`publish_approved`·`publish_rejected`·
  `withdraw_approved`·`withdraw_rejected`)와 감사 행(대상 종류 `LEGAL_DOCUMENT_DRAFT`·`LEGAL_DOCUMENT_VERSION`)이다.
- 첫 게시 가져오기 파일: `node apps/api/prisma/seed-data/reference/export-legal-import-files.js --out <디렉터리>`가 seed의 판
  목록을 가져오기 JSON으로 쓴다(있는 파일은 덮지 않음). 가져온 초안의 digest는 그 seed 판의 digest와 같다.

## 9. 공지

모든 회원에게 공개하는 공지의 규칙 원본은 [알림함 정책](../../docs/policies/notification-inbox.md)(`NI-R7`~`NI-R10`)이고, 회원이
읽는 길과 회원의 닫기 기록은 [사용자 API notices README](../api/src/engagement/notices/README.md)가 소유한다. 이 API는 공지를 쓴다(`src/engagement/notices`).
운영 절차는 [공지 게시 runbook](../../docs/runbooks/notice-publication.md)이다.

- 권한: 목록과 상세는 `admin:notice:edit`나 `admin:notice:publish`, 초안 만들기·저장·버림은 `admin:notice:edit`, 게시·예약 취소·게시 중
  수정·내림은 `admin:notice:publish`와 재인증이다(`OA-R4`). 두 권한은 `CONTENT_EDITOR`와 `OWNER`가 함께 갖고 승인 요청은 없다. 응답은
  공지를 만든·마지막으로 고친 운영자의 이름을 두 권한 모두에 준다(이메일과 계정 id는 없음).
- 단계: 저장한 상태(`DRAFT`·`PUBLISHED`·`WITHDRAWN`)와 transaction의 DB 시각에서 순수 함수 `noticeStage`(`@repo/shared/backoffice`)가 정한다.
  시작 시각은 게시 구간에 들고 끝 시각은 들지 않아, 회원이 읽는 조건과 같다.

| 단계    | 조건                                                       | 할 수 있는 조치                 |
| ------- | ---------------------------------------------------------- | ------------------------------- |
| 초안    | `DRAFT`                                                    | 저장, 버림, 게시(지금이나 예약) |
| 예약    | `PUBLISHED`, 시작이 지금보다 뒤                            | 예약 취소, 게시 중 수정         |
| 게시 중 | `PUBLISHED`, 시작이 지금이거나 앞, 끝이 없거나 지금보다 뒤 | 게시 중 수정, 내림              |
| 게시 끝 | `PUBLISHED`, 끝이 지금이거나 앞                            | 없음                            |
| 내림    | `WITHDRAWN`                                                | 없음                            |

- 쓰기: 조치마다 한 transaction에서 DB 시각과 공지를 읽어 단계를 보고, 읽은 상태와 판 번호(`revision`)를 조건으로 한 UPDATE나 DELETE와
  감사 행을 함께 쓴다. 단계 밖 조치, 옛 판 번호, 동시에 온 두 쓰기 가운데 진 쪽은 `conflict`이고 감사 행도 남지 않는다. 쓰기마다 판
  번호가 하나 오른다.
- 시각: 게시 요청의 시작이 지금이거나 앞이면(지금 올리려면 비움), 끝이 시작보다 늦지 않으면, 게시 중 수정의 끝이 이미 지났거나 저장된
  시작보다 늦지 않으면 `invalid_request`다. 초안 저장은 지난 시각을 받는다. 게시 중 수정은 시작을 바꾸지 않고, 예약 취소는 그 시작을
  예정 시각으로 남긴 초안으로 되돌린다. DB CHECK가 마지막 방어다.
- 회원 화면 반영: 예약 시작과 게시 끝은 그 시각에, 바로 게시·수정·내림은 길어야 30초 뒤에 보인다(사용자 API cache, `NI-R9`). 이 API는
  사용자 API에 알리지 않는다.
- 목록: 만든 시각의 최신순이라 page 사이에 저장된 공지도 빠지거나 겹치지 않는다. 다음 page는 응답 `pageInfo.nextCursor`로 받고, 읽을 수
  없는 cursor는 `invalid_request`다(§4 목록의 `nextPage`와 다른 모양. 사용자 공지 계약과 같은 cursor schema).
- 감사: `NOTICE_DRAFT_CREATE`·`NOTICE_DRAFT_UPDATE`·`NOTICE_DRAFT_DISCARD`·`NOTICE_PUBLISH`(예약 포함)·`NOTICE_SCHEDULE_CANCEL`·
  `NOTICE_PUBLISHED_UPDATE`·`NOTICE_WITHDRAW`이고 대상은 `GLOBAL_NOTICE`와 공지 id다. metadata는 중요도, 저장 뒤 판 번호, 게시 시작과
  끝만 담고 제목·요약·본문은 담지 않는다(`OA-R7`).
- DB 권한: `GlobalNotice`의 SELECT·INSERT·UPDATE·DELETE다. 회원의 닫기 기록(`NoticeDismissal`)은 읽지도 쓰지도 못하고, 초안을 지울 때 딸린
  행은 FK cascade가 지운다.

## 10. 문의 처리

문의 규칙의 원본은 [지원 정책](../../docs/policies/support-communication.md)(`SC-R1`·`SC-R2`·`SC-R4`)이고, 회원이 쓰는 문의 API와 자동
닫힘·파기는 [사용자 API support README](../api/src/engagement/support/README.md)가, 상태 규칙과 문의를 쓰는 함수는
[`@repo/support-data-access`](../../packages/support/data-access/README.md)가 소유한다. 이 API(`src/engagement/support`)는 운영자의 목록·상세·답변·
해결·닫기를 맡는다.

- 권한: 목록과 상세는 `admin:support:read`, 답변·해결·닫기는 `admin:support:reply`다. 계정이나 권한을 바꾸지 않으므로 재인증은 묻지
  않는다.
- 목록(`GET /support/tickets`): 분류·상태·시각과 이의 종류, 개인정보 요청의 기한만 준다. 제목·내용·요청한 회원은 담지 않아 열람 감사를 쓰지
  않는다. 상태를 고르지 않고 오래 기다린 순, 기다린 시간, 기한을 물으면 끝나지 않은 문의만 준다. `awaitingOperator=true`는 운영자가 답할
  문의(`OPEN`·`WAITING_OPERATOR`)만 주고, 상태나 기한과 함께 물으면 `invalid_request`다. 기한으로 거르면 이미 지난 요청도
  들어간다. 다음 page는 `pageInfo.nextCursor`로 받고, 읽을 수 없거나 다른 정렬에서 받은 cursor는 `invalid_request`다.
- 상세(`GET /support/tickets/:ticketId`): 회원의 글을 주므로 `TargetViewAudit.open` 안에서 읽는다(§4). 업무 목적은
  `SUPPORT_HANDLING`이고 이의 신청이면 `APPEAL_REVIEW`다. 운영자 답변의 이름은 답변이 가리키는 감사 행의 계정에서 읽고, 3년이 지나 감사
  행이 지워졌으면 비어 있다.
- 열어 둔 문의: 화면이 스스로 부르는 route가 둘이고 활동으로 세지 않는다(§3). `GET /support/tickets/:ticketId/state`는 상태와
  `statusChangedAt`만 주어 열람 감사를 쓰지 않는다. 그 시각이 바뀌었을 때 부르는 `GET /support/tickets/:ticketId/latest`는 상세와
  같은 응답이고 열람 행을 남긴다.
- 읽은 뒤 바뀐 문의: 상세와 쓰기 응답이 `statusChangedAt`을 주고, 답변·해결·닫기 요청은 그 값을 `expectedStatusChangedAt`으로 돌려보낸다.
  그 뒤 회원이 글을 썼거나 다른 운영자가 처리했으면 `conflict`다.
- 쓰기: 한 Read Committed transaction에서 감사 행 → library 함수 → 회원 알림 순서로 쓴다. 읽은 상태가 그사이 바뀌었거나 이미 끝난
  문의면 `conflict`이고 아무것도 남지 않는다. 직렬화 재시도로 감싸지 않는다: 다시 읽으면 두 번째 답변이 들어간다.
- 조치에 대한 이의: 회원에게 더 묻는 답변(`WAITING_USER`)만 받고, 다른 답변과 해결·닫기는 `conflict`다. 최종 결정(§17)만 이 이의를 끝낸다.
- 감사: `SUPPORT_TICKET_REPLY`·`SUPPORT_TICKET_RESOLVE`·`SUPPORT_TICKET_CLOSE`이고 대상은 `SUPPORT_TICKET`과 문의 id, metadata는 바꾼
  상태뿐이다. 답변 글은 담지 않는다(`OA-R7`).
- 알림: 답변은 `SUPPORT_TICKET_REPLIED`, 답변 없는 해결·닫기는 `SUPPORT_TICKET_RESOLVED`다. 보낸 이는 운영팀이고 운영자 계정과 글은 담지
  않는다. 같은 transaction이 사용자 API의 알림 dispatcher를 깨운다.
- 지표: 처리 대기 수집기가 끝나지 않은 개인정보 요청의 가장 이른 기한까지 남은 초를 `backoffice_support_privacy_request_due_seconds`로 낸다.
  끝나지 않은 요청이 없으면 내지 않는다.

## 11. 회원 조회와 운영 조치

운영자가 회원을 여는 규칙의 원본은 [운영자 접근 정책](../../docs/policies/operator-access.md) `OA-R12`이고, 회원을 읽고 session을 끝내고 정보 변경 기회를 여는 함수는
[`@repo/account-data-access`](../../packages/account/data-access/README.md)가 소유한다. 이 API(`src/user/users`)는 권한·감사·응답 형식을
맡는다. 읽는 route는 모두 `admin:user:read`, 접속 끝내기는 `admin:user:session-end`, 정보 변경 기회 열기는 `admin:user:academic-grant`와 직전 5분 passkey 재인증(`OA-R4`)이다. 찾기와 상세는 같은 응답을 준다.

- 찾기(`POST /users/lookup`): 학교 메일 전체나 닉네임 전체 가운데 하나와 업무 목적을 본문으로 받는다. 찾는 값이 URL과 접속 log에 남지
  않게 하려고 GET을 쓰지 않는다. 찾은 회원이 없으면 대상 id 없는 열람 행(metadata는 목적·`lookup`·`matches: 0`)을 commit한 뒤
  `not_found`다. 이 행도 1시간 30건에 들어가므로 메일을 하나씩 맞춰 보는 시도도 경보로 보인다. 찾는 값은 감사에 담지 않는다.
- 상세(`GET /users/:userId?purpose=`): 없는 id면 연 것이 없으므로 감사 없이 `not_found`다.
- 코드 메일 조회(`POST /users/code-mail-lookup`): 메일 전체와 업무 목적을 본문으로 받아 그 주소의 최근 7일 코드 요청(100건까지), 메일
  처리 상태, 목적마다 요청 제한까지 남은 수를 준다. 회원이 아닌 주소도 조회된다. 응답이 회원 여부를 말하지 않으므로 요청이 있어도
  대상 id 없이 열람 행 하나(metadata는 목적·`lookup: 'CODE_MAIL'`·`matches`는 요청 수)를 남기고, 이 행도 1시간 30건에 들어간다.
  주소는 사용자 API와 같은 HMAC 값으로 찾는다. 비밀이 다르면 오류 없이 요청이 없는 것처럼 보이므로, 배포가
  `dist/cli/lookup-key-check.js`로 저장된 값 하나와 견준다([단계 배포](../../infra/release/runbooks/backoffice-stage-deploy.md#조회-비밀-확인)).
- 응답: 메일 hash는 앞 8자만 준다. 요청 IP·browser hash와 단과대·출생 연도·성별 값은 DB 권한부터 없다. 탈퇴한 회원은 id·종류·상태·시각만
  준다. `codeMail`은 그 회원의 학교 메일로 읽은 위와 같은 값이고 탈퇴한 회원은 `null`이다. 복구 메일 확인과 이메일 찾기 코드는 회원이
  적은 다른 주소로 기록되므로 여기에 없고, 그 주소로 조회해야 나온다.
- 접속 모두 끝내기(`POST /users/:userId/sessions/end`): 사유 code를 받아 그 회원의 끝나지 않은 session을 모두 끝내고 끝낸 수를 준다. 규칙은
  [인증 정책](../../docs/policies/authentication.md) `AU-R155`다. 감사 행(`USER_SESSIONS_END`, metadata는 사유), session 종료, 보안 사건, 계정 변경
  기록, 열린 실시간 연결을 끊는 신호가 한 Read Committed transaction이다. 끝낼 session이 없어도 0으로 성공하고 기록을 남긴다. 없는 회원은
  `not_found`, 탈퇴한 회원은 `conflict`이고 아무것도 남기지 않는다. 정지된 회원의 session도 끝낸다. 상태는 바꾸지 않으므로 회원은 다시 로그인할 수 있다.
- 정보 변경 기회 열기(`POST /users/:userId/academic-grants`): 종류(`COLLEGE`·`BIRTH_YEAR`·`CAMPUS`·`GENDER`)와 사유 code를 받아 회원이 그 값을 한 번 고칠
  기회를 열고 종류만 돌려준다. 규칙은 [프로필 정책](../../docs/policies/profile-model.md) `PM-R51`·`PM-R52`·`PM-R171`이다. 감사 행(`USER_ACADEMIC_GRANT`, metadata는
  종류와 사유), 남은 기회, 계정 변경 기록이 한 Serializable transaction이다. 없는 회원은 `not_found`, 탈퇴했거나 기회가 이미 있거나 기회 없이도 고칠 수
  있는 회원은 `conflict`이고 아무것도 남기지 않는다. 연 기회를 거두는 기능과 기한은 없고, 회원에게 알림을 보내지 않는다.
- 인증 사건 집계(`GET /users/auth-events/daily`)와 목록(`GET /users/auth-events`): 한국 날짜로 90일까지의 기간을 받는다. 집계는 로그인
  실패·잠금·코드 요청·메일 실패를 날짜·종류·계정 구분마다 세고, 목록은 모든 종류를 새 것부터 준다. 모르는 종류로 거르면 빈 목록이다. 계정
  구분을 정하는 규칙과 한계는 library README가 적는다.
- 가입 흐름(`GET /users/signup-funnel?days=7|30`): 오늘을 넣어 그 날수의 한국 날짜에 가입한 회원과 메일 인증, 첫 로그인까지 간 수다. 가입이
  메일 인증 뒤에만 되므로 지금은 앞의 두 수가 같다.
- 인증 사건과 가입 흐름의 응답에는 회원 id·메일 주소·IP가 없어 열람 감사를 쓰지 않는다.
- 회원 읽기와 감사 행은 한 transaction이고, 감사 행이 잡는 열람 lock을 짧게 하려고 회원을 먼저 읽는다. 감사가 실패하면 응답하지 않는다.

## 12. 보존 정보

탈퇴한 회원의 제한 보존 개인정보(RRPD)를 찾고, 승인을 받아 한 번 열거나 보존을 걸고 푸는 route다. 규칙 원본은
[운영자 접근 정책](../../docs/policies/operator-access.md)(`OA-R11`)과 [보존 정책](../../docs/policies/data-retention.md)(`DR-R5`)이고, 이
API는 `src/compliance/retention`이 한다. 봉투·식별 HMAC·payload parser와 보존을 걸고 푸는 함수는 `@repo/retention-data-access`가 소유한다. 운영 절차는
[열람·보존 runbook](../../docs/runbooks/rrpd-disclosure.md)이다.

- 접속: RRPD는 `retention_disclosure` 연결로만 읽고, 이 연결은 하나뿐이다. 설정(§6)이 없는 환경에서도 route는 있고, 찾기·요청·열기와
  보존 목록은 `internal_error`로 끝나며 아래 timer 둘은 아무 일도 하지 않는다. 승인 요청과 감사는 `backoffice_runtime` 연결로 쓴다. 두 연결은 권한이 다른
  계정이라 한 transaction으로 묶을 수 없다.

| route                                                          | 권한                                                                                                                 | 재인증 |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------ |
| `POST /retention/lookups/identities`·`…/vault-objects`         | `admin:restricted:retained-vault-read`                                                                               | 필요   |
| `GET /retention/requests`·`GET /retention/requests/:requestId` | 위 권한, `admin:restricted:retention-hold`, `admin:retention:approve` 가운데 하나                                    | 없음   |
| `GET /retention/holds`·`GET /retention/holds/:retentionCaseId` | `admin:restricted:retention-hold`나 `admin:retention:approve`                                                        | 없음   |
| `POST /retention/requests`                                     | 위 권한. 반출을 넣으면 `admin:restricted:retained-vault-export`도, 보존 요청이면 `admin:restricted:retention-hold`도 | 필요   |
| `POST /retention/requests/:requestId/approve`·`…/reject`       | `admin:retention:approve`                                                                                            | 필요   |
| `POST /retention/requests/:requestId/cancel`·`…/open`          | `admin:restricted:retained-vault-read`, 요청한 운영자만. 보존 요청의 취소는 `admin:restricted:retention-hold`도      | 필요   |

- 찾기: 탈퇴 회원 email이나 식별 정보 id로 식별 정보를, 식별 정보와 종류나 보관 기록 id로 보관 기록을 찾는다. 암호문 열은 고르지 않고 id·탈퇴나
  보관 시각·종류·보존 기한·풀리지 않은 hold의 사유만 답한다. 찾은 대상마다 감사 `RETENTION_LOOKUP` 행 하나(없으면 대상 없는 행
  하나)를 commit한 뒤에 답한다. 입력 email은 감사·log·URL에 남기지 않는다. 열 수 없는 보관 기록(내용이 없거나 사람 확인으로 넘긴 것)은
  나오지 않고, 식별 정보와 이어지지 않은 보관 기록은 그 id로만 찾는다.
- 요청: 사유 code·근거 문서 번호·한 종류의 대상 id(1000개까지)와, 식별 정보면 열 항목(`EMAIL`·`ORIGINAL_USER_ID`)을 받는다. 자유 문장은 받지
  않는다. 대상이 하나라도 없거나 열 수 없으면(parser가 아직 없는 `CHAT_MESSAGE_SEGMENT` 포함) `invalid_request`이고, 같은 내용의 대기 요청이
  있으면 `conflict`다. 보관 기록의 종류별 수는 요청의 감사 행 metadata(`count_<종류>`)에 남고 목록·상세가 그 값을 보인다. 승인자는
  찾기를 할 수 없어 이 수로 판단한다. 감사 행이 보존 기간 뒤 지워진 요청은 종류별 수가 비어 있다.
- 결정: §4의 승인 규칙을 그대로 쓴다. 1인 예외의 사유는 근거 문서 번호로 갈음하고, 거절 사유는 정한 code다. 요청자는 자기 요청을 거절하지
  못하고 취소한다. 요청한 계정이 활성이 아니면 결정은 `conflict`다.
- 열기: 승인 뒤 24시간 안에 요청한 운영자가 한 번만 연다. 차례는 ① disclosure 연결을 잡고(2초 안에 못 잡으면 승인을 쓰지 않고 끝남) ②
  승인을 쓴 것으로 표시하고(`consumedAt`) 사유 code·대상 종류와 수·반출 여부가 든 감사 `RETENTION_DISCLOSE` 행을 commit한 뒤 ③
  대상을 읽어 풀고 대상마다 `RetentionAccessLog` 행을 commit하고 ④ 답한다. 쓴 승인은 뒤가 실패해도 되돌리지 않는다. 풀지 못한
  대상(그 사이 지워짐, key 없음)은 `unavailable`로 답하고 `DENIED`로 남긴다. 지난 1시간에 연 대상이 30건을 넘으면 `backoffice_security_events_total{event="bulk_target_view"}`가 는다(`OA-R12`).
- 거부와 실패: 감사 행의 metadata `cause`는 `not_requester`·`not_approved`·`already_opened`·`approval_expired`·`request_expired`·
  `open_failed`·`interrupted`다. 이런 행과 거절·취소 행마다 대상 하나에 `RetentionAccessLog` `DENIED` 행 하나가 짝이고, 짝은 응답 전에 한 번 써
  본다. 10분마다 도는 timer가 ⓐ 7일 안에 결정하지 않은 요청, 승인 뒤 24시간 동안 열지 않은 요청, 승인만 쓰고 결과가 없는 열기를 system
  행위자의 행으로 남기고 ⓑ 지난 30일의 행 가운데 짝이 없는 대상을 채운다. Gauge `backoffice_disclosure_missing_records`는 채우지 못한
  대상 수, `backoffice_disclosure_records_last_success_timestamp_seconds`는 남은 것 없이 끝난 마지막 실행 시각이다.
- 보존 요청: 걸기(`RETENTION_HOLD`)는 대상·보존 사유·기한을, 풀기(`RETENTION_HOLD_RELEASE`)는 보존 case와 푸는 사유를 근거 문서 번호와 함께 받는다.
  대상은 모두 있어야 하고, 법적 보존만 기한을 비울 수 있으며 나머지는 3년 안이다. 계속 보존은 case를 가리키는 걸기 요청이고 사유·대상이 같아야 하며
  기한을 줄이지 못한다. 결정을 기다리는 사이 기한이 지난 요청은 승인하지 못한다(`conflict`). 운영자 승인으로 만든 case만 풀거나 계속할 수 있고, 같은
  case에 결정이나 반영을 기다리는 요청이 있으면 `conflict`다. 승인자가 보는 가장 빠른 파기 예정은 요청의 감사 행 metadata에 있다.
- 보존 반영(`HoldExecutions`): 승인을 commit한 뒤 같은 요청 안에서 한 번 해 보고, 남은 것은 10분마다 도는 timer가 잇는다. 승인과 hold는 다른 DB 계정이라 한
  transaction이 아니므로, case를 승인 요청 id로 하나만 만들고 아직 걸지 않은 대상만 50개씩 거는 방법으로 다시 해도 같은 결과가 되게 한다. 풀린 hold는 다시
  걸지 않는다. 끝나면 `consumedAt`을 조건부 UPDATE로 한 번 쓰고 그 쪽만 감사 `RETENTION_HOLD_PLACE`·`RETENTION_HOLD_RELEASE` 행에 반영한 수를 남긴다.
  반영이 실패해도 승인 응답은 성공이고, 실패 감사 행은 요청마다 하나다. 식별 정보에 걸면 그 회원과 이어진 보관 기록까지 건다.
- 보존 반영의 시간: 승인 요청 안에서는 3초 뒤로 새 transaction을 열지 않고 transaction마다 연결 대기 1초·시간 상한 2초를 둬 BFF의 10초 안에 답한다. Gauge
  `backoffice_retention_hold_executions_overdue`는 승인 뒤 30분이 지나도 반영되지 않은 요청 수,
  `backoffice_retention_hold_last_run_timestamp_seconds`는 그 수를 마지막으로 센 시각이다. log·지표에는 대상·case·요청 id를 넣지 않는다.
- 보존 목록: 운영자 승인으로 만들었고 풀리지 않은 보존만 최신순으로 답하고, 응답의 `attention`에 검토할 보존 수와 반영을 기다리는 요청 수를 함께 담는다. 보존
  자료는 담지 않아 감사 행을 쓰지 않는다. 결정·만료·반영 결과는 관리자 감사가 원본이고 `RetentionAccessLog`에는 쓰지 않는다.
- 새어 나감 방지: 모든 응답은 `no-store`이고, 풀린 값과 email은 log·감사·오류에 넣지 않는다. 풀기 오류는 원문을 담을 수 있어 이유 없이
  `unavailable`로만 답한다.

## 13. FAQ

FAQ 규칙의 원본은 [지원 정책](../../docs/policies/support-communication.md)(`SC-R6`)이고, 회원과 방문자가 읽는 길과 30초 cache는
[사용자 API support README](../api/src/engagement/support/README.md)가 소유한다. 이 API(`src/engagement/faq`)는 FAQ를 쓴다. 운영 절차는
[백오피스 단계 배포 runbook](../../infra/release/runbooks/backoffice-stage-deploy.md#faq-고치기)이다.

- 권한: 목록과 상세는 `admin:faq:edit`나 `admin:faq:publish`, 초안 만들기·저장과 문의 수는 `admin:faq:edit`, 게시·내림·게시 중 수정은
  `admin:faq:publish`와 재인증이다(`OA-R4`). 두 권한은 `CONTENT_EDITOR`와 `OWNER`가 함께 갖고 승인 요청은 없다.
- 상태는 `published` 하나다. 게시 중인 FAQ에는 초안이 따로 없어, 고치면 공개된 내용이 바뀐다. 그래서 초안 저장
  (`PUT /faq/articles/:articleId`)과 게시 중 수정(`PUT /faq/articles/:articleId/published`)이 다른 route이고, 상태가 맞지 않으면
  `conflict`다. 내린 FAQ는 다시 초안이다. FAQ를 지우는 route는 없다.
- 쓰기: 모든 요청이 읽은 `updatedAt`을 `expectedUpdatedAt`으로 돌려보낸다. 조치마다 한 transaction에서 그 시각과 상태를 조건으로 한
  UPDATE, 노출 위치, 감사 행을 함께 쓴다. 그사이 저장됐거나 동시에 온 두 쓰기 가운데 진 쪽은 `conflict`이고 감사 행도 남지 않는다. 시계가
  나아가지 않아도 `updatedAt`은 쓸 때마다 늦어진다.
- 노출 위치: 고객센터와 랜딩마다 순서 하나(0~9,999)이고, 없는 위치에는 보이지 않는다. 저장은 보낸 위치 목록으로 바꾼다. 위치가 없는 FAQ의
  게시는 화면이 막고 API는 받는다. 그런 FAQ는 어디에도 보이지 않는다.
- 목록: page가 없다. 위치를 고르면 그 위치의 순서, 고르지 않으면 고객센터 순서 → 랜딩에만 있는 것 → 위치가 없는 것이다. 답은 상세만 준다.
- id: 처음 문안의 id는 글자(`support-signup-eligibility` 같은 모양)이고 새 FAQ는 UUID다. route는 둘 다 받는다.
- 문의 수(`GET /faq/inquiry-stats`): 최근 7·30·90일에 받은 문의를 분류마다, 그리고 회원이 문의 전에 마지막으로 펼친 FAQ마다 센다. 분류·만든
  시각·출발 FAQ 열만 읽고 회원과 글은 읽지 않아 열람 감사를 쓰지 않는다. 만든 시각으로 시작하는 index는 두지 않는다. FAQ 목록을 열 때만
  도는 조회이고 보유기간이 지난 문의는 지워진다. 문의가 쌓여 이 조회가 느려지면 그때 더한다.
- 감사: `FAQ_DRAFT_CREATE`·`FAQ_DRAFT_UPDATE`·`FAQ_PUBLISH`·`FAQ_PUBLISHED_UPDATE`·`FAQ_WITHDRAW`이고 대상은 `SUPPORT_FAQ_ARTICLE`과 FAQ
  id다. metadata는 분류, 게시 여부, 두 위치의 순서만 담고 질문과 답은 담지 않는다(`OA-R7`).
- 회원 화면 반영: 길어야 30초 뒤다(사용자 API cache). 이 API는 사용자 API에 알리지 않는다.
- DB 권한: `SupportFaqArticle`은 SELECT·INSERT·UPDATE, `SupportFaqPlacement`는 SELECT·INSERT·UPDATE·DELETE다. 지우는 요청이 없어 글의
  DELETE는 없다.

## 14. 금칙어와 닉네임 검토

규칙의 원본은 [커뮤니티 안전 정책](../../docs/policies/community-safety.md)(`CS-R1`~`CS-R8`)이다. 판정은
[`@repo/moderation-util`](../../packages/moderation/util/README.md), 사전과 검토 기록의 읽기·쓰기는
[`@repo/moderation-data-access`](../../packages/moderation/data-access/README.md)가 소유하고, 이 API(`src/moderation`)는 권한·감사·transaction과
재검사 차례를 맡는다.

- 권한: 사전 route는 `admin:moderation:term-write`이고 추가·수정에는 재인증이 필요하다(`OA-R4`). 검토 목록·다시 검사·닫기는
  `admin:moderation:nickname-review`이고 재인증이 없다.
- 사전 쓰기(`POST /moderation/terms`, `PUT /moderation/terms/:termId`): 운영자는 `OPERATIONS` 행만 더하고 고친다. 말과 분류는 고칠 수 없어 다른
  말은 새 행이다. 지우는 route는 없고 끈다. 기본 사전 행, 이미 있는 말, 읽은 뒤 저장된 행은 `conflict`이고 감사 행도 남지 않는다. 감사는
  이유 code와 분류·방식·자리·사용 여부만 담고 말은 담지 않는다.
- 재검사: 사전 쓰기가 commit된 뒤와 '다시 검사'(`POST /moderation/nickname-reviews/recheck`) 때 같은 함수가 탈퇴하지 않은 회원 모두의 닉네임을 본다.
  1. transaction 밖에서 1,000명씩 읽어 판정한다.
  2. serializable transaction 하나에서 사전, 걸린 회원, 열린 행이 있는 회원을 다시 읽어 행을 열고 닫으며 감사 한 줄(본 회원·연 행·닫은 행의
     수)을 쓴다. 사전이 1과 다르면 1부터 다시 하고 세 번째도 다르면 실패한다.
  - 사전 쓰기도 serializable이라, 옛 사전으로 돌던 재검사가 새 재검사 뒤에 결과를 쓰지 못한다. 겹친 탈퇴도 하나가 되돌려져 탈퇴한 회원의 행이
    남지 않는다.
  - 회원 모두가 걸려도 행과 감사는 transaction 하나에 쓴다(`OA-R7`). 나눠 쓰면 앞 묶음이 감사 없이 남을 수 있다. 회원이 늘어 2가 Prisma
    transaction 상한 5초에 가까워지면 다시 정한다.
- 사전 쓰기 뒤의 재검사가 실패하면 저장은 그대로 두고 `recheck: null`을 준다. log는 `backoffice_nickname_recheck_failed`다. 운영자가 '다시 검사'를 누른다.
- 재검사가 놓치는 경우: 사용자 API는 사전을 60초 동안 cache하므로(`CS-R7`) 그 사이 옛 사전으로 정해진 닉네임은 다음 재검사가 잡는다. 배포로 기본
  사전이 바뀌면 재검사가 저절로 돌지 않는다([배포 runbook](../../infra/release/runbooks/api-stage-deploy.md#reference-data-확인)).
- 목록(`GET /moderation/nickname-reviews`): 회원 id·상태·시각과 열린 행의 수, 마지막 재검사 결과를 준다. 마지막 결과는 가장 늦은
  `NICKNAME_RECHECK` 감사 행이고 `(action, occurredAt)` index로 찾는다. 닉네임은 없고, 운영자는 목적 `NICKNAME_REVIEW`로 회원 상세(§11)를 열어 본다(`OA-R12`).
- 닫기(`POST /moderation/nickname-reviews/:itemId/dismiss`): 운영자가 본 닉네임(`expectedNickname`)이 지금과 같을 때만 '문제 없음'으로 닫는다. 달라졌거나 이미
  닫혔으면 `conflict`다. 닫을 때 표시 이름 행의 `updatedAt`과 걸린 금칙어 id를 적어 두고, 재검사가 이 둘로 다시 열지 정한다.
- 감사: `MODERATION_TERM_CREATE`·`MODERATION_TERM_UPDATE`(대상 `MODERATION_TERM`), `NICKNAME_RECHECK`(대상 없음), `NICKNAME_REVIEW_DISMISS`(대상
  `USER_ACCOUNT`)다.
- DB 권한: `ModerationTerm`과 `NicknameReviewItem`은 SELECT·INSERT와 정한 열의 UPDATE다. DELETE는 없고 검토 기록은 탈퇴 transaction이 지운다.

## 15. 신고 검토와 결정

규칙의 원본은 [신고·제재 정책](../../docs/policies/incident-enforcement.md)이다. 신고·제재·글 가림의 읽기와 쓰기는
[`@repo/safety-data-access`](../../packages/safety/data-access/README.md), 단계 제안은 [`@repo/safety-util`](../../packages/safety/util/README.md)이
소유하고, 이 API(`src/safety/reports`)는 권한·감사·transaction·알림과 두 주기 작업을 맡는다. 화면은 [백오피스 Web §15](../backoffice-web/README.md#15-신고)다.

- 권한: 목록(`GET /reports`)과 상세(`GET /reports/:reportId`)는 `admin:report:read`, 검토 시작(`POST /reports/:reportId/review-start`)과
  결정(`POST /reports/:reportId/decision`)은 `admin:report:decide`다. 이용 정지와 영구정지 결정만 재인증이 필요하고 승인 요청은 없다.
- 목록: 위험도가 높은 것부터, 같으면 오래 기다린 것부터다. 고르지 않으면 열린 신고만 준다. 회원·신고 내용·snapshot을 주지 않아 열람 감사가 없다.
  읽을 수 없는 cursor는 첫 page가 아니라 `invalid_request`다.
- 상세: `TargetViewAudit.open` 안에서 읽고 목적은 `REPORT_REVIEW`다(`OA-R12`). 신고 내용, 신고된 글, 피신고인의 지난 3년 제재와 임시조치, 경중마다 제안하는
  단계, 지금 쓸 수 있는 조치(글 가림, 콘텐츠 제한)를 준다.
  - 신고된 글은 소개나 메모 하나, 메시지는 앞뒤 10개씩, 대화는 신고 전 마지막 20개다. 상태는 `SHOWN`·`HIDDEN`·`RETAINED`(원문은 §12로만 엶)·
    `DELETED`(지웠거나 보관하던 원문을 파기함)·`EMPTY`(쓴 적 없는 소개나 메모)다.
  - 신고 당시 닉네임은 프로필 신고에서만 준다. 다른 신고의 행에도 있지만 신고한 회원에게 보이려고 둔 것이다.
- 쓰기: 감사 행 → 신고 전이 → 제재와 글 가림·참여 숨김 → 계정 상태와 연결을 끊는 신호 → 탈퇴한 피신고인의 보존 요청 → 회원 알림을 serializable
  transaction 하나에 쓴다. 재시도는 신고를 다시 읽으므로 두 운영자 가운데 늦은 쪽은 `conflict`이고 아무것도 남지 않는다.
- 결정:
  - 결과는 `ACTION_TAKEN`·`NO_ACTION`·`DISMISSED` 가운데 하나이고, `ACTION_TAKEN`이면 제재 하나, 신고된 글 가림, 또는 둘 다를 고른다. 제재에
    적는 사유 분류는 운영자가 고른다.
  - 단계 제안은 지난 3년에 같은 경중으로 받은 제재만 센다. 이미 영구정지인 회원에게는 경중과 상관없이 영구정지를 제안한다. 다시 가입한 회원이면 전 계정의 조치도 센다(§16).
    상세는 센 전 계정 조치의 수(`earlierMeasureCount`)를 함께 주고, 없으면 그 값을 넣지 않는다.
  - 제안과 다른 단계를 고르면 사유가 있어야 하고, 없으면 `conflict`다. 사유 글은 제재 행에만 남고 감사 metadata에는 결과·사유 분류·제재·경중·글 가림
    여부만 남는다(`OA-R7`).
  - 프로필 피드백은 위반이 아니라 알림뿐인 조치다. 사유가 `FALSE_PROFILE`일 때만 쓰고, 경중은 가장 가벼운 `MINOR`로 저장하며 단계 제안에 세지 않는다.
  - 글 가림은 신고된 글 하나만 다룬다. 이의 기간 30일 동안 원문을 두고, 그 뒤 주기 작업이 지운다.
  - 콘텐츠 제한은 신고된 참여를 그 시즌이 끝날 때까지 묶는다. 끝난 시즌이면 `conflict`다.
  - 이용 정지와 영구정지는 끝나지 않은 시즌의 참여를 모두 숨기고 계정 상태를 바꾼다. 상태는 진행 중인 제재 전체로 정하므로 짧은 정지가 무거운 제재를 풀지
    않는다. session 행은 그대로 두고 열린 실시간 연결만 끊는다.
- 회원 알림: 신고인은 결과를 큰 범위로만, 피신고인은 조치와 사유 분류만 받는다. 어느 알림도 신고나 신고인을 가리키지 않는다(`NI-R14`). 탈퇴한 회원에게는 보내지
  않는다. 이용 정지·영구정지 고지는 메일로도 간다(`NI-R17`).
- 탈퇴한 피신고인: 보존과 재가입 제한은 이 API가 바꾸지 않고 `SafetyRetentionRequest` 행 둘만 남긴다. 사용자 API의 정리 작업이 남은 근거를 다시 보고
  정한다([retention README](../api/src/compliance/retention/README.md)).
- 주기 작업: 켠 지 30초 뒤 처음 돌고 test 환경에서는 돌지 않는다. 한 건이 transaction 하나라 실패한 건이 다른 건을 막지 않는다. 회원에게 알리지 않는다.
  - `ended-suspensions`(5분마다): 기한이 지난 정지의 참여 숨김을 풀고 계정 상태를 다시 맞춘다. 요청을 받는 사용자 API는 정지 기한을 스스로 보므로 이 작업이 늦어도
    로그인은 기한에 열린다. 두 대상 조회는 계정과 참여 숨김 table을 훑는다. table마다 10만 행을 넣고 재도 10ms 안쪽이라 색인을 두지 않는다.
  - `due-content-deletions`(1시간마다): 이의 기간이 지난 숨긴 글을 지운다. 열린 이의 문의가 있으면 답이 날 때까지 건너뛴다.
  - 모든 건이 끝난 실행만 `backoffice_enforcement_job_last_success_timestamp_seconds{task}`를 올린다. 실패는 log `backoffice_enforcement_job_failed`에 건수와
    오류 종류로만 남고, 30분·3시간 동안 성공이 없으면 `BackofficeSuspensionEndStale`·`BackofficeContentDeletionStale`이 울린다.
- 감사: `REPORT_REVIEW_START`·`REPORT_DECIDE`이고 대상은 `REPORT_CASE`다.
- DB 권한: [grant 표](../../infra/database/README.md#grant-표)의 신고·제재 처리 항목이다. DELETE는 없다.

## 16. 신고 없는 조치와 제재 이력

규칙의 원본은 [신고·제재 정책](../../docs/policies/incident-enforcement.md) `IE-R6`~`IE-R8`이다. `src/safety/sanctions`가 권한·감사·transaction·알림을 맡고, 장부의 읽기와
쓰기는 §15와 같은 library다. 화면은 [백오피스 Web §16](../backoffice-web/README.md#16-제재-이력)이다.

- 권한: 이력(`GET /users/:userId/sanctions`)은 `admin:user:read`이고 목적을 받아 열람 감사를 남긴다(`OA-R12`). 전 계정의 이력과 닉네임 바꾸기는 아래에 따로 적은 권한이고, 나머지는 `admin:sanction:decide`다.
  - 재인증: 취소(`POST /sanctions/:sanctionId/revoke`), 변경(`POST /sanctions/:sanctionId/replace`), 탈퇴 실행(`POST /users/:userId/restricted-withdrawal`)은 늘,
    신고 없는 조치(`POST /sanctions`)는 이용 정지와 영구정지만 받는다. 복원(`POST /content-measures/:measureId/restore`)은 받지 않는다.
- 단계 제안과 다른 단계의 사유 검사는 모두 `sanction-steps.ts`의 `withEarlierAccounts`가 만든 이력으로 한다. 지금 계정의 이력에 이어진 전 계정의 세는 조치를 더한 것이다(`IE-R10`). 신고 결정(§15),
  신고 없는 조치, 변경, 이의 결정(§17)이 같은 단계를 낸다. 전 계정은 [`@repo/retention-data-access`](../../packages/retention/data-access/README.md)가 찾고, 세는 조치는 `@repo/safety-data-access`의
  `readCountedMeasures`가 읽는다.
- 전 계정의 제재 이력(`GET /users/:userId/earlier-accounts`, `admin:user:read`): 목적을 받고, 지금 회원과 응답에 담은 전 계정마다 열람 행을 하나씩 남긴다(`OA-R12`). 조치의 종류·상태·시각만 주고
  사유·경중·근거는 주지 않는다. 단계에 세는 조치가 없는 전 계정은 id도 주지 않는다. 탈퇴한 회원에게도 같게 준다.
- 이력: 제재와 임시조치를 새것부터 준다. 바꿀 수 있는 제재마다 그 제재를 뺀 단계 제안을, 더 이의를 받지 않는 조치마다 그 이의의 id(`appealed`)를 함께 준다. 탈퇴한 회원은 종류·상태·시각만 준다.
- 쓰기: 감사 행 → 장부 → 참여 숨김과 글 → 계정 상태와 신호 → 회원 알림을 serializable transaction 하나에 쓴다. 답은 바뀐 행, 다음 단계 제안, 계정 상태라 화면이 회원을 다시
  읽지 않는다. 겹친 취소·변경·복원 가운데 늦은 쪽은 `conflict`이고 아무것도 남지 않는다. 운영자가 적은 글은 조치 행에만 있고 감사 metadata에는 없다(`OA-R7`).
  - 신고 없는 조치는 닫을 신고가 없어서, 운영자가 본 가장 새 조치의 id(`lastMeasureId`)를 받아 지금 기록과 다르면 `conflict`다. 같은 요청이 두 번 와도 조치와 알림은 하나다.
  - 신고 없는 조치와 닉네임 바꾸기는 회원이 참여한 진행 중인 시즌을, 없으면 회원 캠퍼스에서 진행 중인 시즌을 조치에 적는다. 둘 다 없으면 비운다. 캠퍼스는
    응답에 담지 않는다. 운영자가 시즌을 고른 제한은 그 시즌이다.
  - 신고 없는 조치와 변경은 탈퇴하지 않은 회원에게만 한다. 합성 계정은 거절한다(`AC-R18`). 단계 제안과 다르면 이유가 필요한 것은 신고 결정과 같다.
  - 취소는 끝난 조치에도 된다. 기록이 다음 단계 제안과 보존 판단에 남기 때문이다. 계정 상태는 남은 제재 전체로 다시 정한다.
  - 변경은 끝나거나 취소되지 않은 경고 이상 제재만 받는다. 정지를 정지로 바꾸면 처음 시작부터 센다. 그 끝이 이미 지났으면 거절한다.
  - 탈퇴한 회원의 조치는 취소와 복원만 된다. 계정과 알림은 건드리지 않고 `SafetyRetentionRequest` 행으로 보존과 재가입 제한을 다시 정하게 한다.
- 닉네임 바꾸기(`POST /users/:userId/nickname/enforce`, `admin:user:nickname-enforce`, 재인증): 이용 기준을 어긴 닉네임을 임시 닉네임('회원'과 숫자 여섯 자리)으로
  바꾸는 임시조치다(`CS-R9`). 요청은 운영자가 본 닉네임(`expectedNickname`), 회원이 볼 사유 분류(`category`), 회원에게 보이지 않는 이유 code(`reason`)이고 새 닉네임은 받지 않는다.
  - 감사 행 → 조치 → 시즌 프로필과 다른 회원의 매칭 이력에 남은 그 닉네임([`@repo/matching-data-access`](../../packages/matching/data-access/README.md)) → 지금 닉네임과
    변경 이력([`@repo/account-data-access`](../../packages/account/data-access/README.md)) → 열린 닉네임 검토 닫기 → 회원 알림을 serializable transaction 하나에 쓴다.
    시즌 쪽을 먼저 쓰는 것은 고칠 수 없는 변경 이력이 시즌 사본을 바꿨는지 적기 때문이다.
  - 그사이 닉네임이 바뀌었거나, 이미 임시 닉네임이거나, 탈퇴한 회원이면 `conflict`다. 시즌 등록 중의 닉네임 잠금과 30일 제한은 운영자를 막지 않는다(`PM-R23`).
  - 30일이 지나면 §15의 `due-content-deletions`가 글과 같이 확정한다. 닉네임은 이미 바뀌어 있어 조치만 닫힌다.
  - 복원은 글과 같은 route다. 응답의 `nicknameRestore`가 되돌렸는지(`RESTORED`), 회원이 새로 정해 그대로인지(`KEPT_MEMBER_CHOICE`), 다른 회원이 원래 닉네임을 써서
    그대로인지(`KEPT_ORIGINAL_TAKEN`)를 알린다. 둘 다 맞으면 회원이 새로 정한 것으로 답한다. 닉네임 조치가 아니거나 탈퇴한 회원이면 null이다.
- 회원 알림: 취소와 복원은 `ENFORCEMENT_LIFTED`를 남긴다. 닉네임은 `NICKNAME_ENFORCED`와 `NICKNAME_RESTORED`다. 변경은 새 조치의 고지를 남기고, 그 변경으로 계정을 다시 쓸 수 있게 됐으면 `ENFORCEMENT_LIFTED`도 남긴다.
  메일은 계정을 다시 쓸 수 있게 됐을 때만 간다(`NI-R17`).
- 탈퇴 실행: 근거는 `ticketId`와 `email` 가운데 하나다. `ticketId`는 그 회원이 로그인해 보낸 탈퇴 요청 문의이고 해결되거나 닫히지 않았으며, 운영자가 읽은 시각(`expectedStatusChangedAt`)에서
  바뀌지 않았을 때만 받는다. 판정은 회원의 철회와 함께 쓰는 `@repo/support-data-access`의 `judgeWithdrawalRequest`가 한다. 실행은 어느 근거든 같은 transaction에서 그 회원의 열린 탈퇴 요청 문의의
  시각을 모두 옮긴다. 철회는 읽은 시각 그대로인 문의만 닫으므로 둘 가운데 먼저 끝난 것만 이긴다. `email`은 회원이 메일을 보낸 주소이고 그 계정의 학교 메일일 때만 받으며, 저장·감사·log에 남기지 않는다. 이 API는 요청 행만 쓰고, 사용자 API의 정리 작업이
  시즌 참여를 철회한 뒤 탈퇴시킨다([account-lifecycle README](../api/src/user/account-lifecycle/README.md)). 처리하지 못한 이유와 시각은 이력에 보인다. 기다리는 요청이 있으면 `conflict`다.
- 함께 쓰는 함수: `applySanctionRevocation`·`applySanctionReplacement`·`applyContentRestoration`(`sanction-commands.ts`)은 감사 행을 쓴 transaction 안에서 불리고 알림을 쓰지 않고
  돌려준다. 다른 결정이 자기 transaction에서 부르고 자기 알림과 함께 쓴다.
- 감사: `SANCTION_IMPOSE`(대상 `USER_ACCOUNT`), `SANCTION_REVOKE`·`SANCTION_REPLACE`(`SANCTION`), `CONTENT_MEASURE_RESTORE`(`CONTENT_MEASURE`), `USER_NICKNAME_ENFORCE`(`USER_ACCOUNT`),
  `USER_WITHDRAWAL_REQUEST`(`USER_ACCOUNT`)다.

## 17. 이의와 최종 결정

규칙의 원본은 [신고·제재 정책](../../docs/policies/incident-enforcement.md) `IE-R9`와 [지원 정책](../../docs/policies/support-communication.md)의 이의 신청 절이다. 이의는 `APPEAL` 분류의
문의라 접수와 회원의 이어 쓰기는 [사용자 API](../api/src/engagement/support/README.md)가, 결정을 문의에 쓰는 함수는 [`@repo/support-data-access`](../../packages/support/data-access/README.md)가, 조치를 바꾸는
함수는 §16이 소유한다. 이 API(`src/safety/appeals`)는 목록·상세·메일 이의의 접수·결정과 그 권한·감사·transaction·알림을 맡는다. 화면은 [백오피스 Web §17](../backoffice-web/README.md#17-이의)이다.

- 권한: 네 route 모두 `admin:appeal:decide`다. 재인증은 제재의 철회와 변경만 받는다. 유지와 가린 글·바꾼 닉네임의 철회(복원)는 받지 않는다(`OA-R4`).
- 목록(`GET /appeals`): 끝나지 않은 이의를 처리 기한이 이른 것부터 준다. 기한은 받은 때부터 7일(`APPEAL_DUE_DAYS`)이고, 회원의 답을 기다리는 동안에도 흐르므로 그런 이의도 준다. 제목·글·회원은
  주지 않아 열람 감사가 없다. 읽을 수 없는 cursor는 `invalid_request`다.
- 상세(`GET /appeals/:ticketId`): `TargetViewAudit.open` 안에서 읽고 목적은 `APPEAL_REVIEW`다(`OA-R12`). 주고받은 글과 이의를 신청한 조치를 준다. 조치는 제재 이력(§16)과 같은 모양이다. 신고 결과에 대한
  이의는 조치 대신 신고 id를 준다. 이의가 아닌 문의는 `not_found`다.
- 메일 이의(`POST /appeals`): 회원이 메일로 보낸 이의를 운영자가 대신 접수한다. 로그인해 보낸 이의와 같은 규칙이다. 그 회원의 조치여야 하고(아니면 `not_found`), 조치마다 한 번이며, 이의의 결정으로 생긴
  조치는 받지 않는다. 메일을 보낸 주소가 계정의 학교 메일일 때만 받는다(아니면 `conflict`). 주소는 대조에만 쓰고 저장·감사·log에 남기지 않는다. 문의의 첫 글은 회원의 글이고 옮겨 적은 운영자는 그 글이 가리키는
  감사 행에 남는다. 감사 → 문의와 글 → 접수 알림(`SUPPORT_TICKET_CREATED`)을 serializable transaction 하나에 쓰므로 동시에 접수한 둘 가운데 하나만 남는다.
- 결정(`POST /appeals/:ticketId/decision`): 어느 결정이든 회원이 읽을 답변(`message`)이 있어야 한다. 철회와 변경의 이유(`reason`)는 조치 행에만 남고 회원에게 보이지 않는다.
  - `UPHELD`는 조치를 그대로 둔다. `REVOKED`는 제재를 취소하거나 가린 글·바꾼 닉네임을 되돌린다. 닉네임이면 실제로 돌아왔는지를 응답의 `nicknameRestore`로 준다. `CHANGED`는 제재를 다른 제재로 바꾸며, 가린 글과 닉네임에는 쓸 수 없다.
  - 운영자가 이미 취소·변경·복원한 조치는 `ALREADY_CLOSED`로만 끝내고, 결과에는 그 사실(`REVOKED`나 `CHANGED`)이 남는다. 그런 조치에 다른 결정을 하거나 그대로 있는 조치에 `ALREADY_CLOSED`를 보내면
    `conflict`다. 기록이 지워진 조치와 이미 지운 글의 이의는 유지로만 끝낸다.
  - 신고 결과에 대한 이의는 여기서 결정하지 않고 문의 답변(§10)으로 끝낸다.
- 쓰기: 감사 행 → 조치(§16의 함수) → 문의의 답변과 결정, `CLOSED` → 회원 알림을 serializable transaction 하나에 쓴다. 요청은 운영자가 본 `statusChangedAt`을 `expectedStatusChangedAt`으로 보낸다. 그 뒤
  회원이 글을 썼거나 다른 운영자가 처리했으면 `conflict`이고 아무것도 남지 않는다. 직렬화 재시도도 같은 값을 대조하므로 두 번째 결정이 들어가지 않는다.
- 최종 결정: 닫힌 이의는 다시 열리지 않는다. 결정으로 생긴 새 조치는 `operatorAuditEventId`가 이의의 `appealAuditEventId`와 같고, 사용자 API는 그런 조치의 이의를 받지 않는다.
- 회원 알림: 결정마다 `SUPPORT_APPEAL_RESOLVED` 하나다. 변경이면 새 조치의 고지도 남긴다. 조치가 풀렸다는 `ENFORCEMENT_LIFTED`는 같은 사실이라 따로 남기지 않는다. 닉네임 변경을 취소하면 닉네임이 어떻게 됐는지(`NICKNAME_RESTORED`)는 함께 남긴다.
- 감사: `APPEAL_RECORD`(메일 이의, metadata 없음)와 `APPEAL_DECIDE`이고 대상은 `SUPPORT_TICKET`이다. 결정의 metadata는 결정과, 변경이면 새 조치의 종류·경중·사유 분류뿐이다. 답변과 이유는 담지 않는다(`OA-R7`).
- DB 권한: 문의의 결정 열 셋을 쓰고, 메일 이의에 필요한 열로만 문의를 새로 쓴다. 조치 쪽 권한은 §16과 같고 DELETE는 없다.

## 18. 회원 의견

무엇을 세고 얼마나 두는지의 원본은 [data-retention.md](../../docs/policies/data-retention.md) `DR-R28`·`DR-R31`이고, 답을 세고 글을 두고 기간을 정하는 일은 사용자 API가 한다. 이 API(`src/engagement/member-feedback`)는
건수를 읽어 보이고, 직접 쓴 글은 소유자에게 보이고 한 건씩 지운다. 화면은 [백오피스 Web §18](../backoffice-web/README.md#18-회원-의견)이다.

- 건수: `GET /member-feedback`(`admin:feedback:read`, owner와 `SUPPORT_OPERATOR`). 글이 있는지도 담지 않는다.
- 글: `GET /member-feedback/notes`와 `POST /member-feedback/notes/:noteId/delete`(`admin:feedback:note-review`, owner만, `OA-R9`). 건수가 보이는 기간의 글만 주고, 늘어놓는 차례는 무작위
  id의 차례다. 지우기는 글과 감사 행 `MEMBER_FEEDBACK_NOTE_DELETE`를 transaction 하나에서 쓰고, metadata는 그 글의 기간뿐이다. 이미 없는 글은 `not_found`이고 감사가 남지 않는다.
- 글 목록에는 쪽 나누기와 상한이 없다. 탈퇴하면서 그 이유를 고르고 글까지 쓴 것만 200자 안에서 1년 동안 두므로 수가 적고, 소유자가 한 기간의 글을 모두 훑어 지울 것을 찾는다.
- 둘 다 회원을 가리키는 값이 없어 열람 감사가 없다(`OA-R12`). 글은 log에 담지 않는다.
- 순수 함수 `summarizeFeedback`(`feedback-periods.ts`)만 저장된 건수를 응답으로 바꾼다. 규칙은 설문과 무관하고, 기준 수는 계약(`@repo/shared/backoffice`)의 상수다.
  - 한국 날짜로 마지막 날이 지난 기간만 보인다. 합이 10건 미만이거나 아직 끝나지 않은 기간에 답이 있으면 수 없이 `collecting`만 켠다.
  - 5건 미만인 보기는 `smallChoicesTotal` 하나로 합친다. 그 합도 5건 미만이면 남은 보기 가운데 가장 적은 것을 더 넣는다.
  - 합치기 전 수는 응답에도 log에도 담지 않는다.
- 설문·질문·보기는 짧은 code로 준다. 이름은 화면이 붙인다.

## 19. 제품 분석과 홍보 링크

무엇을 어떻게 세는지의 원본은 [operational-observability.md](../../docs/policies/operational-observability.md) `OO-R6`이고, 세는 일은 [사용자 API](../api/src/engagement/product-metrics/README.md)가 한다. 이 API(`src/engagement/product-metrics`)는
저장된 합계를 읽어 보고서로 만들고 홍보 링크를 만들고 끝낸다. 화면은 [백오피스 Web §19](../backoffice-web/README.md#19-제품-분석과-홍보-링크)다.

- 권한: 읽기(`GET /product-metrics`, `GET /promotion-links`)는 `admin:metrics:read`, 쓰기(`POST /promotion-links`, `POST /promotion-links/:linkId/end`)는
  `admin:promotion-link:write`이고 둘 다 owner만 갖는다. 회원을 가리키는 값이 없어 열람 감사가 없다. 가입 경로(`SignupAttribution`)는 읽지 못한다.
- 순수 규칙 둘이 보고서를 정한다. `report-plan-policy.ts`는 어느 날과 주를 볼지, `report-policy.ts`는 저장된 합계가 무엇을 뜻하는지다. 비율은 응답에 없고 화면이 계약의
  `productMetricRate`로만 만든다.
  - `최근 4주`·`최근 12주`는 마지막으로 끝난 날까지 28일·84일이다. 자정이 지나고 어제를 아직 세지 않은 동안은 그저께까지 본다. 처음 센 날보다 앞은 자른다.
  - 방문과 가입은 따로 세므로 하루의 한쪽만 빠질 수 있다. 기간의 합(단계, 경로)은 둘을 모두 센 날만 더하고, 뺀 날수를 `daysNotCounted`로 알린다. 그래서 비율의 두 수는 늘 같은
    날의 것이다. 주마다의 수는 견주는 짝이 없어 지표마다 따로 본다.
  - `이번 시즌`은 같은 학년도와 학기의 캠퍼스 시즌 가운데 가장 이른 매칭 시작부터 가장 늦은 끝까지다.
  - 앞 기간은 같은 날수다. 하루라도 세지 않은 날이 있으면 null이고 견주지 않는다.
  - 주는 월요일부터 일요일까지 모두 끝난 것만 담는다. 세지 않은 주는 null이고, 센 주에 행이 없으면 0이다.
  - 캠퍼스를 고르면 활성 회원과 남은 회원만 바뀐다. 지난 시즌의 같은 주는 캠퍼스를 고른 때만 있다.
  - 시즌에 등록한 회원은 주마다 늘 수 있어, 시즌 묶음은 주마다 그 주까지의 등록 수를 함께 담는다.
  - '4주 뒤 남은 회원'은 보고서의 주가 가입 뒤 네 번째 주인 회원의 합이다.
- 홍보 링크는 이름표 셋(`utm_source`·`utm_medium`·`utm_campaign`)으로 찾으므로 만든 뒤에 고치거나 지우지 않는다. 끝낸 링크를 포함해 같은 이름표가 있으면 `conflict`다.
  끝낸 링크로 온 방문도 센다. 목록의 수는 가장 오래된 링크를 만든 날부터 마지막으로 끝난 날까지의 합이고, 보고서처럼 방문과 가입을 모두 센 날만 더한다.
- 홍보 링크 목록에는 쪽 나누기와 상한이 없다. owner가 이름을 적어 하나씩 만드는 기록이라 수가 적고, 화면이 가장 많은 방문에 견준 막대를 그려 모두를 한 번에 읽는다.
- 만들기와 끝내기는 한 함수를 지난다. 쓴 시각은 transaction의 DB 시각이고, 감사 행(`PROMOTION_LINK_CREATE`·`PROMOTION_LINK_END`, 대상 `PROMOTION_LINK`)이 같은
  transaction에 있다. 감사에는 경로와 열릴 화면만 더 적고 링크 이름은 적지 않는다.
