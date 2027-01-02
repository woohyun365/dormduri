# Auth API module architecture

이 문서는 `apps/api/src/user/auth` 내부 책임 경계, public surface, directory ownership, 수정 위치를 빠르게 찾기 위한 server-side boundary map이다.

## Public boundary

auth로 들어오는 import는 [API README 모듈 경계](../../../README.md#9-모듈-경계)의 context graph test가 막는다. user 위 context의
module과 user 안 `accounts`·`profiles`·`identity`는 접근 port(`auth.module`·`access/authenticated-user.guard`·`application/auth-actor-context.resolver`)만 import한다. user 아래
context(platform·compliance·moderation)는 auth를 import하지 않는다. 아래 context의 test가 guard와 resolver를 조립해야 하면 그 test를
조립하는 위 context나 `src/app/`에 둔다. `members`·`account-lifecycle`은 auth 위 module이라 auth를 import할 수 있고, graph test는 비밀번호 hash 말고는 이 둘의 auth
import를 막지 않는다. `account-lifecycle` 가입은 auth에서 옮긴 code라 아래 가입 export와 함께 auth의 email identity 정책·응답
mapper·실패 오류·인증 grant 소비 함수를 직접 쓰고, 탈퇴는 `AuthPasswordVerifier`와
`AuthAddressRecordEraser`를 쓴다. 그래서 이 함수들을 바꾸면 `account-lifecycle`
가입 test도 함께 돌린다.

- `AuthModule`: auth guard/session/access provider wiring을 제공한다.
- 접근 선언(`@Public()`, `@OptionalAuth()`, `@RequireCapability()`, `@CurrentUser()` 등)과 actor type은 [`platform/security/access`](../../platform/security/README.md)가 갖는다. auth는 그 선언을 읽는 guard를 갖는다.
- actor context public type/resolver surface: 외부 domain은 `platform/security/access`의 `AuthenticatedUserContext`와 auth의 `AuthActorContextResolver`만 사용한다. `AuthSessionService`는 auth의 session facade이고 auth
  밖에서는 가입 export로 `account-lifecycle`만 쓴다.
- `AuthPasswordVerifier`: 계정 탈퇴(`account-lifecycle`)가 credential/hash 구현을 알지 않고 account password 확인 capability만 사용하는 public application boundary다.
- `AuthAddressRecordEraser`: 계정 탈퇴가 탈퇴 transaction 안에서 그 이메일 주소의 로그인 실패·인증 code·code 요청 기록을 지우고, 보안 기록에 남은 이메일 HMAC을 받아 가는 public application boundary다(`docs/policies/data-retention.md` DR-R11). HMAC secret 설정은 auth 밖으로 내보내지 않는다.
- `AuthPasswordHasher`: 가입(`account-lifecycle`)이 hash 구현을 알지 않고 가입 비밀번호 hash와 hash 용량 거절 판정만 사용하는 public application boundary다. raw hash(`credentials/password-hashing/`)는 auth 밖에서 import하지 않는다.
- 가입 지원 provider(`AuthPasswordHasher`, `AuthVerificationService`, `AuthSessionService`, `AuthPasswordPolicyService`, `AuthSecurityEventService`, `AuthCredentialMetricsService`)는 `composition/auth.exports.ts`의 가입 export로 내보내 `account-lifecycle` 가입이 한 transaction으로 조립한다.
- `REALTIME_TICKET_CONSUMER_PORT`: auth가 실시간 platform의 ticket 소비 port를 `realtime-tickets/`의 ticket service로 묶어 `AUTH_EXPORTS`로 내보낸다. 실시간 namespace를 등록하는 module은 `AuthModule`을 import해 gateway가 이 port를 주입받는다. platform은 auth를 import하지 않는다.
- `operations/`는 ops boundary다. `AuthOperationsModule`은 non-global module이며 필요한 module이 명시 import한다. 외부 export는 lifecycle module이 retention sweep에 넘기는 auth 파기 작업(`AuthRetentionDisposalTasks`)으로 제한한다.

## Directory responsibilities

- `access/`: 전역 authenticated user guard와, 그 뒤에서 회원의 요청을 계정으로 세는 guard(AU-R165). Domain context guard와 합치지 않는다. Guard가 읽는 접근 metadata, capability, current user decorator는 `platform/security/access`에 있다.
- `platform/security/access/auth-request-context.decorator.ts`: HTTP IP/UA 추출과 `@AuthRequestMetadata()`를 소유한다. Controller와 guard는 같은 추출 함수를 사용하며, application/domain에는 순수 `AuthRequestContext` 값만 전달한다. `AuthenticatedRequest`는 authorization/actor만 담는 구조적 carrier이며 native request를 상속하지 않는다.
- `application/`: controller-facing facade, public actor context resolver와 password verifier·가입 hash·탈퇴 주소 기록 삭제 port(복구 이메일 행과 그 주소의 인증 기록 포함, DR-R25). Workflow orchestration bucket을 두지 않는다.
- `composition/`: `AuthModule` provider/export grouping. Slice provider 목록과 public module export surface를 모듈 decorator에서 분리해 읽기 쉽게 유지한다.
- `contracts/`: shared auth contract behavior regression spec. Shared package layout fitness는 architecture가 소유한다.
- `domain/`: auth email identity policy와 가입 허용 목록 판정처럼 여러 auth flow가 공유하는 pure domain owner. Generic `utils.ts`·`types.ts` bucket은 두지 않고 request/response type은 shared contract, internal result는 owning slice에 둔다. Opaque session token primitive는 `sessions/opaque-token.ts`가 canonical owner다.
- `observability/`: `AuthModule`이 한 번에 등록하는 Auth 일반 metric definition catalog다. Metric recorder는 각 owning slice에 두며 이 디렉토리에 recorder/service를 모으지 않는다.
- `realtime-tickets/`: 실시간 연결 ticket(`POST /api/realtime/tickets`). 발급은 전역 인증 guard 뒤 인증 context의 session id로 DB 행 하나(ticket sha256 hash·session·user·DB 시각 60초 만료)를 쓰고, IP 빈도 key는 HTTP trust 주소(`req.ip`)다. 소비는 hash로 `DELETE … RETURNING`(만료 전 한 번, instance 무관) 뒤 `CurrentSessionQuery.resolveSessionActorContext`로 HTTP guard와 같은 session 판정(access token 없이)을 하고, 정지된 회원과 재동의 대기 회원을 거부한다(AU-R163·AU-R164). 합성 계정도 발급받고(`@AllowSyntheticAccount()`), 소비 결과의 계정 종류로 namespace가 연결을 가른다. ticket 행은 session·사용자와 함께 지워진다. 같은 디렉터리의 `POST /api/realtime/connection-failures`는 브라우저가 연결을 유지하지 못한 이유 하나를 로그인 없이 받아 이유별 counter만 올린다. 주소마다 1분 60번으로 제한하고 회원·주소·session을 log나 지표에 남기지 않는다.
- `sessions/`: opaque DB-backed session lifecycle. `auth-session-use-cases.service.ts`, opaque token primitive, current actor/session query, issue/renew/logout/revoke command, 기기 목록 query와 다른 기기 하나·다른 기기 모두·전체 종료 command, 기기 이름 표(`session-device.policy.ts`), repository, renewal/reuse/revoke policy와 low-cardinality renewal metric recorder를 함께 둔다.
  - `sessions/account-session-end-signal.ts`: session을 끝내거나 재동의 필요를 쓰는 transaction의 client로 회원 id만 담은 신호를 보내는 provider다. `AuthModule`이 export해 account-lifecycle의 탈퇴·합성 계정·복구 재생도 쓴다.
  - `sessions/realtime-connection-standing.query.ts`: realtime platform이 정의한 판정 port의 구현이다. 열린 연결의 session을 HTTP guard와 같은 session 규칙과 DB 시각으로 판정하고 access token은 보지 않는다. 정지된 회원과 재동의를 빚진 회원의 연결은 guard가 그 회원에게 연 route와 관계없이 닫는다. 재동의를 다시 계산해야 하면 repository의 재평가 함수로 결과를 session 행에 쓴다.
- `verification/`: controller-facing use case/facade, eligibility와 verification metric recorder는 root에 둔다.
  - `verification/request/`: 요청 cooldown/backstop, request log, pending code와 encrypted mail outbox의 원자적 append를 소유한다. 사람·목적 lock 안의 Read Committed transaction이라 다른 사람의 동시 요청과 충돌하지 않는다(AU-R93).
  - `verification/challenge/`: active code 조회, 실패 횟수와 consume, code verified와 grant issue transition을 소유한다. Lock과 격리는 `verification/request/`와 같다.
  - `verification/grant/`: opaque purpose/subject-bound grant 조회·검증과 signup/reset/비밀번호 변경/복구 이메일/이메일 찾기 owning transaction에서 사용하는 consume helper를 소유한다.
- `recovery-email/`: 선택 복구 이메일의 읽기·code 요청·저장·지우기와 공개 이메일 찾기(AU-R159~AU-R162) controller와 use case. code 확인과 grant 소비는 API 안에서 저장·응답 transaction이 하고 grant를 응답하지 않는다.
- `credentials/`: `auth-credential-use-cases.service.ts`, login/reset/change password command, credential admission과 credential transition/policy metric recorder를 둔다.
  - `credentials/password-hashing/`: Argon2id hash/verify, hash profile adapter, process-local capacity admission과 hash capacity/duration metric recorder를 함께 소유한다.
  - `credentials/password-policy/`: Shared structure policy mapping, API-private common/contextual policy와 blocklist lookup을 함께 소유한다.
- `login-attempts/`: account lock과 network throttle이 함께 사용하는 no-PII login metric recorder만 root에 둔다.
  - `login-attempts/account-lock/`: normalized email 기준 PostgreSQL 실패 횟수, 5회/5분 잠금, 조회·기록·해제를 소유한다.
  - `login-attempts/network-throttle/`: trusted request IP 기준 30회/1분 burst와 120회/10분 sustained guard/options/decorator를 소유한다.
- `security-events/`: audit/security event service, repository, sanitizer, event types를 함께 둔다. raw email/IP/UA/token/password/code를 저장하지 않는다. Login 같은 운영 관측 event는 `recordSafely`로 fail-open할 수 있지만 Signup·Reset·Change Password의 필수 credential lifecycle event는 owning transaction 안에서 `recordInTransaction`으로 기록한다. 감사 이벤트를 주기적으로 다시 읽어 운영 metric을 만들지 않는다.
- `adapters/email/`: `EmailSender` contract, local/test stub sender, SES sender of the auth mails, provider delegate selection, monitored send wrapper. The provider layer (config, credentials, client, error categories, preflight) and the mail card are `platform/mail/`.
- `mappers/`: shared response mapper and user/session presenter.
- `errors/`: user-facing neutral/fail-closed error contract.
- `operations/`: 독립 `AuthOperationsModule` runtime owner다. `cleanup/`은 auth table의 파기 작업(보존 목록 contract의 기간과 파기 작업 contract의 모양)을 소유한다. 실행·batch·시간 상한·metric은 retention sweep이 맡는다. 일반 Auth flow의 recorder는 각 owning slice, 공통 definition catalog는 `observability/`가 소유한다.

## Hard rules

- Postgres authoritative: auth source-of-truth를 Redis로 옮기지 않는다. 캐시나 distributed throttle 같은 인프라 도입 여부는 auth runtime 상태가 아니라 production-like 부하 증거와 운영 runbook에서 결정한다.
- Auth 파기 작업은 retention sweep이 `RetentionWorkerPrismaService`로 연 batch transaction 안에서만 실행한다. 작업은 DB client를 주입받지 않는다. 실제 client가 없는 미래용 DB role을 미리 생성하지 않는다.
- `/health`, `/health/ready`는 process liveness와 traffic readiness만 제공한다. Auth 파기 상태는 `/health/auth`로 복제하지 않고 retention sweep의 작업별 metric과 Prometheus rule로 관측한다.
- `AuthOperationsModule`은 `@Global()` module이 아니다.
- JWT transport/JWT bridge를 재도입하지 않는다.
- Renewal rotation은 current hash를 previous hash로 옮기고 새 token을 만든 `renewalSeed`를 둔다(`sessions/renewed-tokens.ts`). 새 token이 쓰이기 전의 previous token은 같은 새 token을 다시 받고(`recovered`), 새 access token이 protected route에 처음 쓰이면 guard가 `confirmRenewal`로 seed를 지우고 DB clock 기준 8초 grace를 시작한다. `OptionalAuth` route는 쓰임으로 세지 않는다. Grace 안의 previous token은 stale이며, grace 밖의 old/unknown token만 reuse로 session family를 revoke한다.
- Session 행은 기기 목록용 client 종류·기기 이름·마지막 사용 시각만 더 갖고 원문 사용자 에이전트와 IP는 두지 않는다(AU-R155). 마지막 사용 시각은 발급과 갱신(같은 새 token을 다시 받는 갱신 포함)이 DB 시각으로 쓴다.
- Session 행의 재동의 표시와 확인 시각(AU-R156)은 발급·갱신, 확인 시각이 지난 요청, 열린 실시간 연결의 판정이 Legal 판정 함수로
  Serializable transaction 안에서 쓴다. 연결 판정은 확인 시각이 지났을 때뿐 아니라 재동의 필요 판이 그 session의 마지막 발급·갱신 뒤에
  시행됐을 때도 쓴다(AU-R163). 전역 guard는 표시된 session의 `@AllowPendingReconsent()` 밖 요청을 403 `AUTH_RECONSENT_REQUIRED`로
  막고, 로그인·session 응답은 대기 중일 때만 `reconsentRequired: true`를 싣는다(직전 판 Web의 strict schema가 그대로 읽음). 정지된
  회원에게는 정지가 끝나거나 풀릴 때까지 이 판정과 응답 칸을 쓰지 않는다.
- 정지된 회원의 session(AU-R164)은 요청이 `X-Auth-Restricted-Session: 1`을 보낼 때만 로그인·session 확인·갱신이 인정한다. header가 없으면
  로그인·확인·갱신을 거부하고 session 행은 둔다. 전역 guard는 재동의 판정보다 먼저 `@AllowRestrictedAccount()` 밖 요청을 403
  `AUTH_ACCOUNT_RESTRICTED`로 막고, 로그인·session 응답은 정지 중일 때만 `restriction`을 싣는다. 허용 route 목록은 접근 route matrix test가
  단언한다.
- Session을 끝내거나 재동의 필요를 쓰는 code는 같은 transaction client로 `AccountSessionEndSignal`을 보낸다(AU-R163). 새 쓰기 자리가 신호를
  빠뜨리면 `test/architecture/domains/session-end-signal-boundary.spec.ts`가 실패하고, 보내지 않아도 되는 자리는 그 test의 예외 목록에 이유와 함께 둔다.
- 합성 계정 session(actor context의 계정 종류가 `MEMBER`가 아님)은 같은 전역 guard가 정지·재동의 판정보다 먼저 `@AllowSyntheticAccount()`
  밖 요청을 403 `AUTH_SYNTHETIC_ACCOUNT_NOT_ALLOWED`로 막는다. 선택 인증 route도 같고, 종류가 없는 actor도 거부한다
  (`docs/policies/account.md` AC-R19). 허용 route 목록은 접근 route matrix test가 단언한다.
- Renewal metric은 `renewed|recovered|required|stale|reused` outcome만 기록하고 session/user/token 식별자를 label로 사용하지 않는다.
- Missing/deleted/incomplete account login은 active hash와 같은 Argon2id profile의 canonical dummy hash를 검증한다. Active account lock은 cheap guard로 먼저 반환하는 명시적 예외다.
- 신규·dummy password hash와 seed/fixture는 Argon2id 19MiB/t=2/p=1 단일 profile을 공유한다. 아직 배포된 사용자 데이터가 없으므로 old-hash migration 분기는 두지 않는다. 4GB/2CPU H1~H7/H9 local constrained evidence와 H8/AWS reference 미수행 risk acceptance를 근거로 최초 배포 baseline을 확정했으며, 운영 지표가 기준을 벗어나면 별도 capacity/credential migration decision으로 재평가한다.
- Signup/Reset/Change/Login/Account deletion의 Argon 연산은 process-local admission을 공유한다. 기본 상한은 동시 4·대기 32·2초 timeout이고 overload는 native queue를 늘리지 않고 bounded 503으로 종료한다.
- Login account lock은 Postgres `LoginAttempt`의 5회/5분 기준이고, network throttle은 trusted `request.ip` 기준 30회/1분 burst와 120회/10분 sustained bucket이다.
- Password reset 성공은 grant consume, password update, session revoke와 함께 같은 serializable transaction에서 해당 subject의 `LoginAttempt`를 제거한다.
- HMAC lookup dimension은 `AUTH_PERSISTENCE_HMAC_KEY_VERSION:digest` 형식이며 key version과 secret을 함께 rotation한다. raw email/IP/UA를 metric label이나 security event dimension에 저장하지 않는다.
- Signup(가입 command는 `user/account-lifecycle/registration/`)은 account/display identity/academic identity/legal acceptance/grant consume/initial session/필수 audit을 하나의 transaction으로 commit한다(Read Committed, 규칙은 `user/account-lifecycle/README.md`).
- Change Password는 password CAS, 기존 session 전체 revoke, replacement session, mail outbox, 필수 audit을 하나의 serializable transaction으로 commit한다. 두 흐름 모두 credential만 반영되는 부분 성공 contract를 만들지 않는다.
- 이메일 확인 비밀번호 변경(AU-R157)은 로그인 회원의 자기 확인된 주소로 code를 보내고(`send-change-password-code`), 확인하면 그
  회원·주소·목적 `CHANGE_PASSWORD`에 묶인 grant를 주며(`verify-change-password-code`), `change-password/email-code`가 그 grant를
  지금 비밀번호 변경과 같은 transaction 핵심(`credentials/change-password.command.ts`) 첫 단계에서 한 번 소비한다. 로그인 실패
  기록은 지우지 않고 두 보안 사건에 방법 `email_code`를 남긴다.
- Change Password는 actor/session 기준 10회/10분 admission을 expensive password hash/verify 전에 적용한다(이메일 확인 변경 route와 같은 key, 가입 admission은 `account-lifecycle` README). 전역 요청 제한(계정과 route 기준, AU-R165)은 보조 경계이며 login account lock과 상태를 공유하지 않는다.
- Auth mail `ACCEPTED`는 provider 접수 상태다. 최종 delivery/bounce/complaint는 SES Configuration Set event publishing owner가 담당한다.
- 새 `forwardRef()`로 boundary 문제를 봉합하지 않는다.
- user 위 context의 production·spec code는 auth 접근 port만 import한다. raw password hash(`credentials/password-hashing/`, `hashPassword`·`verifyPasswordHash`)와 `@repo/account-contract`의 auth 정책 export는 auth 밖에서 쓰지 않는다([API README 모듈 경계](../../../README.md#9-모듈-경계)의 context graph test, auth 정책 export는 ESLint).
- auth API module은 Web rendering/hook/page/component를 소유하지 않는다.

## Architecture guard

Auth architecture/inventory guard는 `apps/api/test/architecture/`의 product-named surface가 소유한다. `apps/api/src/user/auth` root spec은 controller behavior spec만 남기고, cross-cutting architecture fitness는 architecture surface에서 고정한다.

- Root production TypeScript file은 `auth.module.ts`, `auth.controller.ts`만 허용한다.
- Root spec file은 `auth.controller.spec.ts`만 허용한다.
- `AuthService`는 controller-facing facade이며 direct Prisma/session/verification/login-attempt/security-event orchestration을 하지 않는다.
- `AuthModule` provider/export list는 `composition/auth.providers.ts`, `composition/auth.exports.ts`가 소유한다. `APP_GUARD` 등록 순서는 AuthLoginThrottlerGuard → AuthenticatedUserGuard → AccountRequestThrottlerGuard로 유지한다. 첫 guard는 주소로, 마지막 guard는 앞 guard가 확인한 계정으로 센다.
- Top-level `queries/`, `policies/`, `repositories` transition structure는 두지 않는다. Query/policy/repository는 각 owning slice 내부 파일명으로 둔다.
- Opaque session token primitive는 `sessions/opaque-token.ts`, password hash helper는 `credentials/password-hashing/password-hash.ts`가 canonical owner다.
- `application/auth-use-cases.service.ts` bucket은 두지 않는다. Workflow orchestration은 `verification/`, `credentials/`, `sessions/` slice-local use-case provider가 소유한다(가입은 `user/account-lifecycle/registration/`).
- Session lifecycle은 `sessions/` slice가 소유한다.
- Verification/credentials use case는 각 slice가 소유한다.
- Auth-local lifestyle parser와 generic `commands/` directory는 두지 않는다.
- Login-attempt/security-event use case는 각각 `login-attempts/`, `security-events/` slice가 소유한다.
- user 위 context는 `auth/access/authenticated-user.guard`, `auth/application/auth-actor-context.resolver`, `auth/auth.module`만 import한다(context graph test). Operations boundary는 조립 root(`lifecycle`)가 쓴다.
- policy/domain helper는 Nest provider와 `PrismaService`를 import하지 않는 pure boundary로 유지한다.

## Where to change auth behavior

- HTTP request/response parsing, cookie/header transport, and controller delegation: `auth.controller.ts`.
- Public route access mode, capability metadata, and current-user decorator behavior: `platform/security/access/`. How the guard applies them: `access/authenticated-user.guard.ts`.
- Controller-facing use-case delegation only: `application/auth.service.ts`.
- External-domain actor lookup: `application/auth-actor-context.resolver.ts`. Actor types: `platform/security/access/auth-actor-context.types.ts`.
- Account deletion password verification(`account-lifecycle`): `application/auth-password-verifier.service.ts`.
- Signup password hash port(`account-lifecycle`): `application/auth-password-hasher.service.ts`.
- Opaque session issue/renew/logout/revoke/current actor projection, 기기 목록·다른 기기 종료·다른 기기 모두 로그아웃·전체 종료: `sessions/`.
- Verification request cooldown/backstop, atomic code/outbox append: `verification/request/`.
- Verification code lookup, failed attempt/consume, verified+grant issue transition: `verification/challenge/`.
- Verification grant parse/resolve/consume helper: `verification/grant/`.
- Login, reset password, change password, and password hashing: `credentials/`.
- Recovery email register/change/delete and public find-email (AU-R159~AU-R162): `recovery-email/`.
- Signup nickname validation query, finalization admission, and signup orchestration: `apps/api/src/user/account-lifecycle/registration/`.
- Login failure lockout and PostgreSQL failure counter state: `login-attempts/account-lock/`.
- Login trusted-IP burst/sustained admission: `login-attempts/network-throttle/`.
- 회원의 요청 제한(AU-R165): 확인 전의 주소 기준은 `login-attempts/network-throttle/`, 계정 기준은 `access/account-request-throttler.guard.ts`. Route의 기본값은 `AUTH_THROTTLE_LIMIT`이고, 이 값을 바꾸면 session을 실은 요청의 주소 상한도 같은 비율로 바뀐다. 거절은 `api_auth_member_throttle_total`에 범위로만 센다. 한도는 instance마다 memory에 둔다.
- Audit/security event sanitize and persistence: `security-events/`.
- Encrypted auth mail envelope, transactional outbox append, bounded dispatcher, and delivery lifecycle: `mail/`.
- Auth mail body render (the confirmed code card design as HTML and the same words as text, no link in the auth mails, light token copy checked against the Web token CSS by `test/architecture/domains/user/auth-mail-theme-tokens.spec.ts`): `mail/auth-mail-*.ts`, drawn by the shared card in `../../platform/mail/mail-*.ts`.
- Rendered auth mails kept as data for the Web mail preview, so the Web needs no renderer of its own (one JSON per mail with the subject, HTML and text; `nest build` does not compile them), kept equal to the renderer's output by `test/operations/auth-mail/auth-mail-render-fixtures.spec.ts`: `mail/__fixtures__/`.
- Legal revision notice mail (`LEGAL_REVISION_NOTICE`): the outbox writer queues one row per member that has not withdrawn for a version the legal module hands over through the lifecycle sweep, at five mails a second counted over every notice mail not yet due (`availableAt`; a version's mails start the second after the last queued one), expiring at the effective instant. The dispatcher does not send a notice of a withdrawn version or to a member who withdrew before their mail's turn (account deletion ends the member's queued notices in its transaction; the dispatcher checks a mail it already claimed), and the outbox lag counts from `availableAt`. Document names, the public version address and the no-link body for the two documents without a public page: `mail/auth-mail-legal-notice.ts`.
- Provider selection, auth mail tags and the monitoring wrapper: `adapters/email/`. SES payload/receipt mapping and the bounded provider error category: `../../platform/mail/`.
- Shared response/user/session projection helpers: `mappers/`.
- Auth table disposal tasks (session, login lock, verification code, code request log, security event): `operations/cleanup/auth-retention-disposal.tasks.ts`.
- Verification/credential/password-hash/mail flow metrics: 각 owning slice의 `*-metrics.service.ts`(가입 metric은 `account-lifecycle`).
- AuthModule metric definition catalog: `observability/auth-metric.definitions.ts`.
- Auth route access matrix, domain context matrix, root-only/no-JWT architecture guard: `architecture/security/auth-access-route-matrix.spec.ts`, `architecture/domain-context/domain-context-route-matrix.spec.ts`, `architecture/domains/user/auth-*-boundary.spec.ts`. Import 경계는 `architecture/contexts/context-graph.spec.ts`, `forwardRef` 금지는 `apps/api/eslint.config.mjs`.
- Password policy source/import boundary: `architecture/domains/user/auth-password-policy-boundary.spec.ts`.
- Shared auth request/response/policy/session contracts: `packages/account/contract/src/auth/**`; public imports use the single `@repo/account-contract` entry only.

## Useful verification

```bash
pnpm --dir apps/api exec vitest run --config ./vitest.config.unit.ts --maxWorkers=50% \
  test/architecture/domains/user/auth- \
  test/architecture/domains/user/auth-password-policy-boundary.spec.ts \
  test/architecture/security/auth-access-route-matrix.spec.ts \
  test/architecture/domain-context/domain-context-route-matrix.spec.ts \
  src/user/auth/application/auth.service.spec.ts \
  src/user/auth/verification/auth-verification-use-cases.service.spec.ts \
  src/user/account-lifecycle/registration/auth-registration-use-cases.service.spec.ts \
  src/user/auth/credentials/auth-credential-use-cases.service.spec.ts \
  src/user/auth/sessions/auth-session-use-cases.service.spec.ts \
  src/user/auth/sessions/auth-session.service.spec.ts \
  src/user/auth/credentials/login.command.spec.ts \
  src/user/auth/credentials/reset-password.command.spec.ts \
  src/user/auth/credentials/change-password.command.spec.ts \
  src/user/account-lifecycle/registration/signup.command.spec.ts \
  src/user/auth/application/auth-password-hasher.service.spec.ts \
  src/user/auth/sessions/opaque-token.spec.ts \
  src/user/auth/sessions/session-device.policy.spec.ts \
  src/user/auth/verification/auth-verification.service.spec.ts \
  src/user/auth/verification/request/auth-verification-request.repository.spec.ts \
  src/user/auth/verification/challenge/auth-verification-challenge.repository.spec.ts \
  src/user/auth/verification/grant/auth-verification-grant.repository.spec.ts \
  src/user/account-lifecycle/registration/signup-nickname-validation.query.spec.ts \
  src/user/account-lifecycle/registration/signup-submission-admission.service.spec.ts \
  src/user/auth/login-attempts/account-lock/auth-login-attempt.service.spec.ts \
  src/user/auth/login-attempts/network-throttle/auth-login-throttler.guard.spec.ts \
  src/user/auth/login-attempts/network-throttle/auth-throttle.options.spec.ts \
  src/user/auth/access/account-request-throttler.guard.spec.ts \
  src/user/auth/access/authenticated-user.guard.spec.ts
pnpm api:typecheck
pnpm --dir apps/api exec eslint <changed files without apps/api prefix>
git diff --check
```
