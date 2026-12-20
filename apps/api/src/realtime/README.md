# Realtime API platform architecture

이 문서는 `apps/api/src/realtime`의 공통 realtime platform boundary를 빠르게 찾기 위한 server-side boundary map이다. Realtime은 제품 domain 정책이 아니라 Socket.IO transport, 연결 수명, namespace 등록, outbox dispatcher integration에 필요한 neutral surface를 소유한다.

## Public boundary

제품 domain은 아래 surface로 realtime을 쓰며, message policy와 notification policy를 realtime으로 옮기지 않는다.

- `realtime.module.ts`: `RealtimeModule`. 연결 limiter, realtime metric recorder, `REALTIME_DISPATCH_METRICS_PORT`를 export한다.
- `namespaces/register-realtime-namespace.ts`: `registerRealtimeNamespace({ namespace, gateway, allowSyntheticAccount? })`. 제품 module이 자기 gateway를 namespace에 묶고 합성 계정 허용 여부(기본 거부)를 정한다. gateway가 주입받는 `REALTIME_TICKET_CONSUMER_PORT`는 auth가 모든 namespace에 묶어 `AuthModule`로 내보낸다.
- `connection/realtime-gateway.base.ts`: `RealtimeGatewayBase`. 제품 gateway가 상속해 공통 연결 순서를 쓴다.
- `connection/realtime-ticket-consumer.port.ts`: 연결 ticket을 소비해 `RealtimeConnectionUser`(사용자 id, ticket을 발급한 session id, 계정 종류 `member`·`synthetic`)를 돌려주는 port.
- `realtime.tokens.ts`: dispatcher config·dispatch metric·user room publisher port token. 제품 composition이 config·publisher port를 provide하고 dispatch metric port는 `RealtimeModule`이 export한다.

## Directory responsibilities

- `realtime-platform.config.ts`·`realtime-platform.env.ts`: `REALTIME_*` 설정 slice(허용 Origin, forwarding profile, 연결 빈도·동시 연결 한도, ticket 발급 사용자·IP 빈도 `REALTIME_TICKET_*`).
- `transport/`: `RealtimeIoAdapter`(websocket 전용, CORS 없음, `allowRequest`로 Origin과 접속 전 IP 빈도 검사), 요청 IP 해석.
- `connection/`: 연결 limiter(`realtime:connect:ip|user|concurrent-user`와 ticket 발급의 `realtime:ticket:user|ip`), gateway base, ticket 소비 port.
- `namespaces/`: namespace 등록 API와 gateway class별 namespace 기록.
- `observability/`: `api_realtime_*` metric 정의와 recorder.
- `realtime.constants.ts`: `user:<id>` room. 연결 거부 event `realtime.error`와 거부 code는 공유 계약 `@repo/shared/realtime`(`REALTIME_ERROR_EVENT`·`realtimeErrorCodeSchema`)을 쓴다.

## Connection order

`RealtimeGatewayBase.handleConnection`은 IP 빈도 → ticket 소비(소비가 실패하면 `REALTIME_UNAUTHENTICATED`, metric 이유 `ticket_unavailable`) → 합성 계정 허용(허용하지 않은 namespace는 `REALTIME_UNAUTHENTICATED`, metric 이유 `synthetic_account`) → user 빈도 → 동시 연결 한도 → `user:<id>` room join → 연결 gauge → 제품 gateway의 `onRealtimeConnected` 순서로 진행한다. 거부는 `realtime.error`를 emit하고 연결을 끊는다. 제품 event 처리(chat thread 구독 등)의 오류 event는 제품 gateway가 소유한다.

## Hard rules

- Chat message send/read policy는 chat domain이 소유한다.
- Notification fanout, inbox, campaign, operator alert policy는 notifications domain이 소유한다.
- Auth session/ticket validation semantics는 auth domain이 소유한다.
- Realtime primitive는 product DB write transaction을 직접 수행하지 않는다.
- Raw token/session/user-sensitive payload를 log/metric payload에 남기지 않는다.
- Polling transport는 받지 않는다. Engine.IO는 websocket upgrade만 받는다.

## Architecture guard

- Product domain은 `registerRealtimeNamespace`와 purpose-specific port/token으로 realtime을 소비한다.
- Realtime production code는 chat/matches/notifications/auth를 import하지 않고 `config`·`platform` 밖에 의존하지 않는다(`test/architecture/platform/realtime-platform-boundary.spec.ts`).
- 운영 telemetry는 owner-local Prometheus metric으로 기록하며 health snapshot reader port를 만들지 않는다.

## Where to change realtime behavior

- Origin·forwarding·접속 전 빈도: `transport/`와 `realtime-platform.config.ts`.
- 연결 인증 순서와 연결 한도: `connection/`.
- 새 namespace: 제품 module provider에 `registerRealtimeNamespace(...)`.
- Realtime ticket 발급·소비(route, DB 행, 판정): auth `realtime-tickets/` owner.
- Chat realtime thread subscription and message flow: chat realtime owner.
- Notification realtime delivery and outbox: notifications realtime/outbox owner.
- Auth session transport and ticket validation: auth sessions/access owner.

## Useful verification

```bash
pnpm --dir apps/api exec vitest run --config ./vitest.config.unit.ts --maxWorkers=50% src/realtime test/architecture/platform/realtime-platform-boundary.spec.ts
pnpm --dir apps/api exec eslint src/realtime
pnpm exec prettier --check apps/api/src/realtime/README.md
pnpm api:typecheck
git diff --check
```
