# Observability topology

## 책임

이 문서는 API, Web과 미래 BackOffice의 운영 관측 도구 선택, 데이터 흐름과 시스템 경계를 소유한다.
수집 허용 범위·개인정보·접근·보존·fail-open 불변 조건은
[운영 관측 정책](../../policies/operational-observability.md)이 소유한다. 지금 적용한 resource의 종류와 상태는
[Production environment](../../../infra/README.md#production-environment)가 소유한다.

## 지금 단계

지금 운영 관측은 user host의 관측 stack 다섯(Alloy·Loki·Prometheus·Grafana·Alertmanager)과 Slack 경보, RDS CloudWatch 경보,
외부 가용성 경보다. 백오피스 host Alloy가 백오피스 log·지표를 user host 수신 gateway로 보낸다. Web과 API에는 Sentry SDK가 있고, 처리방침 둘째 개정 시행 뒤 그 설정을 담은 승격 배포부터 운영에서 보낸다(Web은 `web-cd.yml` build 인자의 DSN, API는 secret 묶음의 선택 key `SENTRY_DSN`을 넣은 뒤). 켜는 순서와 확인은 [Web Sentry readiness](../../../infra/release/runbooks/components/web-sentry/readiness.md)와 [API Sentry readiness](../../../infra/release/runbooks/components/api-sentry/readiness.md)가 소유한다. 배치·보존·접근·가림·경보 대응 절차는
[Observability production operations](../../../infra/observability/runbooks/production-stack.md)가 소유한다.

```text
container stdout (compose service api·ingress·web만) → Alloy (가림) → Loki → Grafana
API /internal/metrics (bearer token) ← 수신 gateway 관측 전용 listener ← Prometheus scrape → Grafana
Alloy host exporter (host /·/proc·/sys 읽기 전용) ← Prometheus job host
백오피스 host Alloy (admin ingress·Web·API stdout 가림, API metrics·readiness probe 둘·host 지표 scrape)
  → user host 수신 gateway (백오피스 host 사설 /32 + token만) → Loki·Prometheus remote write
Prometheus rules (user·백오피스) → Alertmanager → Slack channel 둘 (장애·보안, 백오피스 운영 처리 요청)

RDS 지표 → CloudWatch alarm 다섯 (서울) → SNS 주제 → email 구독

Route 53 HTTPS health check (apex /, SNI)
  → CloudWatch alarm (us-east-1, health check 지표)
    → SNS 주제 (us-east-1)
      → email 구독
```

- 관측 stack은 API 묶음으로 배포하고 설정은 image `dormduri/observability-config` 하나로 결속한다. Grafana·Prometheus·
  Alertmanager는 host loopback에만 bind하고 공개 경로가 없으며, operator는 Identity Center 단기 credential로 SSM port
  forwarding을 연다.
- 백오피스 host에는 들어오는 port가 없어 user host가 긁지 않는다. 백오피스 Alloy도 Docker socket을 읽고 root로 돌며, 그 위험
  수용은 백오피스 단계 기록(`deploy-backoffice-*` Release의 관측 줄)에 있다.
- 경보 channel은 둘이다. 장애·보안 경보는 장애 channel로, 백오피스 운영 처리 요청(rule label `channel="operations"`: 신고·문의
  대기와 위험 신고)은 운영 channel로 간다. 운영 webhook은 관측 묶음의 선택 key이고, 없으면 운영 경보도 장애 channel로 간다
  (Owner 2026-12-20). Route와 전달 확인은 [Alertmanager 설정](../../../infra/observability/alertmanager/README.md)이 소유한다.
- 관측은 제품 요청에 fail-open이다. API 배포의 관측 단계가 실패해도 배포 결과를 바꾸지 않고 host `RESULT` 줄의
  `observability` 값으로 남는다.
- Health check는 밖에서 본 공개 HTTPS 응답만 확인한다. Host 안 container 상태와 로그는 관측 stack이 본다.
- Route 53 health check 지표는 `us-east-1`에 있으므로 alarm과 그 SNS 주제도 `us-east-1`에 둔다. Host가 점검 mode(503)인
  동안 이 alarm은 ALARM 상태다.
- SES 결과 알림(구성 세트 event destination → SNS email)은 메일 발송 결과 알림이고 runtime 관측이 아니다. 알림 본문에는
  받는 사람 주소가 담기므로 관측 stack으로 모으지 않는다. 기준은 [SES setup checklist](../../../infra/aws/ses-setup-checklist.md)다.
- Health check·alarm·주제 이름, Slack workspace와 받는 주소는 Owner console에 있다([식별자 규칙](../../../infra/README.md#식별자-규칙)).

## 이후 목표

API 단계부터 BackOffice까지의 관측 구성이다. 아래 구성은 2026-08-08·2026-08-11에 정했다. 관측 stack의 위치와 접근
경로, 경보 채널(Slack channel 하나)은 API 단계 준비에서 정했고(Owner 2026-11-05) 위
[지금 단계](#지금-단계)가 적용한 구성이다. BackOffice 수집 흐름은 백오피스 단계 배포(2026-11-23)가 적용했다. 아래 표의 Sentry 행 넷은 위 지금 단계의 켜는 순서를 마친 뒤의 구성이다.

### 목표 구성

| 신호                          | 생성 owner              | 수집·저장 owner        | 운영 UI                   |
| ----------------------------- | ----------------------- | ---------------------- | ------------------------- |
| API/BFF structured log        | Pino·Web logger         | Alloy → Loki           | Grafana Explore/Dashboard |
| Ingress 접속 log              | nginx                   | Alloy → Loki           | Grafana Explore/Dashboard |
| API/domain/runtime metric     | `@prometheus-io/client` | Prometheus             | Grafana Dashboard         |
| Alert condition               | Prometheus/Loki rules   | Alertmanager           | Slack과 Grafana           |
| Browser·Next.js server error  | Sentry Next.js SDK      | Managed Sentry         | Sentry                    |
| API 5xx·process error         | Sentry NestJS SDK       | Managed Sentry         | Sentry                    |
| Browser performance/Web Vital | Sentry performance      | Managed Sentry         | Sentry                    |
| Server 표본 span(BFF·API)     | Sentry performance      | Managed Sentry         | Sentry                    |
| RDS resource metric           | Managed PostgreSQL      | CloudWatch/DB Insights | AWS 운영 UI               |

Grafana는 Loki나 Prometheus를 대신하는 저장소가 아니다. Loki는 log, Prometheus는 time-series metric을
저장·조회하고 Grafana는 두 source를 시각화한다.

### 데이터 흐름

```text
API/Web/Ingress stdout
  → Alloy
    → Loki
      → Grafana

API /internal/metrics
  ← Prometheus scrape (user host 수신 gateway의 관측 network 전용 listener 경유)
    → Grafana
    → Alertmanager → Slack

BackOffice admin ingress·Web·API stdout
  → 백오피스 host Alloy (주소 모양 가림)
    → user host 수신 gateway (백오피스 host 사설 /32 + Bearer token만)
      → Loki

BackOffice API /internal/metrics (bearer token)·readiness probe 둘·host 지표
  ← 백오피스 host Alloy scrape
    → remote write → user host 수신 gateway → Prometheus (remote-write receiver)
      → 백오피스 경보 규칙 → Alertmanager → Slack

Browser·Next.js server·API runtime error / 표본 span (Browser → Next.js server(BFF) → API가 한 trace)
  → Sentry intake
    → Sentry project UI

RDS CPU / connection / memory / IOPS
  → CloudWatch or Database Insights
```

### Browser와 server 관측 분리

- Browser error와 Web Vitals는 managed Sentry가 production owner다. Next.js server와 API의 예상하지 못한 오류, 표본 span도 같다.
- BFF reliability는 둘로 나눈다. Operation 결과의 structured log는 container stdout → Alloy → Loki → Grafana, route handler 안
  단계(API 호출·인증 cookie 처리)의 표본 span은 managed Sentry가 production owner다.
- API는 응답 5xx와 process를 끝내는 오류만 Sentry로 보낸다. 4xx와 요청 완료는 API structured log가 소유한다.
- Local manual Web Vital reporter와 recording transport는 개발 진단용이며 production owner가 아니다.
- Sentry production intake와 source map upload는 처리방침 둘째 개정 시행 뒤 켜고, 켠 뒤 수집 표본·symbolication·email 경보
  확인을 release evidence로 남긴다. Source map은 image 밖으로 꺼내 `sentry-upload` environment의 upload job이 올린다.

### 배치와 접근 경계

- 초기 User App 4GiB host에는 bounded Prometheus/Loki/Alloy/Alertmanager/Grafana를 함께 배치한다.
- BackOffice host는 local collector(Alloy)만 두고 user host 관측 stack으로 밀어 넣는다. 백오피스 host에는 들어오는 port가 없어 user
  host가 긁지 않는다. 지표 job은 `backoffice-api`·`backoffice-probe`·`backoffice-host`, log label `service`는 `backoffice-*`라 user
  host series와 갈리고 경보도 따로 둔다(`infra/observability/prometheus/rules/backoffice-alerts.yml`, 지표가 15분 끊기면 critical).
- 받는 곳은 user host API 묶음의 수신 gateway(`obs-gateway`) 하나다. 백오피스 host 사설 주소와 token이 맞는 log push와 remote write만
  넘긴다. Prometheus는 API network에 붙지 않고 API 지표를 gateway를 거쳐 긁는다. 그래서 API container는 Prometheus의 수신에 닿지
  않아 백오피스 지표를 위조하거나 버리게 할 수 없다.
- Observability port는 loopback 또는 private network에만 열고 public ingress에 직접 노출하지 않는다.
- Alloy Docker socket 사용은 single-tenant VPS와 service allowlist를 전제로 하는 제한적 결정이다.
- Collector 또는 저장소 장애는 제품 요청에 대해 fail-open이어야 한다.

## Product data와 운영 관측 분리

- Grafana/Sentry는 시스템 장애, 성능과 release 회귀를 분석한다.
- 신고, 제재, 문의, 시즌 운영과 사용자 상태는 제품 DB와 BackOffice가 소유한다.
- 매칭 성공률이나 기능 funnel은 별도 analytics 목적·schema·보존 결정 없이 운영 로그로 대체하지 않는다.
- BackOffice에서 raw Loki/Prometheus query를 proxy하지 않고 필요한 경우 제한된 Grafana deep link를 제공한다.

## Retention과 durability owner

Repository의 실행 가능한 초기 retention 값은 `infra/observability/production-operations.json`이 소유한다.
실제 disk, volume, backup 또는 허용 손실은 target release readiness/evidence에서 확정한다. Provider account,
region, retention과 operator는 Sentry release readiness/evidence에서 확정한다.

## 접속 log 분류

Ingress(nginx)와 Web의 요청 log는 [운영 관측 정책](../../policies/operational-observability.md)이 다루는 운영 log다. 장애
분석이 목적이고 보존 기준은 [data-retention.md DR-R3](../../policies/data-retention.md), 운영 관측 저장소로 보내는 필드와 host json-file의
예외 범위는 [operational-observability.md OO-R1](../../policies/operational-observability.md)이 소유한다. 개인정보처리시스템 접속기록
([data-retention.md DR-R4](../../policies/data-retention.md))과 이용자 로그기록([legal-basis.md LB-R8](../../policies/legal-basis.md))은
이 log로 대신하지 않는다. 장애 분석에 원본 IP가 필요하지 않고, 이용자 로그기록은 채팅을 실제 사용자에게 여는 변경이 저장 위치와
방식을 따로 정하기 때문이다.

- 지금 단계(user host ingress): ingress log 형식이 client IP를 가린 값(IPv4 /24·IPv6 /48)으로 쓰고 query string과 referer를 남기지 않는다. Alloy는 옛
  형식 log가 들어와도 저장소 기준을 지키도록 IP를 한 번 더 가리고 query string과 referer를 지우며 경로 속 식별자를 가린다. 그래서
  host json-file(10MB × 3)과 Loki에 원본 IP가 없고 Loki에는 query string·referer와 경로 속 식별자도 없다.
- 이 형식 전의 ingress image(2026-11-20 API 단계 배포 전 쌍)로 rollback하면 그 동안 host json-file에 원본 IP가 다시 쌓이고, Loki에는
  위 Alloy 처리를 거친 값만 들어간다.

## 변경 trigger

다음 조건이 생기면 topology를 재검토한다.

- Observability container가 User App resource headroom을 침범한다.
- Single VPS disk와 retention이 승인된 RPO/RTO를 만족하지 못한다.
- Docker socket risk를 수용할 수 없거나 multi-tenant host로 전환한다.
- Managed logging/metrics의 비용과 운영 부담이 self-hosted stack보다 유리해진다.
- BackOffice나 다중 instance 도입으로 중앙 수집과 label cardinality 요구가 달라진다. 백오피스 host가 늘거나 수신 gateway가 user
  host resource를 침범하면 받는 방식을 다시 본다.

## 변경 이력

| 날짜       | 변경 내용                                                                                                                                   |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-08-08 | Browser=Sentry, server log=Loki, metric=Prometheus, UI=Grafana 책임을 확정했다.                                                             |
| 2026-08-11 | 정책에서 도구 선택과 데이터 흐름을 분리하고 BackOffice·제품 데이터 경계를 명확히 했다.                                                      |
| 2026-09-03 | API metric client를 공식 successor인 `@prometheus-io/client`로 교체했다.                                                                    |
| 2026-10-31 | 지금 Web 단계의 외부 가용성 경보 경로를 첫 절로 두고 수집 stack·Sentry·DB 지표 구성을 이후 목표 절로 옮겼다.                                |
| 2026-11-20 | API 단계 첫 배포 뒤 첫 절을 지금 API 단계(관측 stack 다섯·Slack·RDS 경보·외부 가용성 경보, Web Sentry 끔)로 고쳤다.                         |
| 2026-11-08 | nginx·Web 요청 log를 운영 log로 분류하고 지금과 이후의 원본 IP 위치, 목표 구성의 ingress 수집을 적었다(#759·#869).                          |
| 2026-11-22 | BackOffice 관측을 Alloy push와 user host 수신 gateway로 정하고 API scrape를 gateway 경유로 바꿨다(#974).                                    |
| 2026-11-23 | 백오피스 단계 첫 배포 뒤 첫 절을 지금 단계(백오피스 Alloy push·gateway 경유 API scrape)로 고쳤다.                                           |
| 2026-12-15 | 지금 단계의 Sentry 줄을 둘째 개정 시행 뒤 승격 배포부터 켜는 구성(Web build 인자 DSN, API 묶음 선택 key, source map upload job)으로 고쳤다. |
