# Operations response

## 책임

이 문서는 운영 대응의 계층 구조(감지 → 알림 → 판단·조치 → 기록, 긴급·인프라 대응)와 계층마다 맡는 도구·자리, domain 운영 사건이
어느 계층에 닿는지를 소유한다(#280). 계층 안의 규칙과 절차는 각 owner가 소유한다.

- 수집 범위·개인정보·접근·보존·fail-open 불변 조건: [운영 관측 정책](../../policies/operational-observability.md)
- 관측 도구 선택과 데이터 흐름: [Observability topology](./observability-topology.md)
- 경보 rule·Slack 전달과 payload 금지 항목: [관측 설정 README](../../../infra/observability/README.md#alert-rule--slack-delivery),
  [Slack alert payload](../../../infra/observability/slack/slack-alert-payload.md)
- 운영자 계정·권한·접속기록: [운영자 접근 정책](../../policies/operator-access.md), [백오피스 API README](../../../apps/backoffice-api/README.md)
- 신고·제재와 문의 운영 규칙: [신고/제재 운영 정책](../../policies/incident-enforcement.md),
  [고객 지원 정책](../../policies/support-communication.md)
- 경보마다의 대응 절차: [운영 관측 runbook](../../../infra/observability/runbooks/production-stack.md#경보-대응),
  [백오피스 단계 배포 runbook](../../../infra/release/runbooks/backoffice-stage-deploy.md#경보-대응),
  [Auth session runbook](../../runbooks/auth-session.md)

## 흐름

```text
1. 감지        Prometheus·Loki rule, health, RDS CloudWatch 경보, 외부 가용성 경보
      ↓
2. 알림        Prometheus·Loki rule → Alertmanager → Slack (진입 신호. 판단 화면이 아님), Grafana 조회
               RDS 지표·외부 가용성 → CloudWatch alarm → SNS → email (관측 stack을 지나지 않음)
      ↓
3. 판단        백오피스(Web BFF → API): 대상 상태를 권한 안에서 본다
      ↓
4. 조치        백오피스 API command: 행동과 감사 행을 한 transaction에서 쓴다
               (여러 domain을 묶으면 감사 행 → domain 함수 → 다른 domain writer)
      ↓
5. 기록        백오피스 감사(AdminAuditEvent), 사용자 domain table의 감사 사건 참조

긴급·인프라    runbook, SSM 접속·compose, RDS console·CloudWatch, 백업·복원 (백오피스 밖)
```

## 계층별 책임

| 계층        | 맡는 것                                                                 | 자리                                                                                                                                                                                                                                                                                                                                                                                                          | 맡지 않는 것                                       |
| ----------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| 감지        | 이상 징후와 처리 대기를 수로 잡는다(지표·log·health)                    | `infra/observability/prometheus/rules/`, `infra/observability/loki/rules/`, RDS CloudWatch 경보, 외부 가용성 경보                                                                                                                                                                                                                                                                                             | 개별 사용자·대상 식별                              |
| 알림        | "봐야 할 일이 생겼다"는 신호를 사람에게 보낸다                          | Alertmanager → Slack channel 둘(장애·보안, 백오피스 운영 처리 요청), Grafana dashboard, RDS·외부 가용성은 CloudWatch alarm → SNS → email([Observability topology](./observability-topology.md))                                                                                                                                                                                                               | 판단·조치, 원문 전달                               |
| 판단·조치   | 운영자가 정책에 따라 대상 상태를 보고 domain command를 실행한다         | 백오피스 Web BFF와 API, 두 API가 함께 쓰는 domain data-access library([BE 결정](../decisions/be.md#bedomainowner-unitbackoffice))                                                                                                                                                                                                                                                                             | 인프라 장애 복구, Loki·Prometheus 원본 query proxy |
| 기록        | 누가·언제·무엇을·왜 했는지 남긴다                                       | `AdminAuditEvent`(행동과 같은 transaction, 감사가 실패하면 행동도 rollback, `OA-R7`), 개인정보가 든 대상 열람은 대상 종류·id·업무 목적 code의 `TARGET_VIEW` 행과 1시간에 서로 다른 대상 30건을 넘는 대량 열람 경보(`OA-R12`), RRPD 열람은 관리자 감사와 사용자 DB의 `RetentionAccessLog`에 대상마다 짝으로, 보존 걸기·풀기의 결정과 반영은 관리자 감사에(`OA-R11`), 사용자 domain table에는 감사 사건 id 값만 | 운영자 계정 id·이름을 사용자 domain table에 둠     |
| 긴급·인프라 | host·container·DB·관측 stack·secret·배포 장애를 infra 권한으로 처리한다 | runbook, SSM port forwarding·session, RDS console, CloudWatch, 백업·복원                                                                                                                                                                                                                                                                                                                                      | 앱 안 domain 조치                                  |

Slack·Grafana·Alertmanager와 CloudWatch alarm·SNS email은 감지와 알림 계층이다. email 경로는 관측 stack이 멈춰도 남는 알림이다. Slack 메시지는 고정 문구·고정 label의 진입 신호이고, 무엇을 할지는 백오피스나 runbook에서
정한다. 백오피스는 판단·조치·기록 계층이고, 처리 대기 수 같은 집계만 지표로 내며 경보를 직접 보내지 않는다(백오피스 API가 Slack webhook을 직접 부르지 않음).
관측 stack이 멈춰도 사용자 요청과 백오피스 조치는 계속된다(fail-open, [운영 관측 정책](../../policies/operational-observability.md)).

## 백오피스 조치와 runbook 조치

백오피스에서 처리하는 것(정책 판단이 필요한 domain 조치):

- 운영자 계정 초대·비활성화, 역할 부여 요청·승인, 감사 기록 조회와 월 점검(지금 있음)
- 공개 법적 문서의 초안·게시·철회 승인(지금 있음)
- 공지의 작성·예약·게시·수정·내림(지금 있음, [공지 게시 runbook](../../runbooks/notice-publication.md))
- 회원 문의의 답변·해결·닫기(지금 있음, [백오피스 Web](../../../apps/backoffice-web/README.md#10-문의))
- FAQ의 작성·게시·수정·내림(지금 있음, [FAQ 고치기](../../../infra/release/runbooks/backoffice-stage-deploy.md#faq-고치기))
- 보존 정보(RRPD)의 대상 찾기, 열람 요청·승인, 승인마다 한 번 열기, 보존 걸기·풀기와 1년 검토의 요청·승인(지금 있음,
  [열람·보존 runbook](../../runbooks/rrpd-disclosure.md))
- 회원 찾기·상세(지금 있음, [백오피스 Web](../../../apps/backoffice-web/README.md#13-회원))
- 신고 목록·상세·결정: 제재, 글 가림, 프로필 피드백(지금 있음, [백오피스 API README](../../../apps/backoffice-api/README.md#15-신고-검토와-결정))
- 신고 없는 제재, 제재의 취소·변경, 가린 글의 복원(지금 있음, [백오피스 Web](../../../apps/backoffice-web/README.md#16-제재-이력))
- 조치에 대한 이의의 결정: 유지·철회·변경, 이메일로 온 이의 적기(지금 있음, [백오피스 Web](../../../apps/backoffice-web/README.md#17-이의))

모든 조치는 백오피스 API command가 행동과 감사 행을 한 transaction에서 쓴다(감사가 실패하면 행동도 rollback, `OA-R7`). 여러 domain을
묶는 조치는 그 transaction에서 감사 행을 먼저 쓰고 domain 함수와 다른 domain writer를 부른다. domain 함수는 감사 사건 id를 actor로 받고,
사용자 domain table에는 그 값만 남긴다.

runbook·infra 권한으로 처리하는 것(백오피스가 해결하지 않음):

- host·container·memory·disk, ingress·TLS, 관측 stack 장애([운영 관측 runbook](../../../infra/observability/runbooks/production-stack.md))
- 배포 실패와 rollback, DB migration 되돌림([Release rollback](../../../infra/release/runbooks/release-rollback.md))
- RDS CPU·IOPS·저장 공간·연결 수, 백업·PITR·복원 시험([Backup restore](../../../infra/database/runbooks/backup-restore.md))
- Slack webhook·관측 secret 교체([Slack alert setup](../../../infra/observability/runbooks/slack-delivery.md#2-secret-주입),
  [Slack alert troubleshooting](../../../infra/observability/runbooks/observability-alert-delivery.md))
- 백오피스 내림과 host 교체([백오피스 단계 배포 runbook 비상 절차](../../../infra/release/runbooks/backoffice-stage-deploy.md#비상-절차)),
  break-glass([같은 runbook Break-glass](../../../infra/release/runbooks/backoffice-stage-deploy.md#break-glass))
- 보존 key·archive 실패처럼 앱이 스스로 끝내지 못하는 background 작업 복구([열람·보존 runbook](../../runbooks/rrpd-disclosure.md#5-key-관리))

## domain 사건 × 계층

"없음"은 지금 그 계층의 자리가 없다는 뜻이다. 자리를 만드는 변경이 이 표의 행을 고친다. 경보는 Prometheus·Loki rule 전체를 행에 배정하고
(울리지 않는 smoke guard `SlackAlertSmokeNonFiring`만 뺀다), 경보마다의 심각도와 먼저 볼 것은 rule의 `runbook` annotation이 가리키는
runbook 경보 대응 표가 소유한다.

| 사건                             | 감지                                                                                                                                                                                                                                                                                                                                             | 알림                                    | 판단·조치                                                                                    | 기록                                    | 긴급·인프라                                                                                                     |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------- | -------------------------------------------------------------------------------------------- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 문의 대기                        | `SupportTicketWaitExceeded`(운영자 답을 24시간 넘게 기다림), `SupportPrivacyRequestDueSoon`(개인정보 요청 기한이 3일 안으로 남음)                                                                                                                                                                                                                | Slack 운영 channel                      | 백오피스 문의 화면(조회·답변·해결·닫기)                                                      | 사용자 API 문의 기록, `AdminAuditEvent` | —                                                                                                               |
| 문의 메일 발송 실패              | `NotificationMailDeliveryFailing`(문의 답변·해결 메일이 1시간 안에 세 번 이상 실패하거나 시도를 다 씀), `notification_mail_dispatcher` 작업 경보(아래 background 작업 행)                                                                                                                                                                        | Slack                                   | 없음(약 두 시간 동안 스스로 다시 시도하고 알림함의 알림은 남음)                              | 발송 결과 지표, 사용자 API log          | Auth session runbook의 메일 발송 절                                                                             |
| 신고 접수·고위험                 | 백오피스 API가 1분마다 검토하지 않은 신고 수와 기다린 시간을 집계: `HighRiskReportUnreviewed`·`HighRiskReportAdded`·`HighRiskReportWaitExceeded`(고위험), `ReportCaseWaitExceeded`(등급 무관)                                                                                                                                                    | Slack 운영 channel                      | 백오피스 신고 목록·상세·결정                                                                 | 사용자 API 신고 기록                    | —                                                                                                               |
| 제재·이의                        | 없음                                                                                                                                                                                                                                                                                                                                             | 없음                                    | 백오피스 신고 결정과 제재 이력, 조치의 이의는 이의 화면, 신고 결과의 이의는 문의 화면        | 사용자 API 제재 기록                    | —                                                                                                               |
| 보존(retention) 실패             | `RetentionKeyUnavailable`·`RetentionRetryExhausted`·`RetentionArchiveManualReviewPending`·`RetentionTaskOverdue`·`RetentionWithdrawalAnchorOverdue`·`RetentionClockNotStarted`(만든 지 1년이 넘도록 닫히지 않은 문의)·`RetentionReportNeverClosed`(만든 지 3년이 넘도록 끝나지 않은 신고), `retention_sweep` 작업 경보(아래 background 작업 행)  | Slack                                   | 없음                                                                                         | `ArchiveJob`·보존 작업 기록             | 운영 관측 runbook 경보 대응, key·archive 복구                                                                   |
| 보존 걸기·풀기와 열람 기록       | `RetentionHoldReviewOverdue`(1년 검토 기한이 지난 보존), `RetentionHoldExecutionPending`(승인된 보존 요청이 30분 넘게 반영되지 않음), `RetentionDisclosureRecordsMissing`·`RetentionDisclosureRecordsStalled`(거부된 열람의 기록이 빠지거나 확인이 멈춤)                                                                                         | Slack                                   | 백오피스 보존 목록(계속 보존·풀기 요청과 승인). 반영과 기록 채우기는 10분마다 스스로 다시 함 | `AdminAuditEvent`, `RetentionAccessLog` | [열람·보존 runbook](../../runbooks/rrpd-disclosure.md#경보)                                                     |
| 실시간 연결·dispatcher 지연      | `RealtimeListenDisconnected`(다른 instance 알림을 받는 LISTEN 연결 끊김), `RealtimeBrowserConnectionFailuresHigh`(브라우저가 알린 연결 실패. 공개 socket 경로가 닫힌 동안은 신호가 없음), `RealtimeOutboxLagHigh`(실시간 outbox. 채팅이 닫힌 동안은 알림 dispatcher의 신호만 있음), `notification_dispatcher` 작업 경보(아래 background 작업 행) | Slack                                   | 없음                                                                                         | —                                       | 운영 관측 runbook 경보 대응, API 재시작·rollback                                                                |
| auth 정리·보안 사건              | `Auth*` 경보(보안 사건). auth 정리는 `retention_sweep`의 파기 task라 그 지연·반복 실패는 보존 행과 background 작업 행 경보가 `task` label로 잡는다                                                                                                                                                                                               | Slack                                   | 없음                                                                                         | 사용자 API 보안 사건, 파기 기록         | Auth session runbook, 정리 지연·실패는 운영 관측 runbook 경보 대응                                              |
| background 작업 정체·반복 실패   | `BackgroundJobStalled`·`BackgroundJobRepeatedFailures`·`BackgroundJobTaskRepeatedFailures`(`exported_job`: `lifecycle_sweep`·`retention_sweep`·`database_table_stats`·`auth_mail_dispatcher`·`notification_dispatcher`·`notification_mail_dispatcher`. 채팅이 닫힌 동안 등록하지 않는 `chat_realtime_dispatcher`는 대상이 아님)                  | Slack                                   | 없음                                                                                         | —                                       | 운영 관측 runbook 경보 대응, [background-jobs README](../../../apps/api/src/platform/background-jobs/README.md) |
| 백오피스 보안                    | `BackofficeRecoveryLogin`·`BackofficeBootstrapOwnerUsed`·`BackofficeOutOfBandOwnerAction`·`BackofficeOutOfBandOwnerActionJobStale`·`BackofficePasswordResetIssued`·`BackofficeAuditWriteFailed`·`BackofficeRoleChanged`·`BackofficeSelfApproval`·`BackofficePermissionDeniedBurst`·`BackofficeBulkTargetView`·`BackofficeAccountLocked`          | Slack                                   | 백오피스 감사 기록 조회, 계정 비활성화·역할 회수, 비밀번호 변경·재설정 code                  | `AdminAuditEvent`                       | 백오피스 내림, 앱 밖 owner 명령, break-glass                                                                    |
| 백오피스 가용성·관리자 기록 정리 | `BackofficeNotReady`·`BackofficeApiMetricsDown`·`BackofficeTelemetryAbsent`·`BackofficeHost*`·`BackofficeRetention*`, 끝난 정지 풀기와 임시조치 글 삭제의 멈춤 `BackofficeSuspensionEndStale`·`BackofficeContentDeletionStale`                                                                                                                   | Slack                                   | 없음                                                                                         | —                                       | 백오피스 단계 배포 runbook 경보 대응, rollback·백오피스 내림                                                    |
| API·Web 장애와 성능              | `ApiHigh5xxRate`·`ApiP95LatencyHigh`·`PrismaPoolWaitingHigh`·`ApiLegalReadDegraded`·`ApiNotReady`·`ApiMetricsTargetDown`, `IngressRenderRateLimited`·`WebBffFailureRateHigh`, 외부 가용성                                                                                                                                                        | Slack, Grafana. 외부 가용성은 SNS email | 없음                                                                                         | —                                       | 운영 관측 runbook, Release rollback                                                                             |
| user host·DB·관측 stack          | `Host*`·`DatabaseTableDeadTuplesHigh`·`ObservabilityTargetDown`·`AlertmanagerNotificationsFailing`·`PrometheusAlertmanagerUnreachable`, RDS CloudWatch                                                                                                                                                                                           | Slack. RDS CloudWatch는 SNS email       | 없음                                                                                         | —                                       | 운영 관측 runbook, Backup restore, RDS console                                                                  |

## 경보 privacy guard

- 알림 계층에는 개인정보, RRPD, 대화·신고·문의 본문, 원본 payload를 보내지 않는다. Slack payload는 `alertname`·`service`·`env`·
  `severity`·고정 summary·runbook 링크뿐이고 금지 항목 전체는 [Slack alert payload](../../../infra/observability/slack/slack-alert-payload.md)가
  소유한다.
- 경보 rule의 summary·description은 고정 문구이고 label은 고정 값이다. 사용자 id·이메일·대상 id·신고 사유·건별 시각을 label이나
  문구에 넣지 않는다. 처리 대기는 수와 가장 오래 기다린 시간 같은 집계로만 보낸다.
- 지표·log label은 low-cardinality 값만 쓴다([관측 설정 README](../../../infra/observability/README.md#label--privacy-policy)).
- 대상의 내용은 백오피스에서 권한과 감사를 거쳐서만 본다. RRPD는 승인을 받아 한 번만 열고, 찾기에 넣은 email과 연 값은 log·감사·오류에
  넣지 않는다. 백오피스는 Loki·Prometheus 원본 query를 대신 실행하지 않는다.

## 뒤에 고칠 자리

| 바뀌는 것                                    | 고치는 자리                                                                         |
| -------------------------------------------- | ----------------------------------------------------------------------------------- |
| 백오피스 신고 queue·제재·이의·회원 화면      | 이 문서 판단·조치 칸과 [백오피스 조치](#백오피스-조치와-runbook-조치) 목록          |
| 운영자가 Grafana 화면으로 넘어가는 제한 링크 | [Observability topology](./observability-topology.md#product-data와-운영-관측-분리) |

## 다시 볼 조건

새 경보 channel이나 대응 계층(당직 호출 등)이 생길 때, 운영 사건 종류가 늘 때(그 사건을 만드는 변경이 표 행을 더함), 백오피스가 감지·알림
계층의 일을 맡게 될 때.
