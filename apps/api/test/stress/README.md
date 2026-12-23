# API stress fixture and safety guard

`apps/api/test/stress`는 k6/Artillery 부하 테스트가 사용할 **로컬/스테이징 전용 fixture 기반**을 둔다. 제품 API 런타임 코드와 분리된 테스트 도구이며, production target이나 production DB에 실수로 실행되지 않도록 fail-closed guard를 먼저 통과해야 한다.

## Runner와 실행 shortcut 경계

`apps/api/package.json`의 `stress:*` 명령은 운영자가 안전한 인자와 working directory로 runner를 호출하기 위한 shortcut이다. 시나리오 선택, target allowlist, artifact redaction, fail-closed 조건의 source of truth는 각 `run-*.mjs`/fixture runner에 둔다. package script에 runner behavior를 복제하거나 긴 inline 조건을 추가하지 않는다.

- `stress:http:*`: `test/stress/http/k6/run-k6-scenario.mjs`
- `stress:realtime:*`: `test/stress/realtime/artillery/run-artillery-scenario.mjs`
- `stress:docker:*`, `stress:local:*`: `test/stress/docker/`의 bounded runner
- `stress:reference:*`: `test/stress/reference/`의 참조 환경 단계 실행과 판정([README](./reference/README.md)). 부하 host에서만 돈다
- `test:stress`: 외부 load 실행이 아니라 parser·fixture·redaction·static contract를 검증하는 Vitest lane

## 구조

```txt
apps/api/test/stress/
  env.example
  fixtures/
    stress-fixture.config.ts      # cohort size, prefix, campus/season defaults
    stress-fixture.plan.ts        # deterministic actor/dormitory/cohort plan + safe summary
    stress-fixture.apply-guard.ts # DB mutation explicit opt-in guard
    stress-fixture.materializer.ts # local/staging fixture Prisma materializer/reset plan
    stress-fixture.auth-tokens.ts # seeded actor login token artifact helper
    auth-password-capacity.fixture.ts # login/signup/reset/change 전용 single-use credential artifact
    seed-stress-fixture.ts        # default dry-run, explicit guard 통과 시 DB seed
    reset-stress-fixture.ts       # default dry-run, explicit guard 통과 시 marker-only reset
  safety/
    stress-target.guard.ts        # local/staging/production override guard
    stress-secret-redaction.ts    # report/log secret redaction helper
  http/k6/
    *.k6.js                       # k6 HTTP scenario scripts
    k6-http-scenarios.ts          # Node-side scenario metadata/static validation
    run-k6-scenario.mjs           # k6 CLI + summary parser runner
  realtime/artillery/
    *.yml                         # Artillery Socket.IO scenario scripts
    processor.cjs                 # redaction + connection hold/ticket/ack helper hooks
    run-artillery-scenario.mjs    # Artillery CLI + summary parser runner
  reference/                      # 일회용 AWS 참조 환경의 부하 섞음·실행기·판정기(README.md)
  reports/
    parse-k6-summary.ts           # k6 summary-export safe report parser
    parse-auth-password-capacity-summary.ts # operation별 Argon2id capacity 판정
    parse-artillery-summary.ts    # Artillery summary safe report parser
```

Seed/reset runner는 기본적으로 **dry-run**이다. `STRESS_FIXTURE_APPLY=I_UNDERSTAND_STAGING_FIXTURE`가 있을 때만 local/staging target에서 marker-only fixture row를 만들거나 지운다. Phase 6 HTTP stress script는 k6 외부 CLI를 사용하며 npm dependency를 추가하지 않는다. Production API host에는 k6/Artillery를 설치하지 않고, local 개발 머신/CI/별도 runner에서 실행한다.

## Target guard

필수/주요 env:

- `STRESS_TARGET_URL`: seed/reset/stress 실행 대상 API URL. `http://127.0.0.1:4000`처럼 명시한다.
- `STRESS_ENV`: `local`, `staging`, `production`. 기본값은 `local`이다.
- `STRESS_ALLOWED_HOSTS`: 쉼표/공백 구분 allowlist. 스테이징 host는 여기에 명시한다.
- `STRESS_ALLOW_PRODUCTION`: production-like host 또는 `NODE_ENV=production` 실행은 `I_UNDERSTAND` 값 없이는 실패한다. 단, fixture DB mutation은 production override가 있어도 계속 거부된다.
- `STRESS_FIXTURE_APPLY`: `I_UNDERSTAND_STAGING_FIXTURE`일 때만 local/staging DB seed/reset/token login artifact 생성을 허용한다.
- `STRESS_ACTOR_TOKENS_PATH`: k6가 읽을 actor token artifact 경로. 기본 생성 경로는 `test/stress/reports/.tmp-stress-actor-tokens.json`이다.
- `STRESS_TOKEN_ACTOR_LIMIT`: token artifact에 로그인시킬 actor 수. 기본 32명이다. local smoke에서는 `/api/auth/login` throttle을 피하기 위해 `3`처럼 작게 시작한다.

기본 허용 대상은 localhost, `host.docker.internal`, RFC1918 private IPv4, 또는 `STRESS_ALLOWED_HOSTS`에 명시된 host다. public/production-like host는 explicit override 없이는 거부된다.

## Fixture plan

기본 plan은 다음 기준을 표현한다.

- 가장 큰 실제 cohort 기준: `largestCohortSize=237`
- stress 확장 cohort: `stressCohortSize=946`
- deterministic actor id: `stress-local-actor-0001` 형식
- deterministic user/participant/profile/dormitory id: stress prefix 기반
- fixture season namespace: 실제 학기 seed의 `(campusCode, academicYear, semester)`와 충돌하지 않는 `2099-1`

actor plan에는 seed에 필요한 email/password/token/session 값이 포함될 수 있지만, report/log에 출력할 때는 반드시 `buildStressFixtureSafeSummary` 또는 `redactStressFixtureSecrets`를 거친다.

## 허용되는 report/log 필드

허용:

- actor index, actor id, role
- dormitory id, gender, cohort label
- row count, cohort size, target host, stress env

금지:

- raw email
- password/passphrase
- access/refresh/session token
- `Authorization` header
- cookie/session value
- raw request/response payload 중 secret 포함 가능성이 있는 값

## Local k6 CLI

개발 머신에서는 k6 CLI를 로컬에 설치해 smoke를 바로 검증한다. 이 repo는 k6를 npm dependency로 추가하지 않는다.

```bash
brew install k6
k6 version
```

운영 API instance에 k6를 설치해서 자기 자신을 때리는 구조는 권장하지 않는다. Staging/release 부하는 CI 또는 별도 runner에서 `STRESS_TARGET_URL`을 지정해 실행한다.

## Local Artillery CLI

Realtime Socket.IO stress는 Artillery CLI를 외부 binary로 사용한다. 이 repo는 Artillery를 npm dependency로 추가하지 않는다.

```bash
npm install -g artillery@latest
artillery version
```

운영 API instance에 Artillery를 설치해서 자기 자신을 때리는 구조는 권장하지 않는다. Staging/release 부하는 CI 또는 별도 runner에서 실행한다.

## Release gate runbook / report

Release 전 검증은 local smoke와 staging baseline/peak를 분리해서 기록한다. 운영자는 아래 문서를 기준으로 preflight, 실행 순서, dashboard readout, cleanup을 확인한다.

- Runbook: `docs/runbooks/observability/api-stress-release-runbook.md`
- Report template: `apps/api/test/stress/evidence/renderers/report-template.md`

Report에는 k6/Artillery safe parser 결과와 Grafana/Prometheus/Loki readout만 옮긴다. Raw access token, refresh token, realtime ticket, cookie, Authorization header, email/password, raw payload는 기록하지 않는다.

Auth recovery abuse는 `stress:http:auth-recovery`로 실행하며 실제 user/mail을 만들지 않는 neutral subject만 사용한다. 동일 subject abuse와 분산 요청뿐 아니라 여러 subject가 하나의 campus NAT IP를 공유하는 정상 흐름도 포함한다. Valid grant와 outbox worker race는 PostgreSQL integration lane이 소유한다.

## Argon2id endpoint capacity gate

`stress:docker:auth-password-capacity`는 19MiB Argon2id를 실제 credential endpoint 조합으로 검증한다. 일반 token fixture와 달리 login success/failure, signup, password reset, password change actor를 서로 겹치지 않게 분리하고, signup/reset/change에는 single-use grant/session artifact를 사용한다.

H0 raw hash calibration은 `STRESS_AUTH_HASH_MICRO_LEVELS=1,5,10 pnpm --dir apps/api stress:auth:hash-micro`로 실행한다. 기본 matrix는 `1,5,10,20,40,100`이며 report에는 latency/RSS/count만 남는다. 이 결과도 reference container 밖의 로컬 실행이면 release 승인 근거가 아니다.

```bash
# 짧은 local wiring smoke. release capacity evidence로 사용하지 않는다.
STRESS_COHORT_SIZE=12 \
STRESS_LARGEST_COHORT_SIZE=4 \
STRESS_AUTH_CAPACITY_SIGNUP_COUNT=16 \
STRESS_AUTH_CAPACITY_PROFILE=h1 \
STRESS_AUTH_CAPACITY_RATE=1 \
STRESS_AUTH_CAPACITY_DURATION=10s \
pnpm --dir apps/api stress:docker:auth-password-capacity

# 승인된 production-like 환경에서는 H1~H9를 한 번에 하나씩 실행한다.
STRESS_AUTH_CAPACITY_PROFILE=h4 \
pnpm --dir apps/api stress:docker:auth-password-capacity
```

- raw artifact는 `test/stress/reports/.tmp-*`에 mode `0600`으로 만들고 실행 뒤 제거한다.
- report에는 operation별 p95/p99/error와 threshold 결과만 남기며 email, password, grant, token, encoded hash는 남기지 않는다.
- 로컬 smoke 성공은 fixture/API/k6/report/cleanup 배선만 증명한다. 최종 GO/NO-GO에는 계획 문서의 4GB/2vCPU host, API 1.5 CPU/1536MiB, RDS 조건에서 H1~H9와 CPU/RSS/DB evidence가 필요하다.

4GB/2CPU로 제한한 Docker engine에서 관측 stack까지 포함한 local constrained rehearsal은 다음 명령으로 실행한다.

```bash
pnpm --dir apps/api stress:local:preflight
pnpm --dir apps/api stress:local:auth-password
```

이 경로는 engine resource가 정확히 제한되지 않으면 시작 전에 실패한다. 전체 profile 순서, 장시간 H8 opt-in, 결과 해석과 cleanup은 `docs/runbooks/observability/auth-password-capacity-rehearsal-runbook.md`를 따른다. Local constrained 결과는 외부 app host나 managed PostgreSQL capacity 증명이 아니다.

## Authenticated fixture flow

```bash
# 1) 안전한 dry-run 계획 확인
pnpm --dir apps/api stress:fixture:plan
STRESS_TARGET_URL=http://127.0.0.1:4000 pnpm --dir apps/api stress:fixture:seed

# 2) local/staging 전용 실제 seed/reset/token. production target에서는 실패한다.
STRESS_TARGET_URL=http://127.0.0.1:4000 \
STRESS_FIXTURE_APPLY=I_UNDERSTAND_STAGING_FIXTURE \
pnpm --dir apps/api stress:fixture:seed

STRESS_TARGET_URL=http://127.0.0.1:4000 \
STRESS_FIXTURE_APPLY=I_UNDERSTAND_STAGING_FIXTURE \
STRESS_TOKEN_ACTOR_LIMIT=3 \
pnpm --dir apps/api stress:fixture:tokens

STRESS_TARGET_URL=http://127.0.0.1:4000 \
STRESS_FIXTURE_APPLY=I_UNDERSTAND_STAGING_FIXTURE \
pnpm --dir apps/api stress:fixture:reset
```

`stress:fixture:tokens`는 `/auth/login`을 호출해 access token artifact를 만들며, 파일은 `.tmp-*` local artifact로 git에 포함하지 않는다. local 기본 throttling에서는 같은 IP의 짧은 시간 대량 로그인이 429가 될 수 있으므로 smoke는 `STRESS_TOKEN_ACTOR_LIMIT=3`으로 시작하고, 큰 cohort token 생성은 rate-limit window를 고려해 별도 runner에서 수행한다.

## Commands

```bash
pnpm --dir apps/api stress:fixture:plan
STRESS_TARGET_URL=http://127.0.0.1:4000 pnpm --dir apps/api stress:fixture:seed
STRESS_TARGET_URL=http://127.0.0.1:4000 pnpm --dir apps/api stress:fixture:reset

STRESS_TARGET_URL=http://127.0.0.1:4000 pnpm --dir apps/api stress:http:smoke
STRESS_TARGET_URL=https://staging.example.internal STRESS_ALLOWED_HOSTS=staging.example.internal pnpm --dir apps/api stress:http:baseline
STRESS_TARGET_URL=https://staging.example.internal STRESS_ALLOWED_HOSTS=staging.example.internal pnpm --dir apps/api stress:http:peak
STRESS_TARGET_URL=https://staging.example.internal STRESS_ALLOWED_HOSTS=staging.example.internal pnpm --dir apps/api stress:http:spike
STRESS_TARGET_URL=https://staging.example.internal STRESS_ALLOWED_HOSTS=staging.example.internal pnpm --dir apps/api stress:http:soak
STRESS_TARGET_URL=https://staging.example.internal STRESS_ALLOWED_HOSTS=staging.example.internal pnpm --dir apps/api stress:http:score-cohort
STRESS_TARGET_URL=https://staging.example.internal STRESS_ALLOWED_HOSTS=staging.example.internal pnpm --dir apps/api stress:http:auth-login
STRESS_TARGET_URL=http://127.0.0.1:4000 STRESS_ACTOR_TOKENS_PATH=test/stress/reports/.tmp-stress-actor-tokens.json pnpm --dir apps/api stress:realtime:smoke
```

`stress:fixture:seed`와 `stress:fixture:reset`은 기본값에서는 DB를 변경하지 않고 guarded dry-run summary만 출력한다. 인증 기반 mix를 실행하려면 local/staging DB에 fixture를 seed하고 `stress:fixture:tokens`로 만든 artifact 경로를 `STRESS_ACTOR_TOKENS_PATH`에 지정한다. `stress:http:*`는 `k6` CLI가 설치되어 있어야 실행되며, summary-export 결과를 safe report로 변환한다. `STRESS_ACTOR_TOKENS_PATH`는 runner가 API root 기준 절대 경로로 정규화하므로 위처럼 상대 경로로 줄 수 있다. `stress:realtime:smoke`는 Artillery CLI와 actor token artifact가 있어야 실행되며, one-time realtime ticket을 runner가 사전 발급해 Socket.IO handshake auth에 주입하고 `/notifications` 연결을 1초 동안 유지한다. 채팅 시나리오는 API가 `/chat`을 등록하지 않는 동안 돌리지 않는다. 대규모 realtime baseline/peak는 ticket-per-VU 발급/분배 전략이 별도로 필요하므로 release gate에서 다룬다.
