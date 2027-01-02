# 운영 관측 정책

## 문서 범위

이 문서는 API, Web과 백오피스의 운영 관측 데이터 수집, 개인정보 보호, 접근, 보존과
fail-open 불변 조건을 소유한다. 구체적인 도구 선택과 데이터 흐름은
[Observability topology](../architecture/platform/observability-topology.md), 실행·복구 절차는
`infra/observability/runbooks/`와 `docs/runbooks/observability/`가 소유한다.

관련 기준:

- [Production runtime safety](./production-runtime-safety.md)
- [Web 운영 관측성 경계](../architecture/frontend/web-observability.md)
- `infra/observability/runbooks/production-stack.md`
- `infra/observability/runbooks/web-bff.md`
- `infra/release/runbooks/components/web-sentry/readiness.md`
- `infra/release/runbooks/production-release-readiness.md`
- `infra/release/runbooks/production-release-evidence.md`

## 수집 목적 제한

- **OO-R7** 운영 관측은 장애 감지, 원인 분석, 성능 회귀와 release 안정성 판단에만 사용한다.
- **OO-R8** Auth Journey, Main 기능 funnel, 사용자 행동 분석과 매칭 성공률 같은 제품 분석은 별도 목적·보존·privacy 결정 없이는 운영 로그나 RUM으로 수집하지 않는다. Auth 여정은 `OO-R2`의 익명 집계로만 세고, 제품 분석은 `OO-R6`이 정한 합계와 Landing(`/`)의 방문 통계([data-retention.md](./data-retention.md) `DR-R2`)로만 센다.
- **OO-R9** 제품 상태, 제재, 신고, 문의와 법적 감사 기록은 제품 DB가 소유하며 Loki나 metric을 source of truth로 사용하지 않는다.

**OO-R2** 가입·로그인·비밀번호 변경 여정은 단계별 익명 집계 counter로만 센다. 목적은 어느 단계에서 멈추거나 실패하는지 찾아 Auth 화면과
처리 흐름을 고치는 것이다. Counter label은 흐름·단계·결과 종류만 두고 Auth 운영 지표와 다른 metric 이름을 쓰며, 계정을 아는 단계는
회원 계정만 세고 합성 계정을 뺀다. Browser에서만 보이는 단계는 BFF가 허용 목록의 단계 이름만 받아 API로 넘기고 cookie·session·
authorization·사용자 식별자를 넘기지 않는다. 요청 제한에 쓰는 IP는 log·label·counter에 남기지 않는다. 보존은 Prometheus 15일이고
Grafana로 본다. 집계 실패는 제품 요청을 바꾸지 않는다.

**OO-R5** 실시간 연결을 열거나 유지하지 못한 횟수는 이유별 익명 집계 counter로만 센다. 목적은 websocket이 막힌 network와 실시간 장애를
찾는 것이다. Browser는 정해 둔 이유 값 하나만 Web BFF에 보내고, BFF는 cookie·session·authorization·사용자 식별자를 넘기지 않는다. 요청
제한에 쓰는 IP는 log·label·counter에 남기지 않는다. 보존은 Prometheus 15일이고 Grafana로 본다. 신호를 보내지 못해도 화면 동작은 바뀌지
않는다.

**OO-R6** 제품 분석은 방문, 가입, 계속 이용하는 회원, 탈퇴·신고·차단의 수를 정해 둔 지표 목록으로만 세고 합계만 제품 DB에 둔다. 목적은
어느 홍보가 사람을 데려오고 어떤 회원이 계속 이용하는지 보고 서비스를 고치는 것이다. 합계에는 기간, 지표, 나누는 값과 수만 두고
회원·browser·요청을 가리키는 값을 두지 않는다. 성별, 생활 습관, 닉네임, 이메일로 나누지 않는다. 방문, 가입 화면 열기, 학교 이메일
인증은 로그인하지 않은 browser가 보낸 신호를 받은 날에 더하고, 나머지는 하루나 한 주가 끝난 뒤 제품 DB의 기록에서 한 번 세어 다시
고치지 않는다. 신호를 넘기는 BFF는 cookie·session·authorization·사용자 식별자를 넘기지 않는다. 같은 단계를 하루 한 번만 세고 가입 경로를
남기려고, 센 browser에는 들어온 경로, 처음 연 화면, 홍보 링크와 센 날·단계만 담은 HttpOnly cookie를 경로를 정한 날부터 7일까지 둔다. 이
cookie에 회원이나 browser를 가리키는 값은 두지 않는다. 등록하지 않은 홍보 이름표는 들어온
경로의 분류로만 세고 원문을 남기지 않는다. 받은 주소와 요청 제한에 쓰는 IP는 log·label·counter에 남기지 않는다. 점검 계정은 세지 않는다. 회원이
이 이용을 멈춰 달라고 요청하면 그 뒤에 세는 수에서 그 회원을 뺀다. 이미 센 합계는 회원을 가리키는 값이 없어 고치지 않는다.
시행 중인 처리방침의 보유기간 표에 가입 경로와 서비스 이용 통계가 있을 때만 센다. 합계의 보존은
[data-retention.md](./data-retention.md)의 `DR-R29`, 가입 경로의 보존은 `DR-R30`이다. 세지 못하거나 늦어도 가입과 탈퇴의 답과 화면
동작은 바뀌거나 늦어지지 않는다.

## 허용 로그

- **OO-R10** requestId/correlationId
- **OO-R11** trace 번호(요청의 Sentry trace에 붙은 임의 값. 같은 요청의 log와 오류를 잇는 데만 쓰고 metric label로 쓰지 않는다. Sentry가 꺼져 있으면 남기지 않는다)
- **OO-R12** route template, method, status class와 duration
- **OO-R13** bounded domain, operation과 outcome
- **OO-R14** 승인된 비가역 actor/session 식별자
- **OO-R15** bounded error code, error name과 retry reason
- **OO-R16** queue/outbox lag, cleanup saturation과 resource 상태 같은 운영 수치

## 금지 로그와 metric label

- **OO-R17** raw email, password와 verification code
- **OO-R18** JWT/access/renewal token, cookie와 Authorization header
- **OO-R19** raw request/response body
- **OO-R20** chat, support와 report 상세 본문
- **OO-R21** retained original body, vault/encrypted payload와 internal audit payload
- **OO-R22** raw userId, sessionId, threadId, messageId와 IP
- **OO-R23** user/email/request/token/IP처럼 cardinality와 개인정보 위험이 큰 metric label

## 접속 log

**OO-R1** Ingress 접속 log는 운영 log이고 보존은 [data-retention.md DR-R3](./data-retention.md)를 따른다. 운영 관측 저장소로 보낼 때는
가린 IP(IPv4 /24·IPv6 /48), query string과 referer를 뺀 요청 경로, 경로 속 식별자를 가린 값만 보내고, user agent·상태와 요청 시각은
그대로 둔다. Host json-file은 host 밖으로 보내지 않는 container stdout의 크기 rotation 기록이다. 이 파일에는 경로 속 식별자가 남을 수
있고, ingress가 IP를 가린 형식으로 쓰기 전의 배포와 옛 형식으로 되돌린 rollback 동안에는 원본 IP, query string과 referer도 있을 수
있다.
이 범위의 host json-file은 금지 로그 목록과 30일 보존 목표의 예외다.

## Browser와 Web 관측 정책

- **OO-R3** Browser는 runtime error, sampled Web Vitals와 표본 운영 span만 운영 관측 범위로 수집한다. 표본 운영 span은 page load·navigation·fetch 요청 span과 가입·로그인·비밀번호 변경의 FE 동작 span이고 이름·결과 종류·시간과 정해 둔 값(화면 크기 종류, status class, Web Vitals 값, release와 환경)만 담는다. 여정 단계와 실시간 연결 실패는 이 범위와 따로 익명 집계 counter로만 세고(OO-R2·OO-R5), 방문·가입 화면 열기·학교 이메일 인증 신호는 제품 분석의 합계로만 센다(OO-R6). Landing(`/`)의 방문 통계는 운영 관측이 아니며 [data-retention.md](./data-retention.md) `DR-R2`를 따른다.
- **OO-R24** Browser event와 span은 allowlist된 error/performance field만 허용한다. Span 이름은 route group이나 정해 둔 bounded 이름이고 raw pathname, query, hash와 경로 매개변수를 span 이름·attribute에 넣지 않는다.
- **OO-R25** Session Replay, heatmap, DOM autocapture, user identity 수집, Sentry Logs, User Feedback, 생성형 AI 기능과 release health(session 추적)는 사용하지 않는다.
- **OO-R26** Browser SDK는 쿠키와 브라우저 저장소를 쓰지 않는다. 이전 trace 연결은 memory에만 두고 전송 실패분을 브라우저에 저장하는 offline 전송은 쓰지 않는다.
- **OO-R27** Runtime error에서 raw message, form value, source context와 local variable을 제거한다.
- **OO-R28** Symbolication에 필요한 stack file, module, function, line, column과 앱 code인지의 표시, source map 식별자만 허용한다.
- **OO-R29** BFF는 bounded operation, outcome, status class와 duration을 structured stdout log로 남긴다. 실패는 모두, 성공은 표본만 남긴다.
- **OO-R30** BFF route handler 안 cookie·세션 처리와 API 호출 단계는 Sentry 표본 span으로 보내고 `OO-R4`를 따른다.
- **OO-R31** Browser provider 또는 관측 collector 장애는 사용자 화면, navigation과 mutation을 차단하지 않는다.

## 서버 오류와 trace

**OO-R4** 서버 SDK(Next.js server·edge와 API)는 오류 event와 표본 span을 허용 목록 field로 다시 만들어 보낸다. HTTP header, cookie,
요청·응답 body, IP와 IP 지역 정보, 오류 메시지 원문, 경로 속 식별자가 든 raw 경로, local variable과 source context는 보내지 않는다.
Transaction·span 이름은 route template이고 4xx 응답은 오류로 보내지 않는다. Sentry Logs와 release health(session 추적)는 쓰지 않는다.

## Metric과 접근 정책

- **OO-R32** Metrics는 pull model을 기준으로 하고 endpoint는 internal route로 유지한다. 백오피스 host의 지표는 그 host의 수집기가 긁어 user host의 관측 저장소로 보낸다(remote write).
- **OO-R33** `/internal/metrics`는 bearer token과 bounded label 정책을 만족해야 하고, ingress에는 열지 않으며 내부 network의 관측 수집기만 긁는다.
- **OO-R34** Prometheus, Grafana, Loki, Alertmanager와 collector 관리 port는 public internet에 직접 노출하지 않는다. 백오피스 host의 log와 지표를 받는 수신 gateway만 host 밖의 연결을 받고, 정해진 보낸 주소와 token이 모두 맞을 때만 넘긴다.
- **OO-R35** Grafana operator 접근은 인증을 요구하고, Grafana를 host loopback에만 열어 SSM 포트 포워딩으로만 붙는다.
- **OO-R36** 관측 도구의 접근 권한을 BackOffice 제품 권한과 동일하게 취급하지 않는다.

## 보존 정책

- **OO-R37** Application operational log의 기본 보존 목표는 30일이다.
- **OO-R38** Browser와 서버의 오류 event와 표본 span은 Sentry EU 지역(Frankfurt)에 받은 뒤 30일 보존하고, 접속 IP와 Sentry가 접속 IP로 계산하는 지역 정보를 저장하지 않는다([data-retention.md DR-R9](./data-retention.md)). IP 저장은 Sentry 조직 설정으로 끄고 지역 정보는 조직 가림 규칙으로 지우며, 저장된 시험 event로 확인한다([API Sentry readiness](../../infra/release/runbooks/components/api-sentry/readiness.md#확인-항목)).
- **OO-R39** Security, audit와 retention access log는 각 owning domain의 공식 보존 정책을 따른다.
- **OO-R40** Release·stress evidence는 해당 release cycle 동안 재검증 가능한 형태로 보존한다.
- **OO-R41** Raw stress credential, token과 사용자 payload는 report에 저장하지 않는다.
- **OO-R42** 실제 volume, disk budget, backup 또는 허용 손실은 target release evidence가 소유한다.

## Fail-open과 장애 격리

- **OO-R43** 로그, metric, dashboard 또는 browser provider 장애가 제품 요청을 실패시키면 안 된다.
- **OO-R44** 관측 실패 자체는 bounded operational event와 health signal로 남기되 제품 응답에 내부 상세를 노출하지 않는다.
- **OO-R45** Collector는 수집 대상 service allowlist와 최소 권한을 사용한다.
- **OO-R46** Docker socket 사용은 읽기 전용 표기만으로 안전하다고 간주하지 않고 single-tenant host, private port, immutable image와 migration trigger를 함께 요구한다.
- **OO-R47** 관측 component의 resource 고갈이 Web/API container의 memory와 latency를 침범하면 release blocker로 승격한다.

## Stress와 release evidence 안전 경계

- **OO-R48** Stress test의 기본 허용 target은 local과 사설 IP다. 이름으로 된 staging host는 허용 목록에 직접 넣어야 한다. 운영과 같은 크기와 설정의 시험은 일회용 [참조 환경](../../infra/load-test/README.md)에서 한다.
- **OO-R49** Production stress는 명시적 운영 승인과 explicit environment guard가 있을 때만 가능하다.
- **OO-R50** Production DB에 개발·test seed와 fixture를 넣거나 reset하는 일, destructive cleanup은 금지한다. 운영 reference data(캠퍼스·생활관·
  단과대·기본 금칙어)는 API 배포의 migrate image `reference` 단계만 적용하고, 운영자가 더하는 금칙어는 백오피스가 쓴다([DB operator scripts](../../infra/database/README.md#reference-data)).
- **OO-R51** Threshold 실패는 release evidence에서 숨기지 않으며 blocker 또는 owner가 지정된 follow-up으로 분류한다.
- **OO-R52** Dashboard, alert, retention과 target별 검증 목록은 release readiness에서 관리하고 이 정책에 고정하지 않는다.

## 변경 이력

| 날짜       | 변경 내용                                                                                                                                              | 관련 범위                 |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------- |
| 2026-06-13 | 로그·metric 개인정보, 접근과 stress 실행 안전 경계를 신설했다.                                                                                         | operational observability |
| 2026-08-06 | Browser runtime error, BFF reliability와 Web Vitals의 수집 목적·privacy·fail-open 경계를 추가했다.                                                     | Web observability         |
| 2026-08-08 | Browser와 BFF 관측 owner를 분리하고 managed provider release evidence 경계를 추가했다.                                                                 | provider responsibility   |
| 2026-08-11 | 도구 topology, 서버 선택, 비용과 실행 절차를 architecture 및 release/rehearsal 문서로 분리했다.                                                        | documentation ownership   |
| 2026-11-08 | Ingress 접속 log의 운영 관측 저장소 필드와 host json-file의 예외 범위를 `OO-R1`로 정했다.                                                              | #759 / #869               |
| 2026-11-10 | Ingress가 referer를 남기지 않게 바꾸면서 옛 형식 rollback 동안의 referer를 host json-file 예외에 더했다.                                               | #759 / #886               |
| 2026-12-11 | Auth 여정 집계 `OO-R2`, browser 표본 span `OO-R3`, 서버 SDK `OO-R4`와 Sentry 보존 30일을 정했다.                                                       | #289                      |
| 2026-12-17 | 운영 DB 금지 대상을 개발·test seed·fixture로 좁히고 reference data는 배포 `reference` 단계가 맡는다.                                                   | #820                      |
| 2026-12-18 | 오류 event·표본 span의 보존 문장에 Sentry가 접속 IP로 계산하는 지역 정보도 저장하지 않는다는 것과 조직 가림 규칙·시험 event 확인을 더했다(Owner 확인). | #1269                     |
| 2026-12-21 | 실시간 연결 실패의 이유별 익명 집계 `OO-R5`를 정했다(Owner 확인).                                                                                      | #1360                     |
| 2026-12-21 | `OO-R3` browser 수집 범위에 여정 단계와 실시간 연결 실패는 따로 익명 집계 counter로만 센다고 적었다(Owner 확인).                                       | #1370                     |
| 2026-12-31 | 제품 분석의 합계 `OO-R6`을 정하고 수집 목적 제한에 적었다(Owner 확인).                                                                                 | #1639                     |
| 2026-12-31 | 허용 로그에 요청의 trace 번호를 더했다. 같은 요청의 log와 오류를 잇는 데만 쓴다(Owner 확인).                                                           | #1643                     |
| 2027-01-02 | 번호가 없던 규칙에 `OO-R7`~`OO-R52`를 붙였다. 글과 뜻은 그대로다(Owner 확인)                                                                           | #1711                     |
| 2027-01-02 | Landing 방문 통계, 방문 신호의 cookie, browser가 보내는 값, 지표 수집과 Grafana 접근, 참조 환경을 지금 동작대로 적는다(Owner 확인)                     | #1711                     |
