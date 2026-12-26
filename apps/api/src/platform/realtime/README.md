# Realtime API platform architecture

이 문서는 `apps/api/src/platform/realtime`의 공통 realtime platform boundary를 빠르게 찾기 위한 server-side boundary map이다. Realtime은 제품 domain 정책이 아니라 Socket.IO transport, 연결 수명, namespace 등록, outbox dispatcher integration에 필요한 neutral surface를 소유한다.

## Public boundary

제품 domain은 아래 surface로 realtime을 쓰며, message policy와 notification policy를 realtime으로 옮기지 않는다.

- `realtime.module.ts`: `RealtimeModule`. 연결 limiter, 열린 연결 registry, channel 이름 provider(`RealtimeListenChannelNames`), realtime metric recorder, `REALTIME_DISPATCH_METRICS_PORT`를 export한다.
- `realtime-cluster.module.ts`: `RealtimeClusterModule`. instance의 LISTEN 연결(`REALTIME_LISTEN_PORT`)과 cluster adapter를 export한다. AppModule이 IoAdapter를 위해, NOTIFY로 깨는 제품 module이 LISTEN port를 위해 import한다. PrismaModule을 import해 Prisma client보다 늦게 시작하고 먼저 멈춘다.
- `listen/realtime-listen.port.ts`: instance의 LISTEN 연결 하나를 나눠 쓰는 port. `channelName(base)`는 runtime schema가 `public`이 아니면 schema hash 접미를 붙인 DB 전체 channel 이름을 주고(보내는 쪽 `pg_notify`도 이 이름을 씀), `subscribe(channel, { onNotification, onReconnected })`는 그 channel 알림만 넘기고 다시 붙은 뒤 `onReconnected`를 부른다. 끊긴 동안의 알림은 사라지므로 놓치면 안 되는 구독자는 `onReconnected`에서 table을 다시 읽는다.
- `namespaces/register-realtime-namespace.ts`: `registerRealtimeNamespace({ namespace, gateway, allowSyntheticAccount? })`. 제품 module이 자기 gateway를 namespace에 묶고 합성 계정 허용 여부(기본 거부)를 정한다. gateway가 주입받는 `REALTIME_TICKET_CONSUMER_PORT`는 auth가 모든 namespace에 묶어 `AuthModule`로 내보낸다.
- `listen/realtime-listen-channel-names.ts`: `RealtimeListenChannelNames`. LISTEN 연결 없이 신호만 보내는 쪽이 쓰는 channel 이름 provider다. DB 설정만 읽어 one-off CLI도 쓰고, 이름은 `REALTIME_LISTEN_PORT.channelName`과 같다.
- `connection/realtime-gateway.base.ts`: `RealtimeGatewayBase`. 제품 gateway가 상속해 공통 연결 순서를 쓴다.
- `connection/realtime-ticket-consumer.port.ts`: 연결 ticket을 소비해 `RealtimeConnectionUser`(사용자 id, ticket을 발급한 session id, 계정 종류 `member`·`synthetic`)를 돌려주는 port.
- `lifetime/realtime-connection-lifetime.module.ts`: `RealtimeConnectionLifetimeModule.register({ imports })`. 열린 연결의 수명을 맡는다. AppModule이 판정 port(`REALTIME_CONNECTION_STANDING_PORT`, `lifetime/realtime-connection-standing.port.ts`)를 묶은 module을 넘긴다. auth가 그 port를 구현하고 platform은 auth를 import하지 않는다.
- 브라우저가 알린 연결 실패는 `RealtimeModule`이 export하는 metric recorder의 `recordClientConnectionFailure(reason)`로만 센다. 신호를 받는 route는 auth가 소유한다.
- `realtime.tokens.ts`: dispatcher config·dispatch metric port token. 제품 composition이 config를 provide하고 dispatch metric port는 `RealtimeModule`이 export한다. user room 발행은 namespace를 가진 제품 module의 publisher가 소유한다.

## Directory responsibilities

- `realtime-platform.config.ts`·`realtime-platform.env.ts`: `REALTIME_*` 설정 slice(허용 Origin, forwarding profile, 연결 빈도·동시 연결 한도, ticket 발급 사용자·IP 빈도 `REALTIME_TICKET_*`).
- `transport/`: `RealtimeIoAdapter`(websocket 전용, CORS 없음, `allowRequest`로 Origin과 접속 전 IP 빈도 검사, root server에 cluster adapter를 붙임), 요청 IP 해석, cluster adapter(`@socket.io/postgres-adapter` 0.5.0)와 그 facade pool.
- `listen/`: platform LISTEN 연결(`RealtimeListenConnectionService`). runtime role의 `pg.Client` 하나를 runtime pool 밖에 열고(application name `<DATABASE_APPLICATION_NAME>-listen`), `error`·`end`나 30초마다 보내는 ping이 10초 안에 답하지 않을 때(peer가 FIN·RST 없이 사라진 연결) backoff로 다시 붙어 모든 channel을 다시 LISTEN한다. 이 연결은 [작업 잠금](../background-jobs/README.md#작업-잠금)도 쥐므로, 조용히 끊긴 연결을 DB가 30초 남짓에 알아채도록 TCP keepalive와 `tcp_user_timeout`을 둔다. 끊긴 동안 `api_realtime_listen_connected`는 0이고 끊길 때마다 `api_realtime_listen_connection_losses_total`이 는다. Prisma client가 연결된 뒤 시작하고 끊기기 전에 멈춘다.
- `connection/`: 연결 limiter(`realtime:connect:ip|user|concurrent-user`와 ticket 발급의 `realtime:ticket:user|ip`), gateway base, ticket 소비 port.
- `lifetime/`: 열린 연결 registry, 판정 port, session이 끝난 연결을 끊는 수명 service와 그 module.
- `namespaces/`: namespace 등록 API와 gateway class별 namespace 기록.
- `observability/`: `api_realtime_*` metric 정의와 recorder. 브라우저 연결 실패 `api_realtime_client_connection_failures_total{reason}`은 계약의 이유 셋을 process 시작 때 0으로 두어 첫 실패부터 증가로 보인다.
- `realtime.constants.ts`: `user:<id>` room. 연결 거부 event `realtime.error`와 거부 code는 공유 계약 `@repo/shared/realtime`(`REALTIME_ERROR_EVENT`·`realtimeErrorCodeSchema`)을 쓴다.

## Connection order

`RealtimeGatewayBase.handleConnection`은 IP 빈도 → ticket 소비(소비가 실패하면 `REALTIME_UNAUTHENTICATED`, metric 이유 `ticket_unavailable`) → 합성 계정 허용(허용하지 않은 namespace는 `REALTIME_UNAUTHENTICATED`, metric 이유 `synthetic_account`) → user 빈도 → 동시 연결 한도 → `user:<id>` room join → 연결 gauge → 열린 연결 registry 등록 → 제품 gateway의 `onRealtimeConnected` 순서로 진행한다. 거부는 `realtime.error`를 emit하고 연결을 끊는다. 제품 event 처리(chat thread 구독 등)의 오류 event는 제품 gateway가 소유한다.

## 열린 연결의 수명

`RealtimeConnectionLifetimeService`가 이 instance의 열린 연결을 판정 port로 판정하고, session이 끝났거나 계정이 막혔거나 회원이 재동의를 빚졌으면 `realtime.disconnect`(`{ reason }`, 공유 계약 `@repo/shared/realtime`)를 보낸 뒤 연결을 끊는다(`authentication.md` AU-R163). 한 client의 namespace들은 transport 하나를 나눠 쓰므로 그 session의 모든 socket에 이유를 먼저 보내고 끊는다.

- 판정을 시작하는 것은 넷이다.
  - session 끝 신호: channel `ACCOUNT_SESSION_END_CHANNEL`(`@repo/account-contract`)의 회원 id 가운데 이 instance에 연결이 있는 회원만 판정한다.
  - 새 연결: 등록 직후 한 번 판정해 ticket 소비와 등록 사이에 끝난 session을 잡고 만료 시각을 얻는다.
  - 시각: 연결마다 session 절대 만료, instance마다 다음 재동의 판 시행 시각의 timer를 둔다. 지연은 판정이 돌려준 DB 시각과의 차이로 구한다.
  - 재검증: 60초마다와 LISTEN 연결이 다시 붙은 직후 모든 연결을 판정한다. 놓친 신호와 신호 없이 쓴 변경을 여기서 잡는다.
- NOTIFY에는 권한 검사가 없으므로 신호는 판정을 일으킬 뿐 끊을 근거가 아니다. 모양이 틀린 payload는 원문을 log에 남기지 않고 버린다.
- 판정이 실패하면 연결을 그대로 두고 다음 재검증이 다시 판정한다.
- metric: 끊은 연결 수 `api_realtime_connection_closes_total{reason}`, 신호·새 연결·만료가 시작한 판정 시간 `api_realtime_connection_judgment_duration_seconds{outcome}`, 모든 연결을 다시 보는 재검증 시간 `api_realtime_connection_recheck_duration_seconds{outcome}`(`partial`은 일부 session의 재동의 재평가 실패).

## Instance 사이 전달

- room broadcast(`server.to('user:<id>').emit`)는 cluster adapter가 `pg_notify`로 다른 instance에도 보내 그 room의 socket이 모두 받는다. channel은 `<channelName('socket.io')>#<namespace>`다.
- adapter는 LISTEN에 facade pool을 받는다. `connect()`는 platform LISTEN 연결을 감싼 client를 주고 그 client는 adapter channel 알림만 넘기며 `end`를 내지 않는다(다시 붙기는 platform이 함). `release()`는 platform 연결을 닫지 않는다. `query()`는 runtime Prisma pool(`PrismaService.queryPool`)로 간다.
- JSON이 5000 bytes보다 길거나 binary인 broadcast는 `SocketIoAttachment` table에 넣고 NOTIFY에는 id만 싣는다(한 번의 NOTIFY에 싣기에 큰 event). API instance의 adapter가 30초마다 30초가 지난 행을 지우므로 행은 생긴 뒤 30초가 지난 다음 정리 때(길어야 약 1분) 사라진다(`data-retention.md` DR-R22). heartbeat 5초, node 만료 10초, 요청 timeout 5초는 0.5.0 기본값이다.
- 신뢰 경계: PostgreSQL LISTEN·NOTIFY에는 권한 검사가 없어 같은 database에 login하는 어느 role이든 adapter channel을 듣고 보낼 수 있다. 그래서 facade가 adapter가 database에 두는 것을 `REALTIME_ADAPTER_MESSAGE_KEY_BASE64`(32 bytes, AES-256-GCM)로 봉인한다. NOTIFY payload는 그 channel을, 첨부 행은 table 이름을 추가 인증 data로 묶는다. 받을 때 열리지 않는 NOTIFY는 버리고, 열리지 않는 첨부는 오류로 adapter에 돌려준다. 둘 다 `api_realtime_adapter_message_rejections_total{source}`로 센다. facade는 adapter 0.5.0의 statement 넷(`pg_notify`, 첨부 INSERT·SELECT, 정리 DELETE)만 받고 다른 statement는 거부한다.
- 봉인 key를 바꾸면 rolling 배포에서 옛 key와 새 key instance가 겹치는 동안 서로의 broadcast를 버린다. 그동안 다른 instance에 붙은 socket은 그 event를 받지 못하고 다시 받기는 제품 owner의 경로(채팅 다시 받기 창 등)를 따른다.
- 다른 channel(알림 wake, session 끝 신호)의 payload는 adapter channel로 넘어가지 않는다. platform이 channel로 나누고 facade가 adapter channel 접두를 한 번 더 확인한다.
- 종료 때 cluster adapter가 Prisma client보다 먼저 namespace adapter를 닫고 마지막 query를 기다린다.

## Hard rules

- Chat message send/read policy는 chat domain이 소유한다.
- Notification fanout, inbox policy는 notifications domain이 소유한다.
- Auth session/ticket validation semantics는 auth domain이 소유한다.
- Realtime primitive는 product DB write transaction을 직접 수행하지 않는다.
- Raw token/session/user-sensitive payload를 log/metric payload에 남기지 않는다.
- Polling transport는 받지 않는다. Engine.IO는 websocket upgrade만 받는다.

## Architecture guard

- Product domain은 `registerRealtimeNamespace`와 purpose-specific port/token으로 realtime을 소비한다.
- Realtime production code는 chat/matches/notifications/auth를 import하지 않고 `platform/config`와 platform module 밖에 의존하지 않는다(`test/architecture/platform/realtime-platform-boundary.spec.ts`).
- 운영 telemetry는 owner-local Prometheus metric으로 기록하며 health snapshot reader port를 만들지 않는다.

## Where to change realtime behavior

- Origin·forwarding·접속 전 빈도: `transport/`와 `realtime-platform.config.ts`.
- 연결 인증 순서와 연결 한도: `connection/`.
- 열린 연결을 끊는 때와 재검증 간격: `lifetime/`. 무엇이 session의 끝인지는 auth의 판정 port 구현이 정한다.
- 새 namespace: 제품 module provider에 `registerRealtimeNamespace(...)`.
- Realtime ticket 발급·소비(route, DB 행, 판정)와 브라우저 연결 실패 신호 route: auth `realtime-tickets/` owner.
- 공개 ingress의 socket 경로(`/socket.io/` 하나)와 upgrade 전달 설정: [user host README](../../../../../infra/user-host/README.md). 여는·닫는 차례와 운영에서 잴 것: [API 단계 배포](../../../../../infra/release/runbooks/api-stage-deploy.md#실시간-socket-경로).
- Chat realtime thread subscription and message flow: chat realtime owner.
- Notification realtime delivery and outbox: notifications realtime/outbox owner.
- Auth session transport and ticket validation: auth sessions/access owner.

## Useful verification

```bash
pnpm --dir apps/api exec vitest run --config ./vitest.config.unit.ts --maxWorkers=50% src/platform/realtime test/architecture/platform/realtime-platform-boundary.spec.ts
pnpm --dir apps/api exec eslint src/platform/realtime
pnpm exec prettier --check apps/api/src/platform/realtime/README.md
pnpm api:typecheck
git diff --check
```
