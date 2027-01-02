# User host

`infra/user-host`는 User App host에 올리는 묶음과 그 계약 도구·test를 소유한다. 묶음은 Web 묶음(ingress와 Web)과 API 묶음(`api/`:
API와 migrate one-off)의 두 compose 조각이고, 조각마다 SSM document가 따로 배포한다. App image(API·Web)의 Dockerfile과 image
입력은 그 app의 `apps/<app>/docker/`가 소유한다. API 개발 rehearsal(stress, full-stack)이 쓰는 API·nginx **production-neutral
runtime candidate**(`compose.api.yml`, `nginx/`)는 배포 입력이 아니라 [`infra/rehearsal/`](../rehearsal/README.md#api-runtime-candidate)에
있다. 구조 원칙은
[Production runtime topology](../../docs/architecture/platform/production-runtime-topology.md#repository와-deploy-구조-목표)가
소유한다. Local resource limit, disposable DB와 관측 network는 `infra/rehearsal/README.md`가 소유하며 이
디렉터리에는 자동 합성하지 않는다. 백오피스 host 묶음은 [`infra/backoffice-host/`](../backoffice-host/README.md)가 소유한다.

Web 단계의 hosting target·registry·전달 경로는 [Production environment](../README.md#production-environment)가
적는다. Web·ingress image를 build·publish하고 배포 명령을 부르는 것은 CD workflow
[`web-cd.yml`](../../.github/workflows/web-cd.yml)이고(`main` push에서는 상위 배포 workflow
[`deploy.yml`](../../.github/workflows/deploy.yml)이 배포 계획 뒤 api → backoffice → web 순서로 CD를 부른다), 그 실행 절차는
[Web 단계 배포](../release/runbooks/web-stage-deploy.md)가 소유한다. API·migrate image와 API 배포 명령은
[`api-cd.yml`](../../.github/workflows/api-cd.yml)과 [API 단계 배포](../release/runbooks/api-stage-deploy.md)가 같은 방식으로
맡는다. Host에서 할 일은 아래 [User host 묶음](#user-host-묶음)의
SSM document가 정한다.

## 자산과 책임

```text
infra/user-host/
├── compose.yml                      # Web 묶음 조각: web·ingress service와 hardening
├── ingress/                         # ingress image: nginx.conf, conf.d/, snippets/, html/(정적 안내 화면 다섯)
├── ssm/                             # lib.sh(배포 document 공통), deploy.sh·rollout.sh(원본)와 dormduri-web-deploy.json(생성본)
├── api/
│   ├── compose.yml                  # API 묶음 조각: api service, migrate one-off(profile migrate), 관측 service 다섯·수신 gateway(profile observability)
│   ├── ssm/                         # deploy-api.sh·rollout.sh·secret_bundle.py(원본)와 dormduri-api-deploy.json(생성본)
│   ├── host-tools/                  # API 배포가 쓰는 secret 설치 도구 document(Owner 전용): 원본과 생성본
│   ├── ses-credentials/             # SES 발신 credential 갱신 document(Owner 전용): 원본과 생성본
│   ├── .env.api.example             # API runtime env projection
│   ├── .env.api.lightsail.example   # Lightsail non-secret runtime projection
│   ├── .env.api.migration.example   # deploy-time DB credential projection
│   ├── api-release-smoke.sh         # health/readiness/metrics smoke와 dry-run
│   ├── materialize-api-secret-bundle.sh
│   ├── verify-api-secret-bundle.sh
│   └── install-api-secret-bundle.sh
├── scripts/                         # SSM document 생성기·실행 harness, compose·ingress·CD 계약 검사와 그 test
└── test/                            # app code 없이 저장소 파일만 읽는 배포·secret bundle 계약 spec
```

App image 입력은 그 app 안에 있다: `apps/api/docker/`(non-root API image(target runtime)와 migrate image(target migrate),
`migrate-entrypoint.sh`, `rds-ca-bundle.sha256`, API registry에서 생성한 value-free `env.manifest.json`, required secret-per-file
inventory와 permission contract `secret-mount.contract.json`, runtime requirement fail-fast `entrypoint.sh`(migration 미실행),
container health probe `healthcheck.sh`), `apps/web/docker/Dockerfile`(Next.js standalone image). Compose interpolation 예시
`.env.compose.example`은 그것을 읽는 API rehearsal 후보 옆 `infra/rehearsal/`에 있다.

배포·publish·host role과 ECR 수명 정책의 원본은 계정 resource라 [`infra/aws/`](../aws/README.md)에 둔다. API container 시작은
migration과 role grant를 실행하지 않고([Runtime environment contract](#runtime-environment-contract)), 그 script는 다음 owner가
가진다.

- migration과 role grant: `infra/database/`

## User host 묶음

### 경로와 응답

Ingress(`ingress/conf.d/dormduri.conf`)는 apex `dormduri.com`의 허용 목록만 Web으로 보내고 그 밖의 요청은 nginx가 직접
끝낸다. 아래 표의 원본은 [`ingress-responses.json`](../user-host/scripts/ingress-responses.json)이다.
`infra/user-host/scripts/ingress-responses.test.mjs`가 nginx 설정·이 표·ingress smoke case·Web document host smoke 경로를 원본과
대조하므로, 응답이나 조건을 바꿀 때는 원본 표를 먼저 고친다. nginx 설정 문자열은 `ingress-config.test.mjs`도 따로 고정하므로
그 test도 함께 고친다.

| Listener      | 요청                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | 응답                                                                |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| HTTPS(8443)   | `/`, `/_next/image`, `/account`, `/account/blocks`, `/account/delete`, `/account/devices`, `/account/password`, `/account/records`, `/account/records/measures`, `/account/records/reports`, `/api/auth/change-password`, `/api/auth/change-password/email-code`, `/api/auth/delete-account`, `/api/auth/find-email/code`, `/api/auth/find-email/verify`, `/api/auth/journey`, `/api/auth/login`, `/api/auth/logout`, `/api/auth/recovery-email`, `/api/auth/recovery-email/code`, `/api/auth/reset-password`, `/api/auth/send-change-password-code`, `/api/auth/send-reset-code`, `/api/auth/send-signup-code`, `/api/auth/session/resolve`, `/api/auth/sessions`, `/api/auth/signup`, `/api/auth/signup/validate-nickname`, `/api/auth/verify-change-password-code`, `/api/auth/verify-email-code`, `/api/auth/verify-reset-code`, `/api/blocks`, `/api/enforcements`, `/api/entry`, `/api/legal/consents`, `/api/legal/consents/pending`, `/api/legal/documents/active-bundle`, `/api/notices`, `/api/notifications`, `/api/realtime/connection-failures`, `/api/realtime/tickets`, `/api/records/summary`, `/api/records/years`, `/api/reports`, `/api/support/faq`, `/api/support/tickets`, `/api/users/me`, `/api/users/me/nickname/check`, `/api/users/me/profile-basics`, `/find-email`, `/icon.png`, `/login`, `/me`, `/me/nickname`, `/me/profile`, `/me/profile/birth-year`, `/me/profile/campus`, `/me/profile/college`, `/me/profile/gender`, `/notices`, `/notifications`, `/password-reset`, `/privacy`, `/privacy/versions`, `/reconsent`, `/restricted`, `/restricted/withdrawal`, `/robots.txt`, `/settings`, `/settings/about`, `/settings/recovery-email`, `/signup`, `/sitemap.xml`, `/support`, `/support/faq`, `/support/inquiries`, `/support/inquiries/new`, `/terms`, `/terms/versions` | Web으로 전달                                                        |
| HTTPS(8443)   | `/_next/static/`, `/account/records/measures/`, `/account/records/reports/`, `/api/auth/sessions/`, `/api/blocks/`, `/api/enforcements/`, `/api/notices/`, `/api/notifications/`, `/api/reports/`, `/api/support/tickets/`, `/notices/`, `/support/faq/`, `/support/inquiries/` 아래                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Web으로 전달                                                        |
| HTTPS(8443)   | `/`, `/_next/image`, `/account`, `/account/blocks`, `/account/delete`, `/account/devices`, `/account/password`, `/account/records`, `/account/records/measures`, `/account/records/measures/`, `/account/records/reports`, `/account/records/reports/`, `/find-email`, `/login`, `/me`, `/me/nickname`, `/me/profile`, `/me/profile/birth-year`, `/me/profile/campus`, `/me/profile/college`, `/me/profile/gender`, `/notices`, `/notices/`, `/notifications`, `/password-reset`, `/privacy`, `/privacy/versions`, `/reconsent`, `/restricted`, `/restricted/withdrawal`, `/settings`, `/settings/about`, `/settings/recovery-email`, `/signup`, `/support`, `/support/faq`, `/support/faq/`, `/support/inquiries`, `/support/inquiries/`, `/support/inquiries/new`, `/terms`, `/terms/versions`에 한 주소가 요청 한도(초당·동시)를 넘김                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | 429 잠시 기다려 주세요(`too-many-requests.html`, `Retry-After: 10`) |
| HTTPS(8443)   | `/main`과 그 아래                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | 503 준비 중(`coming-soon.html`, `Retry-After: 3600`)                |
| HTTPS(8443)   | `/api`와 그 아래 가운데 위에서 Web으로 보내는 BFF 경로 밖(공개 API 주소 없음)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 503 JSON `{"status":"coming-soon"}`(`Retry-After: 3600`)            |
| HTTPS(8443)   | `/socket.io/`(실시간 socket, Web을 거치지 않음)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | API로 전달                                                          |
| HTTPS(8443)   | API로 보낸 실시간 socket 요청에 API가 없거나 응답하지 못함(502·504)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 503 JSON `{"status":"unavailable"}`                                 |
| HTTPS(8443)   | 그 밖의 경로(정적 화면 내부 경로 `/__pages/` 포함)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | 404 페이지를 찾을 수 없어요(`not-found.html`)                       |
| HTTPS(8443)   | Web으로 보낸 화면·정적 파일 요청에 Web이 응답하지 못함(502·504)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | 503 잠시 문제가 있어요(`unavailable.html`, `Retry-After: 60`)       |
| HTTPS(8443)   | Web으로 보낸 BFF 요청에 Web이 응답하지 못함(502·504)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | 503 JSON `{"status":"unavailable"}`(`Retry-After: 60`)              |
| HTTPS(8443)   | BFF 밖 요청의 nginx 자체 오류                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 500 잠시 문제가 있어요(`unavailable.html`)                          |
| HTTPS(8443)   | Web으로 보내는 BFF 요청의 nginx 자체 오류                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | 500 JSON `{"status":"unavailable"}`                                 |
| HTTPS(8443)   | 점검 flag(host `/opt/dormduri/mode/maintenance`)가 있을 때 `/api`와 그 아래를 뺀 모든 경로                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 503 점검 중(`maintenance.html`, `Retry-After: 3600`)                |
| HTTPS(8443)   | 점검 flag가 있을 때 `/api`와 그 아래                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | 503 JSON `{"status":"maintenance"}`(`Retry-After: 3600`)            |
| HTTPS(8443)   | Web으로 보낼 화면·정적 파일 경로가 decode 뒤 제어·공백 문자나 `%`·`?`·`#`를 담음                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | 400 nginx 기본 응답                                                 |
| HTTPS(8443)   | Web으로 보낼 BFF 경로가 decode 뒤 제어·공백 문자나 `%`·`?`·`#`를 담음                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 400 JSON `{"status":"bad-request"}`                                 |
| HTTPS(8443)   | Web으로 보낼 BFF 요청의 본문이 크기 상한(`client_max_body_size`)을 넘음                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | 413 JSON `{"status":"too-large"}`                                   |
| HTTPS(8443)   | `www.dormduri.com`의 모든 경로                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | 301 → `https://dormduri.com$request_uri`                            |
| HTTPS(8443)   | 모르는 host                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | TLS handshake 거부                                                  |
| HTTP(8080)    | `/.well-known/acme-challenge/` 아래(HTTP-01 ACME)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | 200 ACME webroot 파일                                               |
| HTTP(8080)    | 그 밖의 경로                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | 301 → `https://dormduri.com$request_uri`                            |
| HTTP(8080)    | 모르는 host                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | 연결 끊음(444)                                                      |
| private(8081) | Web container 주소(Web transit 고정 주소)와 loopback 밖 peer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | 403 nginx 기본 응답                                                 |
| private(8081) | `/__ingress/health`(container healthcheck)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 204 본문 없음                                                       |
| private(8081) | `/internal`과 그 아래(대소문자 무관, API 운영 경로)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 404 JSON `{"status":"not-found"}`                                   |
| private(8081) | 그 밖의 경로                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | API로 전달                                                          |
| private(8081) | API로 보낸 요청에 API가 없거나 응답하지 못함(502·503·504)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | 503 JSON `{"status":"unavailable"}`                                 |

- 공개 listener(HTTPS·HTTP)의 모든 응답에 `X-Robots-Tag: noindex`를 붙이고, HTTPS 응답에는
  `Strict-Transport-Security: max-age=604800`·`X-Content-Type-Options: nosniff`·`X-Frame-Options: DENY`·`Referrer-Policy: strict-origin-when-cross-origin`도
  붙인다. private listener 응답에는 붙이지 않는다. Method와 상관없이 같은 화면을 낸다.
- Web에는 nginx가 판정한 정규화 경로만 보낸다(`/notices/..%2F` 같은 부호화 slash·dot segment는 `/`로 간다). Decode 뒤
  제어·공백 문자나 `%`·`?`·`#`가 남는 경로는 Web 요청 줄을 바꿀 수 있으므로 Web에 보내지 않는다.
- Web 허용 목록과 준비 중 경로는 `apps/web/src/app`의 route 파일에서 유도해 대조한다(`infra/user-host/scripts/web-routes.mjs`,
  `ingress-config.test.mjs`). Web에 page를 더하면 이 test가 실패하므로 ingress 설정도 함께 고친다. Route 파일은 user host test target의
  input이라(`nx.json`의 `webIngressSources`) 바뀌면 CI `infra-tests` 행도 돈다.
- Web으로 보낸 page라도 Web Proxy(`apps/web/src/proxy.ts`)가 로그인 cookie 없는 요청을 보호 경로(`PROTECTED_PREFIXES`)에서
  로그인 화면으로 보낸다(`next`에 요청 pathname만 담는 상대 Location. 고객센터 문의 작성 주소만 정해 둔 query 넷
  가운데 값이 하나이고 꼴이 맞는 것을 더 담고, 다른 query는 넘기지 않는다). 외부 smoke는 cookie 없이 요청하므로
  로그인해야 열리는 화면(재동의·정지 안내·계정·설정·내 정보·알림함·신고 기록·차단 관리·내 문의)은 Web page가 아니라 그 redirect를 기대한다. smoke 표 기대값과 stub Web은 이 규칙을 proxy.ts에서 읽어 대조하므로(`web-routes.mjs` `readWebProxyRedirect`,
  `ingress-responses.test.mjs`) 보호 경로나 redirect 꼴이 바뀌면 smoke 표도 함께 고친다. proxy.ts는 user host test와 runtime
  검사의 input이다(`nx.json`의 `webProxySources`).
- 연 BFF 요청에 nginx가 대신 답하는 때(Web 무응답, nginx 자체 오류, 점검, 경로 거절, 본문 크기 초과)는 화면이 아니라 JSON이다(위 표). 부르는 쪽이
  화면 code이기 때문이다. Web의 BFF client는 무응답·오류·점검 JSON을 일시적 오류로 다루고, 성공이나 로그아웃으로 읽지 않는다
  (`apps/web/src/auth/api/__tests__/ingress-answers.test.ts`). Web과 API가 스스로 낸 오류 응답은 가로채지 않는다.
- nginx 기본 응답으로 두는 거절은 둘이다. 첫째, 요청 줄이나 header가 너무 길거나 꼴이 틀린 요청은 nginx가 location을 고르기 전에
  끝내므로 BFF와 화면을 나눌 수 없고, 연 화면이 이런 요청을 만들지 않는다. 둘째, 화면 경로와 닫힌 `/api/**`의 본문 크기 초과, 화면 경로의
  거절은 손으로 만든 요청에서만 난다. 화면은 이 경로에 큰 본문을 보내지 않으므로 안내를 따로 두지 않는다.
- 모르는 주소의 '찾을 수 없음'은 nginx가 맡는다. 허용 목록 밖 요청을 Web 렌더까지 보내지 않아야 crawler나 주소 훑기가 Web·API
  읽기를 부르지 않는다. 연 화면 안에서 없는 자료(지운 공지 등)는 Web이 답한다.
- 공개 API 주소는 없다. Web으로 보내는 BFF는 연 화면(Auth·설정·내 정보·알림함과 그 실시간 연결·공지·신고 기록·차단 관리·고객센터)이 브라우저에서 부르는 것뿐이고, 그 밖의 BFF
  요청은 JSON 준비 중으로 끝난다(위 표). 본문 상한을 넘는 요청만 위 기본 응답이다. 공개 listener에서 API로 바로 가는 것은 아래 실시간 socket의 정확 경로 하나뿐이다. Auth BFF 목록은 `apps/web/src/app/api/auth` 아래 route 파일에서 닫는 목록
  (`web-routes.mjs` `CLOSED_BFF_PATHS`)을 빼고 유도하므로, Auth BFF route를 더하면 ingress 설정을 함께 고치거나 닫는 목록에 둔다.
- Web의 `API_URL`은 ingress의 private listener `http://ingress:8081`이다. 받는 peer(`allow`·`deny all`)와 닫는 API 운영 경로는
  위 표의 private(8081) 행이고, 나머지를 API로 넘긴다(보낼 container는 [API로 보낼 곳](#api로-보낼-곳)). 공개 edge가 `X-Forwarded-For`를 접속 주소로 덮어쓰고 Web
  BFF가 그 단일 IP만 실어 보내므로, private listener는 Web peer가 보낸 `X-Forwarded-For`를 덧붙이지 않고 그대로 넘기고 다른
  forwarding header는 비운다. API는 API transit의 동적 주소 범위(ingress가 받는 주소) 하나에서 온 그 값만 믿고
  (`HTTP_TRUST_PROXY_CIDRS`), compose 계약 검사가 그 밖의 값과 hop 수를 거부한다(#1137). 켠 값의 실제 target 증거는 그
  배포를 승격할 때 남긴다([운영 topology](../../docs/architecture/platform/production-runtime-topology.md)).
- 실시간 socket은 공개 host의 정확 경로 하나로 받아 Web을 거치지 않고 API로 넘긴다(위 표). 넘기는 값은
  `ingress/snippets/proxy-realtime.conf`가 정한다: 접속 주소는 ingress가 본 값 하나로 덮어쓰고, 로그인 cookie와 `Authorization`은 보내지
  않으며, Origin은 API가 검사하도록 그대로 넘긴다. 연결 ticket과 연결 실패 신호는 Web BFF가 받는다. API의 허용 Origin과 접속 주소 신뢰는
  compose 계약 검사가 고정한다(`scripts/compose-contract.mjs` `apiRealtimeProblems`). 연결 확인은 `scripts/realtime-smoke.mjs`가 허용
  Origin의 연결과 허용 밖 Origin의 거부를 짝으로 본다. API는 namespace 응답을 보낸 뒤에 ticket을 확인하므로, 연결 뒤 3초 동안 거부나 끊김이
  없어야 연결로 센다. 배포 뒤 smoke와 매시 점검은 점검 계정으로 로그인한 자리에서 ticket을 받아 이 확인을 부른다(`scripts/ops-smoke.mjs`).
  배포·되돌림 차례와 운영에서 잴 것은 [실시간 socket 경로](../release/runbooks/api-stage-deploy.md#실시간-socket-경로)에 있다.
- 접속 log는 client IP를 가린 값(IPv4 /24·IPv6 /48), query string을 뗀 경로, user agent, `X-Request-Id`만 남기고 referer를
  남기지 않는다(`ingress/nginx.conf`, 정책은 `docs/policies/operational-observability.md` OO-R1). Error log는 nginx가 줄마다
  원본 client 주소·요청 줄·referrer를 붙이므로 alert 이상만 쓴다. Web·API 실패 원인은 접속 log 상태와 각 service log로 본다.

### API로 보낼 곳

Ingress는 private listener와 실시간 socket의 요청을 이름 하나로 보낸다. `ingress/snippets/api-upstream.conf`가 기본값 `api`(compose service
이름)를 정하고, host의 `/opt/dormduri/mode/api-upstream.conf`가 있으면 그 안의 container 이름이 이긴다. 두 자리 말고는 API 주소를 적지
않는다(`ingress-config.test.mjs`가 대조한다).

- 파일은 API 배포 document만 쓰고, API container가 둘인 배포 중에만 있다. 하나만 남으면 reload 없이 지운다. 떠 있는 ingress는 읽어 둔
  이름으로 계속 보내고, 뒤에 ingress가 다시 뜨면 기본값이 남은 하나를 가리킨다.
- 지금 읽어 둔 이름은 ingress container 안에서만 열리는 확인 listener가 답한다(`127.0.0.1:8082`의 `/__ingress/api-upstream`, 한 줄
  `api-upstream=<이름>`). 배포 document는 reload 뒤 이 답이 기대한 이름일 때만 다음 단계로 간다.
- Reload는 Web이 유지하던 연결을 바로 끊지 않는다(`ingress/nginx.conf`의 `keepalive_min_timeout`). 끊으면 그 순간 Web이 그 연결로 보낸 요청이
  실패한다. 유지 연결로 온 다음 요청 하나는 앞 설정이 답하고 그 응답이 연결을 닫는다(`ingress-smoke.mjs`가 본다).
- 전환 순서, 결과 줄, 손으로 되돌리는 절차는 [API를 바꾸는 순서](../release/runbooks/api-stage-deploy.md#api를-바꾸는-순서)가 소유한다.

### Web으로 보낼 곳

공개 server가 Web으로 보낼 이름도 같은 방식이다. `ingress/snippets/web-upstream.conf`가 기본값 `web`(compose service 이름)을 정하고, host의
`/opt/dormduri/mode/web-upstream.conf`가 있으면 그 안의 container 이름이 이긴다(`ingress-config.test.mjs`가 대조한다).

- 파일은 Web 배포 document만 쓰고, Web container가 둘인 배포 중에만 있다. 확인 listener는 `127.0.0.1:8083`의 `/__ingress/web-upstream`이다.
- 두 Web은 Web transit 고정 주소 둘(`compose-contract.mjs`의 `WEB_TRANSIT`)을 번갈아 쓴다. Private listener는 이 둘과 loopback만 받는다.
  새 Web은 지금 Web이 쓰지 않는 주소로 뜨므로, 배포를 거듭하면 container 번호와 주소가 바뀐다.
- Ingress container를 바꾸는 동안에는 공개 주소가 짧게 끊긴다. 그래서 내용이 바뀐 배포에서만 바꾸고, 그때는 열린 연결을 기다리지 않고 바로
  끝낸다(`compose.yml`의 `stop_signal: SIGTERM`). nginx image의 기본 종료 신호(SIGQUIT)는 새 연결을 받지 않은 채 열린 연결이 끝나기를
  기다리는데, 실시간 연결은 스스로 끝나지 않아 유예 15초를 다 쓴다.
- Reload 뒤 옛 worker는 열린 실시간 연결과 함께 남고 1시간 뒤 끝난다(`ingress/nginx.conf`의 `worker_shutdown_timeout`).
- 전환 순서와 결과 줄은 [Web을 바꾸는 순서](../release/runbooks/web-stage-deploy.md#web을-바꾸는-순서)가 소유한다.

### 저장해 두는 답

방문이 몰리면 회원 Web이 같은 화면을 방문자마다 새로 그리고 같은 파일을 새로 압축하느라 로그인과 CPU를 나눠 쓴다. 그래서 ingress가 누구에게나 같은
답을 저장해 다시 쓴다. 고른 까닭과 전후 값은 [공개 화면 재사용 evidence](../../docs/evidence/infra/public-page-reuse-evidence.md)에 있다.

| 저장하는 것                                                      | 시간  | 설정                               |
| ---------------------------------------------------------------- | ----- | ---------------------------------- |
| Landing(`/`)·`/privacy`·`/terms`의 200 응답                      | 5초   | `ingress/snippets/reuse-page.conf` |
| `/_next/static/chunks/`의 JS·CSS 파일(이름에 내용의 hash가 있음) | 1시간 | `ingress/snippets/reuse-file.conf` |

- 화면은 목록에 이름으로 적은 셋뿐이다. 로그인한 회원의 요청, 판 주소(`?version=`), 앱 안의 화면 이동, 오류와 404, `Set-Cookie`가 있는 답은 저장하지
  않고 Web이 답한다. 그 밖의 화면과 BFF·API에는 저장이 없다. 화면을 더할 때는 그 HTML에 요청마다 달라지는 값이 없는지 먼저 본다.
- 법적 문서가 시행되는 KST 00:00부터는 그 앞에 그린 화면을 쓰지 않는다. 게시나 철회는 API의 읽기 창에 더해 5초 안에 보인다. 한동안 아무도 열지 않다가
  요청이 겹치면 새로 그리는 동안 앞 화면이 한 번 더 나갈 수 있고, 10초 넘게 쓰지 않은 화면은 지우므로 Web이 답하는 동안에는 길어도 20초쯤이다.
- 보낼 Web이 바뀌면([Web으로 보낼 곳](#web으로-보낼-곳)) 앞 Web이 그린 화면을 쓰지 않는다. 파일은 남아, 배포 앞에 연 화면도 그 파일을 받을 수 있다.
  Ingress를 다시 만들면 모두 빈 채로 시작한다.
- Web이 멈추면 저장한 시간이 지난 뒤 '일시적 오류' 503이다. Web이 떠 있는데 답만 하지 못하면, 새로 그려 달라고 한 요청이 기다리는 동안(길면
  60초) 함께 온 방문자는 앞 화면을 받고, 방문이 이어지면 이것이 KST 날이 바뀔 때까지 되풀이될 수 있다. 그래서 세 화면만 보고 Web이 정상이라고
  판단하지 않는다. 그때 앞 화면을 멈추려면 아래 끄기를 쓴다. 점검 mode는 저장한 화면을 기다리지 않고 바로 '점검 중'이다.
- 저장하는 답은 한 요청으로 그려 모두가 받으므로, ingress는 그 방문자의 header·본문·query·요청 번호를 Web에 넘기지 않고 스스로 정한 header만
  보낸다(`ingress/snippets/reuse-request.conf`). 저장한 답을 쓰지 않는 요청은 같은 주소의 둘째 location(`ingress/snippets/draw-page.conf`)이 받은 그대로 보낸다.
- Landing의 HTML에는 그 요청의 query가 들어가므로 query를 떼는 것이 특히 중요하다. 홍보 주소의 표시는 browser가 주소창에서 읽어 보내므로 방문 수는
  그대로다. 같은 까닭으로 세 화면의 trace 번호는 방문자가 이어받지 않는다(`apps/web/src/observability/sentry/stored-pages.ts`).
- 자리는 ingress의 `/tmp`(tmpfs)이고 container memory 한도에 함께 잡힌다. 글꼴과 그림은 저장하지 않는다. 모두 합치면
  7 MB가 넘어 지금 자리에서는 배포 앞뒤의 파일이 겹칠 때 여유가 없다. 저장하려면 자리부터 늘린다.
- **끄기:** host에서 `sudo touch /opt/dormduri/mode/store-off`. Reload 없이 다음 요청부터 모두 Web이 답한다. 켤 때는 그 파일을 지운다. 배포는 이 파일을
  건드리지 않는다. 확인은 `curl -s https://dormduri.com/terms | grep -o 'sentry-trace" content="[0-9a-f]*'`를 바로 이어 두
  번 부른다. 화면을 그릴 때마다 달라지는 번호라, 두 번호가 다르면 꺼진 것이고 같으면 저장한 화면이다.
- 다시 볼 때: 세 화면에 로그인 상태나 방문자마다 다른 글을 넣을 때, 정적 파일이 저장 상한보다 커질 때, Web을 여러 instance로 늘릴 때.

### 렌더 경로 요청 한도

Web이 화면을 그리는 렌더 경로(Landing·법적 문서·가입·로그인·계정·설정·내 정보·알림함·공지·신고 기록·차단 관리·고객센터 화면과 이미지 최적화)는 [저장해 둔 답](#저장해-두는-답)을 쓰지 못하면 요청마다 Web 렌더와 API 읽기를 부른다. 공격이 아니어도
crawler·AI agent·개발 script 하나가 몰아 보내면 모든 방문자가 법적 문서 마지막 성공본으로 떨어지므로, ingress가 Web에 보내기
전에 방문자 주소마다 한도를 건다(`ingress/snippets/limit-rendered.conf`, zone은 `ingress/conf.d/dormduri.conf`). 한도를 넘은
요청의 응답은 [경로와 응답](#경로와-응답) 표가 정한다.

- 값(첫 값, 원본은 설정): 주소마다 초당 10, 기다리지 않고 받는 burst 100, 동시 요청 20, zone 10MB씩. Key는 nginx가 본 접속
  주소(`$binary_remote_addr`)이고 요청 header는 보지 않는다. 공개 DNS에 AAAA가 없어 key는 IPv4 주소 하나다. 운영과 rehearsal은
  같은 image라 같은 한도이고 우회 header·주소는 두지 않는다.
- BFF의 한도 초과 응답은 해당 없음이다. BFF에는 nginx 한도를 두지 않고, 요청 제한은 API가 JSON으로 답한 것을 Web이 그대로 넘긴다.
- 정적 파일·metadata 파일, private listener와 health는 한도 밖이다. `ingress-config.test.mjs`가 Web으로 보내는 렌더 경로
  location마다 그 snippet이 `proxy-web.conf` 앞에 있는지 보므로, 렌더 경로를 새로 열면 그 location도 snippet을 include해야
  test가 통과한다.
- 거절은 nginx error 등급이라 error log(alert 이상)에 남지 않는다. 접속 log의 렌더 경로 429 행을 Loki 경보
  `IngressRenderRateLimited`가 센다(runbook [`ingress-rate-limit.md`](../observability/runbooks/ingress-rate-limit.md)). 경보 식의
  경로 목록은 한도를 include한 location과 같아야 하고 Alloy fixture 시험(`alloy-pipeline.test.mjs`)이 둘을 대조하므로, 렌더 경로를
  새로 열면 경보 식에도 그 경로를 더한다.
- Host에서 부르는 smoke와 외부 smoke는 한 주소로 보이므로 렌더 경로 요청을 적게 둔다. Ingress image smoke는 stub Web 뒤에서
  한 주소가 burst를 넘기면 안내 화면으로 끝나고 정적 경로는 그대로인지 보며, 그 앞뒤로 한도 칸이 빌 때까지 기다린다.
- 다시 볼 때: Web을 여러 instance로 늘릴 때, 공개 DNS에 AAAA를 더할 때(IPv6 주소 묶음), 부하 측정이나 Auth 열기에서 정상
  방문자가 막힐 때. 값만 틀리면 값을 고치는 PR이 먼저다(runbook).

### Network와 host 경로

- Compose project는 `dormduri-web` 하나다. 두 document는 지금 기록된 두 조각을 함께 넘겨 compose를 부르되 자기 묶음의
  service만 `up`·`stop`·`rm`하고 project 전체 `down`은 쓰지 않는다. `--remove-orphans`는 두 조각을 다 넘긴 `up`에서만 쓴다.
  관측 service 다섯(Prometheus·Loki·Alloy·Alertmanager·Grafana)과 수신 gateway(`obs-gateway`)는 API 조각에 있어 API 묶음 service다.
  API 조각에서는 image 줄 없이 `observability` profile에만 있고, image 판은 관측 설정 image가 싣는 판 조각
  (`infra/observability/compose.images.yml`)이 준다. 관측 단계 밖 compose 호출(API migrate·rollout, Web document의 두 조각
  `up --remove-orphans`)은 판 조각 없이 관측 service를 profile 밖에 두고, compose는 profile 밖 service의 container를 orphan으로
  지우지 않는다. 그래서 배포 document에는 외부 image 판이 없고 Renovate 관측 image PR이 생성본을 바꾸지 않는다. API document가 API
  rollout 뒤 펼친 판 조각을 API 조각 뒤에 넘기고 profile을 켜 관측 container를 따로 다시 띄운다(실패해도 API 결과는 그대로,
  fail-open).
- Web transit(`web-transit`, Web과 ingress에 고정 주소)은 Web 조각이 만들고, API transit(`dormduri-api-transit`, external)은
  두 document가 compose 전에 없을 때만 고정 subnet으로 만든다. 값은 `compose.yml`(Web)·`ssm/lib.sh`(API)에 있고
  `infra/user-host/scripts/compose-contract.mjs`가 render 결과와 lib.sh 값을 계약과 대조하며, 두 대역이 서로·Docker 기본 주소
  pool·AWS 기본 VPC 대역과 겹치지 않는지 본다. 이름은 같은데 subnet이 다르면 아무것도 바꾸지 않고 exit 2다.
- 관측 network(`observability`, 고정 subnet)는 API 조각이 정의하는 묶음 안 network다. 수신 gateway(`obs-gateway`)만 API transit에도
  붙고 Prometheus는 붙지 않는다(API container가 Prometheus의 remote write 수신에 닿지 않게, backoffice-foundation D-BF15). Prometheus는
  API 지표를 gateway의 관측 network 전용 listener(9482)로 긁는다. 관측 UI(Prometheus·Alertmanager·Grafana)는 host `127.0.0.1`에만
  publish하고, gateway만 host 모든 주소에 9480을 publish한다(백오피스 host Alloy의 log push·remote write만, 보낸 주소가 백오피스
  host 사설 /32이고 Bearer token이 맞을 때만, `infra/observability/gateway/nginx.conf`). Lightsail 방화벽은 9480을 열지 않는다(같은
  계정 사설 IP traffic은 방화벽이 거르지 않는다, F7).
- Host 경로: `/opt/dormduri/state`(root 0700, 기록·lock·host log), `/opt/dormduri/releases/{web,api}/<release>`(release마다
  쓴 compose 조각), `/opt/dormduri/secrets/api/releases/<release>`(API secret, `infra/aws/secrets-manager-checklist.md`),
  `/opt/dormduri/secrets/observability/`(관측 secret 파일 넷과 gateway 접근 include, 파일마다 읽는 container UID 소유 0400),
  `/opt/dormduri/observability/config/<digest>/`(관측 설정 image에서 꺼낸 설정, root 소유), `/opt/dormduri/{tls,acme-webroot,mode}`
  (Web 묶음). 운영 관측은 [운영 관측 runbook](../observability/runbooks/production-stack.md)이 소유한다.

### 배포 명령(SSM document)

- `ssm/deploy.sh`와 `ssm/rollout.sh`(Web을 끊지 않고 바꾸는 함수)가 원본이다. `node infra/user-host/scripts/ssm-document.mjs`가 두 파일,
  공통 `ssm/lib.sh`와 `compose.yml`을 묶어 `ssm/dormduri-web-deploy.json`을 만든다. 생성본은 손으로 고치지 않고 prettier에서 제외한다(내용이 바뀌면 AWS
  document version이 바뀐다). `--check`는 다시 쓰지 않고 원본과 같은지만 본다.
- 입력은 `action`(`deploy`·`rollback`·`maintenance`)과 `webDigest`·`ingressDigest`(`sha256:` 뒤 64자)뿐이다. 형식이 틀리면
  Docker·AWS에 닿기 전에 exit 2, 다른 실행이 host lock을 잡고 있으면 exit 75로 끝난다. 표준 출력에는 `RESULT`·`ROLLOUT` 줄과
  digest만 쓰고 registry 주소가 든 출력은 root 전용 host log에만 남긴다.
- `deploy`는 새 digest 쌍을 [끊지 않는 순서](../release/runbooks/web-stage-deploy.md#web을-바꾸는-순서)로 올리고 health와 경로별 smoke(`deploy.sh`의 `smoke_serving`. 경로와 기대 응답은
  `ingress-responses.test.mjs`가 [경로와 응답](#경로와-응답) 원본 표와 대조한다)를 본다. 실패하면 지금 Web이 그대로 돌거나 직전 쌍으로 되돌리고, 직전 쌍이 없으면(첫 배포) 점검 mode로 둔다. Host 상태는
  `/opt/dormduri/state/{current,previous}`다. 기록마다 그 release의 조각 경로와 형식 표지(`recordFormat=2`)를 쓴다. 조각 경로가
  없는 옛 기록은 처음 만났을 때 옛 compose 파일을 `releases/web/legacy-*`로 복사해 채택하고, 옛 형식으로 되돌린 동안은
  표지 없이 둔다(API document가 이 표지로 Web 상태를 본다).
- Auth가 닫힌 시각(UTC)은 `/opt/dormduri/state/auth-closed-since`에 적는다. `deploy`·`rollback`이 host ingress의 Auth 경로를 읽어,
  닫힌 쌍을 띄웠고 기록이 없으면 그 시각을 적고, 닫힌 채 다시 배포하면 그대로 두며, 열려 있으면 지운다. 점검 mode이거나 응답이 없으면
  바꾸지 않는다. 배포 전부터 닫혀 있었는데 기록이 없으면 그때의 Web 기록이 마지막으로 바뀐 시각을 적는다. API document의 outbox
  단계가 이 시각을 읽는다.
- aws CLI 오류는 원문(account·role ARN이 들어감) 대신 `AWS_ERROR code=<오류 이름> operation=<작업 이름> exit=<코드>` 줄로 host log에
  남긴다(`lib.sh`의 `quiet_aws`, API·합성 계정·SES credential document도 같다).
- `rollback`은 입력 쌍이 host의 `previous`와 같을 때만 실행한다. 성공하면 `current`를 그 쌍으로 바꾸고 `previous`를
  비운다(되돌린 쌍을 다음 rollback 대상으로 두지 않는다. 다시 되돌리려면 새 배포가 필요하다). `maintenance`는 점검 flag를
  켜고 ingress만 남긴다.

### API 배포 명령(SSM document)

- `api/ssm/deploy-api.sh`와 API container를 바꾸는 함수 `api/ssm/rollout.sh`가 원본이다. 같은 생성 script가 두 파일, 공통
  `ssm/lib.sh`, `api/compose.yml`을 묶어 `api/ssm/dormduri-api-deploy.json`을 만든다. 모든 document는 64 KB 한도 안이어야 하고, 생성 script가 넘으면 멈춘다.
- Secret 설치 도구 둘(`secret_bundle.py`, `apps/api/docker/secret-mount.contract.json`)은 배포 document에 담지 않는다. Owner만 보내는
  SSM document `dormduri-api-host-tools`(원본 `api/host-tools/host-tools.sh`)가 원본 바이트 그대로
  `/opt/dormduri/state/api/tools/`(root 전용)에 깔고, 배포 document는 두 파일의 sha256만 담아 `deploy`·`rollback` 시작에 대조한다.
  다르거나 없으면 secret을 꺼내기 전에 `host-tools`(exit 2)로 멈춘다. `maintenance`는 도구 없이 된다. 보내는 순서는
  [API 단계 배포](../release/runbooks/api-stage-deploy.md#host-도구-document)가 소유한다.
- `secret_bundle.py`는 contract의 `requiredFiles`를 모두 요구하고 `optionalFiles`(지금 `SENTRY_DSN`)는 있어도 없어도 받으며
  그 밖의 key는 거부한다. 백오피스 contract처럼 `optionalFiles`가 없으면 빈 목록이다.
- 입력은 `action`(`deploy`·`rollback`·`maintenance`)과 digest 셋 `apiDigest`·`apiMigrateDigest`·`observabilityConfigDigest`다.
  셋 중 하나라도 없거나 형식이 틀리면 `RESULT=rejected reason=digest`(exit 2)다. Web document와 같은 host lock을 쓴다.
- `deploy` 순서: Web 기록 확인(옛 형식이거나 점검 mode면 exit 2) → 설치 도구 sha256 대조(`host-tools`) → 끊긴 배포가 남긴 API 정리 → image 받기 → secret 꺼내기·설치 → 메일 설정 확인(compose의 `api` service
  그대로 새 image의 `ses-preflight-cli`를 one-off로 실행: SES credential·계정 발송·구성 세트·발신 domain, 실패면 `mail-config`) →
  Auth 단계 판정(host ingress가 `/api/auth/session/resolve`에 '준비 중' JSON 503을 내면 닫힘이고 닫힌 시각은 `auth-closed-since`
  기록, 기록이 없거나 형식이 틀리면 Web 기록이 마지막으로 바뀐 시각, 응답이 없으면 `auth-stage`) → migrate image one-off
  `migrate`·`reference`·`grant`·`smoke`·`outbox`(outbox는 그 단계와 시각을 받는다) → API 바꾸기(새 API를 옆에 띄워 요청을 끊지 않고
  넘기고, 조건이 안 되면 옛 API를 먼저 멈춘다. [API를 바꾸는 순서](../release/runbooks/api-stage-deploy.md#api를-바꾸는-순서)) → `current` 갱신 → 관측 단계(설정 image를 digest 경로에 펼침, 관측 secret 파일 넷, 펼친
  판 조각으로 upstream 관측 image 받기, 관측 다섯 다시 만들기). 판 조각이 없는 설정 image(판을 document가 담던 때의 묶음)로
  배포하거나 되돌리면 관측 container는 지금 것 그대로 두고 관측 secret만 다시 쓴다(`observability=kept`). 세 digest 가운데
  하나라도 다르면 지금 묶음을 `previous`로 남긴다(관측 설정만 바뀐
  배포 포함). 관측 단계는 fail-open이라 실패가 exit code와 API 기록을 바꾸지 않고 `RESULT` 줄의 `observability=failed`로만
  남는다. 관측 단계의 network 호출은 SSM step 상한(900초)보다 60초 이른 상한 안에서 끝나고 남은 시간이 없으면 건너뛴다.
  실패 처리와 DB 경계는 `infra/database/README.md` Release order와 `infra/release/runbooks/release-rollback.md`가 소유한다.
- `rollback`은 host의 `previous`와 세 digest가 모두 같을 때만, migrate 단계 없이 되돌리고 관측도 그 묶음의 설정으로 다시
  만든다(수신 gateway를 처음 들인 묶음의 앞 묶음으로 되돌릴 때는 관측이 그대로 남고 `observability=failed`다, 운영 관측 runbook.
  판 조각이 없는 옛 설정 image의 묶음으로 되돌리면 앱 image만 바뀌고 관측은 지금 것 그대로다, `observability=kept`).
  지금 묶음 조각에 `AUTH_SIGNUP_MODE`가 있고 `previous` 조각에 없으면 아무것도 바꾸지 않고 `signup-gate-missing`(exit 2)으로
  멈춘다(가입 판정 전 API로 돌아가지 않는다, `infra/release/runbooks/release-rollback.md`의 User host 경계).
  `maintenance`는 API를 내리고 관측 stack은 건드리지 않는다. 관측 배치·접근·대응은
  [운영 관측 runbook](../observability/runbooks/production-stack.md)이 소유한다.
- SES 발신 credential: API container는 AWS credential을 env나 장기 파일로 받지 않는다. Owner만 보내는 SSM document
  `dormduri-api-ses-credentials`(원본 `api/ses-credentials/`: 본문 `ses-credentials.sh`, 갱신 script
  `ses-credentials-refresh.sh`. API 배포 입력 경로 밖이라 바꿔도 API CD가 돌지 않는다)가 갱신 script와 systemd timer(15분마다)를
  설치하고, 갱신은 host role로 발신 전용 role `dormduri-api-ses-send`를 1시간 assume해 credential_process
  JSON을 `/opt/dormduri/secrets/api/ses-credentials/credentials.json`(디렉터리 0500·파일 0400, 소유 10001)에 원자적으로 바꿔
  쓴다. API compose는 그 디렉터리를 읽기 전용으로 mount하고 `SES_CREDENTIALS_FILE`로 SDK 호출마다 다시 읽는다. 갱신이 실패하면
  지금 파일을 그대로 두고 남은 유효 시간 안에 다음 timer가 다시 한다. Host가 다시 켜질 때는 부팅 unit
  `dormduri-api-ses-credentials-boot.service`가 Docker보다 먼저 갱신한다(될 때까지 5초마다, 최대 2분. 실패해도 Docker는 그 뒤
  시작한다). 그래서 다시 뜬 API가 만료된 credential로 메일을 집지 않는다. 정책 원본과 Owner 절차는
  [AWS SES setup checklist](../aws/ses-setup-checklist.md#iam)가 소유한다.

### Local rehearsal과 검사

- `pnpm infra:compose -- user-host-rehearsal <compose 명령>`: 운영 compose에
  [`infra/rehearsal/compose.user-host.yml`](../rehearsal/compose.user-host.yml)을 덮어 local build image·시험 인증서·
  loopback port로 띄운다. `USER_HOST_REHEARSAL_ROOT`가 `acme-webroot`·`tls`·`mode` 폴더가 있는 local 경로를 가리켜야 한다.
- `pnpm infra:check:static`: rehearsal render가 운영 render와 build·loopback port·host 경로 source에서만 다른지 비교,
  compose 구조 계약(`infra/user-host/scripts/compose-contract.mjs`. Web publish 없음, read-only
  root, capability 모두 제거, memory Web 320MiB·ingress 96MiB, log 회전, Web의 mount는 법적 문서 마지막 성공본 named
  volume 하나이고 다른 service는 그 volume을 mount하지 않음), ingress 설정 test, document 생성본 일치.
- `pnpm infra:check:runtime`: ingress image build와 `nginx -t`, stub Web(보호 화면은 proxy.ts 규칙대로 307) 뒤에서 경로마다
  status·title·header·Location을 실제로 요청하는 smoke(렌더 경로 요청 한도의 burst 포함), 일회용 container에서 document 실행(입력 거부와 host lock, 그리고 가짜 `docker`·`aws`·`curl` 위에서 배포
  성공·기동 실패와 smoke 실패의 자동 복귀·rollback 입력 대조·첫 배포 실패의 점검 mode, 그리고 rollback 대상 기동 실패·
  새 쌍과 현재 쌍이 모두 실패·점검 mode의 ingress 기동 실패를 exit code와 host 상태 파일로 판정).
  API document도 같은 방식으로 Web 상태·입력 거부, secret 꺼내기·설치 실패, 메일 설정 확인 실패·SES credential 디렉터리 없음·Auth
  응답 없음의 migrate 없음, outbox가 받는 Auth 단계와 닫힌 시각, migrate·outbox 실패의 rollout 없음, 기동·smoke
  실패의 되돌림, rollback, 단계 순서, 출력의 secret 값 없음과 두 묶음의 서로 건드리지 않음을 판정한다. 관측 단계는 설정
  digest 기록과 rollback의 설정 복원, 관측 설정만 바뀐 배포의 `previous`, 설정 펼침·관측 secret·image 받기·up 실패와 시간
  상한·남은 시간 없음에도 API 결과가 그대로인지, 다시 만든 관측 container의 설정 경로가 정리에서 남는지를 판정한다. 같은 document 실행은
  `node infra/user-host/scripts/ssm-document-runtime.mjs`로 따로 돌릴 수 있다.
  API container를 바꾸는 순서는 두 가지로 본다. 가짜 `docker` 위에서 자리마다의 실패, 끊긴 배포, 옛 순서로 가는 조건을 돌리고(위 document
  실행에 들어 있음), 실제 Docker·compose·ingress image에서 배포 두 번과 전환 뒤 실패 한 번 동안 실패한 요청이 없는지 본다
  (`node infra/user-host/scripts/api-rollout-smoke.mjs`. API 자리는 stub image다).
  Web container를 바꾸는 순서도 같은 두 가지로 본다. 실제 Docker 쪽은 실시간 연결 하나를 열어 둔 채 요청을 계속 보내며, ingress 내용이 같은
  배포와 새 Web이 확인에 걸린 배포는 실패한 요청이 없어야 하고 내용이 바뀐 배포와 rollback은 5초 안에 다시 받아야 한다
  (`node infra/user-host/scripts/web-rollout-smoke.mjs`. Web과 API 자리는 stub image다).
- 실제 Web image로 같은 smoke를 돌릴 때: `node infra/user-host/scripts/ingress-smoke.mjs --web-image=<local image>`
  (`--ingress-image=<local image>`를 더하면 ingress를 build하지 않고 그 image를 쓴다). Web CD build job은 push 전에 방금 build한
  Web·ingress 쌍으로 이 smoke를 돌려, stub이 아닌 실제 Web 응답이 smoke 표와 다르면 배포하지 않는다(stub 전용 case와 query 요청의
  접속 log 행 판정은 뺀다). 그 Web은 배포 image와 같은 build 인자(운영 Sentry DSN, environment production, 그 commit의 release)로
  build된다. smoke는 Web을 바깥 경로가 없는 network에만 두고 기본 경로가 없는지 확인하므로, API 없이 도는 동안 생긴 Web 서버
  오류나 표본 trace가 운영 Sentry로 가지 않는다.

## 정적 안내 화면

`ingress/html/`의 다섯 파일은 nginx가 Web을 거치지 않고 직접 내보내는 안내 화면이다. Ingress image가
`/__pages/` 아래 내부 경로로 넣는다. 어느 요청에 어느 화면을 어떤 status로 내는지는 위 [경로와 응답](#경로와-응답) 표가
정한다.

| 파일                     | 화면         |
| ------------------------ | ------------ |
| `coming-soon.html`       | 준비 중      |
| `maintenance.html`       | 점검 중      |
| `unavailable.html`       | 일시적 오류  |
| `not-found.html`         | 찾을 수 없음 |
| `too-many-requests.html` | 요청 과다    |

- 다섯 화면은 Web 예외 화면(Storybook Exception/Page의 Not Found·Route Error·Service Error)과 같은 모양이다(Owner 2026-12-30). 위에
  홈으로 가는 로고 막대, 그 아래에 카드 없는 큰 새벽 그림, 제목과 안내를 둔다. 크기와 세로 자리(768px부터 남는 높이를 위 2,
  아래 3으로 나눔)는 Web의 `PictureStage`(`apps/web/src/screens/ui/frame/PictureStage.tsx`)를, 막대의 폭 1024px 여백은 `LogoBar`를
  따르므로 그 부품을 바꾸면 이 화면도 함께 바꾼다. 다시 시도할 수 있는 화면(일시적 오류·요청 과다)만 같은 주소로 가는 '다시 시도'
  단추를 둔다. 페이지는 OS 색 설정(밝게·어둡게)을 따르고, 그림 자리는 두 판 모두 어둡다. '찾을 수
  없음'의 제목과 안내는 Web 404 문구(`apps/web/src/screens/not-found/model/notFoundCopy.ts`)와 같다. '준비 중'은 열리지 않은
  어느 기능 앞에도 쓰므로 기능 이름을 쓰지 않는다.
- Web이 내려가도 떠야 하므로 각 파일은 한 파일로 끝난다. CSS는 파일 안 `<style>` 하나이고 다섯 파일이 같은
  `<style>`을 쓴다. JavaScript, 외부 CSS·글꼴·그림, 외부 주소가 없고 그림은 `data:` URI뿐이다. CSS at-rule은 어두운 판의
  `@media (prefers-color-scheme: dark)`와 Web의 두 폭 `@media (min-width: 48rem)`·`(min-width: 64rem)`뿐이다. `<style>`을 바꾸면 `ingress/snippets/static-page.conf` CSP의 style hash도
  바꾼다(`ingress-config.test.mjs`가 대조).
  `infra/user-host/scripts/static-pages.test.mjs`가 이 형식과 화면별 링크를 검사한다. 이 test는 쓸 수 있는 tag·속성·CSS
  함수를 허용 목록으로 정하므로, 새 요소가 필요하면 그것이 아무것도 받아 오지 않는지 확인한 뒤 test 목록에 더한다.
- 색과 로고·그림은 Web 원본을 복사했다. Web 밝은·어두운 palette(`apps/web/src/styles/tokens/tokens.generated.css`),
  곰 mark(`apps/web/src/screens/ui/brand/art/logo-mark.png`를 56px로 줄인 PNG), 손글씨 글자
  (`apps/web/src/screens/ui/brand/BrandLogo.tsx`의 SVG 그림: path·점·group 배치와 색 역할), 새벽 그림
  (`apps/web/src/screens/ui/frame/art/move-in-dawn-tall.webp`의 아래쪽을 잘라 줄인 WebP)이다. 원본과 대응은
  [`static-page-sources.json`](../user-host/scripts/static-page-sources.json)(화면 색 CSS 변수의 쓰임마다 palette와 token, 곰 mark와
  그림의 원본·사본 sha256)에 있고, `static-pages.test.mjs`가 사본을 원본과 대조해 로고 그림·그 칠의 token, 기록한 쓰임의
  palette 값, 그림이 바뀌면 이 다섯 파일을 다시 만들 때까지 실패한다. 색은 쓰임(로고 글자, 단추 바탕, focus 테두리 등)마다
  CSS 변수 하나로 두고 값은 밝은·어두운 `:root` 블록에만 쓴다. 어느 규칙이 어느 변수를 쓰는지는 test가 대조하지 않으므로
  화면 캡처로 확인한다. 원본은 user host test target의 input이라 바꾸면 CI `infra-tests` 행도 돈다. 곰 mark는 Next가 쓰는
  sharp로 56px, 색 64개의 palette PNG로 줄인다(`sharp(<원본>).resize(56).png({ palette: true, colors: 64, effort: 10, compressionLevel: 9 })`).
  그림은 `cwebp -m 6 -pass 10 -crop 0 888 941 784 -resize 800 666 -q 65 apps/web/src/screens/ui/frame/art/move-in-dawn-tall.webp -o <임시 파일>`
  (libwebp 1.6)로 자른다. 잘라 낸 높이는 360px 화면에서도 Web 화면과 같은 아래쪽이 보이게 정했고, 폭과 품질은 한 장 32KB 안에서 가장
  선명한 값이다. 각 임시
  파일의 `base64 -i <임시 파일>` 출력을 `data:image/png;base64,`·`data:image/webp;base64,` 뒤에 넣은 뒤, 원본과 사본의
  sha256을 기록 파일의 `mark`·`picture`에 적는다. 다섯 파일의 그림은 이 명령으로 만들었다. 각 파일은 32KB 이하다.
- Storybook과 자동 시각 비교에 들어가지 않는다. 화면을 고치면 로컬 nginx가 실제로 내보낸 화면을 데스크톱과
  390×844, 360×640으로, 밝은 화면과 어두운 화면으로 찍어 사람이 확인한다.
- nginx가 요청 자체를 거절하는 400·413·414·494는 이 화면으로 보내지 않는다. 연 BFF 경로의 400·413은 JSON이고 나머지는 nginx
  기본 응답이다. 이유는 [경로와 응답](#경로와-응답)에 있다.
- '점검 중'·'일시적 오류' 화면이 뜰 때는 고객센터도 열리지 않을 수 있으므로, 이 둘에만 공개 문의 메일 주소를 글자로 둔다(메일 link 없음, 브라우저의
  자동 link도 끔. Owner 2026-12-23). 주소는 Web의 `serviceInquiryAddress`와 같아야 하고 `static-pages.test.mjs`가 대조한다.

## 제공하지 않는 기능

- provider/instance/network provisioning
- production secret 생성 또는 credential rotation
- API candidate의 traffic 전환과 automated rollback(user host 묶음의 되돌림은 SSM document가 한다)
- local fixture, stress policy, disposable DB
- 미래 BackOffice deployable

BackOffice는 구현 시 사용자 제품과 별도 host·deploy principal·ingress·rollback 경계를 갖는다. 현재
목표 topology는
[`infra/release/runbooks/components/backoffice/readiness.md`](../release/runbooks/components/backoffice/readiness.md)에만 유지하고 빈 deploy 디렉터리를 미리 만들지 않는다.

## Runtime environment contract

Container startup은 `prisma migrate`, role grant, `prisma db push`를 실행하지 않는다. API runtime
key는 owner-local env definition을 조합하는
`apps/api/src/app/config/composition/api-config.registry.ts`가 source of truth이며 다음 명령으로
projection을 유지한다.

```bash
pnpm infra:env:generate
pnpm infra:env:check
```

- `.env.api.example`: runtime/retention DB, auth/mail/HMAC, metrics, origin/proxy key 이름
- `.env.api.lightsail.example`: secret value와 AWS credential이 없는 Lightsail runtime 입력
- `.env.api.migration.example`: one-off migration/admin credential 이름
- `.env.compose.example`: image tag, nginx bind와 같은 Compose interpolation(local 복사본 자리는 API rehearsal 후보의 project
  디렉터리 `infra/rehearsal/.env`, [API runtime candidate](../rehearsal/README.md#api-runtime-candidate))
- `apps/api/docker/env.manifest.json`: 값이 없는 machine-readable required/secret/target projection

`SECRET_SOURCE=env`에서는 entrypoint가 required runtime secret의 존재를 먼저 확인한다.
`SECRET_SOURCE=mounted-files`에서는 non-secret runtime key와 read-only mount contract만 entrypoint가
확인하고, 애플리케이션 bootstrap이 Nest module import 전에 file을 materialize한다. 이 경로가
Lightsail production 기본값이다. `SECRET_SOURCE=aws-secrets-manager`는 EC2/ECS처럼 안전한 AWS
credential-provider chain을 제공하는 runtime용 호환 adapter다.

User host의 secret root는 `/opt/dormduri/secrets/api`(root 0700)다. API document가 release마다
`releases/<release>`(디렉터리 0500·파일 0400, 소유 `10001:10001`)에 설치·검사하고 그 디렉터리를 container의
`/run/secrets/dormduri-api`에 read-only로 mount한다. API runtime UID/GID는 `10001:10001`이다. `current` symlink는 readiness와
host 안 smoke가 통과한 뒤에만 atomic하게 바뀌고, current와 직전 성공 release 둘만 남는다
(`infra/aws/secrets-manager-checklist.md`). Secret bundle은 image, CI artifact, release evidence에 포함하지 않는다.

실제 `.env.api`, DB URL, token과 provider secret은 커밋하지 않는다. `HTTP_TRUST_PROXY_*`, REST와
realtime origin처럼 target topology에 의존하는 key는 local 기본값을 production 결정으로 간주하지
않는다.

Web image는 공개 가능한 `NEXT_PUBLIC_*`만 build arg로 고정한다. Server runtime은 `WEB_APP_URL`,
`API_URL`, `WEB_OBSERVABILITY_ENVIRONMENT`, `WEB_RELEASE`와 BFF log 설정을 주입한다. 실시간 socket을 열 origin
`DORMDURI_REALTIME_SOCKET_ORIGIN`은 주입하지 않는다. 비면 `WEB_APP_URL`의 origin이고, 운영은 같은 host를 쓴다.
Web image build는 Sentry 업로드 token·조직·project를 받지 않는다. Source map은 Dockerfile `source-maps` target으로 image 밖에
꺼내고 `web-cd.yml`의 upload job이 `sentry-upload` environment secret으로 올린다
([Build·CI secret 경계](../observability/runbooks/browser-sentry.md#buildci-secret-경계)).

## Candidate 검증

App image Dockerfile 넷(`apps/<app>/docker/Dockerfile`: `api`·`backoffice-api`·`web`·`backoffice-web`)의 workspace package 줄(`deps` stage의 `package.json`
COPY, build stage의 source COPY와 library tsc build)은 `# BEGIN workspace …`·`# END workspace …` 주석 사이에 있고, Nx project
graph에서 image마다 고른 project로 `node infra/tooling/scripts/check/docker-workspace-packages.mjs --write`가 만든다. 손으로 고치지 않는다.
`--check`는 local `pnpm infra:check:static`(image 전부)과 CI의 app마다 `ci:image` target(그 app 행, 자기 Dockerfile만)이 돌리고, block 밖의 `COPY`·`ADD`가 build
context에서 workspace project(그 root·`package.json`, 그 위 디렉터리, 그것에 맞는 pattern)를 가져와도 실패한다(원본 여럿·JSON 배열
형식·이어진 줄 포함. `--from` stage 복사와 build 변수 원본은 판정하지 않는다). 새 library가 image에 들면 그 경로를 그 image를 배포하는 서비스의 배포 입력 경로 목록(`infra/release/scripts/deploy-plan.mjs`
`SERVICES`, 승인 대기 중 더 새 변경 확인 `infra/user-host/scripts/deploy-inputs-current.sh`도 읽음)과 상위 배포 workflow의
`on.push.paths`(그 합집합)에 더한다(CD 계약 test가 COPY 원본과 목록을, `deploy-plan.test.mjs`가 합집합을 대조한다).

API Dockerfile의 `pnpm deploy --legacy --filter api --prod /workspace/runtime`은 dependency를 production runtime tree로
materialize하는 **격리된 image build stage** 전용 명령이다. 같은 검증을 active developer checkout에서 직접 실행하면
workspace의 development module state가 production-only 상태로 reconcile될 수 있으므로 Docker build 또는 disposable
copy/worktree를 사용한다. 오실행 시 복구 절차는
[`pnpm legacy deploy active checkout`](../../docs/development/troubleshooting/tooling/pnpm-legacy-deploy-active-checkout.md)을 따른다.

```bash
pnpm infra:compose -- api-base config
pnpm infra:compose -- api-base build api
pnpm infra:compose -- api-base up -d
```

기본 nginx bind `127.0.0.1:8080`은 candidate smoke를 위한 안전한 기본값이다. Public bind,
canonical host와 TLS termination은 실제 target owner가 결정한다.

```bash
curl -fsS http://127.0.0.1:8080/health
curl -fsS http://127.0.0.1:8080/health/live
curl -fsS http://127.0.0.1:8080/health/ready

API_BASE_URL='http://127.0.0.1:8080' \
METRICS_BEARER_TOKEN='<local-secret>' \
  infra/user-host/api/api-release-smoke.sh

infra/user-host/api/api-release-smoke.sh --dry-run
```

- `/health`, `/health/live`: process liveness
- `/health/ready`: 단일 DB connectivity·migration baseline probe와 runtime bootstrap receipt
- `/internal/metrics`: anonymous request 거부와 bearer-authorized scrape

Failure body와 log에는 secret, DB URL, raw provider error와 stack trace를 노출하지 않는다.

## Runtime invariant

API candidate의 nginx(`infra/rehearsal/nginx/`)는 다음 route만 API upstream으로 전달한다.

- `/api/*`, `/auth/*`, `/socket.io/*`
- `/health`, `/health/live`, `/health/ready`
- private allowlist와 bearer guard를 통과한 `/internal/metrics`

REST CORS와 realtime origin은 각 explicit allowlist를 사용한다. Base candidate에 placeholder TLS
certificate를 mount하지 않는다. API/Web image는 non-root user로 실행하며 `.env`, local
stress·rehearsal secret surface를 포함하지 않는다. API runtime image는 `pnpm deploy` 결과의 `package.json`·`node_modules`와 build한
`dist`·`prisma`만 담고 `apps/api`의 source·test·개발 설정은 담지 않는다. migrate image는 npm cache와 `ssl-cert`의 snakeoil key를
지운다. 두 image는 push 전에 image secret scan(`infra/user-host/scripts/image-secret-scan.mjs`)을 통과한다.

## Rehearsal과 release 경계

- Compose 합성·local full-stack 검증: [`infra/rehearsal/README.md`](../rehearsal/README.md)
- DB operator script: [`infra/database/README.md`](../database/README.md)
- Observability configuration: [`infra/observability/README.md`](../observability/README.md)
- 실제 release 준비: [`infra/release/runbooks/production-release-readiness.md`](../release/runbooks/production-release-readiness.md)
- 실제 결과 집계: [`infra/release/runbooks/production-release-evidence.md`](../release/runbooks/production-release-evidence.md)
- Runtime safety policy: [`docs/policies/production-runtime-safety.md`](../../docs/policies/production-runtime-safety.md)

Candidate smoke 종료 시에는 다음 명령으로 해당 Compose resource만 정리한다.

```bash
pnpm infra:compose -- api-base down
```
