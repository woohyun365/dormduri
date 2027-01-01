# Observability configuration assets

이 디렉터리는 API/Web의 structured stdout log와 metrics를 수집하는 Prometheus, Loki, Grafana,
Alloy, Alertmanager **configuration asset**을 소유한다. API product behavior, route, response code,
auth/session semantics는 이 stack을 켜도 바뀌지 않는다.

운영 stack은 user host API 묶음의 관측 service 다섯과 백오피스 관측 수신 gateway이고, 운영 설정은 아래 [운영 설정 image](#운영-설정-image)에 담겨 API와 함께
배포된다. Retention, volume, operator access, 경보 대응, Docker socket 위험은
`infra/observability/runbooks/production-stack.md`를 기준으로 한다. Local example을 복사한 설정은 production profile에서
거부된다.

## 책임 경계

- Compose, rule, dashboard, provisioning, renderer: 이 디렉터리
- Local/constrained rehearsal 합성: `infra/rehearsal/README.md`
- Production stack 운영: `infra/observability/runbooks/production-stack.md`
- Alert delivery 설정: `infra/observability/runbooks/slack-delivery.md`
- 장애 대응: `infra/observability/runbooks/`(관측 경보·수집 장애), `infra/release/runbooks/release-rollback.md`

이 README의 명령은 configuration smoke를 위한 빠른 진입점이다. 실제 target 승인, release 판정,
incident 기록은 여기서 소유하지 않는다.

## 운영 설정 image

[`Dockerfile`](./Dockerfile)은 운영 설정 파일만 담는 `FROM scratch` image `dormduri/observability-config`를 만든다. `api-cd`가
API image와 같은 commit에서 build·검사·push하고, API 배포 document가 host의 `/opt/dormduri/observability/config/<digest>/`에
펼친다. 각 관측 container는 그 경로를 읽기 전용으로 mount한다. Image에 드는 파일(Dockerfile `COPY` 원본)이 `api-cd`의 경로
filter이고 `infra/user-host/scripts/api-cd-contract.test.mjs`가 둘을 대조한다.

| 파일                                           | 운영에서의 역할                                                                                  |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `alloy/config.alloy`                           | 수집 대상(compose project의 `api`·`ingress`·`web`), host 지표, Loki 전송                         |
| `alloy/pipeline.alloy`                         | log 처리 module: ingress 접속 log 다시 쓰기, IP 가림, label 정리(local과 공용)                   |
| `loki/loki.yml`, `loki/rules/`                 | Loki 설정(30일 보존)과 Web BFF·ingress 렌더 경로 요청 한도 log rule                              |
| `prometheus/prometheus.production.yml`         | scrape(API는 수신 gateway 경유·host·관측 자신)와 rule 경로                                       |
| `prometheus/rules/`                            | 경보 rule(API·retention·정리 작업·table·host·관측·백오피스). promtool 시험은 `prometheus/tests/` |
| `gateway/nginx.conf`                           | 수신 gateway: 백오피스 host의 log push·remote write(주소·token include), API 지표 대행           |
| `alertmanager/alertmanager.production.yml`     | Slack receiver(`api_url_file`로 secret 파일을 읽음)                                              |
| `alertmanager/templates/`                      | Slack 본문 template(local과 공용)                                                                |
| `grafana/provisioning/`, `grafana/dashboards/` | datasource와 dashboard                                                                           |

Secret·webhook URL과 local 예시(`.env.observability.example`, `alertmanager.yml.example`, token 예시)는 image에 넣지 않는다.
`pnpm infra:check:runtime`이 image를 build해 꺼낸 파일로 promtool·Loki·Alloy·amtool 검사, 실제 Alloy·Loki log 가림 시험(같은
Loki에서 ingress 렌더 경로 429 경보 식 평가 포함), 실제 Alertmanager Slack payload 시험을 돈다.

## 구성

| Component    | Local URL              | 역할                                             |
| ------------ | ---------------------- | ------------------------------------------------ |
| Prometheus   | http://127.0.0.1:9090  | API `/internal/metrics` scrape와 alert rule 평가 |
| Alertmanager | http://127.0.0.1:9093  | Prometheus alert grouping과 Slack delivery       |
| Grafana      | http://127.0.0.1:3001  | Prometheus/Loki datasource와 dashboard           |
| Loki         | http://127.0.0.1:3100  | structured JSON log 저장                         |
| Alloy        | http://127.0.0.1:12345 | Docker stdout log 수집 후 Loki 전송              |

모든 UI/endpoint는 기본적으로 `127.0.0.1`에만 bind한다. 운영 public internet에 직접 노출하지 않는다.

관측 container의 process timezone은 minimal image에서도 KST가 적용되도록 `OBSERVABILITY_TZ=KST-9`를 기본값으로 사용한다. Grafana dashboard/default timezone은 `Asia/Seoul`로 고정한다. API structured log의 `ts` 필드는 다른 시스템과의 correlation을 위해 UTC ISO(`Z`)를 유지하고, Grafana/Loki 화면과 nginx access log에서 KST로 표시한다.

## 사전 조건

1. Docker Desktop 또는 OrbStack daemon이 실행 중이어야 한다.
2. API는 기본 port `4000`에서 실행되어야 한다.
3. metrics bearer token을 맞춘다.

```bash
# API shell
export METRICS_ENABLED=true
export METRICS_BEARER_TOKEN=local-metrics-token-change-me
pnpm --dir apps/api start:dev
```

Prometheus가 읽을 token file도 같은 값을 사용한다.

```bash
cp infra/observability/.env.observability.example infra/observability/.env.observability
cp \
  infra/observability/prometheus/secrets/api-metrics-bearer-token.example \
  infra/observability/prometheus/secrets/api-metrics-bearer-token.local
```

`infra/observability/.env.observability`와 `prometheus/secrets/*.local`은 git에 커밋하지 않는다.

## 실행

```bash
# config validation
cd infra/observability
docker compose --env-file .env.observability -f compose.base.yml config

# stack up
docker compose --env-file .env.observability -f compose.base.yml up -d
```

API가 host에서 실행 중이면 기본 scrape target은 `host.docker.internal:4000`이다. API compose와 같은 Docker network에서 실행할 때는 `.env.observability`의 `API_METRICS_TARGET`을 `api:4000`처럼 바꾼다.

Production 후보는 base를 직접 실행하지 않고 strict profile을 사용한다.

```bash
pnpm observability:check:production
pnpm infra:compose -- observability-production config
pnpm infra:compose -- observability-production up -d
```

## 확인

### Prometheus target

1. http://127.0.0.1:9090/targets 접속.
2. `api` job이 `UP`인지 확인.
3. down이면 token file 값과 API `METRICS_BEARER_TOKEN`, API port, `/internal/metrics` 접근을 확인한다.

CLI smoke:

```bash
curl -H "Authorization: Bearer $(cat infra/observability/prometheus/secrets/api-metrics-bearer-token.local)" \
  http://127.0.0.1:4000/internal/metrics | head
```

### Grafana dashboard

1. http://127.0.0.1:3001 접속.
2. `.env.observability`의 `GRAFANA_ADMIN_USER` / `GRAFANA_ADMIN_PASSWORD`로 로그인.
3. `돔두리 API` folder에서 다음 dashboard를 확인한다.
   - `돔두리 API Overview`
   - `돔두리 API Realtime/Auth/Retention`
   - `돔두리 계정 여정`

`돔두리 계정 여정`(UID `dormduri-account-journey`)은 가입·로그인·비밀번호 변경의 단계별 수를 1시간 단위로 본다. 제품 counter
`api_auth_journey_steps_total` 하나만 쓰고 label은 `flow`·`step`·`outcome`뿐이다. API 칸(가입 code 발송·확인·완료, 로그인 결과,
비밀번호 변경 완료)은 계정을 찾은 뒤에는 `MEMBER`만 세어 합성 계정을 뺀다. 그래서 `돔두리 API Realtime/Auth/Retention`의 Auth 운영
지표(login outcome 등, 합성 계정 포함)와 수가 다를 수 있다. browser 칸은 화면 진입과 그 단계를 마치기 전 떠남이고 Web이 BFF를 거쳐 보낸다(단계 이름만,
IP·cookie·사용자 식별자 없음). 새 API process는 시작 때 모든 칸을 0으로 등록하므로, 비밀번호 변경 code 발송·확인처럼 아직 세는 곳이
없는 칸도 0으로 보인다. 보존은 Prometheus 보존 기간(기본 15일)을 따른다.

### Loki log query

Grafana Explore에서 datasource `Loki`를 선택하고 다음 query를 실행한다.

```logql
{service="api"}
{service="api", level="error"}
```

Alloy는 Docker stdout log 중 `api`, `ingress`, `web` service만 수집하고 Docker compose service metadata를 Loki `service` label로 사용한다(운영은 compose project `dormduri-web`으로 한 번 더 좁힌다). 관측 stack 자체와 그 밖의 container log, local rehearsal의 `nginx` service log는 수집 대상이 아니다. 모든 행은 [`alloy/pipeline.alloy`](./alloy/pipeline.alloy)가 원본 IP를 가리고, ingress 접속 log는 query string·referer·경로 속 식별자도 뺀다. API나 Web이 compose 밖의 host process로 실행되면 Docker log source가 아니므로 Loki에 structured log가 보이지 않는다. API는 같은 Docker daemon의 `api` service, Web BFF는 `web` service로 실행해야 각각의 dashboard query가 동작한다.

## Rehearsal 진입점

BE API/nginx와 observability 연결은 `infra/rehearsal/runbooks/api-observability.md`, Web을 포함한
전체 local 합성은 `infra/rehearsal/README.md`에서 시작한다. 이 디렉터리의 Compose 파일을 직접
조합해 release evidence로 승격하지 않는다.

## Stress release gate에서 보는 법

API stress release gate는 `docs/runbooks/observability/api-stress-release-runbook.md`를 기준으로 실행한다. 결과 공유는 `apps/api/test/stress/evidence/renderers/report-template.md`를 복사해 safe metric과 dashboard readout만 채운다.

Stress window 동안 우선 확인할 항목은 다음과 같다.

- Prometheus `api` target이 `UP`인지 확인한다.
- Grafana `돔두리 API Overview`에서 5xx rate, HTTP p95/p99 latency, in-flight request를 확인한다. 같은 화면의 `방문 신호를 셌는지`와 `가입 경로를 남겼는지`에서 실패(`failed`)가 이어지면 그동안의 방문 수는 다시 셀 수 없다. 거절(`refused`)이나 한도(`limited`)가 갑자기 늘면 Web이 보내는 신호의 모양이나 보내는 곳을 먼저 본다. 경보는 두지 않는다.
- Grafana `돔두리 API Realtime/Auth/Retention`에서 realtime socket/rejection/outbox lag, retention 파기 작업별 지운 건수·기한 지남, 정리 작업 task별 실패, retention backlog를 확인한다.
- 같은 dashboard에서 login outcome, real/dummy password verify p95·in-flight, renewal outcome을 함께 확인한다.
- Loki는 API가 Dockerized `api` service로 실행될 때 `{service="api", level="error"}`를 확인한다. Host process API는 Docker log source가 아니므로 Loki API log가 없을 수 있다.
- 2GB instance에서는 observability stack을 같은 host에 상시 올리기보다 local/별도 ops host에서 rehearsal한다.
- 4GB/2CPU local constrained rehearsal은 `infra/rehearsal/compose.observability.yml`을 추가 적용한다.

## Label / privacy policy

Loki label은 low-cardinality 값만 허용한다.

- 허용: `service`, `env`, `container`, `level`
- 금지: `userId`, `email`, `threadId`, `messageId`, `requestId`, `correlationId`, `traceId`, `ip`, `path`, `token`, `cookie`, raw payload/body

requestId 같은 추적 필드는 JSON field로 남을 수 있지만 Loki label로 승격하지 않는다. Prometheus label도 API code의 metric label policy를 따른다.

Web BFF는 `web_bff_request_completed` structured event를 같은 Docker stdout 경로로 전달한다. Grafana dashboard UID는 `dormduri-web-bff-reliability`이며 browser runtime error와 Web Vitals는 승인된 managed provider에서 조회한다. 설정·smoke·kill switch 절차는 `infra/observability/runbooks/web-bff.md`를 따른다.

### Web local 확인

관측 component 장애 중 API `/health`와 Web root 응답 유지는 full-stack rehearsal(`pnpm infra:rehearsal:full-stack`)이 확인한다.
Web BFF event의 Loki ingest와 장애 중 BFF 경로 응답은 지금 자동 검사가 없다([Web 운영 관측 runbook의 Local 확인](./runbooks/web-bff.md#local-확인)).

## Alert rule / Slack delivery

Prometheus rule은 Alertmanager로 route된다. Local Alertmanager는 기본적으로 no-op receiver로 기동하며, Slack delivery는 ignored local env에 webhook을 넣고 명시적으로 켠 경우에만 활성화된다. 운영 Alertmanager는 늘 Slack receiver이고 webhook은 관측 secret 파일에서 읽는다.

운영 rule(`prometheus/rules/`의 `retention-`·`background-job-`·`database-`·`host-`·`observability-alerts.yml`과 아래 API rule의 일반 경보
`ApiHigh5xxRate`~`PrismaPoolWaitingHigh` 일곱)의 기준과 대응은
[운영 관측 runbook의 경보 대응](./runbooks/production-stack.md#경보-대응)이 소유한다. 기준을 바꾸면 같은
이름의 promtool 시험(`prometheus/tests/*.test.yml`)도 고친다. 백오피스 운영 처리 요청 rule(`operations-alerts.yml`, label
`channel="operations"`)의 기준과 대응은 [백오피스 단계 배포 runbook의 운영 경보 대응](../release/runbooks/backoffice-stage-deploy.md#운영-경보-대응)이
소유하고 운영 channel로 간다([경보 channel](./alertmanager/README.md#경보-channel)).

API rule(`api-alerts.yml`):

- `ApiHigh5xxRate`
- `ApiP95LatencyHigh`
- `ApiNotReady` — API가 떠 있지만 `/health/ready`가 약 3분 동안 실패만 했다
- `RealtimeOutboxLagHigh`
- `RealtimeListenDisconnected` — instance의 LISTEN 연결이 2분 넘게 끊겨 있다
- `RealtimeBrowserConnectionFailuresHigh` — 10분 창의 브라우저 연결 실패가 10건 이상이고 같은 창에서 발급한 ticket의 절반을 넘는
  상태가 30분 이어졌다. 처음 값이고 운영 한 달 뒤 다시 정한다
- `PrismaPoolWaitingHigh`
- `AuthMailFailureSpike`
- `AuthMailOutboxLagHigh`
- `NotificationMailDeliveryFailing` — 이용 정지·영구정지 고지, 그 이의 결과, 조치 풀림 메일 발송이 1시간 안에 세 번 이상 실패했다
- `AuthPasswordVerifyInFlightHigh`
- `AuthSessionRenewalReuseDetected`
- `AuthCredentialDurabilityFailure`
- `AuthSensitiveMutationThrottleSpike`
- `AuthSignupFinalizationAbuse`
- `ApiLegalReadDegraded` — 공개 법적 문서 읽기가 10분 창에서 DB 대신 memory 묶음으로 답했거나 답하지 못했다. 대응은
  [legal 게시 runbook의 마지막 성공본 확인](../../docs/runbooks/legal-publication.md#마지막-성공본-확인), promtool 시험은
  `prometheus/tests/api-alerts.test.yml`

Loki rule(`loki/rules/ingress-alerts.yml`): `IngressRenderRateLimited` — 한 주소가 렌더 경로 요청 한도
([user host README](../user-host/README.md#렌더-경로-요청-한도))를 넘겨 ingress가 낸 429가 10분 동안 이어진다(warning). 대응은
[ingress 요청 한도 runbook](./runbooks/ingress-rate-limit.md), 식이 렌더 경로 429만 세는지는 Alloy fixture 시험이 Loki에서 평가한다.

Slack smoke rule(`slack-alert-smoke.yml`): `SlackAlertSmokeNonFiring` — non-firing guard. 실제 발송은
`infra/observability/slack/send-alertmanager-smoke.sh`로 수행

Login/session alert의 metric query, 개인정보 금지 경계, 복구 순서는 `docs/runbooks/auth-session.md`를 따른다.

Slack delivery 활성화:

```env
SLACK_ALERTMANAGER_ENABLED=true
SLACK_ALERT_WEBHOOK_URL=<SLACK_INCOMING_WEBHOOK_URL>
SLACK_ALERT_CHANNEL=#dormduri-alerts-test
```

실제 webhook URL은 `infra/observability/.env.observability`에만 둔다. `infra/observability/.env.observability.example`, Alertmanager example, 문서, PR/이슈에는 secret 값을 남기지 않는다. 자세한 절차는 `infra/observability/runbooks/slack-delivery.md`와 `infra/observability/runbooks/observability-alert-delivery.md`를 따른다.

Slack payload는 `alertname`, `service`, `env`, `severity`, bounded summary, runbook만 포함한다. userId/email/threadId/raw body/RRPD payload는 금지한다. 금지 항목 전체(token·cookie·raw path·stack trace 포함)는 [Slack alert payload](./slack/slack-alert-payload.md)가 소유한다.

## Resource guidance

- 2GB 최소형: API 운영은 가능하지만 Grafana/Loki/Prometheus/Alloy 상시 동시 실행은 여유가 적다. 필요 시 stack을 local/별도 ops host에서만 실행한다.
- 4GB 관측 포함형: `infra/observability/compose.resources.yml`의 production/rehearsal 공통 container limit을 적용한다.
- Auth password capacity 절차는 `docs/runbooks/observability/auth-password-capacity-rehearsal-runbook.md`를 따른다.

## 정리

```bash
cd infra/observability
docker compose --env-file .env.observability -f compose.base.yml down

# volume까지 제거할 때만 사용
docker compose --env-file .env.observability -f compose.base.yml down -v
```
