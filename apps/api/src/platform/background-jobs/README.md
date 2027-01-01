# Background job lock and metrics

이 문서는 `apps/api/src/platform/background-jobs`가 소유하는 두 경계를 설명한다. 하나는 API 둘이 함께 떠 있어도 예약 작업(정리 sweep, outbox
dispatcher)을 한쪽만 시작하게 하는 작업 잠금이고, 다른 하나는 그 작업이 멈추거나 계속 실패하는 것을 경보 규칙 하나로 보기 위한 공통
metric이다.

## Public boundary

- `BackgroundJobsModule`: metric definition 등록과 `BackgroundJobMetricsService`·`BackgroundJobLockService` export.
- `BackgroundJobLock`: 작업 owner가 보는 잠금. `join(onAcquired?)`은 켜진 작업이 시작 때 부르고, `canStart()`는 지금 새 실행을 시작해도
  되는지, `track(run)`은 도는 실행을 센다. `canStart`와 `track`은 공통 실행 자리(`runBackgroundJobTick`, sweep gate)가 부른다.
- `BackgroundJobLockSessionModule`: 잠금을 이 instance의 LISTEN 연결에 묶는다. `RealtimeClusterModule`이 그 연결을 연다.
- `listenToProcessSignals(app, jobLock)`: process 종료 signal과 작업 넘기기 signal(`SIGUSR2`)을 등록하는 한 자리. `main.ts`만 부른다.
- `BackgroundJobMetricsService.recordSucceeded(job)`, `recordFailed(job)`: 작업 owner가 예약 실행 결과를 기록한다.
- `recordTaskSucceeded(job, task)`, `recordTaskFailed(job, task)`: 두 정리 sweep이 실행 안 task마다 결과를 기록한다.
  `task`는 code가 정한 task 이름이고, label 값은 domain metric label 규칙이 소문자로 바꾼다(`threadTransitions` →
  `threadtransitions`, `app/lifecycle/sweep-run-metrics.ts`).
- `runBackgroundJobTick(metrics, scope, job, tick)`: interval tick 하나를 실행하고 결과를 기록한다. `scope`는 작업 잠금이거나, 이
  process의 일이라 instance마다 도는 읽기 작업이면 `'every-instance'`다. 잠금을 쥐지 않았으면 tick을 시작하지 않고 기록하지 않는다. 던진 실패는 다시 던져
  호출부의 기존 log가 그대로 남는다. owner가 log를 남기고 이어 간 단계 실패는 `failed`로 돌려 실패 수만 올린다(chat
  realtime의 replay window prune). 일부러 일하지 않은 tick(이미 실행 중, publisher 미연결)은 `skipped`로 돌려 아무것도
  기록하지 않는다.
- `drainBackgroundJob(work, timeoutMs)`: 종료 hook이 실행 중인 예약 작업을 `timeoutMs`까지 기다린다. 작업이 성공하든
  실패하든 상한 안에 끝나면 `true`, 상한이 먼저 오면 `false`이고 작업 자체는 취소하지 않는다. 두 정리 sweep(각 20초),
  table 통계 읽기(5초), 인증 메일 dispatcher(6초)가 쓴다.
- `retryDelayMs(attempts, { baseMs, maxMs, maxDoublings? })`: 실패한 발송을 다시 시도할 때까지의 간격. 두 배씩 늘고 상한에서 멈춘다. 실시간 발송 둘과 알림
  메일 dispatcher가 쓴다. 값은 부르는 owner가 정한다.
- `runWithTimeLimit(operation, { timeoutMs, onTimeout })`: 발송 하나를 한도까지만 기다린다. 한도가 지나면 `onTimeout`의 오류로 끝내고 넘겨준 신호를 끊는다.
  메일 dispatcher 둘이 쓴다. 다시 보낼 길이 없는 메일(비밀번호 변경 알림, 개정 안내)은 신호를 받지 않아 기다림만 끝난다.

## 작업 잠금

배포는 새 API를 옛 API 옆에 띄운 뒤 요청을 넘기므로([API를 바꾸는 순서](../../../../../infra/release/runbooks/api-stage-deploy.md#api를-바꾸는-순서))
잠깐 API가 둘이다. 자료를 바꾸는 예약 작업은 잠금을 쥔 API만 시작한다.

- 잠금은 PostgreSQL session advisory lock이고 LISTEN 연결이 쥔다. DB 연결이 늘지 않고, process가 죽거나 연결이 끊기면 DB가 푼다. key는
  runtime schema로 나눠, 같은 database의 다른 schema를 쓰는 API는 서로 막지 않는다.
- 켜진 작업이 하나도 없는 API는 잠금을 묻지 않는다. 못 쥔 API는 1초마다 다시 묻고, 쥐면 `onAcquired`로 첫 sweep과 알림 dispatch를 바로
  시작한다.
- 넘기기: `SIGUSR2`를 받은 API는 새 실행을 막고, 도는 실행이 모두 끝난 뒤 잠금을 풀고, 90초 동안 다시 묻지 않는다. 시간이 지났다고 먼저
  풀지 않는다. 요청은 계속 받는다. NestJS의 종료 hook은 따로 정하지 않으면 `SIGUSR2`에도 app을 닫으므로 `listenToProcessSignals`가 그
  signal만 뺀다. 이 동작이 image에 있다는 표지가 `apps/api/docker/Dockerfile`의 label이고, 배포가 그 표지를 보고 순서를 고른다.
- 다른 API가 잠금을 쥔 것을 확인했거나 잠금을 넘긴 API는 인증을 통과한 `/internal/metrics`에 404를 답한다. 관측 gateway가 404면 다른
  API로 넘기므로 작업 metric이 한 process의 것으로 이어진다. 잠금 상태를 모를 때(DB에 닿지 않음)는 그대로 답한다.
- 남는 한계: 쥔 연결이 조용히 끊기면 API가 그것을 알 때까지(ping 간격 30초와 제한 10초) 새 실행을 시작할 수 있고, DB는 그보다 먼저(약 31초)
  잠금을 풀 수 있다. 그 사이 다른 API가 쥐면 겹칠 수 있으므로 새 작업도 겹쳐 돌아 결과가 틀리지 않게 만든다(조건부 update, claim).

## Metric

| 이름                                                     | 종류    | label         | 뜻                                     |
| -------------------------------------------------------- | ------- | ------------- | -------------------------------------- |
| `api_background_job_last_success_timestamp_seconds`      | gauge   | `job`         | 마지막으로 성공한 예약 실행의 Unix 초  |
| `api_background_job_failures_total`                      | counter | `job`         | 실패한 예약 실행 수                    |
| `api_background_job_task_last_success_timestamp_seconds` | gauge   | `job`, `task` | sweep task가 마지막으로 성공한 Unix 초 |
| `api_background_job_task_failures_total`                 | counter | `job`, `task` | 실패한 sweep task 실행 수              |
| `api_background_job_lock_held`                           | gauge   | —             | 이 API가 작업 잠금을 쥐면 1, 아니면 0  |

`job` 값은 고정된 일곱이다.

| `job`                          | owner                                                                   | 한 번의 실행                                                                                         |
| ------------------------------ | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `lifecycle_sweep`              | `app/lifecycle/lifecycle-sweep.service.ts`                              | 주기·경계 sweep 한 번(task 전체)                                                                     |
| `retention_sweep`              | `app/lifecycle/retention-sweep.scheduler.ts`                            | 15분 주기 sweep 한 번(task 전체, 120초 상한)                                                         |
| `auth_mail_dispatcher`         | `user/auth/mail/auth-mail-dispatcher.service.ts`                        | 집은 묶음의 발송과 결과 기록이 모두 끝날 때까지. 앞 묶음과 겹쳐 돈다                                 |
| `notification_dispatcher`      | `engagement/notifications/outbox/notification-dispatcher.service.ts`    | dispatch tick 한 번                                                                                  |
| `notification_mail_dispatcher` | `engagement/notifications/mail/notification-mail-dispatcher.service.ts` | 메일 dispatch tick 한 번                                                                             |
| `chat_realtime_dispatcher`     | `matching/chat/realtime/chat-realtime-dispatcher.service.ts`            | dispatch와 replay window prune tick(prune 실패도 실패). 채팅이 닫힌 동안 등록하지 않아 series가 없음 |
| `database_table_stats`         | `platform/database/database-table-stats.service.ts`                     | watched table 통계 읽기와 gauge 갱신 한 번                                                           |

두 정리 sweep의 실행은 task가 하나라도 실패하면 실패, 아니면 성공으로 기록한다. 끝낸 task는 성공 시각을, 실패한 task는
실패 수를 남기고, 꺼 둔 task와 120초 상한으로 다음 실행에 넘긴 task는 기록하지 않는다.

경보 규칙(마지막 성공이 작업 주기보다 오래 멈춤, 실패 수 증가, 한 task의 반복 실패)은 observability 경보 owner가 이
metric으로 만든다.
작업별 결과 metric(처리 건수, lag, dispatch outcome)은 각 owner에 남는다. 실행 안 항목 하나의 실패(archive job 하나가
재시도·수동 검토로 넘어감, event 하나의 dispatch 실패)는 실행 실패가 아니고 그 owner의 record 상태와 metric이 맡는다.

## Hard rules

- 이 module은 제품 module을 import하지 않는다. 작업 owner가 이 module을 import한다(LifecycleModule이 작업 owner를
  import하므로 반대 방향은 순환이 된다).
- 자료를 바꾸는 새 예약 작업은 공통 실행 자리를 거치고 잠금을 넘긴다. 제 timer를 따로 만들면(`setInterval`, cron, 필드에 두고 다시 거는
  `setTimeout`) `test/architecture/platform/background-job-lock-boundary.spec.ts`의 목록이 실패한다.
- label에 user, thread, event id나 오류 문구를 넣지 않는다. 새 작업은 `BackgroundJobName`에 값을 더하고 이 표를 고친다.
- 수동 실행(`dispatchOnce`, `runSweep` 직접 호출, test)은 기록하지 않는다. 기록은 예약 실행만 한다.
- metric bridge 오류는 작업 결과에 영향을 주지 않는다(`recordDomainMetricSafely`).

## Useful verification

```bash
pnpm --dir apps/api exec vitest run --config ./vitest.config.unit.ts --maxWorkers=50% \
  src/platform/background-jobs \
  src/app/lifecycle/lifecycle-sweep.service.spec.ts \
  src/app/lifecycle/sweep-run-metrics.spec.ts \
  src/app/lifecycle/retention-sweep.scheduler.spec.ts \
  test/architecture/platform/background-job-lock-boundary.spec.ts \
  test/architecture/platform/metric-definition-ownership.spec.ts
# DATABASE_URL에 일회용 DB를 적는다.
pnpm --dir apps/api exec vitest run --config ./vitest.config.integration.ts --maxWorkers=1 \
  test/integration/platform/background-job-lock.integration.spec.ts
pnpm exec prettier --check apps/api/src/platform/background-jobs/README.md
```
