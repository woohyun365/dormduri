# Lifecycle API module architecture

이 문서는 `apps/api/src/app/lifecycle` 내부 책임 경계, public surface, directory ownership, 수정 위치를 빠르게 찾기 위한 server-side lifecycle boundary map이다. Lifecycle은 제품 domain 정책을 소유하지 않고, 이미 존재하는 domain sweep port를 app-level scheduler에서 수렴시키는 orchestration module이다. 예약 실행은 둘이다. `lifecycle_sweep`(5분과 시즌 경계)은 상태 전이를, `retention_sweep`(15분)은 archive job과 보존 기한 파기를 맡는다.

## Public boundary

외부 domain은 lifecycle concrete runner internals를 import하지 않는다. App/root scheduler가 필요한 surface는 아래로 제한한다.

- `LifecycleModule`: app-level periodic/boundary sweep과 retention sweep wiring을 제공한다.
- `LifecycleSweepService`: application bootstrap 후 sweep interval/season boundary cron job을 등록하고, manual/test sweep 실행 entrypoint를 제공한다.
- `RetentionSweepScheduler`: 15분 interval을 등록하고 retention sweep을 돌린다. `runSweep(now)`이 manual/test(복원 뒤 재적용 포함) entrypoint다.
- `LIFECYCLE_SWEEP_TASKS`·`RETENTION_SWEEP_TASKS`: 두 sweep의 ordered task list를 composition하는 DI token이다.
- `LIFECYCLE_BOUNDARY_SCHEDULE`: season boundary schedule provider token이다.
- `LifecycleSweepTaskPort`: 상태 전이 task adapter가 구현하는 port다. task별 DB transaction/ACID 책임은 owning domain service에 남는다.
- Retention archive job 단계와 파기 작업 실행은 `RetentionModule`이 export하는 `RETENTION_SWEEP_PORT` narrow surface를 통해 연결한다. 끝에 같은 port로 archive job·key gauge를 낸다.
- 데이터 owner의 파기 작업(지금은 `AuthOperationsModule`의 `AuthRetentionDisposalTasks`와 support의 상수 `SUPPORT_TICKET_DISPOSAL_TASKS`, social-safety의 상수 `SAFETY_RECORD_DISPOSAL_TASKS`와 `userBlockDisposalTask`, notifications의 `userNotificationDisposalTask`, member-feedback의 `memberFeedbackDisposalTask`와 `memberFeedbackNoteDisposalTask`, product-metrics의 상수 `PRODUCT_METRICS_DISPOSAL_TASKS`, account-lifecycle의 `userAccountDisposalTask`)은 보존 contract `compliance/retention/disposal`의 `RetentionDisposalTask`를 구현하고, 이 module이 `RETENTION_SWEEP_TASKS`에 넘긴다. 계정 행 작업은 맨 끝에 둔다. 계정을 붙잡는 기록을 앞 작업이 먼저 지우면 같은 실행에서 계정 행도 지울 수 있어서다.
- 다른 module이 남긴 보존 요청의 작업(지금은 social-safety의 보류 걸기 `safetyRetentionRequestTask`와 그다음의 보류 풀기 `createSafetyHoldReleaseRequestTask`, account-lifecycle의 운영자가 요청한 탈퇴 `createAccountDeletionRequestTask`)도 이 module이 넘긴다. 요청이 기한 지난 행을 붙잡을 수 있어 archive job 다음, 파기 작업 앞에 둔다. 보류 풀기는 탈퇴와 같은 `AccountDeletionHoldSourcesQuery`로 hold 원천을 다시 읽는다. 원천의 구현이 하나라도 없으면 API가 시작하지 않고, 조회도 기록이 없다고 답하지 않고 실패한다.
- Bookmark expiration cleanup은 owning service를 lifecycle task adapter로 감싼다.
- 14일 동안 회원 글이 없는 문의(추가 정보를 기다리는 이의는 뺌)의 자동 닫힘(`supportTicketAutoClose`)은 `SupportModule`이 export하는 `CloseIdleSupportTicketsCommand`를 lifecycle task adapter로 감싼다. 한 번에 100건까지 닫는다.
- 법적 문서 개정 안내(`legalRevisionNoticeSweep`)는 `LegalModule`의 `LegalRevisionNoticeCommand`에 `AuthModule`이 export하는 `AuthMailOutboxWriter`의 개정 안내 appender를 넘긴다. legal은 auth mail을 import하지 않는다. 반대 방향으로 auth 메일 dispatcher는 발송 직전 판 철회 확인에 legal의 plain 함수 `isLegalRevisionNoticeLive` 하나만 부른다.
- 끝난 하루와 한 주의 이용 수 세기(`productMetricPeriods`, 마지막 순서)는 `ProductMetricsModule`이 export하는 `CloseProductMetricPeriodsCommand`를 감싼다. 끝난 기간이 없으면 오늘의 방문 기간 행만 확인한다.

## Directory responsibilities

- `lifecycle.module.ts`: explicit imports와 lifecycle provider composition. Common/global fallback으로 dependency를 숨기지 않는다.
- `lifecycle-sweep.service.ts`: Nest scheduler integration, bootstrap/destroy lifecycle, periodic/boundary trigger, concurrent run guard.
- `retention-sweep.scheduler.ts`: retention sweep의 interval, 실행 120초 상한, 끝의 archive job snapshot.
- `sweep-task-runner.ts`: 두 sweep이 함께 쓰는 실행 틀. 작업마다 예외를 잡아 기록하고 다음 작업으로 가며, 꺼진 작업은 건너뛰고(파기 작업은 기한 지남 나이만 관측), 시간 상한이 지나면 남은 작업을 다음 실행의 앞에 둔다.
- `scheduled-sweep-gate.ts`: 같은 instance 안 겹침 막기, [작업 잠금](../../platform/background-jobs/README.md#작업-잠금) 확인, 종료 때 20초 기다리기.
- `sweep-run-metrics.ts`: 예약 실행 결과를 작업별·실행별 background job metric으로 기록한다.
- `disabled-sweep-tasks.reporter.ts`: 시작 때 꺼진 작업과 어느 작업과도 맞지 않는 이름을 경고 log로 남긴다.
- `lifecycle-sweep-runner.ts`: 상태 전이 task의 `order` 정렬과 database clock 기준 `now` resolution. Nest module graph나 domain policy를 소유하지 않는다.
- `lifecycle-sweep-task.port.ts`: 상태 전이 task contract. 각 domain adapter는 `name`, `order`, `run(now)` 형태로 수렴 작업을 제공한다.
- `lifecycle-boundary-schedule.port.ts`: season/date boundary cron job contract.
- `lifecycle-sweep.tokens.ts`: DI token owner.
- `lifecycle-sweep.types.ts`·`retention-sweep.types.ts`: 두 sweep의 result/task result type owner.
- `adapters/lifecycle-sweep-tasks.adapter.ts`: matches/chat/season-participants/bookmarks/support/legal/product-metrics domain service·port를 ordered task port로 감싸는 composition adapter.
- `adapters/retention-sweep-tasks.adapter.ts`: retention archive job 단계, 넘겨받은 보존 요청 작업과 파기 작업을 retention sweep 순서로 놓는 adapter.
- `adapters/season-boundary-schedule.adapter.ts`: season boundary schedule을 lifecycle port로 감싸는 adapter.

## Hard rules

- Lifecycle은 product policy를 직접 구현하지 않는다. match transition, chat cutoff, participant backfill, auth cleanup, retention disposal/retry 정책은 owning domain service/repository가 소유한다.
- Lifecycle runner/service는 `MatchesService`, `SeasonParticipantsService`, `ChatService` 같은 concrete domain service를 직접 import하지 않는다. Concrete wiring은 adapter/module composition에 둔다.
- 한 task 실패/observability 실패가 다른 task나 전체 app lifecycle을 깨지 않도록 task마다 격리한다. 하나라도 실패하면 그 실행은 실패로 센다. 각 task의 product consistency 책임은 owning domain이 검증한다.
- `RetentionWorkerPrismaService`는 retention core(`compliance/retention/application/retention-sweep.service.ts`)만 잡고 파기 작업에는 batch transaction을 넘긴다. 이 module과 파기 작업 owner는 그 연결을 직접 주입하지 않는다. 새 DB role을 추가할 때는 RDS connection budget과 grant spec을 먼저 갱신한다.
- 새 `forwardRef()`나 business `@Global()` module로 cycle을 숨기지 않는다.
- User-facing product behavior, response/error code, route policy는 lifecycle refactor로 변경하지 않는다.

## Current combined runtime

- 현재 하나의 Nest API process가 HTTP·Socket.IO serving과 enabled background 작업을 함께 소유한다. 별도 worker binary,
  `WorkerModule`, headless entrypoint 또는 worker deployment는 없다. Combined는 현재 구성을 설명하는 말이지 새 runtime-role
  enum이나 환경변수가 아니다.
- `LIFECYCLE_SWEEP_ENABLED`는 이 process 안의 자동 sweep 등록 스위치이고 두 sweep을 함께 켜고 끈다. 기본값은 test에서
  false, 그 외에는 true이며, false로 바꿔도 serving을 분리하거나 다른 process로 sweep을 이전하지 않는다. 별도 worker가
  없는 상태에서 끄면 자동 sweep도 실행되지 않는다(복원 훈련이 이 설정 하나로 정리 작업을 멈춘다).
- `LIFECYCLE_SWEEP_DISABLED_TASKS`(쉼표 목록, 기본 빈 값)는 두 sweep의 task를 이름으로 하나씩 끈다. 잘못 지우는 작업을
  code를 고치지 않고 compose env 한 줄과 API 배포로 멈추는 자리다. 꺼진 파기 작업도 기한 지남 나이는 계속 내므로
  기한 지남 경보가 계속 본다.
- 각 scheduler의 gate(`scheduled-sweep-gate.ts`)는 같은 instance의 scheduled entry 중복 진입을 억제하고, 작업 잠금을 쥔
  API에서만 예약 실행을 시작한다. 잠금을 넘기는 중이면 도는 task까지만 끝내고 남은 task는 새 API의 첫 실행이 한다.
  Public/manual `runSweep`, `runPeriodicSweep`, `runBoundarySweep`는 이 guard를 거치지 않는다.
- Retention sweep 실행 하나가 120초를 넘으면 남은 task를 다음 실행의 앞에서 시작한다. 그 위치는 process 안에만 있어
  재시작하면 첫 task부터 돈다. 파기 작업 하나는 batch 500행·문장 시간 제한 10초(batch transaction 안에서만)로 기한 지난
  행이 없거나 10초가 될 때까지 batch를 되풀이한다(`compliance/retention/application/retention-disposal-runner.ts`).
- 예약 실행 한 번이 끝나면 공통 작업 metric `job="lifecycle_sweep"`·`job="retention_sweep"`에 실행 성공 시각이나 실패
  수를, task마다 성공 시각과 실패 수를 기록한다(`../../platform/background-jobs/README.md`). 수동 실행은 기록하지 않는다.
- Destroy는 이 instance를 closing으로 전환하고 현재 periodic interval, retention interval과 lifecycle boundary cron을 제거한다.
  Pending schedule refresh와 이후 scheduled entry도 새 timer를 등록하지 않는다. 이미 진입한 scheduled sweep은 상한
  20초까지 기다린 뒤 Prisma 연결 해제로 넘어가고, 상한을 넘으면 경고 log만 남긴다(cancel은 하지 않는다).
  Public/manual runner의 실행 의미는 바꾸지 않는다.
- `ArchiveJob`의 `FOR UPDATE SKIP LOCKED` claim은 해당 queue row의 DB 동시성 경계다. 이를 모든
  lifecycle task의 global single-run 또는 exactly-once 보장으로 확대하지 않는다. `RetentionWorkerPrismaService`도
  credential boundary이지 별도 worker process의 증거가 아니다.
- API instance가 둘이면 각 instance에 scheduler가 생기지만 예약 실행은 작업 잠금을 쥔 한쪽만 시작한다. 상시로 늘리기 전에 workload별
  idempotency·lease·retry·shutdown과 `DATABASE_POOL_MAX`, active Prisma role 수, DB connection/IOPS budget을 별도로 검증한다.

상태별 owner·reset·multi-instance 한계와 분리 재검토 조건은
[Runtime composition and process state](../../../../../docs/architecture/backend/runtime-composition-and-process-state.md)가 소유한다.

## Architecture guard

Lifecycle boundary는 `apps/api/test/architecture/platform/module-boundary.spec.ts`,
`apps/api/test/architecture/cross-domain/chat-boundary.spec.ts`가 고정한다. Combined runtime의 source/documentation 정합성은
`apps/api/test/architecture/platform/runtime-process-state-boundary.spec.ts`가 검사한다. 정적 guard는 실제 배포나 전체
concurrency/shutdown 동작의 증거가 아니다.

- `common/lifecycle`은 재생성하지 않는다.
- `LifecycleModule`은 affected owner modules를 explicit import한다.
- `RetentionModule`은 retention sweep port와 observability provider owner이며, lifecycle은 retention concrete provider를 직접 등록하지 않는다.
- `LifecycleSweepService`와 runner는 domain concrete service names를 직접 소유하지 않는다.
- Match lifecycle은 `MATCH_LIFECYCLE_SWEEP_PORT`, match history는 `MATCH_HISTORY_MATERIALIZATION_PORT`, chat lifecycle은 `CHAT_LIFECYCLE_SWEEP_PORT`, match/chat/season side effect는 narrow port surface를 통해 연결한다.
- `forwardRef()` regression은 금지한다.

## Where to change lifecycle behavior

- Sweep interval enable/disable, task 끄기, config wiring: `config/lifecycle.config.ts`,
  `config/lifecycle.env.ts`, `lifecycle-sweep.service.ts`, `retention-sweep.scheduler.ts`.
- Scheduler bootstrap, interval registration, boundary cron registration/removal: `lifecycle-sweep.service.ts`, `retention-sweep.scheduler.ts`.
- Task isolation, 꺼진 task, run time limit과 다음 시작 위치: `sweep-task-runner.ts`.
- Task ordering or task list composition: `adapters/lifecycle-sweep-tasks.adapter.ts`, `adapters/retention-sweep-tasks.adapter.ts`, `lifecycle.module.ts`.
- Season boundary job calculation: `adapters/season-boundary-schedule.adapter.ts`.
- Individual product convergence behavior: owning domain service/adapter, not lifecycle runner. Match active lifecycle convergence lives in `matching/matches/active/lifecycle` behind `MATCH_LIFECYCLE_SWEEP_PORT`.
- Retention sweep contract: `compliance/retention/application/ports/retention-sweep.port.ts` and `compliance/retention/application/retention-sweep.service.ts`.
- Bookmark expiration cleanup contract: `matching/bookmarks/application/bookmark-lifecycle.service.ts`.
- Auth 기록 파기 작업: `user/auth/operations/cleanup/auth-retention-disposal.tasks.ts`. 차단: `safety/blocks/retention/`, 알림: `engagement/notifications/retention/`, 탈퇴한 계정 행: `user/account-lifecycle/retention/user-account-disposal.task.ts`.
- 파기 batch 상한과 문장 시간 제한: `compliance/retention/application/retention-disposal-runner.ts`.
- Sweep result type shape: `lifecycle-sweep.types.ts`, `retention-sweep.types.ts`.

## Useful verification

```bash
pnpm --dir apps/api exec vitest run --config ./vitest.config.unit.ts --maxWorkers=2 \
  src/app/lifecycle \
  test/architecture/platform/module-boundary.spec.ts \
  test/architecture/platform/runtime-process-state-boundary.spec.ts \
  test/architecture/cross-domain/chat-boundary.spec.ts
pnpm --dir apps/api exec vitest run --config ./vitest.config.integration.ts --maxWorkers=1 \
  test/integration/user/account-lifecycle/account-deletion.integration.spec.ts \
  test/integration/matching/matches/match-history.integration.spec.ts \
  test/integration/matching/seasons/season-transition.integration.spec.ts \
  test/integration/matching/matches/unmatch.integration.spec.ts
pnpm api:typecheck
pnpm --dir apps/api exec eslint <changed files without apps/api prefix>
git diff --check
```
