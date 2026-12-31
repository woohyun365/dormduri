# Web 운영 관측성 경계

## 목적

Web 운영 관측성은 Landing, Auth, Main에서 발생하는 예상하지 못한 오류와 실제 사용자 성능, BFF 신뢰성을 확인하기 위한 운영 데이터만 소유한다. 제품 기능 사용 분석, 사용자 funnel, Session Replay, DOM autocapture는 이 경계에 포함하지 않는다. 예외로 가입·로그인·비밀번호 변경 여정은 단계별 익명 집계 counter와 이름·결과 종류·시간만 담은 FE 동작 표본 span만 둔다([operational-observability.md OO-R2·OO-R3](../../policies/operational-observability.md)). 로그인하지 않은 방문자의 경로 신호는 제품 분석의 합계로 가고, 이 문서는 browser와 BFF가 무엇을 보내고 남기는지만 정한다([경로 신호](#경로-신호), `OO-R6`). 실시간 연결 실패는 browser가 이유 값 하나만 보내 익명 집계 counter로만 센다(`OO-R5`). Landing 방문 통계(Cloudflare Web Analytics)도 이 경계 밖이며 목적·항목·수탁자는 결정 기록 [`sec.privacy.landing-visit-analytics`](../decisions/security-privacy.md#secprivacylanding-visit-analytics)이, 보존은 [data-retention.md DR-R2](../../policies/data-retention.md)가 소유한다.

## 책임 분리

| owner              | 실행 위치                                                                       | 책임                                                                                                            | 저장·조회                                 |
| ------------------ | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| Sentry runtime     | `instrumentation-client.ts`, `instrumentation.ts`, `observability/sentry/**`    | client/server/edge unexpected exception, release, scrubbed stack                                                | managed Sentry project                    |
| Sentry performance | `@sentry/nextjs` tracing                                                        | 요청(page load·navigation·fetch)·FE 동작·BFF 내부 표본 span과 Core Web Vitals                                   | managed Sentry project                    |
| Local diagnostics  | `observability/operational/**`, `observability/web-vitals/**`                   | test·Storybook·local recording/debug                                                                            | memory/console only                       |
| BFF reliability    | `app/api/_bff/reliability.ts`                                                   | operation, outcome, status class, duration, correlation structured log                                          | container stdout → Alloy → Loki → Grafana |
| Journey signal     | `observability/journey/journey-signal.client.ts`(flow controller만 호출)        | 가입·로그인·비밀번호 변경의 browser 단계 이름(진입·떠남)만, beacon·keepalive 요청, 실패 무시, IP·cookie 없음    | BFF → API counter → Prometheus → Grafana  |
| Entry signal       | `observability/entry/**`(root layout과 가입 controller만 호출), `app/api/entry` | 로그인하지 않은 방문의 단계 이름과 경로 이름, 첫 화면 종류. 실패 무시, IP·회원 값 없음                          | BFF cookie, BFF → API → 제품 DB의 합계    |
| Legal last success | `legal/api/legal-document.server.ts`                                            | 마지막 성공본으로 답한 요청·남기지 못한 응답의 structured log(endpoint, kind, 판 key, 확인 시각·쓰기 오류 code) | container stdout → Alloy → Loki → Grafana |

Sentry SDK 직접 import는 `observability/sentry/**`와 Next instrumentation 경계에서만 허용한다. Feature Component와 hook은 provider SDK를 직접 호출하지 않는다. 관측 실패는 화면 상태, navigation, form submit, API mutation 결과를 바꾸지 않는다.

## 경로 신호

로그인하지 않은 방문자가 어디에서 왔는지를 이름으로만 기억하고 `visited`, `signup_opened`, `school_email_verified` 셋을 보낸다. 이름과 요청·답의 모양은 `@repo/product-metrics-contract`가 소유한다.

- browser(`entry-source.ts`)가 광고 click 표시, 홍보 링크의 이름표, 앞 page의 주소, 앱 이름을 차례로 보고 경로 이름 하나로 바꾼다. 주소 원문, 광고 click 값, 글자 규칙 밖의 이름표, browser 이름은 신호의 본문에 싣지 않고, browser가 붙이는 앞 주소 header도 출처까지만 보낸다. 모든 BFF 요청이 API로 넘기는 browser 이름 header는 여기에도 붙는다. 규칙에 맞는 이름표 셋만 서비스가 등록한 링크와 견주도록 그대로 보낸다.
- cookie를 막은 browser, 자동 조작 browser, 자기를 robot이라고 밝힌 browser는 보내지 않는다. 로그인한 browser는 BFF가 cookie를 보고 세지 않는다.
- BFF(`app/api/entry`)는 경로, 첫 화면 종류, 등록한 링크, 정한 날, 센 날과 그날 센 단계만 HttpOnly cookie 하나에 둔다. 정한 날에서 7일이 지나면 끝나고 다시 써도 늘지 않는다. '알 수 없음'은 앞 경로를 덮지 않고 이름 있는 경로는 덮는다. 홍보 링크는 서비스가 단계를 셀 때만 등록한 링크인지 확인하므로, 그날 방문을 이미 센 browser가 같은 날 링크로 다시 오면 그 화면에서 아직 세지 않은 단계까지 갈 때만 덮는다(Owner 확인 2027-01-01). 새로고침과 뒤로 가기는 새로 온 것으로 보지 않는다.
- 단계마다 한국 시간 하루에 한 번 센다. 답이 '세지 않는 때'면 cookie를 두지 않고 있던 것도 지운다. 세지 못했거나 늦으면 cookie를 그대로 두고, browser는 다음 신호 앞에 한 번 더 보낸다. 스스로 반복하지 않는다.
- 가입 요청은 cookie의 경로를 header 하나로 API에 넘기고, 가입이 끝나면 cookie를 지운다. 가입 요청 바로 앞에서 신호를 멈춰 늦은 답이 cookie를 되살리지 않게 한다. 신호가 실패하거나 느려도 화면과 가입은 같다.

## Browser event 경계

### Sentry에 허용

- exception type, handled 여부, scrub된 stack의 파일·함수·줄·열, source map을 찾는 debug ID 목록, trace context(trace·span id)
- bounded `routeGroup`, `deviceClass`, `runtime`, `source`, `recoveryAction`
- immutable release, `local|preview|production` environment
- 표본 span의 이름·결과 종류·시간과 Web Vitals 성능 값

### Sentry에 금지

- raw error message와 component props
- email, nickname, user/session identifier
- password, verification code, proof, grant, token, cookie, Authorization header
- URL query/hash, request/response body, form value
- profile, intro, chat, support/report 본문
- console argument, Session Replay, DOM/heatmap autocapture

Stack은 symbolication에 필요한 위치 필드만 유지하고 source context·local variable은 제거한다. `dataCollection`의 범주는 모두 명시해 끄고, SDK가 범주를 더하면 build가 실패한다. User identity를 설정하지 않으며 접속 IP를 추정하지 않게 한다.

## Route와 device dimension

- route: `landing`, `login`, `signup`, `password_reset`, `main_home`, `main_roommate`, `main_matching`, `main_chat`, `other`
- server 요청 span 이름: `POST /api/chat/threads/[id]/leave`처럼 method와 Next.js route template. Template을 모르면 method만 남긴다.
- BFF 내부 span 이름: `bff.upstream`(API 호출), `bff.session_cookie`(인증 cookie 쓰기·지우기). Attribute는 operation, outcome, status class만 둔다.
- FE 동작 span: op `ui.action`, 이름 `auth.login.submit`·`auth.signup.submit`·`auth.password_change.submit`. Attribute는 outcome(`success`·`rejected`·`failed`)만 둔다.
- device: `mobile`, `tablet`, `desktop`
- environment: `local`, `preview`, `production`

Raw pathname, query, hash, path parameter를 span·transaction 이름, span attribute, tag로 사용하지 않는다. BFF operation은 route owner가 선언한 낮은 cardinality key만 사용한다.

## 수집과 중복 방지

- 전역 browser error와 unhandled rejection은 Sentry automatic integration이 소유한다.
- App Router route/global error boundary만 복구 metadata를 포함한 explicit capture를 수행한다.
- 같은 `Error` instance의 explicit capture는 page lifecycle에서 한 번만 허용한다.
- expected form/domain/BFF response error는 UI feedback owner가 처리하며 Sentry issue로 만들지 않는다.
- production manual RUM external delivery는 두지 않는다. 여정 단계와 실시간 연결 실패의 익명 집계 counter, 경로 신호, FE 동작 표본 span만 예외다. 기존 Web Vitals reporter는 local/test 진단 전용이다.
- BFF structured log(성공 25%·오류 100%)의 expected outcome·latency·request correlation은 Loki가 소유하고, BFF 내부 표본 span과 unexpected Next server exception은 Sentry가 소유한다.

## Sampling과 release

- runtime exception: 활성화된 환경에서 100%
- performance trace: production 초기값 10%, 독립 kill switch 제공
- release: commit SHA 또는 immutable image tag
- low traffic p75: `routeGroup/deviceClass` 7일 창 최소 100 page view 미만은 참고값
- 목표: LCP p75 `<= 2.5s`, INP p75 `<= 200ms`, CLS p75 `<= 0.1`

## Production enable gate

Browser Sentry는 다음 항목이 모두 준비된 경우에만 활성화한다.

1. managed project와 HTTPS DSN
2. 개인정보 검토, region·retention·subprocessor·operator evidence
3. immutable release와 private source-map upload
4. CSP `connect-src` 반영
5. synthetic client/server exception과 performance intake
6. kill switch와 provider 장애 fail-open smoke

계정 evidence가 없으면 production capture와 source-map upload는 비활성화된다. Local/test는 외부 네트워크가 없는 recording transport로 privacy·dedupe·sampling을 검증한다. 미래 배포 세션은 `infra/release/runbooks/components/web-sentry/readiness.md`를 시작점으로 사용하고, 실제 managed 결과는 release evidence 형식으로 [실제 값의 기록 위치](../../../infra/release/runbooks/production-release-evidence.md#실제-값의-기록-위치)에 남긴다. BFF structured log는 production에서 기본 활성화하고 container stdout → Alloy → Loki 경로를 사용한다.
