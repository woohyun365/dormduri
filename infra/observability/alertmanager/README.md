# Alertmanager configuration

이 디렉터리는 Prometheus alert를 Alertmanager로 받아 Slack Incoming Webhook으로 전달하는 설정을 소유한다.
API application code는 Slack bot token이나 webhook secret을 직접 보유하지 않는다.

## Files

| File                             | Purpose                                                                                                                     |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `render-alertmanager-config.sh`  | `.env.observability` 값을 읽어 runtime config를 `/tmp/alertmanager/alertmanager.yml`로 렌더링한 뒤 Alertmanager를 실행한다. |
| `alertmanager.yml.template`      | Slack receiver가 활성화된 실제 delivery template.                                                                           |
| `alertmanager.noop.yml.template` | webhook이 없거나 `SLACK_ALERTMANAGER_ENABLED=false`일 때 쓰는 no-op receiver config.                                        |
| `alertmanager.yml.example`       | secret 없는 committed example. 실제 webhook URL을 넣지 않는다.                                                              |
| `templates/slack.tmpl`           | Slack message title/body template. 운영과 local이 함께 쓴다.                                                                |
| `alertmanager.production.yml`    | 운영 설정. 운영 설정 image에 들어가고 webhook URL을 `api_url_file`(관측 secret 파일)로 읽는다. 저장소에 URL이 없다.         |

## 경보 channel

| Route                                         | Receiver                      | 받는 경보                                                                                                                  |
| --------------------------------------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `channel="operations"`, `HighRiskReportAdded` | `slack-operations-no-resolve` | 고위험 신고 새로 접수. 해소 알림을 보내지 않는다                                                                           |
| `channel="operations"`                        | `slack-operations`            | 백오피스 운영 처리 요청(신고·문의 대기, 미검토 고위험 신고). 해소 알림을 보내고, 풀린 뒤 다시 생기면 30초 안에 다시 보낸다 |
| `severity` critical·warning·info              | 장애 receiver 셋              | 장애·보안 경보. critical만 `<!channel>`을 붙인다                                                                           |

운영 receiver는 운영 webhook(local `SLACK_OPERATIONS_WEBHOOK_URL`, 운영 관측 묶음의 선택 key 같은 이름, 파일
`slack-operations-webhook-url`)을 읽는다. 값이 없으면 장애 webhook을 그대로 써 운영 경보도 장애 channel로 간다. 두 route와 전달
순서는 `scripts/production/alertmanager-render.mjs`가 실제 Alertmanager로 확인하고, 경보 대응은
[백오피스 단계 배포 runbook의 운영 경보 대응](../../release/runbooks/backoffice-stage-deploy.md#운영-경보-대응)이 소유한다.

## Secret policy

- 실제 webhook URL은 local은 `infra/observability/.env.observability`, 운영은 Secrets Manager 관측 묶음에만 둔다.
- `.env.observability`는 git ignore 대상이다.
- `alertmanager.yml.example`과 `.env.observability.example`에는 실제 webhook URL을 넣지 않는다.
- Slack payload에는 userId, email, threadId, messageId, raw request body, RRPD payload를 포함하지 않는다.

## Local delivery enablement

```env
SLACK_ALERTMANAGER_ENABLED=true
SLACK_ALERT_WEBHOOK_URL=<SLACK_INCOMING_WEBHOOK_URL>
SLACK_ALERT_CHANNEL=#dormduri-alerts-test
# 선택: 비우면 운영 경보도 위 webhook으로 간다.
SLACK_OPERATIONS_WEBHOOK_URL=
SLACK_OPERATIONS_CHANNEL=#dormduri-operations
```

webhook이 없거나 disabled이면 Alertmanager는 no-op receiver로 기동한다. 이 상태에서도 Prometheus → Alertmanager route와 config validation은 가능하지만 Slack delivery evidence는 남길 수 없다.
