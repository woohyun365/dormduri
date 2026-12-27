# Observability production operations

## 목적과 경계

이 문서는 운영 관측 stack(Prometheus, Loki, Alloy, Alertmanager, Grafana)의 runtime 경계와 경보 대응을 소유한다. 운영 stack은
user host의 API 묶음에 들어 있고([user host compose 조각](../../user-host/api/compose.yml)), API 배포 document가 API와 함께
배포·rollback한다. 실제 host에서 확인한 결과(관측 단계 결과, Grafana·Slack 시험, Docker socket 위험 수용)는 API 단계 배포 기록의
관측 component 줄에 적는다([실제 값의 기록 위치](../../release/runbooks/production-release-evidence.md#실제-값의-기록-위치)). 이 문서의 local 검증 결과를
production 증거로 대체하지 않는다. Collector trust boundary의 준비와 결과 형식은 각각
[`collector readiness`](../../release/runbooks/components/observability-collector/readiness.md)와
[`collector evidence`](../../release/runbooks/components/observability-collector/evidence.md)가 소유한다. 장애·전환 절차는
[`collector incident`](./observability-collector.md)를 따른다.

Canonical machine-readable contract는 `infra/observability/production-operations.json`이다. 조각의 구조 규칙(mount·user·network·
port·secret 파일)은 `infra/user-host/scripts/compose-contract.mjs`, 운영 계약과의 대조는 `pnpm observability:check:production`이
확인한다.

## User host 배치

| 항목         | 값                                                                                                                                                                                                                                                                                  |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Image        | upstream 다섯은 `infra/observability/compose.base.yml`의 pin(`infra/tooling/image-inventory.json`)과 같은 digest. 수신 gateway는 inventory `user-host-obs-gateway`(nginx) pin                                                                                                       |
| 설정         | ECR `dormduri/observability-config`(설정 파일만 담은 `FROM scratch` image, [Dockerfile](../Dockerfile)). document가 `docker create`·`docker cp`로 `/opt/dormduri/observability/config/<digest>/`에 펼치고 각 container가 읽기 전용으로 mount                                        |
| Secret       | `/opt/dormduri/secrets/observability/`의 파일(아래 표). 각 파일은 그것을 읽는 container UID 소유 0400이고 그 container에만 파일 단위로 mount                                                                                                                                        |
| Network      | 관측 network(고정 subnet, 묶음 안). 수신 gateway만 API transit에도 붙는다. Prometheus는 gateway의 관측 network 전용 listener(9482)로 API metrics를 긁고 API transit에 붙지 않는다. 배포로 API가 둘인 동안에는 작업 잠금이 없는 쪽이 404를 답하고 gateway가 다른 쪽으로 넘긴다       |
| 공개 port    | 없음. Prometheus `127.0.0.1:9090`, Alertmanager `127.0.0.1:9093`, Grafana `127.0.0.1:3001`만 host loopback에 bind. 수신 gateway만 9480을 host 모든 주소에 publish하고 백오피스 host 사설 `/32`와 token이 맞는 log push·remote write만 넘긴다. Lightsail 방화벽은 9480을 열지 않는다 |
| 보존         | Prometheus 15일, Loki 30일(compactor), Alertmanager 120h                                                                                                                                                                                                                            |
| Memory limit | Prometheus 256 MiB, Loki 320 MiB, Alloy 160 MiB, Alertmanager 96 MiB, Grafana 320 MiB, 수신 gateway 64 MiB                                                                                                                                                                          |

Secret 파일과 원본:

| 파일                           | 읽는 container(UID) | 원본                                                                                                                                    |
| ------------------------------ | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `api-metrics-bearer-token`     | Prometheus(65534)   | API runtime secret release의 `METRICS_BEARER_TOKEN`(API가 검사하는 같은 값)                                                             |
| `slack-webhook-url`            | Alertmanager(65534) | Secrets Manager 관측 묶음 `SLACK_ALERT_WEBHOOK_URL`                                                                                     |
| `slack-operations-webhook-url` | Alertmanager(65534) | 관측 묶음 선택 key `SLACK_OPERATIONS_WEBHOOK_URL`. 없으면 document가 `SLACK_ALERT_WEBHOOK_URL` 값을 쓴다(운영 경보가 장애 channel로 감) |
| `grafana-admin-password`       | Grafana(472)        | Secrets Manager 관측 묶음 `GRAFANA_ADMIN_PASSWORD`                                                                                      |
| `gateway-access.conf`          | 수신 gateway(101)   | 관측 묶음 선택 key `BACKOFFICE_HOST_PRIVATE_IP`·`BACKOFFICE_INGEST_TOKEN`으로 document가 쓴 nginx include. 두 key가 없으면 모두 거부    |

## 배포·rollback과 fail-open

API 배포 document는 API rollout과 host 안 smoke가 끝난 뒤 관측 단계를 돈다. 순서는 설정 image 받기·펼치기 → 관측 secret 파일
쓰기 → upstream 관측 image 받기 → 관측 다섯과 수신 gateway 다시 만들기(`--wait`, 120초)다. 이 단계의 실패는 API 결과를 바꾸지 않는다(fail-open).
성공한 `deploy`·`rollback`의 host `RESULT` 줄에 있는 `observability` 값이 결과다. 다른 결과 줄(rollout 전 실패·되돌림·
`maintenance`)은 관측 단계에 닿지 않아 관측을 바꾸지 않는다. 관측 단계는 API `current` 갱신 뒤 같은 SSM step(상한 900초) 안에서
돌므로, network를 쓰는 호출(설정 image·upstream image 받기, 관측 secret 꺼내기, 다시 만들기)은 step 시작부터 840초 안에 끝나게
끊고 남은 시간이 30초 미만이면 건너뛴다(`observability=failed`). 그래야 step이 끊겨 결과 줄 없이 끝나지 않는다.

| `observability` | 뜻                                                                                         | 할 일                                                                                                         |
| --------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| `ok`            | 설정·secret을 쓰고 다섯이 healthy                                                          | 단계 기록의 관측 줄에 옮겨 적고 Grafana·Slack 시험을 한다                                                     |
| `failed`        | 설정 받기·펼치기, secret 쓰기, image 받기, 다섯 기동 중 하나가 실패하거나 시간 상한에 걸림 | host 안 document log(root만 읽음)의 `observability` 줄에서 실패 단계를 보고 고친 뒤 같은 묶음을 다시 배포한다 |

- 설정 digest는 API 묶음 release 기록에 들어간다. `rollback`은 직전 묶음의 설정 digest로 관측 설정을 되돌린다. 예외는 수신
  gateway(`obs-gateway`)를 처음 들인 묶음의 바로 앞 묶음으로 되돌릴 때다. 그 묶음의 compose 조각과 설정 image에는 gateway가
  없어 관측 단계가 실패하므로 API만 되돌아가고, 관측은 지금 구성(Prometheus가 gateway로 API를 긁음)으로 남으며 결과는
  `observability=failed`다. 관측까지 되돌려야 하면 gateway 변경을 revert한 묶음을 새로 배포한다.
- `maintenance`는 API만 내리고 관측 stack은 그대로 둔다.
- 설정 디렉터리는 지금·직전 묶음의 digest와 관측 container가 쓰고 있을 수 있는 digest(api state의 `observability` 파일)만
  남기고 정리한다. 다시 만들기가 실패하면 container가 어느 설정으로 다시 만들어졌는지 모르므로 이전 설정과 새 설정을 모두
  남기고, 다음 성공에서 새 설정 하나로 줄인다.

## Operator 접근

Grafana·Prometheus·Alertmanager에는 공개 경로가 없다. Owner가 관측 permission set의 Identity Center 단기 credential로 SSM
port forwarding을 연다. 이 permission set은 user host(tag `dormduri-deploy-target=user-app`)에 관측 session document
셋으로만 session을 시작한다. Document는 host loopback port 하나씩을 고정하고 port를 매개변수로 받지 않는다:
`dormduri-obs-grafana`(3001), `dormduri-obs-prometheus`(9090), `dormduri-obs-alertmanager`(9093). 기본 shell, DB
포워딩(`AWS-StartPortForwardingSessionToRemoteHost`), 다른 port, 백오피스 host는 거부된다. 관리 permission set으로 열지
않는다. 정책 원본은 [`infra/aws/ssm/`](../../aws/ssm/)의 document 셋과
[`infra/aws/iam/observability-forward.permissions.json`](../../aws/iam/observability-forward.permissions.json)이고
`infra/aws/scripts/policy-templates.test.mjs`가 고정한다. Prometheus와 Alertmanager에는 로그인이 없어 이 permission set이 곧
접근 권한이다(Prometheus는 remote write를 받고 Alertmanager는 silence를 만들 수 있다).

```bash
aws ssm start-session --target <managed-node-id> \
  --document-name dormduri-obs-grafana \
  --parameters 'localPortNumber=3001'
```

그 뒤 `http://127.0.0.1:3001`에서 Grafana에 `dormduri-operator`와 관측 묶음의 password로 들어간다. Grafana는 이 password를
`grafana-data` volume을 처음 만들 때만 쓴다(Grafana `admin_password`는 첫 기동 값). 관측 묶음의 값을 바꾼 뒤에는 Grafana 화면의
profile에서 같은 값으로 바꾼다. Prometheus는 `dormduri-obs-prometheus`와 `localPortNumber=9090`, Alertmanager는
`dormduri-obs-alertmanager`와 `localPortNumber=9093`으로 같은 방식이다. 주소창은
`127.0.0.1`을 쓰고 백오피스 전용 browser profile에서 열지 않는다(`localhost`로 열면 port를 가리지 않는 백오피스 session
cookie가 같이 간다). Node ID와 화면의 식별자는 기록에 쓰지 않는다
([식별자 규칙](../../README.md#식별자-규칙)). Grafana anonymous access와 self sign-up은 꺼져 있다. Prometheus와
Loki API에는 application-level 인증이 없으므로 public reverse proxy를 두지 않는다.

정책 원본을 바꾸면 Owner가 관리 permission set으로 AWS에 다시 적용한다. Document는 바꾼 원본으로 새 version을 만들어 기본
version으로 정한 뒤 AWS document hash가 원본 파일 sha256과 같은지 보고, inline 정책은 원본(`<ACCOUNT_ID>`만 채움)을 다시 넣고
provisioning한 뒤 저장된 정책이 원본과 같은지 본다. Console에서 따로 고치지 않는다. 월 1회
[날짜 snapshot 재확인](../../../docs/README.md#날짜-snapshot-재확인) 때도 Owner가 document 셋의 기본 version hash와 저장된
inline 정책을 원본과 대조하고, 다르면 원본으로 다시 맞춘다. 바꾼 날과 내용(식별자 없이)은 이슈 댓글로 남긴다.

## 수집과 가림

- Alloy는 compose project `dormduri-web`의 service `api|ingress|web` stdout만 받는다.
- log 처리는 [`pipeline.alloy`](../alloy/pipeline.alloy)가 소유한다. ingress 접속 log는 IPv4 /24·IPv6 /48
  IP, query string과 경로 속 식별자(숫자뿐인 조각, 24자 이상 영숫자 token, `@`·percent 부호화·nginx byte 표기가 든 조각, JWT
  형태 token)를 `:id`로 바꾼 경로, user agent·상태·시각, 형식이 맞는 request id만 남기고 referer는 버린다. 다른 ingress 줄(해석하지
  못한 요청 줄 포함)은 요청 문맥·요청 줄·query string·URL 칸을 지운다. 모든 service 행은 원본 IP pattern을 한 번 더 가린다
  ([OO-R1](../../../docs/policies/operational-observability.md)).
- Loki label은 `service`·`env`·`container`·`level`만이다(Loki가 `service`에서 `service_name`을 더한다).
- host 지표는 Alloy `prometheus.exporter.unix`가 host `/`·`/proc`·`/sys`를 읽기 전용으로 읽어 내고 Prometheus job `host`가 긁는다.
- `pnpm infra:check:runtime`이 실제 Alloy·Loki로 fixture 행의 가림을, 실제 Alertmanager로 Slack payload를 확인한다.

## Health와 장애 격리

| Service      | readiness owner                                                                           | 제품 요청 의존성 |
| ------------ | ----------------------------------------------------------------------------------------- | ---------------- |
| Prometheus   | container healthcheck `/-/ready`                                                          | 없음, fail-open  |
| Loki         | running 상태(image에 probe 도구 없음) + Prometheus target `up`(`ObservabilityTargetDown`) | 없음, fail-open  |
| Alloy        | running 상태(image에 probe 도구 없음) + Prometheus target `up`(`ObservabilityTargetDown`) | 없음, fail-open  |
| Alertmanager | container healthcheck `/-/ready`                                                          | 없음, fail-open  |
| Grafana      | container healthcheck `/api/health`                                                       | 없음, fail-open  |

API·Web·ingress는 관측 service에 의존하지 않는다(`depends_on` 없음). 관측 component 장애가 API/Web readiness를 실패시키거나 사용자
요청을 막아서는 안 된다. local은 `pnpm infra:rehearsal:full-stack`이 component를 하나씩 멈추는 동안 API `/health`와 Web root
응답을 확인한다([full-stack rehearsal](../../rehearsal/runbooks/full-stack.md)).

## 경보 대응

경보는 Prometheus → Alertmanager → Slack channel 하나다. critical은 channel mention을 붙인다. Slack 본문은 닫힌 label 값과 rule의
고정 문구(summary·runbook)만 담는다([payload 형식](../slack/slack-alert-payload.md)). RDS instance 지표는 이 경로가
아니라 CloudWatch alarm → SNS email이다([RDS 경보](../../aws/rds-setup-checklist.md#alarms)).

| 경보                                                                                       | 심각도             | 먼저 볼 것                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------ | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `RetentionKeyUnavailable`·`RetentionRetryExhausted`·`RetentionWithdrawalAnchorOverdue`     | critical           | Grafana retention dashboard와 API log(`service="api"`). anchor 경보는 정상 탈퇴 anchor가 탈퇴 5일을 넘긴 것이다. 처리는 [retention README](../../../apps/api/src/compliance/retention/README.md)                                                                                                                                   |
| `RetentionArchiveManualReviewPending`·`RetentionTaskOverdue`                               | warning            | 같은 dashboard의 Retention backlog와 Sweep task health(`task` label의 기한 지남 나이). `BackgroundJobTaskRepeatedFailures`가 함께 오지 않았으면 실패가 아니라 적체다. 처리는 retention README                                                                                                                                      |
| `RetentionClockNotStarted`                                                                 | warning            | 만든 지 1년이 지나도록 닫히지 않은 문의가 있다. 종결 시각이 없어 파기 기한이 오지 않는다. `target` label이 문의 파기 작업(일반·신고 계열)이다. 백오피스 문의 queue에서 오래 기다린 문의를 답하고 해결하거나 닫는다                                                                                                                 |
| `RetentionReportNeverClosed`                                                               | warning            | 만든 지 3년이 지나도록 끝나지 않은 신고가 있다. 끝나지 않은 신고는 파기에서 빠지므로 기한이 지나도 남는다. 백오피스 신고 목록에서 오래 기다린 신고를 결정해 끝낸다                                                                                                                                                                 |
| `RetentionHoldReviewOverdue`                                                               | warning            | 1년 검토 기한이 지난 보존이 있다. 백오피스 `보존 목록`의 검토 필요에서 계속 보존이나 풀기를 요청한다. 절차는 [열람·보존 runbook](../../../docs/runbooks/rrpd-disclosure.md#보존-걸기검토풀기)                                                                                                                                      |
| `RetentionHoldExecutionPending`                                                            | warning            | 승인된 보존 요청이 30분 넘게 반영되지 않았거나 10분마다 도는 실행 작업이 1시간 넘게 멈췄다. 백오피스 API log(`backoffice_retention_hold_*`, 오류 종류만)와 열람 DB 연결을 본다. 처리는 같은 runbook의 [경보](../../../docs/runbooks/rrpd-disclosure.md#경보)                                                                       |
| `RetentionDisclosureRecordsMissing`·`RetentionDisclosureRecordsStalled`                    | warning            | 거부된 열람의 기록이 30분 넘게 빠졌거나 그 확인이 1시간 넘게 성공하지 않았다. 백오피스 API의 열람 DB 연결과 권한을 본다. 처리는 같은 runbook의 [경보](../../../docs/runbooks/rrpd-disclosure.md#경보)                                                                                                                              |
| `BackgroundJobStalled`·`BackgroundJobRepeatedFailures`·`BackgroundJobTaskRepeatedFailures` | warning            | `exported_job` label의 정리 작업(수집 뒤 이름, scrape job은 `api`)과 `task` label의 작업, API log. 작업 하나를 멈추는 설정과 주기·의미는 [background-jobs README](../../../apps/api/src/platform/background-jobs/README.md)                                                                                                        |
| `DatabaseTableDeadTuplesHigh`                                                              | warning            | `table` label의 dead tuple 비율·수(비율 20%·수 50 초과가 24시간)와 autovacuum 시각. RDS Database Insights에서 vacuum 진행을 본다                                                                                                                                                                                                   |
| `HostDiskUsageHigh`·`HostDiskUsageCritical`·`HostInodeUsage*`                              | warning / critical | Grafana host 지표. Docker image·json-file log·관측 volume 증가를 보고, 보존 기간을 줄이기 전에 Owner와 정한다                                                                                                                                                                                                                      |
| `HostRootFilesystemMetricsMissing`                                                         | warning            | root filesystem(`mountpoint="/"`) 지표가 없어 disk·inode 경보가 꺼진 상태. Alloy의 host `/` mount와 fs type을 본다                                                                                                                                                                                                                 |
| `HostMemoryAvailableLow`                                                                   | critical           | container별 memory(Grafana)와 limit. API 응답이 늦으면 API 단계 runbook의 rollback을 먼저 본다                                                                                                                                                                                                                                     |
| `ApiMetricsTargetDown`                                                                     | critical           | API readiness, 수신 gateway 상태(Prometheus가 gateway를 거쳐 긁음)와 scrape token 파일(document가 API secret release에서 다시 씀). API가 내려갔으면 API 단계 runbook. 작업을 넘긴 뒤 실패한 배포 뒤에는 옛 API가 잠금을 다시 쥘 때까지 90초 남짓 비지만 이 경보(5분)까지는 가지 않는다                                             |
| `ApiNotReady`                                                                              | critical           | API는 떠 있지만 `/health/ready`가 약 3분 동안 503만 답했다. `api_health_readiness_failures_total`의 `reason`이 `DATABASE_*`면 RDS 상태와 연결, `MIGRATION_BASELINE_INCOMPLETE`면 멈춘 migration([실패 처리](../../database/README.md#release-order)), 그 밖이면 API log를 본다                                                     |
| `ApiHigh5xxRate`                                                                           | warning            | Grafana `돔두리 API Overview`의 HTTP 4xx/5xx rate·Exceptions by domain/code·Recent API errors와 API log(`service="api"`). 직전 API 배포 뒤 시작했으면 [API 단계 runbook의 rollback](../../release/runbooks/api-stage-deploy.md#재배포-rollback-api-내림)을 먼저 본다                                                               |
| `ApiP95LatencyHigh`                                                                        | warning            | 같은 dashboard의 HTTP p95 latency·in-flight. `PrismaPoolWaitingHigh`·`HostMemoryAvailableLow`가 함께 왔는지 보고, DB 쪽이면 RDS Database Insights를 본다                                                                                                                                                                           |
| `PrismaPoolWaitingHigh`                                                                    | warning            | Grafana `돔두리 API Realtime/Auth/Retention`의 Prisma pool connections·transaction retries. pool 크기와 연결 예산은 [API database README](../../../apps/api/src/platform/database/README.md)와 [Connection budget](../../database/README.md#connection-budget)                                                                     |
| `RealtimeOutboxLagHigh`                                                                    | warning            | 같은 dashboard의 Realtime oldest outbox lag·dispatch batches와 API log. outbox claim·replay는 [chat README](../../../apps/api/src/matching/chat/README.md)                                                                                                                                                                         |
| `RealtimeListenDisconnected`                                                               | critical           | 같은 dashboard의 Realtime LISTEN connection(끊긴 instance와 끊긴 횟수), API log의 `[RealtimeListen]` 줄, RDS 연결 수·failover 순서로 본다. 끊긴 동안 실시간 전달은 늦어지고 알림은 안전망 주기로 간다. 연결 구조는 `apps/api/src/platform/realtime/README.md`                                                                      |
| `RealtimeBrowserConnectionFailuresHigh`                                                    | warning            | 같은 dashboard의 Realtime browser connection failures(이유별 실패와 발급한 ticket), Realtime rejections(`origin`·`rate_limit`이면 서버가 거부한 것이다), ingress 접속 log의 socket 경로 상태 순서로 본다. 거부도 오류도 없으면 학내망·proxy의 WebSocket 차단이다. 알림 목록은 HTTP로 읽으므로 실시간이 막혀도 새로 불러오면 보인다 |
| `ObservabilityTargetDown`·`PrometheusAlertmanagerUnreachable`                              | warning            | 그 관측 container의 상태. 같은 묶음을 다시 배포하면 관측 단계가 다시 띄운다                                                                                                                                                                                                                                                        |
| `AlertmanagerNotificationsFailing`                                                         | warning            | Slack 전달 실패. [alert delivery incident](./observability-alert-delivery.md)                                                                                                                                                                                                                                                      |

백오피스 경보(`Backoffice*`, rule `backoffice-alerts.yml`)는 백오피스 host Alloy가 수신 gateway로 보낸 지표로 울리고 대응은
[백오피스 단계 배포](../../release/runbooks/backoffice-stage-deploy.md#경보-대응)가 소유한다. `ObservabilityTargetDown`은 백오피스 job을 세지
않는다. 수신 gateway가 멈추면 API 지표도 긁지 못해 `ApiMetricsTargetDown`과 `BackofficeTelemetryAbsent`가 함께 온다(gateway 자신은 scrape 대상이 아님).

경보를 끄거나 기준을 바꾸려면 rule 파일과 그 promtool test(`infra/observability/prometheus/tests`)를 같은 PR에서 고친다.

## Retention, volume, host alert

| Volume              | 분류                              | 기본 복구 방식                   |
| ------------------- | --------------------------------- | -------------------------------- |
| `prometheus-data`   | 재생성 가능한 운영 metric         | scrape 재개, 이전 구간 손실 승인 |
| `loki-data`         | 재생성 가능한 운영 log            | ingest 재개, 이전 구간 손실 승인 |
| `alloy-data`        | collector position                | 재생성, 중복/누락 범위 확인      |
| `grafana-data`      | Git provisioning 기반 재생성 가능 | dashboard/datasource 재provision |
| `alertmanager-data` | silence 운영 상태                 | 손실 승인(silence는 다시 건다)   |

Named volume 자체에는 portable quota가 없다. Host disk·inode·memory 경보는 host 지표로 Prometheus가 판정한다(disk·inode 80% warning,
90% critical, 사용 가능 memory 10% 미만 critical, `production-operations.json`). 관측 stack이 멈추면 이 경보도 멈추므로 Lightsail
기본 지표(CPU·network)와 외부 가용성 alarm이 그동안의 바닥이다. Prometheus/Loki operational data는 제품 DB source of truth가 아니다.

## Alloy Docker socket 위험

Alloy는 Docker stdout을 찾기 위해 `/var/run/docker.sock`을 읽기 전용으로 mount하고 host 지표를 위해 host `/`·`/proc`·`/sys`를 읽기
전용으로 mount한다. socket 접근 때문에 관측 다섯 가운데 Alloy만 root(`0:473`)로 돈다(capability는 모두 떨어뜨리고
no-new-privileges, root filesystem 읽기 전용). 수집 대상은 compose project `dormduri-web`의 service `api|ingress|web`으로 제한한다.

`read_only` mount는 파일 mount 변경을 막을 뿐 Docker API 권한을 조회 전용으로 축소하지 않는다. 따라서 immutable image, private
port, resource/capability 제한, service allowlist, fail-open 검증을 compensating control로 사용하고, socket 사용과 위험 수용을 API
단계 배포 기록의 관측 component 줄에 적는다. 백오피스 host Alloy도 같은 이유로 socket을 읽고 root로 돈다. 수집 대상은 compose
project `dormduri-backoffice`의 세 service이고, 그 host에는 Alloy를 긁는 쪽이 없어 HTTP server를 container 안 loopback에만 연다.
위험 수용은 백오피스 단계 배포 기록의 관측 component 줄에 적는다.

다른 신뢰 경계의 workload, multi-tenant host, collector supply-chain risk 또는 security incident가 발생하면 host-level
journald/file tail, Docker logging driver, managed logging 중 하나로 전환한다.

## Local production profile

`observability-production` profile(`infra/observability/compose.*.yml`)은 local에서 운영 설정 조합과 preflight를 rehearsal하는
용도다. 실제 값은 ignored `infra/observability/.env.observability`와 별도 token file에만 둔다.

```bash
pnpm observability:check:production
pnpm infra:compose -- observability-production config
pnpm infra:compose -- observability-production up -d
pnpm infra:compose -- observability-production down
```

Production preflight는 다음 입력을 fail-closed로 검사한다.

- `OBSERVABILITY_ENV=production`
- private runtime network의 `API_METRICS_TARGET`
- 32자 이상의 non-placeholder metrics bearer token file
- default가 아닌 Grafana operator와 16자 이상의 non-placeholder password
- Prometheus 15일, Loki 30일, Alertmanager 5일 retention
- Slack delivery 활성화 시 유효한 Incoming Webhook URL

Local example, `.example`/`.local` token, `host.docker.internal`, 기본 Grafana credential은 production profile에서 허용하지 않는다.
원본 secret은 report나 CI artifact에 기록하지 않는다. 같은 명령이 user host 조각의 관측 다섯도 운영 계약과 대조한다.

## 종료와 cleanup

User host의 관측 container는 API 배포 document만 다시 띄운다. 손으로 `down`하지 않는다(project 전체를 내린다). Volume까지 삭제하는
명령은 운영 데이터 손실 작업이므로 자동 cleanup에 포함하지 않는다. 삭제 전 volume classification과 손실 승인을 확인한다.
