# 인증 정책

## 문서 범위

이 문서는 본인 인증, 로그인, 세션, 비밀번호를 다룬다.

- 계정 식별 체계와 회원가입 단계: [account.md](./account.md)
- 프로필 필드 상세 구조(프로필 기본 정보·학업 identity 포함): [profile-model.md](./profile-model.md)
- 이용 자격과 시즌별 기능 허용 범위: [access-eligibility.md](./access-eligibility.md), [season-lifecycle.md](./season-lifecycle.md)

## 본인 인증

| 항목                    | 정책                              |
| ----------------------- | --------------------------------- |
| **AU-R1** 인증 수단     | `@kangwon.ac.kr` 이메일 인증 코드 |
| **AU-R2** 인증 코드 TTL | 600초                             |
| **AU-R3** SSO / OAuth   | 도입하지 않음                     |
| **AU-R4** 2FA           | 도입하지 않음                     |

**AU-R5** 재학생 확인은 학교 이메일 인증으로 처리한다.
기숙사 입주 여부는 인증 단계에서 판별하지 않고, 건물 배정 입력을 통한 자기 신고 모델을 사용한다.

## 로그인과 세션

| 항목                            | 정책                                                  |
| ------------------------------- | ----------------------------------------------------- |
| **AU-R6** 로그인 방식           | 이메일 + 비밀번호                                     |
| **AU-R7** 세션 방식             | DB-backed opaque access/session token + renewal token |
| **AU-R8** 로그인 유지 체크      | renewal token의 browser 종료 후 유지 여부 선택        |
| **AU-R9** 동시 로그인           | 우선 허용                                             |
| **AU-R10** 로그인 실패 잠금     | 5회 실패 시 5분 잠금                                  |
| **AU-R11** 로그인 IP 제한       | 30회/1분 burst, 120회/10분 sustained                  |
| **AU-R12** 비밀번호 재설정      | 이메일 인증 코드 후 새 비밀번호 설정                  |
| **AU-R13** 이전 비밀번호 재사용 | 현재 비밀번호와 동일한 값으로 변경 불가               |

### Auth 세션/보안 결정 baseline

**AU-R14** 현재 구현은 access token만으로 세션 authority를 삼지 않는다. API는 `AuthSession` DB row를 생성하고 DB session row의 `revokedAt`/`expiresAt`/token hash 상태를 다시 확인한다. 현재 제품 baseline은 **DB-backed session/token family를 canonical source-of-truth**로 유지하고 client transport는 opaque access/session token을 사용한다. 과거 short access JWT bridge는 이행 중 선택지였으며 현재 제품 transport가 아니다.

| 결정                               | 정책                                                                                                                                  | 선택하지 않은 대안 / 후속                                                                                                |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| **AU-R15** Transport               | `AuthSession`/token family + opaque access/session token을 제품 baseline으로 둔다                                                     | JWT-only/bridge 장기 유지는 forced logout/reuse detection/Remember Me 요구와 맞지 않아 기각                              |
| **AU-R16** Remember Me TTL         | 체크 시 7일 persistent renewal, 미체크 시 24시간 absolute TTL의 browser-session renewal을 사용한다. access token은 모두 15분이다      | 미체크 access TTL을 24시간으로 늘리거나 15분 뒤 재로그인을 강제하는 방식은 기각                                          |
| **AU-R17** Redis                   | 이번 milestone에서는 Postgres authoritative를 유지한다. Redis는 distributed throttling/cache 후보일 뿐 source-of-truth가 아니다       | multi-instance throttle 우회, RDS auth write IOPS 병목, auth p95 latency 악화가 관측되면 후속 이슈에서 검토              |
| **AU-R18** Email/alert             | `EmailSender` adapter, mail success/failure metric, security event schema를 먼저 고정한다                                             | provider/alert destination은 배포/운영 채널 확정 후 후속 결정                                                            |
| **AU-R19** Secret store            | dev/test는 env, AWS production origin은 Secrets Manager, Lightsail application read source는 read-only mounted files다                | JWT signing keyset은 현재 transport에서 사용하지 않는다. 실제 account/region/role/prefix는 release evidence에서 확정한다 |
| **AU-R20** DB role                 | runtime/worker/migration/read-only credential matrix + smoke test를 먼저 둔다                                                         | Prisma client/pool 분리는 RDS connection budget 확인 후 후속 검토                                                        |
| **AU-R21** Reset verification ACID | reset code/proof 발급·검증·consume은 advisory lock + conditional update + serializable retry를 기본 전략으로 한다                     | serializable-only, row-lock-only, application mutex는 race 방어가 불충분하거나 multi-instance에 부적합                   |
| **AU-R22** Capability seed         | `user:read:self`, `user:update:self`, `auth:session:revoke:self`, `auth:password:change:self`로 시작한다                              | Admin/BackOffice capability 구현은 별도 BackOffice scope에서만 다룬다                                                    |
| **AU-R23** Cookie/CSRF             | production은 `__Host-` cookie, `httpOnly`, `secure`, `sameSite=Lax`, `Path=/`, no Domain과 origin/Fetch Metadata 관찰을 기준으로 한다 | `SameSite=None`/cross-site cookie는 실제 cross-site 배포 요구가 있을 때 후속 재검토                                      |
| **AU-R24** Web scope               | Web 작업은 BFF route/helper/cookie/session transport와 BFF test로 제한한다                                                            | Rendering, React hook, page/component state, onboarding modal/CTA는 #260에서 후속 처리                                   |

### Login/session 결과 의미

- **AU-R25** `unauthenticated`는 token 부재, 만료, revoke, 삭제 계정처럼 인증 authority가 정상적으로 비로그인 상태를 확정한 결과다. 이 경우에만 BFF가 auth cookie를 정리할 수 있다.
- **AU-R26** `unavailable`은 network timeout, upstream 5xx, schema mismatch, 일시적인 DB 장애처럼 로그인 여부를 확정하지 못한 결과다. BFF는 이 상태에서 기존 auth cookie를 지우지 않는다.
- **AU-R27** API session 결과는 `authenticated=true`일 때 user가 필수이고, `authenticated=false`일 때 내부 rejection reason을 포함한다. Browser는 내부 reason 대신 `authenticated`, `unauthenticated`, `unavailable`의 tri-state만 받는다.
- **AU-R28** 존재하지 않거나 삭제되었거나 account identity가 불완전한 계정의 login도 active account와 같은 profile의 canonical dummy Argon hash를 검증한다. 사용자 응답은 잘못된 비밀번호와 동일하게 유지한다.

### Production 이메일 발송 baseline

- **AU-R29** 이메일 인증 코드와 비밀번호 재설정 코드는 production에서 logger/stub output으로 전달하지 않는다.
- **AU-R30** `StubEmailSenderService`처럼 verification/reset code를 log에 출력하는 sender는 local/test/development 전용이다.
- **AU-R31** Production auth email sender는 `EMAIL_PROVIDER=ses` 경로의 SESv2 adapter 또는 동등한 실제 provider를 사용한다.
- **AU-R32** `EMAIL_SENDER` public port는 monitoring wrapper를 유지하고, concrete sender 선택은 stub/local과 SES/production delegate 경계에서 이뤄진다.
- **AU-R33** SES sender는 verified domain 또는 verified email address를 사용한다. Production 발송 전 domain identity와 DKIM 설정을 권장한다.
- **AU-R34** SES sandbox 상태에서는 수신자도 verified identity여야 하므로 실제 사용자 발송 전 production access 해제가 필요하다.
- **AU-R35** SES email sending 자체에는 static outbound IP가 필수 조건이 아니다.
- **AU-R36** `MonitoredEmailSenderService`는 provider success/failure를 security event와 metric으로 남기되, raw verification code, reset proof, auth token, provider credential을 metadata/log에 저장하지 않는다.
- **AU-R37** Provider config invalid는 production readiness failure로 본다. Provider transient failure는 auth email operation failure로 기록하고 alert/degraded 판단 입력으로 사용한다.
- **AU-R38** SES/AWS provider error는 `CONFIG_INVALID`, `ACCESS_DENIED`, `MESSAGE_REJECTED`, `THROTTLED`, `TRANSIENT`, `UNKNOWN` 같은 bounded category로만 보관한다. 운영 진단 log에는 그 category 옆에 provider 오류 이름(영숫자 code 모양만, 아니면 `Other`), HTTP status, 정해진 목록에서 고른 hint만 더하고 provider 원문 메시지·주소·식별자는 남기지 않는다.

### Auth 상태 / 정책 matrix

| 상태 축                                                       | 정책                                                                                                                                 |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| **AU-R39** email verified/unverified                          | verified 전 protected API는 거부한다. signup/reset verification public API는 neutral response와 throttling을 적용한다                |
| **AU-R40** ACTIVE/SUSPENDED/BANNED, 탈퇴 시각                 | 탈퇴는 없는 계정. SUSPENDED(DB 시각이 끝 시각 전·없음)·BANNED는 맞는 비밀번호에만 제한 code, session은 행 두고 거부(재사용은 AU-R45) |
| **AU-R41** login allowed/lockout/throttled                    | account lockout은 Postgres 기준이고 IP burst/sustained throttle은 별도 guard다. Hash global guard는 capacity metric gate를 둔다      |
| **AU-R42** password reset requested/verified/consumed/expired | reset code/proof는 single-use, expiry/consume race-safe, neutral response를 유지한다                                                 |
| **AU-R43** rememberMe on/off                                  | on은 7일 persistent renewal, off는 24시간 absolute TTL + browser-session renewal cookie를 사용한다. access token은 모두 15분         |
| **AU-R44** session active/revoked/expired                     | revoked/expired는 DB gate에서 fail-closed. logout current, reset/delete/logout-all은 all-session revoke 정책을 따른다                |
| **AU-R45** refresh/renew token valid/previous/reused          | current token은 rotate한다. 직전 token은 8초 동안 stale로 분류하고, 그 밖의 old token은 suspected reuse + family revoke 대상이다     |
| **AU-R46** access token current/expired/legacy JWT            | current opaque token hash만 통과한다. `sessionTokenExpiresAt` 만료, revoked/탈퇴/정지, legacy JWT-like token은 fail-closed한다       |
| **AU-R47** public/optional/protected API                      | route metadata로 분류한다. protected는 actor context 필수, optional은 actor context nullable                                         |

### Public / optional / protected API inventory baseline

| 구분                                        | 현재/계획 API 예시                                                                                                                                                                                                                                                                                                       | 기준                                                                                                                                                                                                             |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **AU-R48** Public auth                      | `send-signup-code`, `send-reset-code`, `verify-email-code`, `verify-reset-code`, `signup/validate-nickname`, `signup`, `login`, `reset-password`, `renew-session`, `find-email/code`, `find-email/verify`                                                                                                                | 인증 없이 접근 가능하되 neutral response, throttling, security event 기준을 적용한다                                                                                                                             |
| **AU-R49** Optional auth                    | `GET /auth/session`, `POST /auth/logout`                                                                                                                                                                                                                                                                                 | auth가 없거나 invalid/old JWT-like token이면 actor context 없이 통과하고, valid opaque token이면 actor context를 request에 싣는다. Logout revoke 여부는 service-level access/renewal token hash proof가 결정한다 |
| **AU-R50** Protected self-service auth/user | `POST /auth/change-password`·`change-password/email-code`·`send-change-password-code`·`verify-change-password-code`, `GET·DELETE·POST /auth/sessions`, `GET/PATCH /api/users/me`, `PATCH /api/users/me/onboarding`, `POST /api/users/me/delete`, `GET·POST·DELETE /auth/recovery-email`·`POST /auth/recovery-email/code` | `@CurrentUser()` actor context와 self-service capability 기준을 적용한다. `logout`은 renewal-token-only revoke 보존을 위해 Optional auth로 분리한다                                                              |
| **AU-R51** Protected domain API             | chat/match/profile/notification/season-participation/roommate-search API                                                                                                                                                                                                                                                 | 우선 authenticated-only protected로 유지하고, route/action별 capability가 필요해질 때 `@RequireCapability()`에 추가한다                                                                                          |
| **AU-R52** Operational/admin                | auth security event 조회, forced logout, audit disclosure                                                                                                                                                                                                                                                                | 이번 milestone에서 BackOffice 구현은 제외한다. 사용자 API session은 운영 capability를 갖지 않고 DB role boundary만 남긴다. 운영 기능은 백오피스가 소유한다                                                       |

### 회귀 테스트 baseline

- **AU-R53** Web BFF `apps/web/src/app/api/auth/__tests__/shared.test.ts`는 Remember Me persistent cookie가 7일 session/token family TTL을 따르는지 검증한다.
- **AU-R54** session dependency 장애는 browser `unavailable`로 유지되고 cookie clear 또는 login redirect를 일으키지 않아야 한다.
- **AU-R55** 동일 renewal token의 동시 요청은 하나만 성공하고 나머지는 8초 grace 안에서 stale로 수렴하며 session family를 revoke하지 않아야 한다.
- **AU-R56** `rememberMe=false`도 renewal token을 발급하되 access/renewal cookie에 `Max-Age`를 두지 않아 browser-session cookie로 유지한다.
- **AU-R57** missing/deleted/incomplete account login은 canonical dummy hash verify를 수행해야 한다.
- **AU-R58** Login network throttle은 계정 잠금과 분리한다. Trusted proxy topology로 산출된 IP 기준 30회/1분 burst와 120회/10분 sustained bucket을 적용하며, 정상 shared-IP 20명 burst는 허용 범위다.
- **AU-R59** Direct/local API는 forwarding header를 신뢰하지 않는다. Production은 `HTTP_TRUST_PROXY_HOPS` 또는 `HTTP_TRUST_PROXY_CIDRS` 중 실제 ingress topology 하나만 설정한다.
- **AU-R60** Web rendering/hook/page/component UX는 auth 정책 baseline의 구현 범위가 아니다. Auth 영역의 Web 변경은 BFF route/helper/cookie/session transport에 한정하고, UI 후속은 #260에서 다룬다.
- **AU-R61** Reset/password/session revoke baseline은 기존 API unit/integration test가 보호한다. 특히 reset 성공 시 verification consume/password update/all-session revoke/login lock clear, rollback, 동시 reset proof consume race가 covered 상태다.
- **AU-R62** 회귀 테스트는 reset/change password 분리, neutral response, current/other session revoke semantics를 고정해야 한다.
- **AU-R63** 세션 회귀 테스트는 renew rotation race, reuse detection, family revoke, logout-all/reset/delete와 renewal 동시 race를 고정해야 한다.

### Reset/change password 계약 baseline

- **AU-R64** `send-reset-code`는 존재/비존재/삭제/미인증 계정 모두 같은 성공 응답을 유지한다. 실제 reset code 발급 eligibility는 탈퇴하지 않은(탈퇴 시각 없음) emailVerified 계정으로 제한하며 정지 상태와는 무관하다.
- **AU-R65** `verify-reset-code`는 missing/deleted/unverified 상태를 노출하지 않는다. 해당 상태에서는 code 검증 service로 진입하지 않고 기존 invalid-code 응답과 같은 contract를 반환한다.
- **AU-R66** `reset-password`는 missing/deleted/unverified/expired/consumed proof 상태를 모두 reset restart required contract로 처리한다. 성공 시 새 access token을 발급하지 않고 password update + verification proof consume + active session all-revoke를 같은 serializable transaction 안에서 처리한다.
- **AU-R67** `change-password`는 로그인 상태의 protected API이며 forgot/reset-password와 route/contract를 공유하지 않는다. Request는 `currentPassword`와 `newPassword`만 허용한다. 지금 비밀번호를 모르는 회원의 이메일 확인 변경은 따로 route(`POST /auth/change-password/email-code`, `AU-R157`)이고, 이 route의 요청 규칙과 contract는 바꾸지 않는다.
- **AU-R68** `change-password` 성공 시 현재 비밀번호를(이메일 확인 변경은 변경 확인 grant를, `AU-R157`) 검증하고, 새 비밀번호 정책과 동일 비밀번호 금지를 적용한 뒤 기존 active session을 모두 revoke한다. 그 다음 현재 session continuity를 위해 새 `AuthSession`/access token을 발급하며, 기존 session의 `rememberMe` 값을 새 session에 보존한다. 현재 access token은 opaque token이다.
- **AU-R69** Web 변경은 `/api/auth/change-password` BFF route/helper와 이메일 확인 변경의 BFF route 셋(`/api/auth/send-change-password-code`·`/api/auth/verify-change-password-code`·`/api/auth/change-password/email-code`, `AU-R157`)에 한정한다. BFF는 upstream `accessToken`/`renewalToken`/`rememberMe`를 브라우저 JSON에 노출하지 않고 httpOnly 인증 cookie(access는 `auth-token`, renewal은 따로, `AU-R72`)로만 회전한다. 이메일 확인 변경의 변경 확인 grant도 브라우저 JSON에 두지 않고 그 목적의 httpOnly cookie에만 두며, 변경 요청 때 `X-Auth-Verification-Grant` header로 넘기고 새 인증 코드 요청, 변경 성공, 처음부터 다시(`AUTH_CHANGE_PASSWORD_RESTART_REQUIRED`) 때 지운다.
- **AU-R157** 이메일 확인 비밀번호 변경: 지금 비밀번호를 모르는 로그인 회원은 자기 가입 이메일로 받은 code를 확인해 비밀번호를 바꾼다.
  - `POST /auth/send-change-password-code`(body 없음)는 그 session 회원의 탈퇴하지 않은 확인된 주소로만 code를 보낸다. 주소를 요청에서 받지 않고, 쓸 주소가 없으면 `AUTH_REAUTHENTICATION_REQUIRED`다.
  - `POST /auth/verify-change-password-code`(body `{ code }`)는 code가 맞으면 그 주소·목적 `CHANGE_PASSWORD`·그 회원에 묶인 변경 확인 grant(`changePasswordGrant`, 15분)를 응답한다. code 10분·5번 틀리면 폐기, 재요청 30초·10분 5번, 확인 1분 5회는 재설정 code와 같고 목적마다 따로 센다.
  - `POST /auth/change-password/email-code`는 `X-Auth-Verification-Grant` header의 grant와 body `{ newPassword }`를 받는다. grant가 없거나 다른 목적·회원·주소의 것이거나 기한이 지났거나 이미 쓰였으면 비밀번호와 session을 그대로 두고 `AUTH_CHANGE_PASSWORD_RESTART_REQUIRED`로 처음부터 다시 하게 한다.
  - 성공 결과(대체 session·다른 session revoke·변경 알림 메일)는 `AU-R68`·`AU-R100`과 같다. grant는 변경 transaction 안에서 한 번만 소비하고 로그인 실패 기록은 지우지 않는다. `SESSION_REVOKE_ALL`·`CHANGE_PASSWORD_SUCCEEDED` 사건에 방법 `email_code`를 남긴다.
  - 세 route는 capability `auth:password:change:self`이고 합성 계정 허용 표시가 없으며(합성 계정은 code를 받지 못한다) 재동의 허용 목록 밖이다.
  - 변경 확인 메일(`PASSWORD_CHANGE_VERIFICATION`)은 가입·재설정 code 메일처럼 누르는 link 없이 code와 만료 시간만 싣고 제목과 미리보기 줄에 code를 넣지 않는다.

### 베타 가입 허용 목록

- **AU-R158** 사용자 API의 가입 방식(`AUTH_SIGNUP_MODE`)이 `allowlist`면 운영 runtime secret의 허용 목록(`AUTH_SIGNUP_ALLOWLIST`, 정규화한 학교 주소의 JSON 배열, 초대가 없으면 `[]`)에 있는 주소만 가입한다. `open`은 모든 학교 주소가 가입하는 값이다. 베타 기간의 가입 자격은 [access-eligibility.md AE-R1](./access-eligibility.md)이 소유하고 이 규칙은 그 판정 방식이다.
  - 가입 code 요청은 형식·학교 domain 검사와 요청 제한(전역 auth throttle, 주소별 cooldown·backstop 요청 기록) 뒤에 판정한다. 목록 밖 주소면 code와 메일을 만들지 않고 최소 응답 시간을 지킨 뒤 `AUTH_SIGNUP_NOT_INVITED`(403, '베타 기간이라 초대된 계정만 가입할 수 있어요.')로 답한다.
  - 가입 완료도 같은 판정으로 막아, 목록에서 뺀 주소가 이미 받은 code·grant로 가입하지 않는다.
  - 재설정·로그인·비밀번호 변경은 이미 가입한 계정이라 판정하지 않는다.
  - 목록 값은 운영자가 runtime secret에서 바꾸고 API 배포 document를 다시 실행해야 반영된다. 목록 값과 주소는 tracked 파일과 기록에 두지 않는다.

### 복구 이메일과 이메일 찾기

- **AU-R159** 복구 이메일: 가입을 마친 회원은 원하면 학교 밖 이메일 하나를 복구 이메일로 등록한다. 쓰임은 이메일 찾기(`AU-R160`)뿐이고 비밀번호 재설정은 학교 메일 code(`AU-R12`)만 쓴다. 저장은 auth가 소유하는 회원당 한 행(`UserRecoveryEmail`)이고 한 주소는 한 계정에만 등록된다.
  - `GET /auth/recovery-email`은 `NONE` 또는 등록한 주소 전체를 응답한다.
  - `POST /auth/recovery-email/code`(body `{ email, consent? }`)는 학교 메일 domain(`KNU_EMAIL_DOMAIN`) 주소와 그 회원의 로그인 이메일을 code 없이 `AUTH_RECOVERY_EMAIL_SCHOOL_ADDRESS`로 거절한다. 처음 등록이면 선택 동의(`consent: true`)가 있어야 하고 없으면 `AUTH_RECOVERY_EMAIL_CONSENT_REQUIRED`다. 바꾸기는 같은 항목·목적·보유 기간이라 동의를 다시 묻지 않는다. 동의하지 않아도 다른 기능은 그대로다.
  - `POST /auth/recovery-email`(body `{ email, code }`)는 그 주소로 보낸 code가 맞을 때만 저장한다. 다른 계정에 등록된 주소는 code가 맞은 뒤에만 `AUTH_RECOVERY_EMAIL_IN_USE`로 거절해 그 주소를 읽는 사람만 안다. 처음 등록은 동의 시각과 그때 시행 중이던 개인정보 처리방침 판을 남긴다. 바꾸기는 같은 transaction에서 새 주소를 쓰고 전 주소와 그 주소로 찾는 인증 기록(code·요청 행)을 지운다.
  - `DELETE /auth/recovery-email`은 그 transaction에서 행과 그 주소의 인증 기록을 지우고, 등록이 없어도 같은 성공을 응답한다. 탈퇴도 탈퇴 transaction에서 같이 지운다(보존 기간은 [data-retention.md DR-R24](./data-retention.md)).
- **AU-R160** 이메일 찾기: 공개 `POST /auth/find-email/code`(body `{ email }`)는 등록된 복구 주소든 아니든 같은 성공 응답·같은 최소 응답 시간·같은 요청 제한이고(`AU-R64`와 같은 원칙) 등록된 주소에만 code 메일을 보낸다. 공개 `POST /auth/find-email/verify`(body `{ email, code }`)는 code가 맞으면 그 계정의 로그인 이메일(`loginEmail`)을 응답하고, 틀린 code와 등록 안 된 주소는 같은 `AUTH_VERIFICATION_CODE_INVALID`다. 정지 계정도 찾을 수 있고(로그인 때 제한 화면), 탈퇴 계정은 행이 없어 찾지 못한다.
- **AU-R161** 두 확인 목적은 `RECOVERY_EMAIL`(`subjectKey`는 새 주소, `eligibleUserId`는 요청 회원)과 `FIND_EMAIL`(`subjectKey`는 복구 주소, `eligibleUserId`는 그 주소의 계정)이다. code는 발급 때 그 회원에 묶여 다른 회원의 확인에 쓰지 못한다. code 길이·10분 만료·5번 틀리면 폐기·재요청 30초와 10분 5번은 재설정 code와 같은 규칙과 값이고 목적마다 따로 센다. 확인은 grant를 응답하지 않고 API가 저장·응답 transaction 안에서 목적 lock 아래 한 번 소비하므로(`AU-R97`) 쓰인 code로 다시 저장하거나 찾지 못한다. 인증 메일(`RECOVERY_EMAIL_VERIFICATION`·`FIND_EMAIL_VERIFICATION`)은 가입·재설정 code 메일처럼 누르는 link 없이 code와 만료 시간만 싣고 제목과 미리보기 줄에 code를 넣지 않는다.
- **AU-R162** 로그인 회원 route 넷은 재동의 gate(`AU-R156`) 뒤이고 다시 인증을 묻지 않으며 합성 계정 허용 표시가 없다(합성 계정은 거부). 읽기는 capability `user:read:self`, 나머지 셋은 `user:update:self`다. 전역 auth throttle 위에 code 요청은 network마다 10분 5번, 저장과 찾기 확인은 1분 5번이고, 넘으면 429다.

### Session renewal baseline

- **AU-R70** Remember Me는 cookie flag가 아니라 `AuthSession.refreshTokenHash` 기반 renewal token family로 동작한다. 별도 migration 없이 기존 nullable `refreshTokenHash`를 family seed/current renewal token hash로 사용한다.
- **AU-R71** `rememberMe=false`도 renewal token을 발급한다. DB session absolute TTL은 24시간이며 access/renewal cookie는 `Max-Age` 없는 browser-session cookie로 둔다.
- **AU-R72** `rememberMe=true`는 7일 `AuthSession` absolute TTL과 renewal httpOnly cookie를 사용한다. Web BFF는 access token과 renewal token을 서로 다른 cookie로 저장한다.
- **AU-R73** `POST /auth/renew-session`은 current renewal token을 rotate하고 새 access token과 다음 renewal token을 반환한다.
- **AU-R74** rotation 직전 renewal token은 8초 grace 동안 `AUTH_SESSION_RENEWAL_STALE`과 retry delay를 반환하며 cookie를 변경하거나 session을 revoke하지 않는다. grace를 벗어난 old/unknown token만 suspected reuse로 보고 session family를 revoke한다.
- **AU-R75** renewal rotation은 serializable transaction 안에서 current `refreshTokenHash`, `revokedAt`, `expiresAt`, `rememberMe` 조건부 update로 처리한다. logout/reset/delete가 먼저 session을 revoke하면 renewal은 fail-closed로 실패한다.
- **AU-R76** Browser bootstrap은 side effect를 숨긴 GET 대신 `POST /api/auth/session/resolve`를 사용한다. BFF는 access cookie 검증 실패와 renewal cookie 존재 여부를 구분해 `/auth/renew-session` 후 API `/auth/session`을 재조회한다.
- **AU-R77** API `GET /auth/session`은 cookie를 변경하지 않는 pure query이며 authoritative rejection reason을 BFF에 제공한다. Browser에는 내부 reason이나 access/renewal token을 노출하지 않는다.
- **AU-R78** 인증 판정에서 Web Proxy는 dependency 조회를 수행하지 않고 auth transport cookie 존재 여부만 optimistic gate로 사용한다. 최종 redirect와 recovery는 client session resolve가 담당한다. 법적 문서 판 주소(`/terms`·`/privacy`의 `?version=`)에서 Proxy가 user API로 판이 있는지 확인하는 것은 인증 판정에 쓰지 않고, 확인하지 못하면 page에 맡긴다.
- **AU-R79** BFF는 stale 응답에서 한 번만 backoff/retry하고, 계속 stale이거나 dependency 오류이면 browser `unavailable`을 반환한다. timeout/5xx/invalid schema에서도 auth cookie를 유지한다.
- **AU-R80** `logout`은 access token뿐 아니라 renewal cookie의 session id도 revoke 후보로 전달한다. `reset-password` BFF 성공 응답은 기존 auth cookies를 지워 reset/relogin 정책과 맞춘다.
- **AU-R81** Rendering, React hook, page/component UX는 #260 범위이며 auth API/session policy에 포함하지 않는다.

### Opaque session transport baseline

- **AU-R82** Access transport는 short JWT bridge가 아니라 opaque access/session token이다. token 값은 `v1.<sessionId>.<random>` 형식의 bearer secret이며, client는 token 내용을 해석하지 않는다.
- **AU-R83** DB에는 raw access token을 저장하지 않고 `AuthSession.sessionTokenHash`만 저장한다. `sessionTokenHash`는 unique/point lookup authority이며, `sessionTokenExpiresAt`은 short access token TTL(15분)을 소유한다.
- **AU-R84** `AuthSession.expiresAt`은 session/renewal family absolute TTL이다. `rememberMe=false`는 24시간 absolute TTL과 browser-session renewal cookie를 사용하고, `rememberMe=true`는 7일 absolute TTL과 persistent renewal cookie를 사용한다. access token은 두 경우 모두 15분이며 access cookie는 `Max-Age`가 없는 session cookie로 유지하고 renewal rotation으로 복구한다.
- **AU-R85** Renewal rotation은 현재 hash를 `previousRefreshTokenHash`로 이동하고 DB clock 기준 8초 동안만 `previousRefreshTokenValidUntil`과 함께 보존한다. 이 구간의 직전 token은 정상 multi-tab 경쟁으로 보고 stale 응답만 반환하며 session을 폐기하지 않는다. Grace가 끝난 직전 token과 그 밖의 unknown token은 reuse로 분류해 session family를 revoke한다.
- **AU-R86** Browser는 stale 응답에서 cookie를 변경하지 않고 짧은 backoff 후 session resolve를 한 번만 재시도한다. 재시도도 stale이거나 dependency를 확인할 수 없으면 기존 cookie를 보존한 `unavailable`로 수렴한다.
- **AU-R87** 요청 인증은 `JwtService`/`JWT_SECRET`/JWT `sid` payload에 의존하지 않는다. `getSession`, `@CurrentUser()` guard, logout current, chat realtime ticket 발급 등 access-token entrypoint는 opaque token hash lookup을 공유한다.
- **AU-R88** old JWT-like access token은 grace window 없이 reject한다. 기존 active session row는 유지하지만 `sessionTokenHash`가 없는 access-only request는 재로그인이 필요하다. Remember Me renewal cookie가 있으면 renewal endpoint가 새 opaque access token으로 복구한다.
- **AU-R89** Production Web BFF cookie는 `__Host-auth-token`, `__Host-auth-renewal-token`을 사용한다. Development/test HTTP runtime은 `auth-token`, `auth-renewal-token`을 유지한다.
- **AU-R90** Production cookie는 `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`, no `Domain`을 강제한다. Canonical public origin은 코드에 hostname을 고정하지 않고 production HTTPS `NEXT_PUBLIC_APP_URL`로 주입한다.
- **AU-R91** BFF는 upstream access/renewal token과 login user summary를 browser JSON에 노출하지 않고 최소 결과 DTO와 httpOnly cookie만 반환한다. Auth response는 `Cache-Control: no-store`를 사용한다.
- **AU-R92** #206 JWT key rotation은 JWT bridge 제거로 대체 충족한다. JWT가 auth transport path에 다시 남는 예외가 발견되면 release blocker로 올리고 `kid`/keyset/dual verification period를 별도 Decision으로 재검토한다.

### 기기 목록과 전체 종료 baseline

- **AU-R155** 세션 기기 목록: `AuthSession`은 기기 구분을 위해 client 종류(`WEB`·`MOBILE`), 기기 이름, 마지막 사용 시각만 더 둔다.
  - client 종류는 로그인·가입·비밀번호 변경 요청의 `X-Auth-Client-Kind` header 값이고, 없거나 모르는 값이면 `WEB`이다. 표시에만 쓰고 권한 판단에 쓰지 않는다.
  - 기기 이름은 사용자 에이전트에서 주요 브라우저·OS 고정 표로 고른 '브라우저 · OS'이고, 모르면 '알 수 없는 기기'다. 원문 사용자 에이전트와 IP는 session 행에 두지 않는다.
  - 마지막 사용 시각은 로그인과 session 갱신 때 DB 시각으로 바뀐다.
  - `GET /auth/sessions`는 그 회원의 끝나지 않은(철회되지 않고 절대 만료 전) session을 마지막 사용 순으로 보이고, 요청한 session을 현재 기기로 표시한다.
  - `DELETE /auth/sessions/:sessionId`는 그 회원 자신의 끝나지 않은 다른 session만 끝낸다. 다른 회원의 session과 끝난 session은 404, 요청한 session은 409(로그아웃으로 끝냄)다. 끝난 기기는 다음 요청부터 다시 로그인해야 한다.
  - `POST /auth/sessions/revoke-others`는 요청한 session을 뺀 그 회원 자신의 끝나지 않은 session을 한 번에 끝내고 끝낸 수(`revokedCount`)를 응답한다. 다른 기기가 없으면 0으로 성공하고, 다른 회원의 session과 이미 끝난 session은 그대로다. 끝난 기기는 다음 요청부터 다시 로그인해야 하고, 끝낸 수와 사유(`other_devices`)를 `SESSION_REVOKED` 보안 사건에 남긴다.
  - 한 회원의 모든 session을 끝내는 사용자 API command는 계정 상태를 바꾸지 않고 `SESSION_REVOKE_ALL` 보안 사건을 남긴다. 백오피스 사용자 운영이 그 command를 부르고, 운영자 조치의 감사는 백오피스가 남긴다.

### 재동의 gate baseline

- **AU-R156** 재동의 gate: 재동의를 빚진 회원([legal-basis.md LB-R11](./legal-basis.md)의 대기, 동의 기록이 없는 계정도 시행이 시작된 재동의 필요 판이 하나라도 있으면 대기)은 동의하기 전까지 사용자 API의 서비스 route를 쓰지 못한다.
  - 로그인·가입·비밀번호 변경의 session 발급과 session 갱신이 Legal 대기 계산을 불러 session 행에 재동의 필요 여부와, 승인됐지만 아직 시행 전인 재동의 필요 판의 가장 이른 시행 시각을 적는다. 누구나 가입하게 연 뒤에는 승인이 시행일 7일 이상 전이므로(LB-R10) 그 시각은 앞선 로그인·갱신 때 늘 알려져 있다. 가입을 열기 전과 운영자가 정한 계정만 가입할 수 있는 동안(AU-R158)에는 승인 다음 날 시행할 수 있어 승인 전의 로그인·갱신은 그 시각을 모를 수 있다. 그 session은 승인 뒤 첫 갱신이 시각을 적으므로, 그 전에 받은 access token 수명 안의 요청은 시행 뒤에도 걸리지 않을 수 있다(LB-R10은 이 기간을 회원이 없는 것과 같게 본다).
  - 요청 시각이 적힌 시행 시각을 지나면 그 요청의 인증 단계가 대기 계산을 다시 불러 표시와 다음 시각을 고친다. 그래서 시행 시각 직전에 갱신한 session도 access token 수명을 기다리지 않고 시행 뒤 첫 요청부터 걸린다.
  - 전역 인증 guard는 표시된 session의 요청을 허용 목록 밖이면 403 `AUTH_RECONSENT_REQUIRED`로 거부한다. 허용 목록은 `GET /auth/session`, `POST /auth/logout`, `GET /api/legal/consents/pending`, `POST /api/legal/consents`, `POST /api/users/me/delete`이고, 인증 없이 도는 Public route(`POST /auth/renew-session` 포함)는 session을 읽지 않아 gate 밖이다.
  - 로그인 성공 응답과 `GET /auth/session`의 인증된 응답은 `reconsentRequired`로 재동의 필요를 알려 BFF·화면이 재동의 화면으로 보낸다.
  - 동의가 그 회원의 대기를 모두 비우면 같은 transaction에서 그 회원의 모든 session 표시를 지운다.
  - 무인 합성 계정(`SYNTHETIC_UNATTENDED`, 배포 smoke·cron)은 gate 판정에서 빠져 재동의 필요 판이 시행돼도 표시되지 않는다. Owner 점검 합성 계정(`SYNTHETIC_OWNER_CHECK`)은 회원처럼 gate에 남아 동의한다.

### Verification code/proof ACID baseline

- **AU-R93** signup/reset/비밀번호 변경/복구 이메일/이메일 찾기 verification code 발급은 `emailNormalized + purpose` 단위 advisory lock과 serializable transaction 안에서 아직 메일 provider가 받지 않은(대기) 앞 code와 그 메일을 끝내고 새 code를 대기로 만든다. 이미 provider가 받은 앞 code는 새 code의 provider 수락 transaction이 같은 lock 아래에서 끝내므로, 새 code가 수락되기 전까지 앞 code가 유효하다. Reset code도 더 이상 insert-only path를 사용하지 않는다.
- **AU-R94** code 검증 대상은 `verifiedAt IS NULL`, `consumedAt IS NULL`, `codeExpiresAt > CURRENT_TIMESTAMP`, `failedAttempts < max` 조건을 만족하는 최신 active code로 제한한다. 이미 verified/consumed/expired 상태인 code는 같은 invalid-code contract로 fail-closed한다.
- **AU-R95** 올바른 code 검증은 TypedSQL `markVerificationCodeVerified.sql` conditional update로 처리하며, 동시 검증에서도 verified transition은 최대 1회만 성공한다.
- **AU-R96** 잘못된 code 검증은 TypedSQL `recordVerificationCodeFailure.sql` conditional update로 처리한다. `failedAttempts` 증가와 max-attempt 도달 시 `consumedAt` 설정은 같은 atomic update 안에서 일어나며, 동시 실패 시도 후 max에 도달한 code는 active 상태로 남지 않는다.
- **AU-R97** signup/reset/비밀번호 변경/복구 이메일/이메일 찾기 grant 소비는 그 제출의 transaction 안에서 목적별 advisory lock을 잡은 뒤 `VerificationCode` conditional update로 처리한다. `id`·`purpose`·`grantTokenHash`가 맞고 `verifiedAt IS NOT NULL`, `consumedAt IS NULL`, `grantExpiresAt >` 소비 시각을 모두 만족하는 한 행만 소비하며, 한 행이 아니면(expired/consumed/stale grant) password update, session revoke, account creation side effect 없이 rollback/neutral failure로 처리한다.
- **AU-R98** PostgreSQL serializable transaction의 raw query `40001 could not serialize` 경합은 retry 대상이다. Retry 후 stale proof는 기존 restart/verification-required contract로 매핑한다. 예외로, 가입 제출의 proof가 그 메일로 인증됐지만 쓰였거나 밀렸거나 기한이 지나 쓸 수 없고 그 메일 계정이 있으면(다른 탭이나 같은 proof의 동시 제출이 먼저 가입을 끝냄) neutral failure 대신 `AUTH_EMAIL_ALREADY_REGISTERED`로 답한다. proof 보유자는 그 메일 소유를 이미 증명했으므로 계정 존재를 알려도 되고, side effect가 없는 것은 같다.
- **AU-R99** Verification code/proof 정책은 API/store/service/transaction ACID 경계와 integration test baseline만 소유하며 React rendering/hook/page/component는 #260 범위다.

### Credential mutation atomic baseline

- **AU-R100** Change Password는 current password verify(이메일 확인 변경은 변경 확인 grant 확인) 뒤 transaction에서 current session과 observed password hash를 다시 확인한다. Password CAS update, 기존 active session 전체 revoke, replacement session 1개, password-changed mail outbox, 필수 `SESSION_REVOKE_ALL`·`CHANGE_PASSWORD_SUCCEEDED` event를 같은 transaction에서 commit한다. 이메일 확인 변경은 같은 transaction 첫 단계에서 grant를 목적 lock 아래 조건부 소비하므로, 뒤 단계가 실패하면 grant 소비도 함께 rollback된다.
- **AU-R101** Change Password transaction의 replacement session, outbox, 필수 event append가 실패하면 password와 기존 session revoke를 함께 rollback한다. 비밀번호만 변경되고 재로그인을 요구하는 부분 성공 응답은 public contract에 두지 않는다.
- **AU-R102** Signup/Change Password 성공 응답의 access/renewal token은 Web BFF가 HttpOnly cookie로 materialize하고 browser JSON에서는 제거한다.

### Protected API/capability/actor context baseline

- **AU-R103** API route access mode는 metadata로 고정한다.
  - `@Public()`은 auth resolution 없이 통과한다.
  - `@OptionalAuth()`는 Bearer token이 없으면 nullable actor context로 통과하고, token이 있으면 opaque session resolve 결과를 `request.authUser`로 고정한다.
  - `@RequireCapability(...capabilities)`는 protected mode를 의미한다. capability 인자가 없으면 authenticated-only protected route이고, 인자가 있으면 actor context의 capability가 모두 있어야 한다.
  - `@CurrentUser()`는 guard가 고정한 actor context만 반환한다. Guard 없이 사용되면 programming error로 본다.
- **AU-R104** actor context의 canonical source는 opaque access/session token hash lookup 결과다. legacy JWT-like token, revoked session, access-token expiry, absolute session expiry, deleted user, 정지 계정(AU-R40), missing account identity는 actor context resolve 단계에서 fail-closed한다.
- **AU-R105** 초기 self-service capability seed는 아래 4개만 구현한다.
  - `user:read:self`
  - `user:update:self`
  - `auth:session:revoke:self`
  - `auth:password:change:self`
- **AU-R106** `POST /auth/logout`은 neutral/renewal-token-only logout을 보존하기 위해 Optional auth route로 둔다. Guard는 actor context를 준비만 하고, revoke 권한은 `AuthSessionService.logout()`의 access/renewal token hash proof가 결정한다. `auth:session:revoke:self`는 다른 기기 종료(`DELETE /auth/sessions/:sessionId`)와 다른 기기 모두 로그아웃(`POST /auth/sessions/revoke-others`)이 쓴다(AU-R155).
- **AU-R107** capability naming은 `domain:action:scope` 형식을 우선한다. 사용자 API session capability는 self-service만 두고 운영 capability(`admin:*`)를 두지 않는다. 운영자 권한은 백오피스가 `admin:<resource>:<action>` 형식으로 소유한다.
- **AU-R108** Domain context guard는 auth actor/capability guard와 분리한다.
  - Domain guard는 route param/body/actor 기반 context 준비와 coarse fail-closed까지만 담당한다.
  - 기존 service/owner가 소유한 사용자-facing action error는 guard가 덮어쓰지 않는다. 필요한 경우 route-specific failure mode로 기존 error code를 유지한다.
  - Current season participant mutation 중 profile/dormitory draft route는 context ensure 실패를 `SEASON_PROFILE_DRAFT_NOT_ALLOWED`로, registration route는 `SEASON_PARTICIPATION_REGISTRATION_NOT_ALLOWED`로 매핑한다. profile completeness, dormitory selectable/valid, duplicate finalize, stale participant status는 계속 season-participants service/owner가 판단한다.
  - De-registration(`POST /api/seasons/current/participation/deregister`)은 현재 service path가 canonical이다. live `ActiveMatch` 차단, pending request 정리, 비매칭 thread read-only 처리, 같은 season 재참여 금지 side effect를 owner/transaction이 함께 처리하므로 guard로 선차단해 `SEASON_PARTICIPATION_DEREGISTRATION_NOT_ALLOWED` behavior를 바꾸지 않는다. 향후 `require-existing` context를 적용하더라도 이 error code와 side effect boundary를 유지해야 한다.
  - Chat detail/read-marker guard는 `ChatThreadContextResolver`를 통해 visible active member context만 준비한다. `leaveThread`는 기존 `CHAT_THREAD_LEAVE_NOT_ALLOWED` service behavior를 보존하기 위해 domain context guard 적용 대상에서 제외한다.
  - Active match unmatch cancel route는 cancel-specific failure mode를 사용해 ended/non-active/no pending request에서도 `ACTIVE_MATCH_UNMATCH_REQUEST_CANCEL_NOT_ALLOWED`를 유지한다.
- **AU-R109** Route inventory drift는 unit test에서 모든 controller HTTP route의 method/path/handler와 access mode/capability metadata를 비교해 감지한다.
- **AU-R110** Web rendering/hook/page/component 변경은 auth 정책 범위가 아니다. Web 관련 후속은 BFF가 protected API response를 해석하는 범위로 제한하고, React UX는 #260에 남긴다.

### Abuse/audit/security event/mail monitoring baseline

- **AU-R111** Auth security event는 `AuthSecurityEvent` table에 저장한다. Event type/severity, actor/target user id, session id, hashed email/IP/User-Agent dimension, safe metadata, createdAt만 저장하고 raw password/token/verification code/secret/hash 값은 저장하지 않는다.
- **AU-R112** Event 저장 대상 baseline은 login success/failure/lockout, signup/reset/비밀번호 변경/복구 이메일/이메일 찾기 verification code request, verification success/failure, reset password consume, change password success, session refresh, session revoke/logout, reset/change password의 all-session revoke, renewal token reuse detection, opaque transport rejection, mail send success/failure다.
- **AU-R113** Login security metric은 no-PII bounded label만 사용한다. 결과 counter, burst/sustained throttle counter, real/dummy password verify duration, in-flight gauge를 기록하며 raw email/IP/user/session id를 metric label로 사용하지 않는다.
- **AU-R114** Missing/deleted/incomplete account는 source에 dummy password를 두지 않은 canonical encoded Argon2id hash를 검증한다. Hash profile 변경은 active hash와 dummy hash를 같은 release unit에서 갱신한다.
- **AU-R115** 계정 잠금은 Postgres `LoginAttempt`의 5회 실패/5분 기준을 유지한다. Network throttle은 trusted IP 기준 30회/1분 burst와 120회/10분 sustained bucket으로 분리하며 로그인 성공이 IP bucket을 초기화하지 않는다.
- **AU-R116** Nickname validation은 active signup grant fingerprint 기준 20회/1분, final signup은 grant fingerprint 기준 5회/10분, Change Password는 actor/session fingerprint 기준 10회/10분 admission을 적용한다(지금 비밀번호 변경과 이메일 확인 변경이 같은 key를 함께 쓴다). 모두 expensive password hash/verify와 transaction write보다 먼저 실행하고 trusted-IP 제한은 secondary boundary로 둔다.
- **AU-R117** Signup nickname/final admission/password hash lifecycle과 Signup·Change Password mutation stage는 bounded operation/outcome metric만 사용한다. Raw email/nickname/user/session/IP/token/grant를 label이나 structured log에 기록하지 않는다.
- **AU-R118** Login 같은 운영 관측 event는 기록 실패가 사용자 흐름을 막지 않는 fail-open telemetry가 될 수 있다. 반면 Signup·Reset·Change Password의 credential 상태를 설명하는 필수 lifecycle event는 owning transaction에 포함하며 기록 실패 시 mutation 전체를 rollback한다.
- **AU-R119** Password reset 성공 transaction은 해당 email의 `LoginAttempt`를 함께 삭제한다. Proof consume이 rollback되면 password, session, login attempt 상태도 변경하지 않는다.
- **AU-R120** 모든 Argon hash/verify는 process-local admission을 공유한다. Release candidate 기본값은 동시 실행 4, 대기열 32, 최대 대기 2초이며 queue 초과나 timeout은 `AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE` 503과 bounded `Retry-After`로 종료한다. Production-like stress와 release evidence가 production 최종값을 소유한다.
- **AU-R121** Opaque transport rejection은 legacy JWT-like token, malformed access/renewal token, missing/revoked/expired/deleted/restricted-account/incomplete-account session resolve failure를 운영 triage event로 남긴다. 사용자 응답은 기존 fail-closed/neutral contract를 유지한다.
- **AU-R122** Mail monitoring은 특정 provider를 고정하지 않는다. `EmailSender` boundary를 monitoring wrapper로 감싸 bounded send outcome과 provider error category만 기록한다. outbox dispatcher는 `accepted`/`failed`/`unknown`/`superseded` counter와 oldest pending lag를 Prometheus에 노출한다.
- **AU-R123** SES `ACCEPTED`는 provider 접수 상태이며 최종 delivery와 동일하지 않다. Production은 Configuration Set event publishing으로 delivery, bounce, complaint를 CloudWatch/SNS/EventBridge 중 승인된 운영 경계에 전달하고, raw 수신자·provider message body 없이 correlation id와 bounded outcome만 incident evidence에 사용한다.
- **AU-R124** Reset request, mail dispatch, pending outbox lag 운영 판단은 각 owner가 기록한 bounded counter/gauge와 Prometheus rule을 사용한다. 감사 로그를 주기적으로 재조회해 별도 metric이나 특정 솔루션 도입 결정을 만들지 않는다. Raw email/IP는 metric label로 노출하지 않는다.
- **AU-R125** CAPTCHA/step-up 같은 추가 abuse control은 runtime 추천 문자열로 결정하지 않고, throttle·lockout·owner-local metric과 production evidence를 바탕으로 별도 정책 변경에서 검토한다. CAPTCHA/step-up provider integration과 BackOffice console은 이번 milestone에서 구현하지 않는다. 비밀번호 변경의 이메일 확인(`AU-R157`)은 지금 비밀번호를 모르는 회원의 확인 방법이며 다른 민감 작업의 step-up 인증으로 쓰지 않는다.
- **AU-R126** Security event 조회/retention은 비용과 privacy를 함께 고려한다. 기본 제품 구현은 write path와 index baseline만 포함하고, reporting/read replica/BackOffice search는 조회 부하나 운영 승인 trigger가 생길 때 별도 이슈로 분리한다.
- **AU-R127** Web rendering/hook/page/component 변경은 없다. BFF가 필요한 경우에도 token/cookie transport와 response mapping에만 한정한다.

### Redis/RDS/DB role 운영 hardening baseline

- **AU-R128** Auth state의 source-of-truth는 계속 Postgres다. `AuthSession`, verification code/proof, login lockout, account state, `AuthSecurityEvent`는 Redis가 아니라 DB 기준으로 판정한다.
- **AU-R129** Redis는 이번 milestone에서 production dependency로 도입하지 않는다. Redis는 아래 trigger 중 하나가 실제 metric으로 확인될 때만 후속 이슈에서 distributed throttle 또는 hot session cache 후보로 검토한다.
  - multi-instance throttle bypass가 관측된다.
  - auth write IOPS 또는 DB connection/pool pressure가 RDS 비용/성능 병목으로 확인된다.
  - opaque session resolve/login/reset/renewal p95 latency가 설정 threshold를 지속 초과한다.
- **AU-R130** Redis가 후속 도입되더라도 session authority, verification authority, account lockout authority를 소유하지 않는다. Redis 장애 시 auth source-of-truth는 Postgres로 유지하고 distributed throttle/cache만 local/DB fallback + alert로 degrade한다.
- **AU-R131** Auth TTL cleanup은 `RetentionWorkerPrismaService` credential 경계에서 batch 단위로 실행한다. 실제 client가 없는 미래용 cleanup role은 미리 생성하지 않는다. Cleanup 대상은 expired/revoked auth session, verification code/proof, verification request log, login attempt, security event retention과 인증 code 메일(`DR-R19`)이다. Cleanup query는 indexed cutoff predicate, ordered bounded target CTE, delete returning count 형태로 유지한다.
- **AU-R132** Cleanup metric은 retention sweep의 작업별 지운 건수, 마지막 성공 시각, 실패 횟수, 기한이 지난 가장 오래된 행의 나이를 no-PII로 기록한다([data-retention.md](./data-retention.md) RRPD DB 접근 통제와 운영 관측 문단). 기한이 지난 행이 남거나 같은 작업이 거듭 실패하면 Prometheus가 작업 이름으로 경고한다.
- **AU-R133** DB credential boundary는 application RBAC를 대체하지 않는 defense-in-depth다. Runtime credential은 ordinary auth read/write, retention worker는 TTL cleanup table `SELECT/DELETE`, read-only credential은 `SELECT`, migration credential은 별도 `MIGRATION_DATABASE_URL`/`DIRECT_URL` DDL/admin path로 분리한다.
- **AU-R134** Prisma pool 분리는 비용 tradeoff가 있다. 현재 active app-side roles는 runtime, retention worker, retention disclosure 3개이며 기본 pool은 role마다 `DATABASE_POOL_MAX=7`·`RETENTION_WORKER_DATABASE_POOL_MAX=3`·`RETENTION_DISCLOSURE_DATABASE_POOL_MAX=1`, 합 11 connection을 baseline으로 둔다(`infra/database/README.md` Connection budget, #238). 별도 operational client를 추가하면 그 role의 pool만큼 connection budget이 증가하므로 RDS max connection/IOPS 관측과 실제 owner가 확인된 후 결정한다.
- **AU-R135** Auth cleanup의 삭제량·실패·기한 지남은 retention sweep의 작업별 Prometheus metric이 소유하고 auth 전용 cleanup metric은 두지 않는다. `/health/auth` snapshot route는 제공하지 않으며 경고 threshold·지속 시간·routing은 Prometheus rule이 소유한다. 상세 security event 검색과 미래 BackOffice UI는 별도 operator product contract로 설계한다.

## 비밀번호 정책

| 항목                            | 정책                                                  |
| ------------------------------- | ----------------------------------------------------- |
| **AU-R136** 최소 길이           | 10자                                                  |
| **AU-R137** 최대 길이           | 128자 (FE/BE 동일)                                    |
| **AU-R138** 허용 문자           | 영문·숫자·ASCII 기호                                  |
| **AU-R139** 필수 조합           | 두지 않음                                             |
| **AU-R140** 특수문자 강제       | 하지 않음                                             |
| **AU-R141** 대소문자 강제       | 하지 않음                                             |
| **AU-R142** 공백                | 허용하지 않음                                         |
| **AU-R143** 한글·기타 Unicode   | 허용하지 않음                                         |
| **AU-R144** 이메일 정보 차단    | 전체 주소·로컬 파트와 대소문자 무시 exact 비교로 차단 |
| **AU-R145** 연속/반복 문자 제한 | 두지 않음                                             |

### 비밀번호 hash 실행 경계

- **AU-R146** 회원가입은 새 비밀번호를 저장하기 전에 Argon2id hash를 1회 생성한다.
- **AU-R147** 로그인은 저장된 hash 문자열과 입력 비밀번호를 문자열 비교하지 않는다. 사용자 row가 존재하고 cheap lock/account guard를 통과한 각 로그인 시도에서 encoded hash에 포함된 salt/parameter로 Argon2id verify 연산을 수행한다. 따라서 성공 로그인과 잘못된 비밀번호 로그인 모두 hash CPU/memory budget에 포함한다.
- **AU-R148** session 조회와 opaque access/renewal token 검증은 password hash를 다시 계산하지 않는다. 이미 발급된 session을 이용하는 일반 API 요청도 Argon2id를 실행하지 않는다.
- **AU-R149** 비밀번호 재설정/변경은 새 hash를 생성한다. 기존 비밀번호와 동일한지 또는 현재 비밀번호가 맞는지 확인하는 경로에서는 기존 hash verify가 추가될 수 있다.
- **AU-R150** 신규 hash, canonical dummy hash, seed/fixture는 Argon2id 19MiB/t=2/p=1 단일 baseline을 사용한다. 아직 배포된 사용자 데이터가 없으므로 old-hash compatibility나 점진적 rehash는 두지 않는다. 4GB/2CPU local constrained H1–H7/H9 evidence와 H8/AWS reference 미수행 risk acceptance를 근거로 최초 배포 baseline을 확정하며, 실제 운영 지표가 기준을 벗어나면 별도 capacity/credential migration decision으로 재평가한다.

## 백엔드 강제 항목

| 항목                                       | 구현 원칙                                                                                                        |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| **AU-R151** 이메일 발송                    | Production은 SES 또는 동등 provider, local/test는 stub 허용                                                      |
| **AU-R152** Opaque session token 발급/검증 | 서버 DB session/token hash가 최종 권한 보유                                                                      |
| **AU-R153** 비밀번호 해싱                  | Release candidate argon2id memory=19MiB/t=2/p=1 단일 baseline. Capacity gate 실패 시 release 전에 전체 설정 조정 |
| **AU-R154** 로그인 잠금                    | 서버 저장 상태 기준                                                                                              |

## 변경 이력

> 2026-12-06 행 앞의 이력은 나누기 전 `account-authentication.md`의 이력이다. 계정 식별 체계·회원가입 단계는 [account.md](./account.md), 캠퍼스·학업 identity는 [profile-model.md](./profile-model.md)로 옮겼다.

| 날짜       | 변경 내용                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 관련 이슈                       |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| 2026-03-23 | 비밀번호 해싱: bcrypt → argon2id (OWASP 1순위). 최대 길이: "프론트 72자, 서버 72바이트" → "128자 (FE/BE 동일)". 72바이트 제한은 bcrypt 기술 한계로 argon2id에서 불필요                                                                                                                                                                                                                                                                                                                                                                                | #176                            |
| 2026-04-23 | 이메일 인증/비밀번호 재설정 인증 코드 TTL을 600초로 명시. 현재 구현 및 기술 문서와 정합화                                                                                                                                                                                                                                                                                                                                                                                                                                                             | #192                            |
| 2026-05-29 | College correction allowance는 scheduler/bulk reset이 아니라 `AcademicIdentityCorrectionAllowanceOwner`의 요청 transaction lazy rollover + atomic decrement를 canonical으로 두고, cycle 산출 불가 시 fail-closed한다고 명시                                                                                                                                                                                                                                                                                                                           | #195                            |
| 2026-05-29 | `UserAcademicIdentityChangeAllowance`는 retained-vault payload가 아니라 live correction allowance state이므로 계정 삭제 시 삭제/cascade하고 tombstone을 만들지 않는다고 명시                                                                                                                                                                                                                                                                                                                                                                          | #195                            |
| 2026-05-29 | `UserDisplayIdentity`와 `UserAcademicIdentity`를 active verified account의 account identity invariant로 정리하고, 둘 중 하나가 누락되면 current-user도 `ACCOUNT_IDENTITY_INCOMPLETE`로 fail-closed한다고 명시. Academic identity 변경 audit 및 계정 삭제 시 retained vault 보존 방향을 추가                                                                                                                                                                                                                                                           | #195                            |
| 2026-05-29 | `UserAcademicIdentity`를 account-level academic identity로 추가하고, `collegeCode`/`birthYear` 수집·정정·registration snapshot lock 정책을 명시. Nickname과 academic identity 모두 registration 완료 후 live source와 season snapshot 불일치를 막는 같은 잠금 축을 사용하되, academic identity는 `ACADEMIC_IDENTITY_LOCKED_BY_REGISTRATION`, `ACADEMIC_BIRTH_YEAR_LOCKED_AFTER_REGISTRATION`, `ACADEMIC_COLLEGE_CHANGE_ALLOWANCE_EXHAUSTED` 전용 code를 사용한다고 정리                                                                               | #195                            |
| 2026-05-30 | `birthYear` self-service correction은 1회 카운터가 아니라 최초 `SEASON_REGISTRATION` snapshot 존재 여부 기준이며, registration finalize 전에는 횟수로 잠그지 않는다고 명시했다                                                                                                                                                                                                                                                                                                                                                                        | #195                            |
| 2026-06-02 | Auth session/security baseline 기준을 반영했다. DB-backed session/token family, Remember Me 7일 baseline, Redis metric gate, email/secret/DB role 후속 gate, reset verification ACID, self-service capability seed, cookie/CSRF matrix, Web BFF-only scope(#260), public/optional/protected API inventory와 회귀 테스트 baseline을 명시했다                                                                                                                                                                                                           | Auth 제품 완성                  |
| 2026-06-02 | Auth reset/change password 기준을 반영했다. reset code eligibility를 active+verified로 제한하고 verify/reset 단계의 missing/deleted/unverified 상태 노출을 막았으며, protected change-password contract와 BFF-only cookie rotation 기준을 명시했다                                                                                                                                                                                                                                                                                                    | Auth 제품 완성                  |
| 2026-06-02 | Auth session renewal 기준을 반영했다. Remember Me 7일 renewal token family, refreshTokenHash 기반 rotation/reuse detection/family revoke, logout/reset/delete renewal race fail-closed, BFF access/renewal cookie transport 분리를 명시했다                                                                                                                                                                                                                                                                                                           | Auth 제품 완성                  |
| 2026-06-03 | Auth verification ACID 기준을 반영했다. signup/reset verification code replacement, verify/failure/proof consume을 advisory lock + TypedSQL conditional update + serializable retry 기준으로 정리하고, expired/stale proof side effect 금지와 Web UI 제외 범위를 명시했다                                                                                                                                                                                                                                                                             | Auth 제품 완성                  |
| 2026-06-03 | Auth protected API/capability 기준을 반영했다. `@Public()`/`@OptionalAuth()`/`@RequireCapability()`/`@CurrentUser()` metadata 기반 route auth matrix, opaque session actor context, self-service capability seed, logout Optional auth/service proof boundary, BackOffice 제외 admin capability naming을 명시했다                                                                                                                                                                                                                                     | Auth 제품 완성                  |
| 2026-06-03 | Auth domain context guard 기준을 반영했다. Domain context guard는 auth actor/capability guard와 분리하고, service/owner의 사용자-facing action error를 덮어쓰지 않도록 route-specific failure mode를 사용한다고 명시했다. De-registration은 service path를 canonical으로 유지하고, `leaveThread` guard 제외와 active-match cancel-specific error 보존도 함께 정리했다                                                                                                                                                                                 | Auth 제품 완성                  |
| 2026-06-03 | Auth abuse/audit/security event 기준을 반영했다. `AuthSecurityEvent` schema, hashed email/IP/UA dimension, 민감값 저장 금지, login/reset/session/opaque/mail event baseline, mail monitoring metric, abuse/alert trigger, CAPTCHA/BackOffice 제외 범위를 명시했다                                                                                                                                                                                                                                                                                     | Auth 제품 완성                  |
| 2026-06-03 | Auth 운영 hardening 기준을 반영했다. Postgres authoritative 유지, Redis metric gate/degrade, auth TTL cleanup batch/index/lag metric, DB credential boundary, Prisma pool budget, `/health/auth` 운영 snapshot 기준을 명시했다                                                                                                                                                                                                                                                                                                                        | Auth 제품 완성                  |
| 2026-06-03 | Auth 운영 정책 보강 기준을 반영했다. auth cleanup은 현재 `RetentionWorkerPrismaService` 실행/future `auth_cleanup_worker` role 후보임을 명시하고, `/health/auth`를 public internet health가 아닌 `admin:operations:health:read` ops-only endpoint로 정책화했다                                                                                                                                                                                                                                                                                        | Auth 제품 완성                  |
| 2026-06-04 | Auth 제품 정책 기준을 반영했다. 회원가입 Step 4는 auth API payload가 아니라 season profile draft journey이며, signup과 회원가입 사전 검증이 lifestyle/intro/profile object를 받지 않는다고 명시했다.                                                                                                                                                                                                                                                                                                                                                  | Auth 제품 완성                  |
| 2026-08-01 | 회원가입 draft 검증을 제거하고 인증 grant 기반 닉네임 전용 사전 검증 경계로 축소했다. 닉네임 사전 확인은 예약이 아니며 최종 signup transaction의 unique constraint를 소유권 기준으로 유지한다.                                                                                                                                                                                                                                                                                                                                                        | Auth registration lifecycle     |
| 2026-06-04 | Official policy standalone wording cleanup을 수행했다. 계획 단계 의존 표현을 제품 정책 언어로 바꾸고, opaque DB-backed session, Postgres authoritative, Web UX 후속 범위, operations health boundary를 독립 정책 문장으로 정리했다                                                                                                                                                                                                                                                                                                                    | Auth 제품 완성                  |
| 2026-06-17 | Production 이메일 발송 baseline을 추가했다. Stub/log sender는 local/test/development 전용이고, production은 SES 또는 동등 provider, verified identity, DKIM 권장, sandbox 해제 기준을 따른다고 명시했다                                                                                                                                                                                                                                                                                                                                               | production deployment readiness |
| 2026-06-17 | SESv2 auth email sender adapter 기준을 반영했다. Production은 `EMAIL_PROVIDER=ses`와 monitored `EMAIL_SENDER` wrapper 뒤의 SES delegate를 사용하고, provider failure는 bounded category로만 기록한다.                                                                                                                                                                                                                                                                                                                                                 | production deployment readiness |
| 2026-07-27 | 비밀번호 hash가 회원가입뿐 아니라 비밀번호 기반 로그인 verify에도 실행되며, session/token 검증은 Argon 부하에 포함되지 않는다는 실행 경계를 명시했다. Argon2id 19MiB 전환은 4GB/2vCPU production-like stress gate 이후로 고정했다                                                                                                                                                                                                                                                                                                                     | password hash capacity          |
| 2026-07-28 | Browser session tri-state, unavailable cookie 보존, remember-off session renewal, 8초 previous-token stale grace, invalid-account dummy hash 검증을 Login/Session target baseline으로 확정했다                                                                                                                                                                                                                                                                                                                                                        | login/session hardening         |
| 2026-07-28 | Auth BFF의 8초 timeout, network/5xx/schema failure 분류, login runtime response 검증, minimal browser DTO, no-store, same-origin metadata 관찰, trusted XFF 정규화, production `__Host-` cookie와 HTTPS canonical origin 기준을 반영했다                                                                                                                                                                                                                                                                                                              | auth BFF hardening              |
| 2026-07-28 | Browser session bootstrap을 명시적 POST resolve와 authenticated/unauthenticated/unavailable tri-state로 전환했다. API rejection reason, unavailable cookie 보존, Main recovery, auth flow nonblocking notice, optimistic Proxy gate를 연결했다                                                                                                                                                                                                                                                                                                        | session resolve boundary        |
| 2026-07-29 | 모든 로그인·회원가입·비밀번호 변경 session에 renewal token을 발급하고, access cookie는 항상 session cookie로 유지하며 renewal cookie의 persistence만 로그인 유지 선택에 따라 구분했다                                                                                                                                                                                                                                                                                                                                                                 | remember-me semantics           |
| 2026-07-29 | Renewal rotation에 직전 token hash와 DB clock 기반 8초 grace를 추가했다. 정상 multi-tab 경쟁은 stale + browser 1회 재시도로 복구하고, grace 밖 old/unknown token만 reuse event와 session revoke로 처리한다                                                                                                                                                                                                                                                                                                                                            | renewal concurrency             |
| 2026-07-29 | Login timing을 canonical dummy Argon2id verify로 정규화하고 account lock과 30/min·120/10min trusted-IP throttle을 분리했다. Password reset transaction은 login lock을 함께 해제하며 login 결과·throttle·real/dummy verify metric을 no-PII label로 기록한다                                                                                                                                                                                                                                                                                            | login security hardening        |
| 2026-08-01 | Auth verification/credential/mail outbox metric, versioned HMAC dimension, reset abuse·mail failure·outbox lag alert 연결을 운영 기준으로 추가했다. Signup/Change Password의 transaction 이후 session 발급 실패는 재로그인 가능한 stable outcome으로 구분한다                                                                                                                                                                                                                                                                                         | auth security operations        |
| 2026-08-02 | Signup의 account·identity·legal·grant·initial session·필수 audit과 Change Password의 password CAS·session replacement·mail outbox·필수 audit을 각각 단일 transaction으로 통합했다. 부분 성공 응답을 제거하고 nickname/final-signup/change-password admission 및 no-PII metric 기준을 추가했다.                                                                                                                                                                                                                                                        | auth credential lifecycle       |
| 2026-08-03 | 신규·dummy hash와 seed/fixture를 Argon2id 19MiB/t=2/p=1 단일 baseline으로 맞췄다. 배포 사용자 데이터가 없어 old-hash migration 분기는 두지 않으며, 모든 password hash/verify는 동시 4·대기 32·2초 timeout의 process-local admission을 공유하고 overload는 bounded 503으로 종료한다. Production 최종 profile과 상한은 production-like capacity gate가 소유한다.                                                                                                                                                                                        | password hash capacity          |
| 2026-08-03 | 실제 signal source가 없던 Redis 도입 판단 runtime gate와 전용 환경변수·metric을 제거했다. Auth health는 cleanup/RDS pool의 현재 운영 상태만 노출하고, 후속 인프라 도입은 production-like 부하 증거와 운영 runbook에서 결정한다.                                                                                                                                                                                                                                                                                                                       | auth operations                 |
| 2026-08-03 | 감사 이벤트를 주기적으로 재조회하던 security alert 집계를 제거했다. Reset/mail/outbox 운영 경보는 owner-local metric과 Prometheus rule을 사용하고 `/health/auth`는 cleanup/RDS pool 상태만 제공한다.                                                                                                                                                                                                                                                                                                                                                  | auth operations                 |
| 2026-08-04 | 실제 시간을 나타내지 않던 cleanup lag sentinel을 target별 latest batch saturation으로 교체했다. `/health/auth`의 alert/RDS planning 판정과 미사용 cleanup 전용 DB role을 제거하고 cleanup failure·지속 포화 경고는 Prometheus가 소유하도록 정리했다.                                                                                                                                                                                                                                                                                                  | auth operations                 |
| 2026-08-05 | 비밀번호 정책을 10–128자 printable ASCII·공백 미허용으로 current contract와 맞추고 이메일 전체 주소·로컬 파트 exact 차단을 명시했다. 4GB/2CPU H1–H7/H9 local constrained evidence와 H8/AWS reference 미수행 risk acceptance를 근거로 Argon2id 19MiB/t=2/p=1 및 admission 동시 4·대기 32·2초를 최초 배포 baseline으로 확정했다.                                                                                                                                                                                                                        | password policy/capacity        |
| 2026-11-10 | Prisma role pool 기본값을 runtime 7·retention worker 3·retention disclosure 1(합 11)로 고쳤다. RDS `db.t4g.micro` 실측 `max_connections` 78·예약 5에서 연결 예산 식이 46.8을 넘지 않게 한 Owner 결정이다(#238)                                                                                                                                                                                                                                                                                                                                        | connection budget               |
| 2026-12-05 | Web Proxy가 dependency 조회를 하지 않는다는 문장을 인증 판정 범위로 좁혔다. 법적 문서 판 주소의 판 확인(user API 읽기)은 인증 판정에 쓰지 않고 확인하지 못하면 page에 맡긴다(Owner 확인)                                                                                                                                                                                                                                                                                                                                                              | #1018                           |
| 2026-12-06 | `account-authentication.md`를 계정(`account.md`, AC)·인증(이 문서, AU)·프로필(`profile-model.md`, PM)로 나눴다. 이 문서는 본인 인증·로그인·세션·비밀번호와 그 baseline을 남기고 규칙 id(AU)를 붙였다. 규칙 뜻은 바꾸지 않았다                                                                                                                                                                                                                                                                                                                         | #1154                           |
| 2026-12-08 | 사용자 API session의 운영 capability(`admin:*`)와 그것으로만 열리던 운영 route를 지워 AU-R52·AU-R107을 사용자 API에 운영 capability가 없고 운영 기능·운영자 권한은 백오피스가 소유한다는 문장으로 고쳤다(Owner 확인)                                                                                                                                                                                                                                                                                                                                  | #1151                           |
| 2026-12-08 | `AU-R98`에 가입 재제출 예외를 더했다. 그 메일로 인증된 proof가 쓸 수 없게 됐고 그 메일 계정이 있으면(다른 탭이나 같은 proof의 동시 제출이 먼저 가입을 끝냄) 인증을 다시 요구하는 대신 `AUTH_EMAIL_ALREADY_REGISTERED`로 답한다(Owner 확인)                                                                                                                                                                                                                                                                                                            | Auth 제품 완성                  |
| 2026-12-08 | 세션 기기 목록 규칙 `AU-R155`(client 종류·기기 이름·마지막 사용 시각, 기기 목록과 다른 기기 종료, 한 회원의 모든 session 종료 command)를 더하고 `AU-R50` protected route 목록과 `AU-R106`의 `auth:session:revoke:self` 쓰임을 고쳤다(Owner 확인)                                                                                                                                                                                                                                                                                                      |
| 2026-12-08 | 재동의 gate 규칙 `AU-R156`(로그인·갱신 때 판정해 session에 표시, 시행 시각 뒤 첫 요청에서 다시 판정, 허용 목록 밖 403, 동의 뒤 표시 지움)을 더했다. 재동의 필요 판 승인의 회원 0명 검사는 이 gate로 거뒀다(Owner 확인)                                                                                                                                                                                                                                                                                                                                |
| 2026-12-12 | `AU-R40`·`AU-R46`·`AU-R64`의 옛 상태 어휘(active/deleted/retained/blocked)를 계정 상태 값과 탈퇴 시각으로 고쳤다. 일시정지(DB 시각이 끝 시각 전·끝 시각 없음)·영구정지 계정은 비밀번호가 맞을 때만 로그인 제한 code와 상태·끝 시각을 받고, session 확인·갱신은 행을 두고 거부하며 옛 갱신 token 재사용은 `AU-R45`대로 폐기한다. 탈퇴는 없는 계정과 같다. `AU-R104`·`AU-R121` 목록에 정지를 더했다. `AU-R156`에서 무인 합성 계정을 gate 판정에서 뺐다(Owner 확인)                                                                                      |
| 2026-12-13 | auth TTL cleanup이 retention sweep 작업으로 옮겨 가 `AU-R132`·`AU-R135`의 target별 batch 포화·owner-local metric을 작업별 지운 건수·마지막 성공 시각·실패 횟수·기한 지남 metric으로 고치고, `AU-R131` 정리 대상에 인증 code 메일(`DR-R19`)을 더했다(Owner 확인)                                                                                                                                                                                                                                                                                       | #1218                           |
| 2026-12-14 | `AU-R155`에 다른 기기 모두 로그아웃(`POST /auth/sessions/revoke-others`: 요청한 session을 뺀 끝나지 않은 session을 한 번에 끝내고 끝낸 수를 응답하며 보안 사건에 남김)을 더하고 `AU-R50` protected route 목록과 `AU-R106`의 `auth:session:revoke:self` 쓰임을 고쳤다(Owner 확인)                                                                                                                                                                                                                                                                      |
| 2026-12-15 | 이메일 확인 비밀번호 변경 규칙 `AU-R157`(로그인 회원의 자기 주소로 변경 확인 code를 보내고, 그 회원·주소·목적에 묶인 15분 grant를 변경 transaction 안에서 한 번 소비하며, 실패하면 처음부터 다시)을 더하고 `AU-R50` route 목록, `AU-R67`·`AU-R68`·`AU-R100`의 이메일 확인 변경, `AU-R93`·`AU-R97`·`AU-R112`의 변경 목적, `AU-R116`의 같은 제한 key, `AU-R125`의 step-up 아님을 고쳤다(Owner 확인)                                                                                                                                                     |
| 2026-12-15 | `AU-R97` grant 소비를 실제 owner(목적별 advisory lock 뒤 `VerificationCode` conditional update, `grantExpiresAt` 기한)로, `AU-R94` code 기한 열을 `codeExpiresAt`로 바로잡았다. 앞 문장은 없는 TypedSQL 파일과 열을 적었다(Owner 확인)                                                                                                                                                                                                                                                                                                                |
| 2026-12-15 | `AU-R69` Web 변경 범위에 이메일 확인 변경의 BFF route 셋과 변경 확인 grant cookie를 더했다                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 2026-12-16 | 베타 가입 허용 목록 판정 규칙 `AU-R158`(가입 자격 access-eligibility `AE-R1`, 가입 방식 `allowlist`면 runtime secret 목록의 주소만 가입 code를 받고 가입하며, 목록 밖은 code·메일 없이 `AUTH_SIGNUP_NOT_INVITED`)을 더하고, `AU-R93` 발급 문장을 실제 동작(발급은 대기 앞 code만 끝내고 새 code를 대기로 두며, provider 수락 transaction이 앞 수락 code를 끝내 수락 전까지 앞 code가 유효)으로 고쳤다. `AU-R156`에 가입을 열기 전과 허용 목록 기간에는 승인 다음 날 시행하는 재동의 필요 판이 승인 뒤 첫 session 갱신부터 걸린다고 적었다(Owner 확인) | #820                            |
| 2026-12-17 | `AU-R38`에 운영 진단 log가 category 옆에 더하는 값(오류 이름 code 모양·HTTP status·정해진 hint)과 provider 원문을 남기지 않는다는 문장을 더했다.                                                                                                                                                                                                                                                                                                                                                                                                      | #820                            |
| 2026-12-20 | 복구 이메일·이메일 찾기 규칙 `AU-R159`~`AU-R162`(학교 밖 선택 주소 하나를 code 확인 뒤 저장·바꾸기·지우기, 학교 주소와 로그인 이메일 거절, 처음 등록만 선택 동의, 다른 계정 주소는 code 뒤에만 거절, 공개 찾기는 등록 여부와 같은 답·같은 실패, 두 목적의 code는 발급 때 회원에 묶이고 grant는 쓰는 transaction에서 소비)을 더하고 `AU-R48`·`AU-R50` route 목록과 `AU-R93`·`AU-R97`·`AU-R112`의 두 목적을 고쳤다                                                                                                                                      |                                 |
