# Production runtime topology

## 책임

이 문서는 돔두리의 production runtime 배치 결정과 변경 근거를 소유한다. 지금 적용한 resource의 종류와 상태는
[Production environment](../../../infra/README.md#production-environment), 지금 청구되는 단가와 월 금액은
[서버 비용](../../../infra/README.md#server-costs)이 소유한다. Release gate가 쓰는 target 입력(container resource 값, 이후 단계
planning budget)과 release 결과는 infrastructure-target readiness/evidence가 소유하고, secret·DB·ingress·rollback
불변 조건은 [Production runtime safety](../../policies/production-runtime-safety.md)가 소유한다. 식별자는
[식별자 규칙](../../../infra/README.md#식별자-규칙)을 따른다.

## 지금 단계

지금은 사용자 Web을 공개하고 API를 같은 user host에 올린 API 단계와, 운영자 BackOffice를 따로 둔 2 GB host에 올린 백오피스
단계다. Ingress는 Landing·법적 문서·가입·로그인·계정·설정·내 정보·알림함·공지·신고 기록·차단 관리·고객센터 화면과 그 화면이 부르는 BFF만 열고, 그 밖의 제품
화면은 '준비 중', 그 밖의 `/api/**`는 JSON 503으로 답한다([경로와 응답](../../../infra/user-host/README.md#경로와-응답)). 공개 API
host는 없다. API는 HTTP 요청을 ingress의 private listener로 Web BFF에서만 받고, 실시간 socket만 공개 host의 `/socket.io/` 한 경로로 ingress에서 바로 받는다. BackOffice는 공개 주소 없이 운영자 SSM 포트 포워딩(`http://localhost:4300`)으로만 열린다.
Resource 종류·상태와 확인하는 Owner console 위치는 [Production environment](../../../infra/README.md#production-environment)가
소유하고, 이 절은 배치만 적는다.

```text
Route 53 dormduri.com (apex, www → apex redirect)
└── Lightsail host 4 GB (서울, static IP, firewall 80·443만)
    ├── containerized nginx ingress (HTTPS 종료, Let's Encrypt, private listener)
    │   ├── Web (Next.js standalone, UI + BFF)
    │   └── API (NestJS, HTTP는 private listener로 Web BFF에서만, 실시간 socket은 공개 `/socket.io/` 한 경로)
    ├── migrate one-off (API 배포 때만, rollout 전)
    ├── 관측 stack 다섯 (Prometheus·Loki·Alloy·Alertmanager·Grafana, host loopback bind)
    └── 수신 gateway obs-gateway (백오피스 host 사설 /32 + token만, API scrape 대행)

Lightsail host 2 GB 백오피스 (서울, 같은 가용 영역, static IP 없음, firewall 규칙 없음, sshd 끔)
├── admin ingress (host 127.0.0.1:4300 하나만 publish)
│   └── BackOffice Web (Next.js, UI + BFF) → BackOffice API (NestJS)
├── bootstrap-owner one-off (첫 owner 등록 code 때만)
├── owner-recovery one-off (앱 밖 owner 회수·비밀번호 재설정 code 때만)
└── Alloy (log·지표 → user host 수신 gateway)

Owner 노트북 localhost:4300 → SSM 포트 포워딩(운영자 permission set) → 백오피스 host 127.0.0.1:4300

RDS for PostgreSQL 18 (서울, private, Lightsail VPC peering으로 두 host에서만 5432)
  ← API·migrate one-off·BackOffice API, 사람 조회는 백오피스 host를 거친 SSM 포트 포워딩

GitHub Actions deploy (main push → 배포 계획 → api-cd → backoffice-cd → web-cd, runtime이 같으면 건너뜀)

GitHub Actions web-cd (main, production 승인)
├── build → ECR 비공개 dormduri/web·dormduri/ingress (digest, SBOM attestation manifest)
└── deploy → Systems Manager Run Command(document dormduri-web-deploy) → host가 ECR에서 digest로 pull

GitHub Actions api-cd (main, production-api 승인)
├── build → ECR 비공개 dormduri/api·dormduri/api-migrate·dormduri/observability-config
└── deploy → Run Command(document dormduri-api-deploy) → migrate one-off → API rollout → 관측 stack

GitHub Actions backoffice-cd (main, schema gate, production-backoffice 승인)
├── build → ECR 비공개 dormduri/backoffice-api·dormduri/backoffice-web·dormduri/backoffice-ingress·dormduri/backoffice-observability-config
└── deploy → Run Command(document dormduri-backoffice-deploy) → rollout → host 안 smoke → Alloy
```

- 공개 진입: `dormduri.com` apex·`www` A record가 host static IP를 가리킨다. Canonical Web host는 apex이고 `www`는
  apex로 redirect한다. Firewall은 80·443만 열고 22는 닫는다.
- TLS: host의 containerized nginx가 Let's Encrypt 인증서로 HTTPS를 종료한다(certbot HTTP-01 webroot 갱신, CAA, HSTS).
- 배포 전달: host는 Systems Manager hybrid managed node이고, CD(`web-cd.yml`·`api-cd.yml`)가 서비스마다 OIDC deploy role로
  document `dormduri-web-deploy`·`dormduri-api-deploy`를 배포 대상 tag에 보낸다. 두 document는 같은 host lock을 쓴다. Host는
  host role로 ECR에서 digest 묶음을 받아 compose로 올리고 health·내부 smoke가 실패하면 직전 묶음으로 되돌린다. 새 Web 쌍은
  `/privacy`·`/terms`가 API 게시본 표지를 낼 때만 남는다(공개 법적 문서 출처 gate). API document는
  host role로 Secrets Manager 묶음을 꺼내 rollout 전에 migrate one-off를 돌린다. 백오피스 host는 따로 된 CD(`backoffice-cd.yml`)·
  OIDC role·document `dormduri-backoffice-deploy`·host lock을 쓰고, schema gate가 마지막 build 경로 API 배포 기록의 schema가 이
  commit과 같을 때만 rollout한다. `main` push는 상위 배포 workflow(`deploy.yml`)가 받아 서비스 CD를 api → backoffice → web 순서로
  부른다. SSH는 쓰지 않는다. 절차는 [Web 단계 배포](../../../infra/release/runbooks/web-stage-deploy.md),
  [API 단계 배포](../../../infra/release/runbooks/api-stage-deploy.md),
  [백오피스 단계 배포](../../../infra/release/runbooks/backoffice-stage-deploy.md)다.
- 지금 상태: 사용자 Web과 API, BackOffice를 배포했다. 마지막 배포 기록은 [Production environment](../../../infra/README.md#지금-상태)가 적는다.
- 관측: 관측 stack 다섯, Slack 경보, RDS 경보, 외부 가용성 경보의 흐름은
  [Observability topology](./observability-topology.md#지금-단계)가 적는다.
- 메일: API가 가입·비밀번호 재설정 같은 인증 메일을 SES(서울)로 보낸다. API container는 AWS credential을 env로 받지 않고, 발신 전용
  role의 1시간 credential 파일을 읽기 전용 mount로 받는다([User host](../../../infra/user-host/README.md)). SES 계정 상태는
  [Production environment](../../../infra/README.md#production-environment)의 메일 행이, 준비·시험 절차는
  [SES setup checklist](../../../infra/aws/ses-setup-checklist.md)가 소유한다.
- 이 단계는 아래 이후 목표의 User App host 구성(ingress·Web·API·관측 stack)을 4 GB host 하나에, BackOffice host 구성(admin
  ingress·BackOffice Web·API·collector)을 2 GB host 하나에 올린 단계다. Sentry(Web·API)는 처리방침 둘째 개정 시행 뒤 그 설정을 담은
  승격 배포부터 켜진다([Observability topology](./observability-topology.md#지금-단계)).

## 이후 목표

API 단계부터 BackOffice 출시까지의 목표 배치다. 아래 결정은 2026-08-11에 정했고, 각 단계의 준비 작업이 실제 구성으로
옮기며 그때 위 [지금 단계](#지금-단계) 절과 [Production environment](../../../infra/README.md#production-environment)를
고친다. 아직 정하지 않은 입력은 [이후 단계에서 정할 입력](../../../infra/README.md#이후-단계에서-정할-입력)에
있다.

### 결정

BackOffice 출시 전에는 **User App 4GiB host + private managed PostgreSQL**을 기준으로 준비한다.
BackOffice 출시 시에는 8GiB 단일 host로 합치지 않고 **User App 4GiB host + BackOffice 2GiB host +
private managed PostgreSQL**로 분리한다.

```text
User App host 4GiB
├── user nginx
├── Web
├── API
└── self-hosted observability stack

BackOffice host 2GiB
├── admin nginx
├── BackOffice Web
├── BackOffice API
└── observability collector

Managed PostgreSQL
```

### 목표 배포 구성도

아래 그림은 API·관측 stack·managed PostgreSQL을 더한 목표 구성이고 로컬 리허설의 기준이다. 지금 적용한 것은 위
[지금 단계](#지금-단계)의 User App host와 BackOffice host 구성이다. Web 단계에서 apex의 TLS 종료를, API 단계(2026-11-20 배포
기록)에서 공개 ingress의 Web·API 경로 분리(공개 `/api/**` JSON 503, private listener), DB·secret 전달과 관측 경로를, 백오피스
단계(2026-11-23 배포 기록)에서 BackOffice host 묶음·SSM 포트 포워딩 접속·관측 수신을 실제 운영 환경으로 확인했다. 그림의 Sentry는
둘째 개정 시행 뒤 그 설정을 담은 승격 배포부터 켜진다.

다이어그램 색은 역할을 뜻한다: <b>청록</b> 사용자 화면 · <b>초록</b> 서버 애플리케이션 · <b>보라</b> 데이터베이스 · <b>주황</b> 관리형 클라우드 · <b>장미색</b> 보안·경계 · <b>회색</b> 사용자·운영 도구.

```mermaid
flowchart TB
    Browser[사용자 브라우저]:::external
    Secrets[AWS Secrets Manager<br/>출시 시 secret 원본]:::cloud
    RDS[(관리형 PostgreSQL 18<br/>private network)]:::database
    Sentry[Sentry<br/>관리형 오류 수집]:::cloud
    Operator[운영자]:::external

    subgraph UserHost[사용자 앱 host · 2vCPU/4GiB]
        direction TB
        Ingress[HTTPS ingress<br/>TLS 종료 · 경로 검증 예정]:::security
        Web[Next.js standalone<br/>UI + BFF]:::frontend
        ApiIngress[API Nginx<br/>private upstream 경계]:::security
        API[NestJS API<br/>정책 + 트랜잭션]:::backend
        SecretDelivery[출시 시점<br/>secret 전달]:::security
        SecretMount[읽기 전용<br/>secret mount]:::security

        subgraph Observability[관측 스택 · 장애 격리]
            direction LR
            Alloy[Alloy]:::ops
            Loki[Loki]:::ops
            Prometheus[Prometheus]:::ops
            Grafana[Grafana]:::ops
            Alertmanager[Alertmanager]:::ops
        end

        Ingress --> Web
        Web -->|서버 측 BFF 요청| ApiIngress
        ApiIngress --> API
        SecretDelivery --> SecretMount
        SecretMount --> API
        Web -. 구조화 로그 .-> Alloy
        API -. 구조화 로그 .-> Alloy
        Alloy --> Loki
        API -. 지표 .-> Prometheus
        Loki --> Grafana
        Prometheus --> Grafana
        Prometheus --> Alertmanager
    end

    Browser -->|HTTPS| Ingress
    Browser -. 런타임 오류 · 표본 성능 .-> Sentry
    Web -. 서버 오류 · 표본 span .-> Sentry
    API -. 5xx 오류 · 표본 span .-> Sentry
    Secrets -->|출시 시점 조회| SecretDelivery
    API -->|private network + TLS| RDS
    Grafana -. 대시보드 .-> Operator
    Alertmanager -. 알림 .-> Operator
    Sentry -. 이슈 · 성능 .-> Operator

    classDef frontend fill:#def8fc,stroke:#0891b2,color:#111827
    classDef backend fill:#daf7ed,stroke:#059669,color:#111827
    classDef database fill:#ede8fe,stroke:#7c3aed,color:#111827
    classDef cloud fill:#fef4d8,stroke:#d97706,color:#111827
    classDef security fill:#feeaed,stroke:#e11d48,color:#111827
    classDef external fill:#eceef2,stroke:#64748b,color:#111827
    classDef ops fill:#f8fafc,stroke:#94a3b8,color:#111827
    style UserHost fill:#ffffff,stroke:#64748b,stroke-dasharray:6 4,color:#111827
    style Observability fill:#f8fafc,stroke:#cbd5e1,stroke-dasharray:4 4,color:#475569
```

- 브라우저의 일반 UI·BFF 요청은 Next.js로 들어가고, BFF가 private API Nginx를 거쳐 NestJS를 호출한다.
- API는 private 관리형 PostgreSQL에 연결하며, DB는 사용자 앱 host의 4 GiB 자원 예산에 넣지 않는다.
- 운영 secret은 image나 Git에 넣지 않고, 출시 시점에 받아 읽기 전용 파일로 API container에 제공한다.
- 로그·지표·브라우저 신호는 각각 Loki·Prometheus·Sentry로 나누고, 관측 장애가 제품 요청을 막지 않게 한다.

### 선택 근거

- 사용자 traffic과 운영자 workload의 memory pressure 및 장애 영역을 분리한다.
- 사용자 제품과 BackOffice의 image, environment, deploy principal, ingress, health와 rollback을 독립시킨다.
- BackOffice 운영자 접근을 public 사용자 ingress와 분리하고 더 강한 network/capability 경계를 적용한다.
- BackOffice release가 사용자 제품의 무관한 rollout을 요구하지 않게 한다.
- 초기에는 운영 복잡도를 낮추기 위해 사용자 host에 bounded observability를 함께 두되, 실제 resource evidence가 나빠지면 별도 ops host 또는 managed service 전환을 다시 결정한다.

### Runtime 책임 경계

#### User App host

- 사용자 Web/API와 public ingress를 소유한다.
- API의 auth hash와 제품 transaction이 우선 resource owner다.
- Observability는 제품 요청을 방해하지 않는 limit와 fail-open 경계를 사용한다. 관측 수신 gateway(`obs-gateway`)가 백오피스 host의
  log push와 지표 remote write를 백오피스 host 사설 주소와 token으로만 받고, Prometheus 대신 API 지표를 긁는다(Prometheus는 API
  network에 붙지 않는다).
- BackOffice Web/API를 배치하지 않는다.
- Web container의 root는 read-only이고, 쓰는 곳은 tmpfs와 named volume 하나(`legal-last-success`, target
  `/var/lib/dormduri/legal`)다. 그 volume에는 공개 법적 문서의 마지막 성공 응답만 있고(개인정보 없음), container 밖이라 Web 재시작·
  새 image·rollback 뒤에도 남아 API가 멈춘 동안 새로 뜬 Web도 마지막으로 확인한 판을 낸다. Host bind mount는 없고 compose 계약이
  그 하나만 허용한다([BFF 결정 기록](../decisions/bff.md), [Web legal](../../../apps/web/src/legal/README.md)).

#### User public ingress와 BFF trust

초기 User App ingress는 upstream CDN/LB 없이 **containerized Nginx 하나에서 HTTPS/WSS를 종료**한다.
공개 host는 Web 하나이고 공개 API host는 없다. Browser의 HTTP 요청은 모두 Web/BFF로 들어가고, Socket.IO만 같은 host의 정확 경로
`/socket.io/` 하나로 BFF를 거치지 않고 API로 간다([BFF 결정 기록](../decisions/bff.md)). API가 없으면 ingress가 JSON
503으로 답한다. 여는 배포에서는 실제 host의 forwarding trust를 재고, 어긋나면 경로를 닫는다([실시간 socket 경로](../../../infra/release/runbooks/api-stage-deploy.md#실시간-socket-경로)).

Web/BFF는 Web transit의 Web 주소만 허용하는 Nginx private listener를 거쳐 API로 간다(listener 주소를 transit에 bind하면
network가 container 시작 뒤 붙을 때 nginx가 뜨지 못해, 모든 주소에서 듣고 `allow`·`deny`로 거른다).

Public edge는 caller forwarded identity를 무시하고 원본 socket IP로 XFF를 덮어쓴다. Web은 단일 IP만
검증해 전달하고 private listener는 exact Web peer ACL 통과 후 그 identity를 유지한다. Private 경유
scheme/authority는 외부 HTTPS와 canonical API authority이며 내부 HTTP나 임의 Host로 바뀌지 않는다.

Public edge는 Web이 그리는 렌더 경로(Landing·법적 문서·가입·로그인·계정·설정·내 정보·알림함·공지·신고 기록·차단 관리·고객센터 화면과 `/_next/image`)에 원본 socket IP별
요청 한도를 두고 넘으면 429 안내 화면과 `Retry-After`로 답한다. API의 IP 한도는 forwarding trust로 받은 방문자 주소로 세고, 렌더 경로의
한도는 그 앞 ingress에서 센다([렌더 경로 요청 한도](../../../infra/user-host/README.md#렌더-경로-요청-한도)).

API와 Web은 각각 전용 transit만 사용하며 application port를 host에 publish하지 않는다. Nginx만
public/API/Web/observer network를 연결하고 upstream source를 명시적으로 bind한다. Observer는 exact
collector peer의 token-protected metrics만 중계하며 API trust CIDR에 observer network를 포함하지 않는다.
Public IPv6는 explicit dual-stack IPAM/listener로 지원하고 내부 transit은 IPv4를 유지할 수 있다.

API 단계 첫 구성은 user host ingress(`infra/user-host/ingress/`)에 private listener와 Web·API transit만 둔다. 가입·로그인을 여는
변경이 API의 forwarding trust를 그 private listener의 API transit 주소 범위 하나로 켠다(`HTTP_TRUST_PROXY_CIDRS`, #1137).
이용자 API를 여는 단계도 공개 API host를 더하지 않고 ingress가 Web으로 보내는 BFF 경로를 더한다.
Forwarding trust는 여는 배포 바로 뒤에 실제 host에서 hostname/TLS/peer 관찰·network isolation·distinct-client/transport와 되돌림을
잰다. 하나라도 어긋나거나 잴 수 없으면 연 경로를 닫는다. 실시간 socket의 항목은
[운영에서 잴 것](../../../infra/release/runbooks/api-stage-deploy.md#운영에서-잴-것)이 정한다. Source/정적 검증은 이 측정을 대신하지 않는다.

#### BackOffice host

- 운영자 Web/API와 제한된 admin ingress만 소유한다. 공개 port·도메인이 없다. 운영자는 SSM 포트 포워딩으로 `http://localhost:4300`에
  닿고, host publish는 admin ingress의 `127.0.0.1:4300` 하나다. Lightsail 방화벽은 같은 계정 사설 IP traffic을 거르지 않으므로
  loopback publish를 다른 host의 직접 route에서 막는 Docker Engine 28 이상을 배포마다 확인한다
  ([백오피스 단계 배포](../../../infra/release/runbooks/backoffice-stage-deploy.md#docker-engine-하한)).
- 사용자 session/capability를 그대로 재사용하지 않고 별도 admin authorization과 audit을 적용한다.
- 사용자 제품과 별도의 health, rollout과 previous-safe rollback 경로를 사용한다(`backoffice-cd`, environment
  `production-backoffice`, 직전 digest 묶음으로 되돌림).
- 중앙 관측 stack으로 로그와 metric을 전달하되 raw 관측 query를 제품 API로 재노출하지 않는다. 백오피스 Alloy가 user host 수신
  gateway로 밀어 넣는 한 방향이고 user host에서 백오피스 host로 여는 연결은 없다.

```mermaid
flowchart LR
    Operator[운영자 노트북<br/>localhost:4300]:::external
    SSM[SSM 포트 포워딩<br/>Identity Center 단기 credential]:::cloud
    RDS[(관리형 PostgreSQL 18)]:::database

    subgraph BackofficeHost[백오피스 host · 2GiB · 방화벽 규칙 없음]
        direction LR
        AdminIngress[admin nginx<br/>127.0.0.1:4300만 publish<br/>Host localhost:4300만]:::security
        BoWeb[BackOffice Web<br/>BFF]:::frontend
        BoApi[BackOffice API<br/>인증 · 권한 · 감사]:::backend
        BoAlloy[Alloy]:::ops
        AdminIngress --> BoWeb --> BoApi
        BoAlloy -. log · 지표 · probe .-> BoApi
    end

    subgraph UserHostObs[user host 관측 stack]
        direction LR
        Gateway[수신 gateway<br/>백오피스 주소 + token만]:::security
        Prom[Prometheus]:::ops
        LokiU[Loki]:::ops
        Gateway --> Prom
        Gateway --> LokiU
    end

    Operator --> SSM --> AdminIngress
    BoApi -->|private network + TLS| RDS
    BoAlloy -->|사설 주소 · push| Gateway

    classDef frontend fill:#def8fc,stroke:#0891b2,color:#111827
    classDef backend fill:#daf7ed,stroke:#059669,color:#111827
    classDef database fill:#ede8fe,stroke:#7c3aed,color:#111827
    classDef cloud fill:#fef4d8,stroke:#d97706,color:#111827
    classDef security fill:#feeaed,stroke:#e11d48,color:#111827
    classDef external fill:#eceef2,stroke:#64748b,color:#111827
    classDef ops fill:#f8fafc,stroke:#94a3b8,color:#111827
    style BackofficeHost fill:#ffffff,stroke:#64748b,stroke-dasharray:6 4,color:#111827
    style UserHostObs fill:#f8fafc,stroke:#cbd5e1,stroke-dasharray:4 4,color:#475569
```

#### Managed PostgreSQL

- User API와 BackOffice API가 같은 schema를 사용하더라도 runtime credential과 pool budget을 분리한다.
- Schema migration은 두 API가 경쟁해서 실행하지 않고 release pipeline의 단일 migration owner가 한 번만 수행한다.
- 대량 운영 조회·내보내기는 사용자 transaction pool과 timeout을 침범하지 않게 별도 budget을 사용한다.

### Repository와 deploy 구조 목표

```text
apps/                        # 배포 단위 넷: Web은 진입점·설정·route·조립, API는 업무 context 폴더도 둠
├── web/                     # docker/: app image(Dockerfile)
├── api/                     # docker/: app image(Dockerfile·entrypoint·env manifest·secret mount 계약)
├── backoffice-web/          # docker/: app image(Dockerfile)
└── backoffice-api/          # docker/: app image(Dockerfile·entrypoint·secret mount 계약)

packages/
├── <domain>/<type>/         # 목표: domain별 종류 library(feature·ui·data-access·util), 영역을 다시 만들 때 옮김
├── shared/                  # 두 domain 이상이 쓰는 contract·code
├── database/                # Prisma schema·migration·DB role grant
├── eslint-config/
└── tsconfig/

e2e/                         # 목표: 여러 app·DB를 잇는 흐름 test의 workspace

infra/                       # 구성 요소마다 설정과 scripts/·test/·runbooks/, Nx project infra-<구성 요소>
├── user-host/               # User App host 한 대의 실행 묶음
│   ├── compose.yml          # Web 묶음 조각(web·ingress)
│   ├── ingress/             # host 전용 ingress image(nginx 설정·정적 화면)
│   ├── ssm/                 # Web 배포 명령 원본·공통 lib와 그것으로 만든 SSM Command document
│   ├── api/                 # API 묶음 조각(api·migrate one-off)과 그 배포 명령·document
│   └── scripts/             # 묶음의 구조 계약·ingress smoke·SSM document 생성
├── backoffice-host/         # 백오피스 host 한 대의 실행 묶음(compose·admin ingress·Alloy 설정·SSM document)
│   └── scripts/             # 묶음의 구조 계약·ingress smoke·SSM document 생성·schema gate
├── observability/           # 관측 stack 설정(Prometheus·Loki·Grafana·Alloy·Alertmanager)과 관측 설정 image
├── database/                # migration·reference data·role grant·credential smoke operator script
├── aws/                     # 계정 resource: IAM·ECR 정책 template과 설정 checklist
├── rehearsal/               # local rehearsal 덮어쓰기와 API rehearsal 후보(compose.api.yml·nginx/)
├── release/                 # 배포 계획·배포 기록·runtime manifest·공개 기록 scanner와 release runbook
└── tooling/                 # infra 정적·runtime 검사, Compose 합성 순서, image inventory
```

- 저장소는 하나이고 배포 단위는 app 넷이다([저장소 모양](../decisions/infra.md#infraarchrepository-shape)). Web app은 배포 shell이라
  진입점·설정·route·조립만 두고 기능 code는 domain별 종류 library(`packages/<domain>/<type>`)로 옮긴다. API app의 기능 code는 app 안 업무 context
  폴더에 두고 두 app 이상이 함께 쓰는 code만 library로 옮긴다. 옮기기는 영역을 다시 만들 때 한다(Legal이 첫 영역). Legal은 contract와 순수 규칙 library 둘(`packages/legal/contract`·`packages/legal/util`)이 있고 app 안
  Legal 기능 code는 app에 있다. 계정·프로필은 contract library 둘(`packages/account/contract`·`packages/profile/contract`)과 순수 규칙
  library 하나(`packages/profile/util`), 백오피스 API가 쓰는 회원 읽기·접속 끝내기·학업 변경 기회 열기·계정 상태 쓰기와 두 API가 함께 쓰는 메일 HMAC 함수·시즌 등록 판정·닉네임 바꾸기의 data-access library 하나(`packages/account/data-access`)가 있고, 신고·제재는 contract library 하나(`packages/safety/contract`)와 순수 규칙 library 하나(`packages/safety/util`), 백오피스 API가 쓰는 신고 검토·제재 data-access library 하나(`packages/safety/data-access`)가 있고, 알림은 contract library 하나(`packages/notifications/contract`)와 두 API가 함께 쓸 알림 writer data-access library 하나(`packages/notifications/data-access`)가 있고, 제품 분석은 contract library 하나(`packages/product-metrics/contract`)가 있고, 보존은 두 API가 함께 쓸 data-access library 하나(`packages/retention/data-access`)가 있고, 문의는 두 API가 함께 쓰는 상태 규칙·운영자 처리 data-access library 하나(`packages/support/data-access`)가 있고, 금칙어는 두 API가 함께 쓰는 판정 규칙 library 하나(`packages/moderation/util`)와 사전 data-access library 하나(`packages/moderation/data-access`)가 있고, 매칭은 백오피스 API가 쓰는 닉네임 사본 data-access library 하나(`packages/matching/data-access`)가 있다. 그때까지 app 안에는 domain 폴더와 기술 폴더가 섞여 있다. 두 domain 이상이 쓰는 것만
  `packages/shared`에 둔다. 사용자 API와 백오피스 API가 함께 쓰는 server code는 domain data-access library(`packages/<domain>/data-access`)에
  두고 library는 그것을 쓰는 기능이 만든다(첫 library는 보존). library 이름·type·tag 표와 만들지 않은 type의 만들 조건은 [code 단위](../decisions/infra.md#infraarchcode-unit)
  결정 기록이 원본이다.
- Image Dockerfile의 workspace package COPY·build 줄은 Nx project graph에서 image마다 고른 project로
  `infra/tooling/scripts/check/docker-workspace-packages.mjs`가 만들고 `--check`로 검사한다. 외부 dependency는 API image가 `pnpm deploy`,
  Web image가 Next.js standalone 출력으로 고른다.
- 여러 app·DB를 잇는 흐름 test의 자리는 최상위 `e2e/` workspace(자기 package와 browser test 설정)다. Test 층 배치 값은 [binding의 고른 값](../../development/agent-workflows/domain/knu-binding.md#고른-값)
  `infra.arch.test-placement` 행이 소유한다.
- App image 정의(Dockerfile과 image 입력)는 그 app의 `apps/<app>/docker/`에, 한 host에서 함께 도는 구성은 host 구성 요소
  `infra/<host>-host/`(`user-host`·`backoffice-host`) 하나에 둔다. 그 host만 쓰는 image(ingress)는 host 묶음 안에 둔다.
- 계정 단위 AWS resource(배포·publish·host role, OIDC 조건, ECR 수명 정책)의 정책 원본은 host 묶음이 아니라 `infra/aws/`에
  둔다. 실제 값(account·repository ID)은 placeholder로 두고 console에서 채운다.
- Local rehearsal은 운영 compose를 원본으로 쓰고 `infra/rehearsal/`의 덮어쓰기 파일로 image·host 경로·publish port만
  바꾼다(profile `user-host-rehearsal`). 운영 구성을 rehearsal용으로 따로 복제하지 않는다.
- API 단계는 별도 host나 ingress를 두지 않는다. 같은 host 묶음 안에 API 조각(`infra/user-host/api/compose.yml`)과 그
  document를 따로 두어 Web과 API를 따로 배포·되돌린다. 두 조각은 compose project 하나로 합치고 document마다 자기 service만
  바꾼다. `ingress/`에는 private BFF 경로를 더한다. API 개발 rehearsal(stress, full-stack)이 쓰는 API·nginx 후보
  (`infra/rehearsal/compose.api.yml`·`infra/rehearsal/nginx/`)는 배포 입력이 아니어서 host 구성 요소 밖(`infra/rehearsal/`)에 둔다.
- 백오피스 host 묶음은 user host 묶음과 같은 배치 규칙을 따르고 CD workflow·경로 filter·image inventory 항목·environment·
  role·rollback 기록을 따로 둔다. 백오피스 API는 migration을 돌리지 않는다. schema가 바뀐 승격은 상위 배포 workflow가 부른
  `api-cd`가 migrate한 뒤에만 `backoffice-cd`가 rollout한다.

## Capacity 근거와 변경 trigger

Release gate가 쓰는 container limit과 이후 단계 planning budget은
[`infrastructure-target-release-readiness.md`](../../../infra/release/runbooks/components/infrastructure-target/readiness.md)가
소유하고, 지금 청구되는 단가와 월 금액은 [서버 비용](../../../infra/README.md#server-costs)이 소유한다. Local 연결·resource 회귀 절차는
[`full-stack-local-infrastructure.md`](../../../infra/rehearsal/runbooks/full-stack.md)가
소유한다.

다음 조건 중 하나가 확인되면 topology를 새 decision으로 재검토한다.

- User host의 sustained CPU, memory, disk 또는 latency가 release threshold를 넘는다.
- Observability resource가 제품 요청의 headroom을 침범한다.
- BackOffice query가 사용자 DB pool 또는 transaction latency를 침범한다.
- 단일 host 장애 영역이나 operator 접근 경계가 승인된 RTO/RPO를 만족하지 못한다.
- Multi-instance, managed observability, read replica 또는 별도 analytics store가 비용 대비 더 유리하다는 evidence가 생긴다.

## 변경 이력

| 날짜       | 변경 내용                                                                                                                        |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 2026-08-11 | User App 4GiB와 미래 BackOffice 2GiB를 분리하고 managed PostgreSQL을 공유하는 topology를 확정했다.                               |
| 2026-10-20 | 루트 README에 있던 출시 전 배포 구성도와 설명을 이 문서로 옮겼다.                                                                |
| 2026-10-31 | 지금 적용한 Web 단계 배치를 첫 절로 두고 기존 결정·구성도·책임 경계를 이후 목표 절로 옮겼다.                                     |
| 2026-11-03 | 구조 목표를 app image·host 묶음·계정 resource·rehearsal 덮어쓰기로 나누고 API 단계가 user host 묶음에 합쳐지게 했다.             |
| 2026-11-10 | API 묶음을 같은 host 묶음 안의 따로 배포하는 조각으로 두고, private listener를 주소 허용 방식으로, 지금 단계에 RDS를 더했다.     |
| 2026-11-22 | 백오피스 host 묶음의 접속·publish 경계, 관측 수신 gateway, repository 구조를 실제 구성으로 바꿨다.                               |
| 2026-11-23 | 백오피스 단계 첫 배포 뒤 첫 절을 지금 단계(BackOffice host·운영자 포트 포워딩·backoffice-cd·사람 DB 조회 경로)로 고쳤다.         |
| 2026-11-27 | 구조 목표에 배포 shell인 app 넷, 기능 code의 domain library 목표, 최상위 `e2e/` workspace와 저장소 구조 결정 기록 링크를 더했다. |
| 2026-12-15 | 지금 단계의 Sentry 줄을 둘째 개정 시행 뒤 승격 배포부터 켜는 구성으로 고치고, 목표 그림에 Web server·API → Sentry 선을 더했다.   |
| 2026-12-21 | 구조 목표에서 API app의 기능 code 자리를 app 안 업무 context 폴더로 고쳤다.                                                      |
