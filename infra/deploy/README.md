# Runtime container candidates

`infra/deploy`는 운영 배포 입력인 app image(API·Web)와 host 묶음을 소유한다. User App host 묶음 `user/`는 Web 묶음(ingress와
Web)과 API 묶음(`user/api/`: API와 migrate one-off)의 두 compose 조각이고, 조각마다 SSM document가 따로 배포한다. API 개발
rehearsal(stress, full-stack)이 쓰는 API·nginx **production-neutral runtime candidate**(`compose.api.yml`, `nginx/`)는 배포
입력이 아니라 [`infra/rehearsal/`](../rehearsal/README.md#api-runtime-candidate)에 있다. 구조 원칙은
[Production runtime topology](../../docs/architecture/platform/production-runtime-topology.md#repository와-deploy-구조-목표)가
소유한다. Local resource limit, disposable DB와 관측 network는 `infra/rehearsal/README.md`가 소유하며 이
디렉터리에는 자동 합성하지 않는다.

Web 단계의 hosting target·registry·전달 경로는 [Production environment](../../docs/deploy/production-environment.md)가
적는다. Web·ingress image를 build·publish하고 배포 명령을 부르는 것은 CD workflow
[`web-cd.yml`](../../.github/workflows/web-cd.yml)이고(`main` push에서는 상위 배포 workflow
[`deploy.yml`](../../.github/workflows/deploy.yml)이 배포 계획 뒤 api → backoffice → web 순서로 CD를 부른다), 그 실행 절차는
[Web 단계 배포](../runbooks/release/web-stage-deploy.md)가 소유한다. API·migrate image와 API 배포 명령은
[`api-cd.yml`](../../.github/workflows/api-cd.yml)과 [API 단계 배포](../runbooks/release/api-stage-deploy.md)가 같은 방식으로
맡는다. Host에서 할 일은 아래 [User host 묶음](#user-host-묶음)의
SSM document가 정한다.

## 자산과 책임

```text
infra/deploy/
├── web/Dockerfile                   # Next.js standalone image
├── user/                            # User App host 묶음
│   ├── compose.yml                  # Web 묶음 조각: web·ingress service와 hardening
│   ├── ingress/                     # ingress image: nginx.conf, conf.d/, snippets/, html/(정적 안내 화면 넷)
│   ├── ssm/                         # lib.sh(두 document 공통), deploy.sh(원본)와 dormduri-web-deploy.json(생성본)
│   └── api/
│       ├── compose.yml              # API 묶음 조각: api service, migrate one-off(profile migrate), 관측 service 다섯·수신 gateway(profile observability)
│       └── ssm/                     # deploy-api.sh·secret_bundle.py(원본)와 dormduri-api-deploy.json(생성본)
├── backoffice-api/                  # 백오피스 API image: Dockerfile, entrypoint.sh, secret-mount.contract.json
├── backoffice-web/Dockerfile        # 백오피스 Web standalone image
├── backoffice/                      # 백오피스 host 묶음
│   ├── compose.yml                  # admin ingress·backoffice-web·backoffice-api·bootstrap-owner one-off·Alloy
│   ├── ingress/                     # admin ingress image: Dockerfile, nginx.conf
│   ├── alloy/                       # 백오피스 관측 설정 image: Dockerfile, config.alloy(user host 수신 gateway로 보냄), compose.images.yml(Alloy 판)
│   └── ssm/                         # lib.sh·deploy.sh·bootstrap-owner.sh(원본)와 document 생성본 둘
├── .env.api.example                 # API runtime env projection
├── .env.api.lightsail.example       # Lightsail non-secret runtime projection
├── .env.api.migration.example       # deploy-time DB credential projection
├── .env.compose.example             # Compose interpolation projection
├── api/
│   ├── Dockerfile                   # non-root API image(target runtime)와 migrate image(target migrate)
│   ├── migrate-entrypoint.sh        # migrate image의 one-off 단계(migrate·grant·smoke·outbox·restore-drill)
│   ├── rds-ca-bundle.sha256         # image에 넣는 RDS CA 묶음과 단일 루트의 sha256
│   ├── env.manifest.json            # API registry에서 생성한 value-free manifest
│   ├── secret-mount.contract.json    # required secret-per-file inventory와 permission contract
│   ├── entrypoint.sh                # runtime requirement fail-fast; migration 미실행
│   └── healthcheck.sh               # container health probe
└── scripts/
    ├── api-release-smoke.sh          # health/readiness/metrics smoke와 dry-run
    ├── materialize-api-secret-bundle.sh
    ├── verify-api-secret-bundle.sh
    └── install-api-secret-bundle.sh
```

배포·publish·host role과 ECR 수명 정책의 원본은 계정 resource라 [`infra/aws/`](../aws/README.md)에 둔다. API container 시작은
migration과 role grant를 실행하지 않고([Runtime environment contract](#runtime-environment-contract)), 그 script는 다음 owner가
가진다.

- migration과 role grant: `infra/database/`

## User host 묶음

### 경로와 응답

Ingress(`user/ingress/conf.d/dormduri.conf`)는 apex `dormduri.com`의 허용 목록만 Web으로 보내고 그 밖의 요청은 nginx가 직접
끝낸다. 아래 표의 원본은 [`ingress-responses.json`](../user-host/scripts/ingress-responses.json)이다.
`infra/user-host/scripts/ingress-responses.test.mjs`가 nginx 설정·이 표·ingress smoke case·Web document host smoke 경로를 원본과
대조하므로, 응답이나 조건을 바꿀 때는 원본 표를 먼저 고친다. nginx 설정 문자열은 `ingress-config.test.mjs`도 따로 고정하므로
그 test도 함께 고친다.

| Listener      | 요청                                                                                                | 응답                                                          |
| ------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| HTTPS(8443)   | `/`, `/_next/image`, `/icon.png`, `/privacy`, `/robots.txt`, `/sitemap.xml`, `/terms`               | Web으로 전달                                                  |
| HTTPS(8443)   | `/_next/static/` 아래                                                                               | Web으로 전달                                                  |
| HTTPS(8443)   | `/login`, `/main`, `/notices`, `/notifications`, `/password-reset`, `/signup`, `/support`와 그 아래 | 503 준비 중(`coming-soon.html`, `Retry-After: 3600`)          |
| HTTPS(8443)   | `/api`와 그 아래(공개 API 주소 없음)                                                                | 503 JSON `{"status":"coming-soon"}`(`Retry-After: 3600`)      |
| HTTPS(8443)   | 그 밖의 경로(정적 화면 내부 경로 `/__pages/` 포함)                                                  | 404 페이지를 찾을 수 없어요(`not-found.html`)                 |
| HTTPS(8443)   | Web으로 보낸 요청에 Web이 응답하지 못함(502·504)                                                    | 503 잠시 문제가 있어요(`unavailable.html`, `Retry-After: 60`) |
| HTTPS(8443)   | nginx 자체 오류                                                                                     | 500 잠시 문제가 있어요(`unavailable.html`)                    |
| HTTPS(8443)   | 점검 flag(host `/opt/dormduri/mode/maintenance`)가 있을 때 모든 경로                                | 503 점검 중(`maintenance.html`, `Retry-After: 3600`)          |
| HTTPS(8443)   | Web으로 보낼 경로가 decode 뒤 제어·공백 문자나 `%`·`?`·`#`를 담음                                   | 400 nginx 기본 응답                                           |
| HTTPS(8443)   | `www.dormduri.com`의 모든 경로                                                                      | 301 → `https://dormduri.com$request_uri`                      |
| HTTPS(8443)   | 모르는 host                                                                                         | TLS handshake 거부                                            |
| HTTP(8080)    | `/.well-known/acme-challenge/` 아래(HTTP-01 ACME)                                                   | 200 ACME webroot 파일                                         |
| HTTP(8080)    | 그 밖의 경로                                                                                        | 301 → `https://dormduri.com$request_uri`                      |
| HTTP(8080)    | 모르는 host                                                                                         | 연결 끊음(444)                                                |
| private(8081) | Web container 주소(Web transit 고정 주소)와 loopback 밖 peer                                        | 403 nginx 기본 응답                                           |
| private(8081) | `/__ingress/health`(container healthcheck)                                                          | 204 본문 없음                                                 |
| private(8081) | `/internal`과 그 아래(대소문자 무관, API 운영 경로)                                                 | 404 JSON `{"status":"not-found"}`                             |
| private(8081) | 그 밖의 경로                                                                                        | API로 전달                                                    |
| private(8081) | API로 보낸 요청에 API가 없거나 응답하지 못함(502·503·504)                                           | 503 JSON `{"status":"unavailable"}`                           |

- 공개 listener(HTTPS·HTTP)의 모든 응답에 `X-Robots-Tag: noindex`를 붙이고, HTTPS 응답에는
  `Strict-Transport-Security: max-age=604800`·`X-Content-Type-Options: nosniff`·`X-Frame-Options: DENY`·`Referrer-Policy: strict-origin-when-cross-origin`도
  붙인다. private listener 응답에는 붙이지 않는다. Method와 상관없이 같은 화면을 낸다.
- Web에는 nginx가 판정한 정규화 경로만 보낸다(`/notices/..%2F` 같은 부호화 slash·dot segment는 `/`로 간다). Decode 뒤
  제어·공백 문자나 `%`·`?`·`#`가 남는 경로는 Web 요청 줄을 바꿀 수 있으므로 Web에 보내지 않는다.
- Web 허용 목록과 준비 중 경로는 `apps/web/src/app`의 route 파일에서 유도해 대조한다(`infra/user-host/scripts/web-routes.mjs`,
  `ingress-config.test.mjs`). Web에 page를 더하면 이 test가 실패하므로 ingress 설정도 함께 고친다. Route 파일은 user host test target의
  input이라(`nx.json`의 `webIngressSources`) 바뀌면 CI `infra-tests` 행도 돈다.
- 공개 API 주소는 Web의 BFF 경로가 열리기 전이라 JSON 준비 중으로 끝난다(위 표). API는 공개 listener에 닿지 않는다.
- Web의 `API_URL`은 ingress의 private listener `http://ingress:8081`이다. 받는 peer(`allow`·`deny all`)와 닫는 API 운영 경로는
  위 표의 private(8081) 행이고, 나머지를 API(`api:4000`)로 넘긴다. Forwarding header는 비워 보낸다.
- 접속 log는 client IP를 가린 값(IPv4 /24·IPv6 /48), query string을 뗀 경로, user agent, `X-Request-Id`만 남기고 referer를
  남기지 않는다(`user/ingress/nginx.conf`, 정책은 `docs/policies/operational-observability.md` OO-R1). Error log는 nginx가 줄마다
  원본 client 주소·요청 줄·referrer를 붙이므로 alert 이상만 쓴다. Web·API 실패 원인은 접속 log 상태와 각 service log로 본다.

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
  두 document가 compose 전에 없을 때만 고정 subnet으로 만든다. 값은 `user/compose.yml`(Web)·`user/ssm/lib.sh`(API)에 있고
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
  `/opt/dormduri/secrets/observability/`(관측 secret 파일 셋과 gateway 접근 include, 파일마다 읽는 container UID 소유 0400),
  `/opt/dormduri/observability/config/<digest>/`(관측 설정 image에서 꺼낸 설정, root 소유), `/opt/dormduri/{tls,acme-webroot,mode}`
  (Web 묶음). 운영 관측은 [운영 관측 runbook](../runbooks/operations/observability/production-stack.md)이 소유한다.

### 배포 명령(SSM document)

- `user/ssm/deploy.sh`가 원본이다. `node infra/user-host/scripts/ssm-document.mjs`가 이 파일, 공통 `user/ssm/lib.sh`와
  `user/compose.yml`을 묶어 `user/ssm/dormduri-web-deploy.json`을 만든다. 생성본은 손으로 고치지 않고 prettier에서 제외한다(내용이 바뀌면 AWS
  document version이 바뀐다). `--check`는 다시 쓰지 않고 원본과 같은지만 본다.
- 입력은 `action`(`deploy`·`rollback`·`maintenance`)과 `webDigest`·`ingressDigest`(`sha256:` 뒤 64자)뿐이다. 형식이 틀리면
  Docker·AWS에 닿기 전에 exit 2, 다른 실행이 host lock을 잡고 있으면 exit 75로 끝난다. 표준 출력에는 `RESULT` 줄과
  digest만 쓰고 registry 주소가 든 출력은 root 전용 host log에만 남긴다.
- `deploy`는 새 digest 쌍을 올리고 health와 경로별 smoke(`deploy.sh`의 `smoke_serving`. 경로와 기대 응답은
  `ingress-responses.test.mjs`가 [경로와 응답](#경로와-응답) 원본 표와 대조한다)를 본다. 실패하면 직전 쌍으로 되돌리고, 직전 쌍이 없으면(첫 배포) 점검 mode로 둔다. Host 상태는
  `/opt/dormduri/state/{current,previous}`다. 기록마다 그 release의 조각 경로와 형식 표지(`recordFormat=2`)를 쓴다. 조각 경로가
  없는 옛 기록은 처음 만났을 때 옛 compose 파일을 `releases/web/legacy-*`로 복사해 채택하고, 옛 형식으로 되돌린 동안은
  표지 없이 둔다(API document가 이 표지로 Web 상태를 본다).
- `rollback`은 입력 쌍이 host의 `previous`와 같을 때만 실행한다. 성공하면 `current`를 그 쌍으로 바꾸고 `previous`를
  비운다(되돌린 쌍을 다음 rollback 대상으로 두지 않는다. 다시 되돌리려면 새 배포가 필요하다). `maintenance`는 점검 flag를
  켜고 ingress만 남긴다.

### API 배포 명령(SSM document)

- `user/api/ssm/deploy-api.sh`가 원본이다. 같은 생성 script가 이 파일, 공통 `user/ssm/lib.sh`, `user/api/compose.yml`,
  `secret_bundle.py`와 `apps/api/docker/secret-mount.contract.json`을 묶어 `user/api/ssm/dormduri-api-deploy.json`을 만든다. 두
  document는 64 KB 한도 안이어야 하고, 생성 script가 넘으면 멈춘다.
- 입력은 `action`(`deploy`·`rollback`·`maintenance`)과 digest 셋 `apiDigest`·`apiMigrateDigest`·`observabilityConfigDigest`다.
  셋 중 하나라도 없거나 형식이 틀리면 `RESULT=rejected reason=digest`(exit 2)다. Web document와 같은 host lock을 쓴다.
- `deploy` 순서: Web 기록 확인(옛 형식이거나 점검 mode면 exit 2) → secret 꺼내기·설치 → migrate image one-off
  `migrate`·`grant`·`smoke`·`outbox` → 옛 API 정지 → 새 API 시작 → readiness → host 안 smoke(private listener를 거친 공개 열람
  응답, `/internal/metrics`가 닫혔는지) → `current` 갱신 → 관측 단계(설정 image를 digest 경로에 펼침, 관측 secret 파일 셋, 펼친
  판 조각으로 upstream 관측 image 받기, 관측 다섯 다시 만들기). 판 조각이 없는 설정 image(판을 document가 담던 때의 묶음)로
  배포하거나 되돌리면 관측 container는 지금 것 그대로 두고 관측 secret만 다시 쓴다(`observability=kept`). 세 digest 가운데
  하나라도 다르면 지금 묶음을 `previous`로 남긴다(관측 설정만 바뀐
  배포 포함). 관측 단계는 fail-open이라 실패가 exit code와 API 기록을 바꾸지 않고 `RESULT` 줄의 `observability=failed`로만
  남는다. 관측 단계의 network 호출은 SSM step 상한(900초)보다 60초 이른 상한 안에서 끝나고 남은 시간이 없으면 건너뛴다.
  실패 처리와 DB 경계는 `infra/database/README.md` Release order와 `infra/runbooks/incidents/release-rollback.md`가 소유한다.
- `rollback`은 host의 `previous`와 세 digest가 모두 같을 때만, migrate 단계 없이 되돌리고 관측도 그 묶음의 설정으로 다시
  만든다(수신 gateway를 처음 들인 묶음의 앞 묶음으로 되돌릴 때는 관측이 그대로 남고 `observability=failed`다, 운영 관측 runbook.
  판 조각이 없는 옛 설정 image의 묶음으로 되돌리면 앱 image만 바뀌고 관측은 지금 것 그대로다, `observability=kept`).
  `maintenance`는 API를 내리고 관측 stack은 건드리지 않는다. 관측 배치·접근·대응은
  [운영 관측 runbook](../runbooks/operations/observability/production-stack.md)이 소유한다.

### Local rehearsal과 검사

- `pnpm infra:compose -- user-host-rehearsal <compose 명령>`: 운영 compose에
  [`infra/rehearsal/compose.user-host.yml`](../rehearsal/compose.user-host.yml)을 덮어 local build image·시험 인증서·
  loopback port로 띄운다. `USER_HOST_REHEARSAL_ROOT`가 `acme-webroot`·`tls`·`mode` 폴더가 있는 local 경로를 가리켜야 한다.
- `pnpm infra:check:static`: rehearsal render가 운영 render와 build·loopback port·host 경로 source에서만 다른지 비교,
  compose 구조 계약(`infra/user-host/scripts/compose-contract.mjs`. Web publish 없음, read-only
  root, capability 모두 제거, memory Web 320MiB·ingress 96MiB, log 회전, Web의 mount는 법적 문서 마지막 성공본 named
  volume 하나이고 다른 service는 그 volume을 mount하지 않음), ingress 설정 test, document 생성본 일치.
- `pnpm infra:check:runtime`: ingress image build와 `nginx -t`, stub Web 뒤에서 경로마다 status·title·header를 실제로
  요청하는 smoke, 일회용 container에서 document 실행(입력 거부와 host lock, 그리고 가짜 `docker`·`aws`·`curl` 위에서 배포
  성공·기동 실패와 smoke 실패의 자동 복귀·rollback 입력 대조·첫 배포 실패의 점검 mode, 그리고 rollback 대상 기동 실패·
  새 쌍과 현재 쌍이 모두 실패·점검 mode의 ingress 기동 실패를 exit code와 host 상태 파일로 판정).
  API document도 같은 방식으로 Web 상태·입력 거부, secret 꺼내기·설치 실패, migrate·outbox 실패의 rollout 없음, 기동·smoke
  실패의 되돌림, rollback, 단계 순서, 출력의 secret 값 없음과 두 묶음의 서로 건드리지 않음을 판정한다. 관측 단계는 설정
  digest 기록과 rollback의 설정 복원, 관측 설정만 바뀐 배포의 `previous`, 설정 펼침·관측 secret·image 받기·up 실패와 시간
  상한·남은 시간 없음에도 API 결과가 그대로인지, 다시 만든 관측 container의 설정 경로가 정리에서 남는지를 판정한다. 같은 document 실행은
  `node infra/user-host/scripts/ssm-document-runtime.mjs`로 따로 돌릴 수 있다.
- 실제 Web image로 같은 smoke를 돌릴 때: `node infra/user-host/scripts/ingress-smoke.mjs --web-image=<local image>`.

## 백오피스 host 묶음

백오피스 host(user host와 따로 둔 Lightsail 2 GB instance)에 올리는 묶음이다(backoffice-foundation D-BF2·D-BF13·D-BF15·D-BF16). 배포
절차·운영자 접속·경보 대응은 [백오피스 단계 배포](../runbooks/release/backoffice-stage-deploy.md)가 소유한다.

- Compose project `dormduri-backoffice`(`backoffice/compose.yml`): admin ingress(`backoffice/ingress`, nginx), `backoffice-web`
  (Next.js standalone, `apps/backoffice-web/docker/Dockerfile`), `backoffice-api`(`apps/backoffice-api/docker/Dockerfile`, migration 없음), one-off
  `bootstrap-owner`(profile `bootstrap`, 같은 API image, log driver none), Alloy(profile `observability`, Docker socket·host 경로
  읽기 전용). Alloy 설정과 Alloy image 판은 백오피스 관측 설정 image(`backoffice/alloy/Dockerfile`, FROM scratch, build context
  `backoffice/alloy/`: `config.alloy`와 판 조각 `compose.images.yml`)가 싣고, 배포 document의 관측 단계만 펼친 판 조각을 compose 뒤에
  넘기고 profile을 켠다(앱 rollout·bootstrap-owner는 판 조각 없이 Alloy를 profile 밖에 둔다).
- Host publish는 admin ingress의 `127.0.0.1:4300 → 8080` 한 줄뿐이다. 운영자는 SSM 포트 포워딩으로 `http://localhost:4300`에
  닿는다. Admin ingress는 Host가 정확히 `localhost:4300`일 때만 Web에 넘기고(다른 Host 421), Host를 port까지 그대로, Origin·
  Sec-Fetch-*·Cookie를 받은 그대로 넘기며 forwarding header를 비운다. 접속 log에는 주소·query string을 쓰지 않는다.
- Network는 고정 subnet 넷이다: `backoffice-publish`(10.217.20.0/28, ingress의 publish), `backoffice-front`(10.217.21.0/28,
  internal, ingress↔Web), `backoffice-app`(10.217.22.0/28, internal, Web↔API), `backoffice-egress`(10.217.23.0/28, API·one-off·
  Alloy의 RDS·AWS·user host 수신 경로). User host 대역(10.217.10~12.0/28)·Docker 기본 pool·AWS 기본 VPC와 겹치지 않는다.
- Secret은 Secrets Manager `/dormduri/production/backoffice` 하나를 host role이 꺼내 release마다 파일로 둔다: key 여섯
  (`/opt/dormduri/secrets/backoffice/releases/<release>`, UID 10001 소유 0400, 디렉터리 0500, API container는 그 가운데 넷만 파일 단위로
  mount)과 Alloy가 읽는 셋의 사본(metrics token, 수신 주소·token, `.../observability/<release>`, root 소유 0400). contract는 `apps/backoffice-api/docker/secret-mount.contract.json`이다.
- Host 경로: `/opt/dormduri/state`(root 0700, 기록 `current`·`previous`·lock·host log, Alloy가 mount하는 설정 디렉터리 목록
  `observability`), `/opt/dormduri/releases/backoffice/<release>`(compose·기록 사본. `recordFormat=2` 전 release는 옆 `alloy/`에 Alloy 설정),
  `/opt/dormduri/observability/config/<digest>/`(관측 설정 image를 펼친 Alloy 설정과 판 조각). 기록은 `recordFormat=2`부터 관측
  설정 digest 줄을 갖고, 그 줄이 없는 옛 기록도 읽는다(앱 image만 되돌리고 관측 설정은 지금 것).
- Document 둘(`backoffice/ssm/`, 생성기 `infra/backoffice-host/scripts/ssm-document.mjs`, `--check`로 생성본 대조):
  `dormduri-backoffice-deploy`(입력 `action`과 digest 넷 `backofficeApiDigest`·`backofficeWebDigest`·`backofficeIngressDigest`·
  `backofficeObservabilityConfigDigest`)와
  `dormduri-backoffice-bootstrap-owner`(입력 email·표시 이름, Owner만 보낸다). 두 document는 같은 host lock을 쓴다. Deploy document는
  Docker Engine 하한(28, iptables backend, loopback 보호를 끄는 설정 없음)을 먼저 보고, rollout 뒤 host 안 smoke가 실패하면 직전 묶음으로
  되돌린다.
- 검사: compose 계약 `infra/backoffice-host/scripts/compose-contract.mjs`(publish 한 줄·hardening·network·secret mount, validate-compose가
  실제 render에 적용), document 실행 harness `ssm-document-runtime.mjs`, admin ingress runtime smoke `ingress-smoke.mjs`, workflow 계약
  `backoffice-cd-contract.test.mjs`.

## 정적 안내 화면

`user/ingress/html/`의 네 파일은 nginx가 Web을 거치지 않고 직접 내보내는 안내 화면이다. Ingress image가
`/__pages/` 아래 내부 경로로 넣는다. 어느 요청에 어느 화면을 어떤 status로 내는지는 위 [경로와 응답](#경로와-응답) 표가
정한다.

| 파일               | 화면         |
| ------------------ | ------------ |
| `coming-soon.html` | 준비 중      |
| `maintenance.html` | 점검 중      |
| `unavailable.html` | 일시적 오류  |
| `not-found.html`   | 찾을 수 없음 |

- Web이 내려가도 떠야 하므로 각 파일은 한 파일로 끝난다. CSS는 파일 안 `<style>` 하나이고 네 파일이 같은
  `<style>`을 쓴다. JavaScript, 외부 CSS·글꼴·그림, 외부 주소가 없고 그림은 `data:` URI뿐이다.
  `infra/user-host/scripts/static-pages.test.mjs`가 이 형식과 화면별 링크를 검사한다. 이 test는 쓸 수 있는 tag·속성·CSS
  함수를 허용 목록으로 정하므로, 새 요소가 필요하면 그것이 아무것도 받아 오지 않는지 확인한 뒤 test 목록에 더한다.
- 색과 로고는 Web 원본을 복사했다. Landing 어두운 palette(`apps/web/src/styles/tokens/tokens.generated.css`),
  곰 mark(`apps/web/src/screens/ui/brand/art/logo-mark.png`를 96px로 줄인 PNG), 손글씨 글자
  (`apps/web/src/screens/ui/brand/BrandLogo.tsx`의 SVG 그림: path·점·group 배치와 색 역할)다. 원본과 대응은
  [`static-page-sources.json`](../user-host/scripts/static-page-sources.json)(화면 색 값마다 palette token, 곰 mark
  원본과 사본의 sha256)에 있고, `static-pages.test.mjs`가 사본을 원본과 대조해 로고나 palette가 바뀌면 이 네 파일을 다시
  만들 때까지 실패한다. 원본은 user host test target의 input이라 바꾸면 CI `infra-tests` 행도 돈다. 곰 mark는 macOS에서
  `sips -Z 96 apps/web/src/screens/ui/brand/art/logo-mark.png --out <임시 파일>`로 줄이고 `base64 -i <임시 파일>` 출력을
  `data:image/png;base64,` 뒤에 넣은 뒤, 원본과 사본(임시 파일)의 sha256을 기록 파일의 `mark`에 적는다. 네 파일의 그림은 이
  명령으로 만들었다.
- Storybook과 자동 시각 비교에 들어가지 않는다. 화면을 고치면 로컬 nginx가 실제로 내보낸 화면을 데스크톱과
  360×640으로 찍어 사람이 확인한다.
- nginx가 요청 자체를 거절하는 400·413·414·494는 이 화면으로 보내지 않고 nginx 기본 응답으로 둔다. 그 응답과
  Landing 단계에서 생기지 않는 응답(요청 과다, API 오류 형식 등)은 #820이 다룬다.

## 제공하지 않는 기능

- provider/instance/network provisioning
- production secret 생성 또는 credential rotation
- API candidate의 traffic 전환과 automated rollback(user host 묶음의 되돌림은 SSM document가 한다)
- local fixture, stress policy, disposable DB
- 미래 BackOffice deployable

BackOffice는 구현 시 사용자 제품과 별도 host·deploy principal·ingress·rollback 경계를 갖는다. 현재
목표 topology는
[`infra/runbooks/release/components/backoffice/readiness.md`](../runbooks/release/components/backoffice/readiness.md)에만 유지하고 빈 deploy 디렉터리를 미리 만들지 않는다.

## Runtime environment contract

Container startup은 `prisma migrate`, role grant, `prisma db push`를 실행하지 않는다. API runtime
key는 owner-local env definition을 조합하는
`apps/api/src/config/composition/api-config.registry.ts`가 source of truth이며 다음 명령으로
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
`API_URL`, `WEB_OBSERVABILITY_ENVIRONMENT`, `WEB_RELEASE`와 BFF log 설정을 주입한다.
`SENTRY_AUTH_TOKEN`은 image layer나 build arg가 아니라 BuildKit secret mount로 source map upload
동안에만 제공한다.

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
- 실제 release 준비: [`infra/runbooks/release/production-release-readiness.md`](../runbooks/release/production-release-readiness.md)
- 실제 결과 집계: [`infra/runbooks/release/production-release-evidence.md`](../runbooks/release/production-release-evidence.md)
- Runtime safety policy: [`docs/policies/production-runtime-safety.md`](../../docs/policies/production-runtime-safety.md)

Candidate smoke 종료 시에는 다음 명령으로 해당 Compose resource만 정리한다.

```bash
pnpm infra:compose -- api-base down
```
