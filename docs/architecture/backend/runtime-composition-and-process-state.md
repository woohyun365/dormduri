# Runtime composition and process state

이 문서는 현재 API process의 serving/background 구성과 process-local state의 책임·한계를 설명한다. Host 배치와 ingress
정책은 [Production runtime topology](../platform/production-runtime-topology.md), 배포 후보는
[Deploy owner](../../../infra/user-host/README.md)가 소유한다. 코드 구성은 실제 배포·capacity·multi-instance 안전성의 증거가 아니다.

## Current combined runtime

[main.ts](../../../apps/api/src/main.ts)는 하나의 `NestFactory.create(AppModule)` application을 만들고 같은 DI settings로
HTTP와 realtime platform의 `RealtimeIoAdapter`를 구성한 뒤 listen한다. [AppModule](../../../apps/api/src/app.module.ts)은
`ScheduleModule`, `RealtimeModule`, `AuthModule`, `ChatModule`, `LifecycleModule`을 함께 조합한다.

```text
one API process / AppModule
  ├── HTTP + Socket.IO serving (RealtimeIoAdapter: websocket only, Origin, pre-auth IP limit)
  ├── LifecycleSweepService: enabled periodic/boundary state-transition sweep
  ├── RetentionSweepScheduler: enabled 15-minute archive and disposal sweep
  ├── AuthMailDispatcherService: enabled mail outbox dispatch
  ├── ChatRealtimeDispatcherService: enabled local fanout dispatch
  ├── NotificationOutboxDispatcherService: enabled local fanout dispatch (database signal + 20-second safety net)
  ├── DatabaseTableStatsService: metrics-enabled table gauge read
  └── purpose-specific local admission/state
```

운영 API 묶음 조각([`infra/user-host/api/compose.yml`](../../../infra/user-host/api/compose.yml))과 API rehearsal
후보([`infra/rehearsal/compose.api.yml`](../../../infra/rehearsal/compose.api.yml))는 별도 worker가 아닌 하나의 API service를 둔다.
현재 headless worker capability는 **NO-GO**다. WorkerModule, 별도 worker entrypoint/binary, runtime-role selector는 없다.
Combined는 설명 용어이며 새 enum·환경변수·Boolean role matrix를 추가하는 설계가 아니다.

### Owner-local enable switches

| Owner                | 설정과 기본값                                                                                    | 적용 범위                                                                                        |
| -------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| Lifecycle            | `LIFECYCLE_SWEEP_ENABLED`: test=false, 그 외=true; interval은 production=300000ms, 그 외=60000ms | 이 API instance의 bootstrap automatic sweep과 schedule 등록                                      |
| Auth mail            | `AUTH_MAIL_DISPATCHER_ENABLED`: true; interval=1000ms                                            | 이 API instance의 mail dispatch timer; test 환경에서도 기본 true이므로 fixture가 명시적으로 제어 |
| Chat realtime outbox | `CHAT_REALTIME_DISPATCHER_ENABLED`: test=false, 그 외=true; interval=1000ms                      | 채팅 dispatcher의 자동 timer                                                                     |
| Notification outbox  | `NOTIFICATION_DISPATCHER_ENABLED`: test=false, 그 외=true; interval=20000ms                      | 알림 dispatcher의 안전망 timer와 DB 신호 구독. 끄면 둘 다 시작하지 않아 알림을 발행하지 않음     |
| Database table stats | `METRICS_ENABLED`: true; interval=900000ms                                                       | 이 API instance의 table 통계 읽기 timer                                                          |

`LIFECYCLE_SWEEP_ENABLED`는 15분 고정 주기의 retention sweep도 함께 켜고 끈다. `LIFECYCLE_SWEEP_DISABLED_TASKS`(쉼표 목록,
기본 빈 값)는 두 sweep의 작업을 하나씩 끄고, 꺼진 파기 작업도 기한 지남 나이는 계속 낸다.

기본값과 env override의 owner는 [lifecycle config](../../../apps/api/src/lifecycle/config/lifecycle.config.ts),
[auth config](../../../apps/api/src/auth/config/auth.config.ts),
[chat realtime config](../../../apps/api/src/chat/realtime/chat-realtime.config.ts),
[notification dispatcher config](../../../apps/api/src/notifications/config/notification-dispatcher.config.ts),
[realtime platform config](../../../apps/api/src/realtime/realtime-platform.config.ts)(Origin·forwarding trust·연결 빈도),
[observability config](../../../apps/api/src/platform/observability/observability.config.ts)다. 설정은 bootstrap 시 읽은 값이며 여기서는
hot reload를 보장하지 않는다. 이 스위치를 끄는 것은 자동 실행을 끄는 것이지 manual entrypoint의 권한을 차단하거나
다른 process로 작업을 이전하는 것이 아니다. HTTP/Socket.IO serving을 없애는 스위치도 아니다.

[Chat provider composition](../../../apps/api/src/chat/composition/chat.providers.ts)은
`REALTIME_DISPATCHER_CONFIG_PORT`를 chat settings에 연결하고 `/chat` namespace를 platform 등록 API로 올린다.
[Notification provider composition](../../../apps/api/src/notifications/composition/notifications.providers.ts)은 자기 dispatcher
settings와 publisher를 갖고 `/notifications` namespace를 같은 API로 올리며 chat을 import하지 않는다. 두 dispatcher가 쓰는
`REALTIME_DISPATCH_METRICS_PORT`는 [realtime platform module](../../../apps/api/src/realtime/realtime.module.ts)이
`RealtimeMetricsService`로 낸다. Owner가 다른 purpose-specific port는 유지하며, 이를 generic store/broker/event bus로 바꾸지 않는다.

### Workload affinity

| Background owner              | 현재 실행 위치                                                                                                     | 분리 판단의 경계                                                                                                           |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| Lifecycle sweeps              | Combined API; [LifecycleModule](../../../apps/api/src/lifecycle/lifecycle.module.ts)이 두 sweep의 16개 task를 조합 | 일부 task가 미래 후보일 수 있지만 현재 graph를 그대로 headless app에 복제하는 것은 narrow worker capability가 아님         |
| Auth mail dispatcher          | Combined API의 auth owner; provider 호출은 기존 email sender가 소유                                                | Local Socket.IO binding은 필요 없지만 named workload/value, secret/pool graph와 retry/shutdown 검증 전 분리하지 않음       |
| Chat/notification dispatchers | 자기 namespace gateway(`/chat`, `/notifications`)가 publisher를 bind한 serving process                             | **Serving-affine**: 미결합 publisher에서는 claim 전 `PUBLISHER_UNBOUND`로 skip; live client가 없는 process로 이동하지 않음 |
| Database table stats          | Combined API; runtime credential로 `pg_stat_user_tables`만 읽음                                                    | 읽기 전용 metric이라 분리할 근거가 없음                                                                                    |

## Process-local state inventory

컨테이너가 `Map`인지보다 그 상태가 제공하는 semantic과 scope가 우선이다. 아래 내용은 현재 source의 책임 계약이며
모든 경쟁 조건이 테스트됐다는 뜻은 아니다. Service instance, adapter closure, module singleton을 같은 reset 경계로
취급하지 않는다.

| Owner / source                                                                                                             | Semantic                                                                                                                                                                                                                                  | Correctness scope                                                                                                                             | Failure/reset implication                                                                                                                                                                     | Scale trigger                                                               | Multi-instance limitation                                                                                                                                       |
| -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [ChatRealtimeRateLimiterService.buckets](../../../apps/api/src/chat/realtime/chat-realtime-rate-limiter.service.ts)        | 모든 bucket을 검사한 뒤 함께 소비하는 local abuse quota                                                                                                                                                                                   | instance 안의 message·subscribe key별 window                                                                                                  | Restart/reset은 quota와 window를 초기화                                                                                                                                                       | Cross-instance quota consistency 요구                                       | Serving instance끼리 budget을 공유하지 않음                                                                                                                     |
| [RealtimeConnectionLimiterService.buckets][realtime-connection-limiter]                                                    | namespace 공통 연결 IP·사용자 빈도와 실시간 ticket 발급 사용자·IP 빈도 local quota                                                                                                                                                        | instance 안의 연결 IP/user·ticket user/IP key별 window                                                                                        | Restart/reset은 quota와 window를 초기화                                                                                                                                                       | Cross-instance quota consistency 요구                                       | Serving instance끼리 budget을 공유하지 않음                                                                                                                     |
| [userSocketCounts / gateway registration](../../../apps/api/src/realtime/connection/realtime-gateway.base.ts)              | user별 local admission count와 같은 socket의 등록 해제 bookkeeping                                                                                                                                                                        | limiter instance의 userId counter, gateway의 registeredRealtimeUserId                                                                         | Restart 시 count 소실; userId-only decrement는 socket identity를 판별하지 못함                                                                                                                | 승인된 multi-serving 또는 전역 concurrent admission 계약                    | Cluster-wide socket cap이나 counter 자체의 duplicate-socket idempotence는 없음                                                                                  |
| [RealtimeIoAdapter pre-auth closure](../../../apps/api/src/realtime/transport/realtime-io.adapter.ts)                      | Root Engine.IO에서 auth 이전 IP admission                                                                                                                                                                                                 | adapter가 만든 limiter closure; DI에서 받은 동일 origin/proxy settings                                                                        | 새 closure를 만들면 budget reset                                                                                                                                                              | Cross-root/instance abuse correctness 또는 sticky 의존 발생                 | 다른 adapter/process와 quota를 공유하지 않음; gateway service의 bucket과도 별개                                                                                 |
| [ChatRealtimePublisher](../../../apps/api/src/chat/realtime/chat-realtime-publisher.ts)                                    | Bound Socket.IO user/thread-room fanout; room broadcast는 cluster adapter를 거침                                                                                                                                                          | gateway afterInit이 결합한 publisher instance                                                                                                 | 새 instance는 unbound; local emit 성공은 client receipt가 아님                                                                                                                                | 측정된 fanout/isolation 필요 또는 multiple serving 승인                     | room broadcast는 Postgres adapter가 다른 instance의 같은 room에도 보냄. NOTIFY는 한 번 보내고 LISTEN이 끊긴 instance의 event는 사라짐                           |
| [NotificationRealtimePublisher](../../../apps/api/src/notifications/realtime/notification-realtime-publisher.ts)           | Bound Socket.IO `/notifications` namespace의 user room fanout; room broadcast는 cluster adapter를 거침                                                                                                                                    | notification gateway afterInit이 결합한 publisher instance                                                                                    | 새 instance는 unbound; local emit 성공은 client receipt가 아님                                                                                                                                | 측정된 fanout 필요 또는 multiple serving 승인                               | ChatRealtimePublisher와 같음. 놓친 event는 알림함 REST 읽기로 회복                                                                                              |
| [RealtimeListenConnectionService](../../../apps/api/src/realtime/listen/realtime-listen-connection.service.ts)             | instance의 LISTEN 연결 하나와 channel별 구독자 목록                                                                                                                                                                                       | 같은 process의 구독자, 구독은 process memory에만 있음                                                                                         | 끊기거나 주기 ping이 답하지 않으면 backoff로 다시 붙어 모든 channel을 다시 LISTEN하고 `onReconnected`를 부름. 끊긴 동안의 NOTIFY는 사라짐. Restart는 구독을 module 시작 때 다시 만듦          | LISTEN 연결 수나 NOTIFY 부하가 측정으로 문제될 때                           | instance마다 runtime user 연결 하나(CONNECTION LIMIT에 셈). channel은 DB 전체라 `public`이 아닌 schema는 hash 접미로 나눔                                       |
| [RealtimeClusterAdapterService](../../../apps/api/src/realtime/transport/realtime-cluster-adapter.service.ts)              | Socket.IO Postgres adapter의 namespace adapter와 heartbeat node 목록                                                                                                                                                                      | instance의 root server                                                                                                                        | Restart는 새 node uid로 시작. 다른 instance는 `ADAPTER_CLOSE`나 10초 heartbeat 만료로 옛 node를 뺌                                                                                            | Redis 도입 또는 NOTIFY 부하 측정                                            | room 구성원은 instance마다 따로이고 broadcast·server 사이 요청만 NOTIFY로 나눔. 모든 instance가 같은 `REALTIME_ADAPTER_MESSAGE_KEY_BASE64`로 봉인해야 서로 받음 |
| [AuthMailDispatcherService](../../../apps/api/src/auth/mail/auth-mail-dispatcher.service.ts)                               | running suppression, periodic timer                                                                                                                                                                                                       | 같은 dispatcher instance의 dispatchOnce; DB claim/lease와 별도                                                                                | finally에서 running 해제; destroy는 timer 제거이지 active work drain이 아님                                                                                                                   | 측정된 mail lag/isolation 또는 stronger shutdown 요구                       | 다른 instance와 running flag를 공유하지 않으며 전체 exactly-once를 보장하지 않음                                                                                |
| [ChatRealtimeDispatcherService](../../../apps/api/src/chat/realtime/chat-realtime-dispatcher.service.ts)                   | running/timer와 local lastPrunedAt cadence                                                                                                                                                                                                | bound publisher를 가진 instance; prune 시각은 coordination lock이 아님                                                                        | Restart 시 flags/cadence 소실; destroy는 timer 제거                                                                                                                                           | Outbox lag/fanout isolation, cross-instance execution 또는 shutdown 계약    | Running/prune budget은 공유되지 않으며 DB lease가 fanout routing을 해결하지 않음                                                                                |
| [NotificationOutboxDispatcherService](../../../apps/api/src/notifications/outbox/notification-dispatcher.service.ts)       | 진행 중 발행 표시와 그동안 온 신호 표시, 안전망 timer, LISTEN 구독, serving-affine publication                                                                                                                                            | notification dispatcher instance; 자기 settings·platform LISTEN port·관측 port 사용. 신호는 모든 instance를 깨우고 DB claim lease가 행을 나눔 | Restart는 표시와 timer를 초기화하고 구독을 다시 만듦. 끊긴 동안 놓친 신호는 다시 붙은 뒤 한 번 읽거나 안전망 timer가 메움. destroy는 timer 제거와 구독 해제이고 in-flight cancel/drain이 아님 | NOTIFY 부하·notification lag 측정 또는 stronger shutdown 요구               | 발행한 event는 cluster adapter를 거쳐 다른 instance의 같은 room에도 감. claim lease가 지난 행은 다시 발행될 수 있어 exactly-once가 아님                         |
| [LifecycleSweepService](../../../apps/api/src/lifecycle/lifecycle-sweep.service.ts)                                        | scheduled periodic/boundary overlap suppression, interval/cron 소유                                                                                                                                                                       | 같은 service의 scheduled entry만 보호; public/manual runner는 우회                                                                            | 새 instance는 상태 초기화; destroy는 timer 제거·late registration 차단·scheduled sweep 상한 20초 대기                                                                                         | Multi-instance scheduler 또는 stronger shutdown 계약                        | Global singleton/DB lease가 아니며 manual·다른 instance 실행을 배제하지 않음                                                                                    |
| [RetentionSweepScheduler](../../../apps/api/src/lifecycle/retention-sweep.scheduler.ts)                                    | 15분 interval, scheduled overlap suppression, 120초 상한에 걸린 실행의 다음 시작 작업 위치                                                                                                                                                | 같은 scheduler의 scheduled entry만 보호; public/manual `runSweep`는 우회                                                                      | Restart 시 시작 위치가 첫 작업으로 돌아감; destroy는 interval 제거·scheduled sweep 상한 20초 대기                                                                                             | Multi-instance scheduler 또는 stronger shutdown 계약                        | Global singleton/DB lease가 아니며 instance마다 따로 돎                                                                                                         |
| [DatabaseTableStatsService](../../../apps/api/src/platform/database/database-table-stats.service.ts)                       | 15분 읽기 timer, in-flight read 중복 억제                                                                                                                                                                                                 | 같은 service instance의 예약 읽기만 보호                                                                                                      | Restart 시 다음 주기까지 gauge 없음; destroy는 timer 제거와 진행 중 읽기 상한 5초 대기                                                                                                        | 측정된 DB 부하 또는 multiple serving 승인                                   | Instance마다 같은 DB 값을 따로 읽고 gauge도 instance별로 냄                                                                                                     |
| [ProcessPasswordHashAdmission](../../../apps/api/src/auth/credentials/password-hashing/password-hash-admission.service.ts) | hash/verify CPU·memory admission과 bounded queue                                                                                                                                                                                          | module-level process singleton; Nest service들이 같은 instance를 configure                                                                    | Restart resets queue/budget; 새 Nest service가 독립 budget을 만들지 않음                                                                                                                      | Admission saturation 또는 여러 process의 aggregate capacity 판단            | 각 process가 별도 budget을 가지므로 process 합산 CPU/memory 제한은 아님                                                                                         |
| [LegalPublishedVersionReader.snapshots](../../../apps/api/src/legal/queries/legal-published-version.reader.ts)             | kind별 마지막 성공 읽기의 판 묶음·DB 시각·monotonic 시각·읽기 창 끝과 진행 중 DB 읽기(`databaseReads`). 창 안(`reused`)·DB 읽기 실패 뒤 요청은 이 묶음과 마지막 DB 시각 + monotonic 경과로 판을 계산한다(겹친 읽기는 더 새 묶음을 남긴다) | 하나의 reader instance; 판은 DB가 필요한 승인으로만 바뀌므로 묶음은 마지막 성공 읽기까지의 승인을 담는다                                      | Restart/새 instance는 DB를 다시 읽을 때까지 503; 승인은 읽기 창만큼 늦게 보이고, 마지막 성공 읽기 뒤 DB 장애 전 승인은 다시 읽기 전엔 없음.                                                   | 승인된 multi-serving 또는 DB 장애 중 시행일을 넘기는 판을 정확히 내야 할 때 | Instance마다 묶음·창·마지막 읽기 시각이 달라 같은 때에도 서로 다른 판을 낼 수 있음                                                                              |
| [SupportFaqCache.entries](../../../apps/api/src/support/cache/support-faq.cache.ts)                                        | 공개 FAQ 목록(위치·분류별)과 질문 하나의 답을 읽기 시작한 때부터 30초 다시 쓰고, 같은 key의 겹친 읽기는 하나로 합침. 실패·없는 FAQ는 남기지 않고 200개를 넘으면 먼저 읽은 것부터 버림                                                     | 하나의 cache instance; 30초까지 앞 문안을 보일 수 있는 공개 문구이고 회원 data는 담지 않음                                                    | Restart는 DB를 다시 읽게 할 뿐 정확성에 영향 없음; 만료 뒤 DB 장애면 요청이 실패함                                                                                                            | FAQ 편집·내림을 30초보다 빨리 모든 instance에 보여야 할 때                  | Instance마다 읽은 때가 달라 30초 안에서는 서로 다른 문안을 낼 수 있음                                                                                           |

[realtime-connection-limiter]: ../../../apps/api/src/realtime/connection/realtime-connection-limiter.service.ts

Platform 연결 인증([gateway base](../../../apps/api/src/realtime/connection/realtime-gateway.base.ts))의 admission registration과
[connected-socket gauge](../../../apps/api/src/realtime/observability/realtime.metrics.ts)는 다른 상태다. Admission은 join 전에 등록하고 gauge는 await join 후 증가한다. Gateway는 socket별 counted 상태를
기록하고 disconnect에서 한 번만 소비하므로 중복·미계수 disconnect가 다른 연결의 gauge를 감소시키지 않는다.
Disconnect가 기록된 socket은 pending auth 성공 뒤 user quota/admission/join을 새로 진행하지 않고, pending join 뒤에도
gauge를 증가시키지 않는다. 이미 시작한 auth의 취소나 일반적인 join 실패의 정리까지 보장하는 것은 아니다.
Metric service 자체는 socket identity가 없는 instance-local 집계이며, 누적 connection counter와 bridge fail-open은 유지한다.

## Scheduling, shutdown and durable delivery

- [Lifecycle public/manual runner](../../../apps/api/src/lifecycle/lifecycle-sweep-runner.ts)는 scheduled-running guard를 거치지
  않는다. Scheduled overlap suppression을 모든 manual/task 실행의 mutex로 설명하지 않는다.
- Destroy hook은 현재 interval/cron을 제거한다. Lifecycle scheduler는 closing 상태를 확인하여 pending DB-time/schedule
  계산 뒤의 새 timer 등록과 종료 후 scheduled entry를 차단한다. 이미 진입한 lifecycle scheduled sweep은 상한 20초까지
  기다린 뒤 Prisma 연결 해제로 넘어가고 cancel하지 않는다. Retention sweep scheduler도 같은 gate로 겹침 억제·종료 대기를
  하고, 실행 하나가 120초를 넘으면 남은 작업을 다음 실행의 앞에서 시작한다(위치는 process 안에만 있다). Dispatcher의
  진행 중 dispatch drain/cancel과 manual runner의 drain은 보장하지 않는다. Bootstrap의 shutdown hook 등록만으로 process
  전체의 graceful drain을 보장하지 않는다.
- Durable outbox producer는 PostgreSQL transaction에 속한다. DB claim/lease/retry는 해당 row/task의 경계이고
  process-local running flag나 local Socket.IO fanout과 다르다. Claim 보호를 cluster-wide 모든 작업의 exactly-once로
  확대하지 않는다. Retention worker Prisma role도 credential boundary이지 별도 process가 아니다.
- Chat/notification의 publisher가 unbound면 DB claim 전에 skip한다. Bound publisher의 emit과 outbox published 기록은
  client receipt 또는 모든 serving instance에 대한 전송 완료를 보장하지 않는다. DB의 durable row가 local server binding을
  대신할 수 없다.
- 미래 broker 검토에서도 기본 producer 경로는 **domain transaction → PostgreSQL outbox → relay → consumers**다.
  Domain mutation에서 DB와 broker로 직접 dual-write하는 방식은 별도 atomicity 설계·증거 없이 채택하지 않는다.

## Revisit triggers

단순 사용자 수, framework 평판, dependency freshness, 미래 확장 가능성만으로 topology/dependency를 추가하지 않는다.
아래 trigger가 관측되면 current revision/config/workload와 evidence window, owner, bottleneck/failure, 대안,
correctness/security, 비용, migration/rehearsal/rollback, GO/NO-GO를 가진 bounded analysis/plan을 먼저 작성한다.

| 대상                           | 시작할 근거                                                                                      | 비교·검증 범위                                                                                                                     |
| ------------------------------ | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| Shared ephemeral state         | 승인된 multi-serving, cross-instance correctness, sticky 의존 또는 명시한 restart-loss 계약 위반 | 현 local state 유지, sticky, DB, managed shared state; ticket/auth/quota 의미별 failure와 consistency 비용                         |
| Broker / realtime process 분리 | 측정된 lag/throughput/fanout scaling·isolation·failure-domain 필요                               | PostgreSQL outbox polling, provider-managed pub/sub·broker, current local fanout; ordering/replay/idempotency/DLQ 요구             |
| Headless worker capability     | 안전하게 분리할 named workload와 관측 가능한 value                                               | 좁은 module/provider/secret graph, idempotency/lease/retry/shutdown/health, executable smoke, resource/pool 예상과 rehearsal owner |

Trigger 검토는 기술 도입·rehearsal·production activation 승인이 아니다. Worker capability를 승인하더라도 deployment target,
resource budget, release evidence는 infra owner가 별도로 검증한다. `LifecycleModule` 전체를 두 번째 Nest process로 띄우는
것이나 serving-affine dispatcher를 unbound worker로 옮기는 것은 현재 해법이 아니다.

## Verification ownership

- [Runtime architecture guard](../../../apps/api/test/architecture/platform/runtime-process-state-boundary.spec.ts): executable
  composition과 폐기한 worker 권고, 필수 상태 inventory의 정적 정합성. 자연어 전반이나 실제 배포 안전성을 증명하지 않는다.
- [Lifecycle owner](../../../apps/api/src/lifecycle/README.md): scheduler/adapter/task 경계와 대상별 검증 명령.
- State semantics는 각 owner의 기존 ticket/rate/pre-auth/publisher/dispatcher/lifecycle/hash-admission spec이 검증한다.
  미검증 동시성은 deterministic deferred/fake-clock regression으로 별도 확인하며 static documentation PASS로 대체하지 않는다.
