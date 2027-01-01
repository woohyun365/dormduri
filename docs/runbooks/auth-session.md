# Login/session incident runbook

이 문서는 로그인 비밀번호 검증 포화와 renewal token 재사용 경보를 조사할 때 사용하는 운영 절차다. 사용자 email, IP, session/token 원문은 dashboard·Slack·incident 문서에 기록하지 않는다.

## Dashboard queries

```promql
sum by (outcome) (rate(api_auth_login_attempts_total[5m]))
```

```promql
histogram_quantile(
  0.95,
  sum by (le, target) (
    rate(api_auth_login_password_verify_duration_seconds_bucket[5m])
  )
)
```

```promql
sum by (target) (api_auth_login_password_verify_in_flight)
```

```promql
sum by (outcome) (rate(api_auth_session_renewals_total[5m]))
```

```promql
api_auth_mail_outbox_lag_seconds
```

`target`은 `real` 또는 `dummy`, renewal `outcome`은 `renewed`, `recovered`, `required`, `stale`, `reused`만 허용한다. 사용자 식별자나 raw route를 label로 추가하지 않는다.

## Password verify saturation

`AuthPasswordVerifyInFlightHigh`는 real/dummy 비밀번호 검증 합계가 5분 동안 8개 이상 유지될 때 발생한다. 현재 4GB/2 vCPU 단일 API 후보 스펙에서 지속적인 8개 동시 Argon2id 연산은 latency와 memory pressure를 함께 확인해야 하는 신호다.

1. Grafana에서 real/dummy p95와 in-flight를 함께 확인한다.
2. API HTTP p95·5xx, container CPU/memory, Prisma waiting connection을 같은 시간 범위로 확인한다.
3. `api_auth_login_throttle_total` 증가 여부로 network abuse와 정상 피크를 구분한다. 로그인한 회원의 429는 `api_auth_member_throttle_total`에서 계정 기준(`account`)과 session 확인 전의 주소 기준(`address_session`)을 나눠 본다.
4. 단일 actor/email/IP을 metric label이나 공유 문서에서 찾지 않는다. 필요한 원인 조사는 접근 통제된 structured security event에서 수행한다.
5. 서비스가 회복되지 않으면 login burst/sustained guard를 보수적으로 조정하거나 API replica/capacity를 확장한다.
6. Argon2id memory profile 변경은 현재 19MiB local constrained baseline과 운영 지표를 비교하는 별도 capacity/credential migration decision 없이 진행하지 않는다.

## Renewal token reuse

`AuthSessionRenewalReuseDetected`는 다시 받기(`recovered`)와 previous-token grace에 포함되지 않는 갱신 토큰이 사용되어 해당 session family가 revoke됐음을 의미한다.

1. `api_auth_session_renewals_total`에서 `reused`가 단발인지 반복인지 확인한다.
2. 같은 시간대의 `recovered`·`stale` 증가는 정상적인 다중 tab rotation 경합이나 불안정한 연결일 수 있으므로 `reused`와 분리한다.
3. `SESSION_TOKEN_REUSE_DETECTED` security event의 bounded metadata만 확인한다. token/cookie 원문은 조회·복사하지 않는다.
4. 반복 재사용이 확인되면 영향을 받은 session family는 이미 fail-closed revoke되므로 전체 사용자 세션을 일괄 revoke하지 않는다.
5. 광범위한 재사용, cookie transport 이상, 배포 직후 급증이면 auth 배포를 중단하고 `infra/release/runbooks/release-rollback.md` 절차로 전환한다.

## Verification and reset abuse

Reset abuse는 `api_auth_verification_operations_total`의 reset request `accepted`/`throttled` 변화와 code request backstop으로 확인한다. 감사 이벤트를 재조회해 별도 임계치를 만들지 않는다.

1. `api_auth_verification_operations_total{scope="reset_password"}`에서 request/verify/grant 흐름을 함께 확인한다.
2. 로그인 실패·lockout 증가와 같은 시간대인지 확인하되 사용자 식별자를 metric label이나 incident 문서에 옮기지 않는다.
3. 정상 사용 급증이 아니라면 code request backstop과 network throttle 상태를 확인한다.
4. CAPTCHA/step-up 도입은 경보 한 번으로 즉시 결정하지 않고 반복 빈도와 false-positive evidence를 남긴 뒤 별도 정책 변경으로 진행한다.

## Auth mail delivery

`AuthMailFailureSpike`는 owner-local dispatch counter에서 10분 동안 `failed`/`unknown` outcome이 3회 이상, `AuthMailOutboxLagHigh`는 dispatcher가 관측한 가장 오래된 처리 가능 outbox가 60초를 넘긴 상태다. `AuthMailFailureObserved`는 1시간 안에 `failed`/`unknown`이 한 건이라도 있으면 울린다. 발송량이 적어(배포마다 smoke의 변경 알림 한두 통) 10분 3회 기준이 SES 발송 정지를 놓칠 수 있어 둔 경보이고, 배포로 container가 바뀐 뒤 처음 생긴 실패 series도 센다. 배포 직후 울리면 그 배포의 smoke 변경 알림(합성 계정 주소, SES mailbox simulator)이 실패한 것이므로 아래 3의 SES 계정 상태(발송 정지·sandbox)와 발신 주소 설정부터 본다.

Dispatcher는 1초마다 최대 8통을 집어 앞에 집은 메일의 답을 기다리지 않고 보낸다. 동시에 보내는 메일은 16통까지이고, 발송 시작은 어느 1초에도 8통을 넘지 않는다(API instance마다 센다). 결과는 한 통씩 차례로 DB에 쓴다. API가 꺼질 때는 보내던 메일의 결과를 6초까지 기다린다. 그 안에 끝나지 않으면 `[AuthMailDispatcher] mails still on their way` log 줄에 남은 수만 적고, 그 메일은 claim 시간(30초)이 지나면 다시 집혀 한 번 더 갈 수 있다.

중대 판의 개정 안내 메일(메일 종류 `LEGAL_REVISION_NOTICE`)도 같은 dispatcher·지표·경보로 나간다. 처리 가능 시각을 줄 선 안내 메일 전체로 초당 5통씩 늦춰 넣으므로 지연은 그 시각부터 잰다. 함께 밀려 있으면 인증 메일과 변경 알림을 먼저 집는다. 지연 지표는 집지 못하고 뒤에 남은 안내 메일까지 재므로, 인증 메일이 제때 나가도 안내 메일이 60초 넘게 밀리면 `AuthMailOutboxLagHigh`가 울린다. 안내 메일의 대상과 확인 절차는 [개정 안내 메일](legal-publication.md#개정-안내-메일)이 소유한다.

이용 정지·영구정지 고지, 그 이의 결과, 조치 풀림 메일은 알림 module의 다른 dispatcher(`notification_mail_dispatcher`)가 같은 SES 설정으로 보낸다. `NotificationMailDeliveryFailing`은 1시간 안에 `api_notification_mail_dispatch_total`의 `failed`·`abandoned`가 세 번 이상 늘면 울린다. `[NotificationMailDispatcher] send failed` log 줄의 항목은 아래 4와 같으므로 SES 계정·credential·발신 주소를 같은 순서로 본다. 실패한 메일은 처음 발송을 합쳐 약 두 시간 동안 8번까지 스스로 시도하고, 그 뒤에는 대기열 행을 지운다(`abandoned`). 회원의 알림함에는 이미 알림이 있어 손으로 다시 보내지 않는다. `skipped`는 회원이 탈퇴했거나 조치가 이미 끝나 보낼 것이 없는 정상 결과다.

1. `api_auth_mail_dispatch_total`의 `failed`, `unknown`, `superseded`, `accepted`를 비교한다.
2. `api_auth_mail_outbox_lag_seconds`, dispatcher container health, DB connection waiting을 같은 시간 범위로 확인한다. 지연이 늘었으면 `api_auth_mail_send_duration_seconds`(결과 종류마다 발송 시작부터 메일 서버의 답이나 5초 제한까지)로 메일 서버가 느려졌는지 본다. 이 시간이 평소와 같으면 DB와 dispatcher 쪽이다.
3. SES Configuration Set event publishing에서 delivery, bounce, complaint를 확인한다. API의 `ACCEPTED`는 provider 접수이며 최종 전달 성공과 동일하지 않다.
4. provider 원문 오류·수신 이메일·message id를 Slack/Grafana label에 노출하지 않고 bounded error category와 outbox event id만 제한된 운영 로그에서 사용한다. Dispatcher의 `[AuthMailDispatcher] provider send failed` log 줄은 그 위에 SES 오류 이름(`providerError`, 영숫자 code 모양만)·HTTP status(`httpStatus`)·정해진 목록의 `hint`(예: `configuration-set-missing`·`identity-not-verified`·`not-authorized`·`credentials-file-missing`·`timeout`)만 남기고 provider 원문은 남기지 않는다(`AU-R38`). `category=CONFIG_INVALID`면 그 hint로 구성 세트·발신 identity 가운데 무엇이 어긋났는지 보고, `ACCESS_DENIED`에 `hint=credentials-file-*`면 host의 SES credential 갱신(`dormduri-api-ses-credentials`, [AWS SES setup checklist](../../infra/aws/ses-setup-checklist.md#iam))부터 본다. 같은 항목은 API 배포 전 메일 설정 확인(`MAIL_CONFIG` 줄)이 rollout 전에 먼저 본다.
5. `UNKNOWN` payload는 중복 메일 위험 때문에 자동 재전송하지 않는다(개정 안내 메일도 같다). 코드 메일은 5초 제한에 발송을 끊으므로 보안 기록에 `MAIL_SEND_FAILURE`(`TRANSIENT`)가 함께 남는다. 비밀번호 변경 알림과 개정 안내 메일은 다시 보낼 길이 없어 끊지 않으며, `UNKNOWN`이어도 늦게 닿을 수 있다. 인증 코드는 사용자가 새 코드를 요청하도록 유지하고 provider 상태를 먼저 확인한다.

## 사용자 Auth 문의(백오피스 화면 전)

백오피스 회원 화면이 생기기 전(Auth 열기 뒤 ~ 운영자 화면)에는 사용자의 로그인·코드 문의를 읽기 전용 DB 사람 경로로 짧게 확인한다.
DB 행을 고치지 않고(잠금을 풀거나 코드를 다시 보내지 않음), 메일 주소·계정 id·IP를 문의 기록·Slack에 옮기지 않는다.

1. 문의가 그 계정의 메일 주소에서 왔는지 확인한다(다른 주소의 문의에는 계정 존재 여부를 답하지 않는다).
2. 자기 사람 조회 user(`dormduri_ro_<별칭>`)로 SSM 포트 포워딩해 `BEGIN READ ONLY` transaction에서 본다(접속 경로는
   [백업·복원 runbook](../../infra/database/runbooks/backup-restore.md)의 사람 조회와 같다).
   - 계정: `"UserAccount"`의 `status`·`kind`·`"suspendedUntil"`·`"deletedAt"`(`"emailNormalized"` = 소문자·앞뒤 공백 없는 주소).
   - 로그인 잠금: `"LoginAttempt"`의 `"failureCount"`·`"lockedUntil"`·`"lastFailedAt"`(같은 `"emailNormalized"`). `"lockedUntil"`이
     지금보다 뒤면 그 시각까지 잠겼다고 안내한다(운영자가 풀지 않는다).
   - 코드 요청·발송 결과: `"AuthMailOutboxEvent"`의 `"mailKind"`·`status`·`"attemptCount"`·`"providerErrorCategory"`·
     `"createdAt"`·`"completedAt"`. 계정이 있는 메일은 `"targetUserId"`가 그 계정이거나, 재설정 코드처럼
     `"verificationCodeId"`의 `"VerificationCode"`.`"eligibleUserId"`가 그 계정이다. 가입 코드(계정 전)는 주소로 찾지 않는다
     (요청 주체는 HMAC key라 사람 조회로 계산하지 않는다). 메일 본문과 코드 hash는 사람 조회 권한 밖이다.
3. `ACCEPTED`는 SES 접수다. 받은편지함에 없으면 스팸함과 학교 메일 차단을 먼저 안내하고, `FAILED`·`UNKNOWN`이면 위
   [Auth mail delivery](#auth-mail-delivery)를 따른다. 새 코드는 사용자가 다시 요청한다.
4. 확인한 것은 분류(잠금·발송 실패·스팸함 등)와 날짜만 문의 기록에 남긴다.

## Sensitive mutation admission

닉네임 확인과 최종 가입은 active signup grant fingerprint를, 비밀번호 변경은 authenticated actor/session fingerprint를 primary budget으로 사용한다. 기본 IP 제한은 secondary boundary이며 login account lock과 별개다.

1. `api_auth_signup_nickname_validation_total`, `api_auth_signup_final_admission_total`, `api_auth_sensitive_mutations_total`의 bounded outcome만 확인한다.
2. final admission `throttled`가 증가할 때 password hash `started`가 같은 비율로 증가하지 않는지 확인한다. 제한은 hash보다 먼저 실행되어야 한다.
3. change-password throttle이 증가하면 로그인 lock row를 조정하지 말고 session 단위 제한과 전역 요청 제한(계정 기준)을 구분한다.
4. shared NAT 의심 시 raw IP를 dashboard label에 추가하지 않는다. 접근 통제된 HMAC security dimension과 aggregate HTTP 지표를 함께 조사한다.
5. multi-instance limiter 우회가 의심되면 request log와 throttle metric, production-like 부하 evidence를 함께 분석한다. 특정 인프라 도입 여부를 runtime auth state로 계산하지 않는다.

## Credential mutation durability

`AuthCredentialDurabilityFailure`는 비밀번호 변경 transaction 안의 replacement session, mail outbox, 필수 audit append 중 하나가 실패했음을 의미한다. 이 경로는 전체 transaction을 rollback하므로 부분 성공으로 취급하지 않는다.

1. `api_auth_sensitive_mutations_total{operation="change_password"}`에서 실패 stage를 확인한다.
2. 같은 시간대의 Prisma transaction retry/exhausted, pool waiting, DB 5xx를 확인한다.
3. replacement session 실패면 session insert constraint/DB availability, outbox 실패면 encrypted envelope insert, audit 실패면 `AuthSecurityEvent` write를 각각 점검한다.
4. 사용자 password·email·session id·IP를 metric label이나 incident 문서에 기록하지 않는다.
5. 실패 요청은 성공으로 복구하지 말고 사용자가 기존 session에서 재시도하도록 한다. transaction commit 여부가 불명확하면 DB의 credential/session/audit invariant를 먼저 확인한다.

## Release evidence

Release 전 다음 결과를 함께 보관한다.

- concurrent renewal integration: 동일 token의 모든 요청이 같은 새 token을 받음, family revoke 없음
- full-stack browser renewal: remember-off access 만료 후 access/renewal cookie rotation
- k6 auth login capacity: real/dummy 1:1, p95·p99·check rate
- Grafana readout: login outcome, password verify p95/in-flight, renewal outcome

Stress report에는 raw email/password/token/cookie/Authorization header를 기록하지 않는다.
