# apps/api 실행 · 테스트 가이드

이 문서는 `apps/api`를 처음 실행하거나, 로컬에서 Prisma/Nest 환경을 검증하려는 개발자를 위한 빠른 안내서다.

핵심 목표:

- 로컬 DB를 띄운다
- schema를 반영하고 seed를 넣는다
- API를 실행한다
- 기본 검증 명령과 테스트 계정을 바로 확인한다

## 1. 기본 구성

- API 런타임: NestJS 12
- ORM: Prisma 7
- DB: PostgreSQL 18
- Prisma schema: `packages/database/prisma/schema.prisma`
- Prisma config: `packages/database/prisma.config.ts`
- Prisma Client·enum·TypedSQL: 공유 DB package `@repo/database`의 진입점 `@repo/database/client`·`@repo/database/enums`·`@repo/database/sql`([README](../../packages/database/README.md))
- Seed script: `apps/api/prisma/seed.js`

## 2. 환경변수

로컬 개발 기본 파일:

- `apps/api/.env`
- 예시: `apps/api/.env.example`

예시 값:

```env
# 앱 런타임이 사용하는 URL. 운영에서는 pooled / pooler URL 권장.
DATABASE_URL="postgresql://dormduri_dev:dormduri_dev_password@localhost:5432/dormduri?schema=public"
# Prisma CLI가 사용하는 direct URL. 운영에서는 세션 유지 가능한 direct URL 권장.
DIRECT_URL="postgresql://dormduri_dev:dormduri_dev_password@localhost:5432/dormduri?schema=public"
PORT=4000
VERIFICATION_CODE_HMAC_SECRET="<generate-with-openssl-rand-base64-32>"
AUTH_PERSISTENCE_HMAC_SECRET="<generate-with-openssl-rand-base64-32>"
AUTH_PERSISTENCE_HMAC_KEY_VERSION="v1"
AUTH_MAIL_ENVELOPE_ENCRYPTION_KEY_BASE64="<generate-with-openssl-rand-base64-32>"
AUTH_MAIL_ENVELOPE_KEY_VERSION="v1"
```

권장:

```bash
cp apps/api/.env.example apps/api/.env
```

환경 정책:

- `development`: Prisma CLI(`prisma:generate`, migrate 등)는 stale shell/tmux env로 인한 P1000을 막기 위해 `apps/api/.env`를 로컬 source of truth로 보고 inherited `DATABASE_URL`/`DIRECT_URL`을 덮어쓴다.
- `test`: integration sandbox가 주입하는 disposable schema URL을 보존하기 위해 `.env`가 이미 주입된 `DATABASE_URL`/`DIRECT_URL`을 덮어쓰지 않는다.
- `production`: `DATABASE_URL`, `DIRECT_URL`, `VERIFICATION_CODE_HMAC_SECRET`, `AUTH_PERSISTENCE_HMAC_SECRET`, `AUTH_MAIL_ENVELOPE_ENCRYPTION_KEY_BASE64` 누락 시 앱 시작 실패. `AUTH_PERSISTENCE_HMAC_KEY_VERSION`은 digest prefix/rotation marker이며 secret과 함께 변경 이력을 관리한다. secret manager/infra 주입값을 `.env`로 덮어쓰지 않는다.

운영 권장 연결 경로:

- **앱 런타임**: `DATABASE_URL` → pooled / external pooler / provider pooler URL
- **Prisma CLI**: `DIRECT_URL` → migrate / validate / admin 용 direct connection

선택적 pool 튜닝 환경변수:

- `DATABASE_POOL_MAX`
- `DATABASE_POOL_MIN`
- `DATABASE_ADAPTER_CONNECT_TIMEOUT_MS`
- `DATABASE_ADAPTER_IDLE_TIMEOUT_MS`
- `DATABASE_QUERY_TIMEOUT_MS`
- `DATABASE_STATEMENT_TIMEOUT_MS`
- `DATABASE_APPLICATION_NAME`
- `PRISMA_QUERY_LOG_EVENTS`: `1/true/yes/on`이면 Prisma query event를 활성화한다. 통합 테스트 SQL trace처럼 실패 시점 진단이 필요할 때만 켠다.

현재 auth transport는 JWT bridge 대신 DB-backed opaque session token을 사용하므로 `JWT_SECRET`은 더 이상 API 런타임 필수 환경변수가 아니다. 실제 운영/배포에서는 남은 DB/HMAC/provider secret을 반드시 환경변수 또는 secret store로 주입해야 한다.

## 3. 로컬 실행 순서

repo root 기준:

```bash
pnpm db:up
pnpm --dir packages/database prisma:migrate
pnpm db:seed
pnpm --dir apps/api start:dev
```

로컬 DB 이름이 `dormduri`가 되기 전에 만든 dev DB는 새로 만든다. 그 DB가 5432에 떠 있으면 `pnpm db:up`은 port를 이미 쓰고 있어 새 DB를 띄우지 못하고(`port is already allocated`), DB에 붙는 명령(`prisma:migrate`, `prisma generate --sql`을 부르는 `prisma:generate`·`pnpm api:check`)은 옛 DB에 붙어 새 사용자 인증 실패(`P1000`)로 멈춘다. 옛 데이터는 옮기지 않는다(보존 암호 결속 값과 baseline index 이름이 바뀌어 새 코드와 맞지 않는다).

1. 옛 dev DB를 멈춰 port 5432를 비운다: `docker stop knu-roommate-postgres-dev`(옛 이름). 되돌릴 때 쓰므로 지우지 않는다.
2. 위 순서의 `pnpm db:up` → `pnpm --dir packages/database prisma:migrate` → `pnpm db:seed`로 새 DB(`dormduri-postgres-dev`, volume `dormduri-dev_dormduri-postgres-data`)를 띄우고 채운다. 빈 DB라 `prisma:migrate`는 새 migration 이름을 묻지 않는다.
3. `apps/api/.env`가 있으면 Prisma CLI가 그 값을 먼저 쓰므로(2절) `DATABASE_URL`·`DIRECT_URL`을 2절 예시 값으로 고친다. Dockerized stress smoke가 만든 `infra/user-host/api/.env.api`가 있으면 smoke가 그 파일을 다시 만들지 않고 쓰므로 그 안 `DATABASE_URL`·`DIRECT_URL`·`*_DATABASE_URL`의 사용자·암호·DB 이름도 고친다.
4. 옛 데이터가 필요하면 새 DB를 멈춘 뒤(`docker stop dormduri-postgres-dev`, 두 DB가 같은 port를 쓴다) 옛 container를 다시 띄워 직접 읽는다. 남은 옛 이름 자원은 [로컬 환경 runbook](../../infra/rehearsal/runbooks/local-environments.md#옛-이름-자원)에서 골라 지운다.

`docker-compose.dev.yml`은 compose project 이름을 `dormduri-dev`로 고정하므로 이 저장소의 checkout 여럿이 같은 dev DB를 쓴다. 한 번에 한 checkout에서만 띄운다. 다른 checkout으로 옮긴 뒤 `prisma:migrate`가 적용된 migration이 바뀌었거나 DB와 다르다고 알리고 멈추면(DB는 바뀌지 않음), 로컬 데이터를 지워도 될 때 `pnpm --dir packages/database exec prisma migrate reset` 뒤 `pnpm db:seed`로 맞춘다.

웹까지 함께 띄우려면:

```bash
pnpm dev
```

DB 제어 명령:

```bash
pnpm db:up
pnpm db:down
pnpm db:logs
```

## 4. Prisma / DB 기본 명령

### 4-1. schema validate

```bash
pnpm --dir packages/database prisma:validate
```

### 4-2. Prisma Client generate

```bash
pnpm --dir apps/api prisma:generate
```

생성 경로:

```text
packages/database/src/generated/prisma
```

API의 `prisma:generate`는 `@repo/database`의 `prisma:generate`(TypedSQL을 함께 만드는 `prisma generate --sql`)와 `build`(`dist`)를 차례로 부른다. 이동 전 생성 위치 `apps/api/src/generated/prisma`가 남아 있으면 먼저 지운다.

주의:

- TypedSQL generate는 SQL 파일 타입 추론을 위해 DB 연결이 필요하다.
- `pnpm api:check`, `pnpm api:build`, `pnpm api:test` 실행 전에는 로컬 PostgreSQL이 떠 있고 migration이 적용된 상태여야 한다.

### 4-3. migration 생성 / 적용

개발 중 schema 변경은 `migrate dev` 기준으로 반영한다.

```bash
pnpm --dir packages/database prisma:migrate
```

필요하면 migration 상태를 먼저 확인한다.

```bash
pnpm --dir packages/database exec prisma migrate status
```

### 4-4. seed 실행

```bash
pnpm db:seed
```

## 5. 테스트 계정

공통 비밀번호:

```text
1q2w3e4r
```

주요 계정:

| 검증 시나리오           | 이메일                          | 닉네임         | 비고                |
| ----------------------- | ------------------------------- | -------------- | ------------------- |
| 운영 캠퍼스 기본 로그인 | `test@kangwon.ac.kr`            | `테스트춘천남` | 춘천 / `ASSIGNED`   |
| 운영 캠퍼스 여성 검증   | `test-f@kangwon.ac.kr`          | `테스트춘천여` | 춘천 / `ASSIGNED`   |
| 비운영 캠퍼스 남성 검증 | `test-samcheok-m@kangwon.ac.kr` | `테스트삼척남` | 삼척 / `UNASSIGNED` |
| 비운영 캠퍼스 여성 검증 | `test-samcheok-f@kangwon.ac.kr` | `테스트삼척여` | 삼척 / `UNASSIGNED` |
| 비운영 캠퍼스 남성 검증 | `test-dogye-m@kangwon.ac.kr`    | `테스트도계남` | 도계 / `UNASSIGNED` |
| 비운영 캠퍼스 여성 검증 | `test-dogye-f@kangwon.ac.kr`    | `테스트도계여` | 도계 / `UNASSIGNED` |

## 6. 검증 명령

루트 public command는 fresh checkout에서 단독 실행할 수 있도록 Shared build와 Prisma generation을 포함한다.
GitHub Actions는 `pnpm api:prepare`를 한 번 실행한 뒤 prepared command를 사용해 같은 준비를 반복하지 않는다.

| 목적           | 로컬 public command         | CI prepared command                  |
| -------------- | --------------------------- | ------------------------------------ |
| 준비           | public command가 자동 수행  | `pnpm api:prepare`                   |
| lint/typecheck | `pnpm api:check`            | `pnpm api:check:prepared`            |
| unit           | `pnpm api:test`             | `pnpm api:test:prepared`             |
| integration    | `pnpm api:test:integration` | `pnpm api:test:integration:prepared` |
| E2E            | `pnpm api:test:e2e`         | `pnpm api:test:e2e:prepared`         |
| stress harness | `pnpm api:test:stress`      | `pnpm api:test:stress:prepared`      |
| 전체 test      | `pnpm api:test:ci`          | 각 test lane을 개별 실행             |
| build          | `pnpm api:build`            | `pnpm api:build:prepared`            |

Prepared command는 CI 내부 capability다. 로컬에서는 개별 명령의 독립 실행성을 보존하는 public command를 기본으로 사용한다.
Integration local/full command는 suite별 UUID schema와 worker 2를 사용하고, Hosted CI는 독립 PostgreSQL runner 두 개가
stable shard를 하나씩 소유한다. E2E는 worker 1을 유지하며 Dockerized real load는 일반 PR gate가 아닌 rehearsal 범위다.

Runtime emit은 `nest-cli.json`과 `.swcrc`가 소유하는 ESM SWC builder를 사용한다. SWC는 typecheck를 수행하지 않으므로
`pnpm api:check`와 CI static gate의 TypeScript `noEmit` 검증을 제거하지 않는다. Production build는 test source와 declaration을
emit하지 않으며 `dist/main.js`, source map, decorator metadata를 보존한다.

운영 시작 명령은 `start:prod`와 image CMD가 같은 `node --import ./dist/instrument.js dist/main.js`다. `dist/instrument.js`는 Sentry DSN이
있을 때만 SDK를 켜고, 다른 module보다 먼저 실려야 한다. Image build는 `dist`에 debug ID를 넣은 뒤 source map을 실행 image에서
지우고, 지운 map과 같은 JS는 `docker build --target source-maps --output <디렉터리>`로 꺼낸다. 꺼낸 map에는 원본 code(`sourcesContent`)가 없어 Sentry는
원본 file·줄까지만 보인다.

### 6-1. 최소 실행 확인

```bash
pnpm --dir packages/database prisma:validate
pnpm --dir packages/database prisma:migrate
pnpm db:seed
pnpm --dir apps/api start:dev
```

### 6-2. 빌드 검증

```bash
pnpm --dir apps/api build
```

### 6-3. 테스트

```bash
pnpm api:test
pnpm api:test:integration
pnpm api:test:e2e
pnpm api:test:stress
```

### 6-4. lint/typecheck

```bash
pnpm api:check
```

변경 파일만 먼저 보고 싶으면:

```bash
pnpm --dir apps/api exec eslint \
  src/platform/runtime/app.config.ts \
  src/user/auth/config/auth.config.ts \
  src/platform/database/database.config.ts \
  src/platform/database/prisma.service.ts \
  --no-warn-ignored
```

`packages/database`의 진입점과 `prisma.config.ts`는 `pnpm database:lint`가 본다.

## 7. 실행 후 확인 포인트

### 7-1. DB seed 확인

예시:

```bash
docker exec dormduri-postgres-dev \
  psql -U dormduri_dev -d dormduri \
  -c 'SELECT a.email, d.nickname, b.campus, b.gender FROM "UserAccount" a JOIN "UserDisplayIdentity" d ON d."userId" = a.id JOIN "UserProfileBasics" b ON b."userId" = a.id ORDER BY a.email;'
```

### 7-2. API smoke 확인

서버 실행 후 예시:

```bash
curl "http://localhost:4000/api/seasons/current?campus=CHUNCHEON"
curl "http://localhost:4000/api/dormitories?campus=CHUNCHEON&gender=M"
```

인증이 필요한 API는 로그인 후 access token을 붙여 호출한다.

## 8. 참고 문서

- season date-only 규칙:
  - `docs/architecture/data/date-only-normalization-rule.md`

## 9. 모듈 경계

`src/`의 module은 업무 context로 묶이고 context는 한 방향 층이다. 구조 결정은
[BE 결정 기록 `be.domain.owner-unit/user-account`](../../docs/architecture/decisions/be.md#bedomainowner-unituser-account)이고, module 소속·공개 entry·
좁은 금지의 값은 [`context-manifest.json`](./context-manifest.json)이 소유한다. 판정은 unit lane의
`test/architecture/contexts/context-graph.spec.ts`가 하고, 판정 code는 백오피스 API와 함께 쓰는 `packages/eslint-config/context-graph/`에 있다.

```text
platform ← compliance ← moderation ← user ← engagement ← matching ← safety ← app
```

- 위 context는 아래 context의 공개 entry만 import하고, 아래 context는 위 context를 import하지 않는다. 같은 context 안 module은 서로 import할
  수 있다(아래 `restrictions`가 막는 것은 제외).
- 다른 context의 파일은 `#<context>/<module>/….js`로 적고(예: `#matching/chat/chat.module.js`), 같은 context 안은 상대 경로로 적는다. module 이름이
  context 이름과 같으면 한 번만 적는다(`#platform/…`, `#moderation/…`). 파일은 `src/<context>/<module>/`에 있다(`#matching/home/…`은 `src/matching/home/`).
  이름과 폴더의 짝은 manifest의 `modules`가 정한다. 파일은 가장 깊은 폴더의 module에 속하므로 manifest의 glob `platform/**`는 `platform/health/` 파일을 포함하지 않는다. app 층 파일은 `src/`의 모든 context를, test 파일은 `src/`의 context와
  `test/`의 공용 파일(`#api-test/….js`)을 이렇게 적는다.
- `#…`를 파일로 푸는 표는 `package.json`의 `imports`다. 손으로 고치지 않고 `pnpm --dir apps/api context:specifiers`가 manifest에서 만든다. build한
  image는 `dist`를 읽고, typecheck·ESLint·Vitest·`ts-esm-loader.mjs`는 조건 `dormduri-source`로 `src`를 읽는다.
- 거꾸로 필요한 호출은 아래 context가 port(interface)와 registry를 공개 entry에 두고, 위 context module이 구현을 등록한다. 보존 archive
  처리기가 이 모양이다: 각 owner module이 `compliance/retention/composition/retention-target-handler.registry.ts`에 등록하고 retention은 그 module을
  import하지 않는다.
- 구현이 하나 꼭 있어야 하는 port의 registry는 `platform/composition/required-port.ts`의 `RequiredPort`를 상속한다. `app/app.module.ts`가 import하는
  `RequiredPortsCheckModule`이 시작할 때 구현이 없는 port를 찾아 이름을 적고 시작을 멈춘다. port를 더해도 이 검사는 고치지 않는다. 예는
  `compliance/legal/ports/`(`auth`가 구현), `user/profiles/ports/`(`season-participants`·`matches`·`safety`가 구현), `matching/public-profiles/ports/`(`safety/blocks`가 구현)다.
  구현 여럿을 모두 읽어야 하면 구현마다 registry를 하나씩 둔다. 그래야 빠진 하나의 이름이 시작 실패에 남는다. 예는 탈퇴 hold 원천 목록
  `ACCOUNT_DELETION_HOLD_SOURCES`(`user/account-lifecycle/ports/account-deletion-hold-source.port.ts`)다.
- route의 인증 접근 선언(`@Public()`·`@RequireCapability()`·`@CurrentUser()` 등)과 actor type은 `platform/security/access/**`에 있어 모든 context가 쓴다.
  선언을 읽어 요청을 막는 guard와 session 판정은 auth에 있다.
- module README의 import 설명이 이 절보다 넓게 읽히면 이 절과 manifest를 따른다.
- app 층은 조립 root(manifest `compositionRoots`: `src/app/`의 `app.module.ts`, `lifecycle/`, 설정 집계 `config/`, runtime 준비 `bootstrap/`, 복원 재적용
  CLI `restore-replay/`와 여러 context를 함께 조립하는 spec)이고 그 위에 `src/` 바로 아래 진입 파일(`entryFiles`)이 있다. 둘은 모든 context를 조립하지만 `restrictions`는 지킨다.
- 여러 context가 쓰는 공개 port는 넷이다. 회원 문맥 읽기 `user/members/**`, auth 접근 port(`user/auth/auth.module.ts`·
  `user/auth/access/authenticated-user.guard.ts`·`user/auth/application/auth-actor-context.resolver.ts`), 보존 참여 port(manifest compliance `public`의 `retention/` 줄 가운데 `catalogue`·`disposal` 밖),
  탈퇴 port `user/account-lifecycle/ports/**`다. 탈퇴 port에서 hold 원천 다섯과 재가입 제한 판정은 `chat`·`season-participants`·`safety`·`support`가
  등록하고, 다시 가입한 계정에 이을 기록은 `safety`·`season-participants`가, 탈퇴 이유를 세는 port는 `member-feedback`이 등록하고, 지금 시즌과 참여를 답하는 port와 이용이 제한된 회원의 시즌 참여를 끝내는 port는
  `season-participants`만 구현한다. 비밀번호 hash는 auth 안에서만 계산하고 가입은 hash port
  `AuthPasswordHasher`를 쓴다.
- `restrictions`는 층과 공개 entry보다 좁은 금지다: user 안 module 순서(`accounts` ← `auth`·`profiles` ← `members`, `account-lifecycle`이 맨 위),
  auth 접근 port, 보존 참여 port와 탈퇴 port를 쓰는 module 목록, 보존 payload disclosure, 비밀번호 hash, 설정 집계.
  항목마다 이유가 `message`에 있다. 항목이 가리키는 파일이나 이름, context가 사라지면 test가 실패한다. 돌아오면 안 되는 대상만 `absent`로 적는다.
- 보존 contract `compliance/retention/catalogue/**`(보존 목록과 기간 상수)와 `compliance/retention/disposal/**`(파기 작업의 type)는 `src/`의 다른 파일을 import하지 않는
  순수 data·type이라 platform 위 모든 module이 쓴다. 순수성은 `test/architecture/domains/compliance/retention-catalogue.spec.ts`가 본다.
- 지금 남은 위반은 [`context-graph.baseline.json`](./context-graph.baseline.json)에 `<source> -> <target>` 줄로 적혀 있다. `upward`는 위 층 import,
  `nonPublic`은 공개 entry 밖 import다. 기준선은 줄이기만 한다. test는 지금 위반과 기준선이 같은지만 보므로 줄을 손으로 더하면 통과한다. 늘어난
  기준선은 리뷰에서 막는다.
- 층·공개 entry·`restrictions` 판정은 `src` 파일의 import·re-export·literal dynamic import·`import()` type을 본다. `test/` 파일은 import와 `vi.mock` 같은
  mock의 module 인자가 파일로 풀리는지와 적는 방법만 본다. 변수에 담아 `import()`에 넘기는 경로처럼 `./….js`나 `#….js` 모양인 문자열도 app 파일을 가리키면
  적는 방법을 본다. `@repo/*`
  library 사이 방향은 project graph 검사가 지킨다([infra 결정 `infra.arch.code-unit`](../../docs/architecture/decisions/infra.md#infraarchcode-unit)). 어느 context가 어느 domain library를
  import하는지는 아무 검사도 보지 않는다.
- ESLint 규칙 `api/context-imports`는 같은 판정 code로 고치는 파일의 위반을 import 줄에 보인다. 기준선에 남은 줄과 manifest가 맞는지는 graph test만 본다.
  그 밖에 ESLint가 직접 막는 것은 모든 `src/` 파일의 `forwardRef`, auth 밖의 `@repo/account-contract` auth 정책 export, spec 파일의
  `node:fs`·`node:fs/promises`다.
- 백오피스 API와 함께 쓰는 server code는 domain data-access library(`@repo/<domain>-data-access`)에 둔다. module은 그 함수에
  transaction client를 넘겨 부르고, library는 이 API code와 framework를 import하지 않는다([BE 결정 `be.domain.owner-unit/backoffice`](../../docs/architecture/decisions/be.md#bedomainowner-unitbackoffice)).

### 파일이나 import를 더할 때

| 하는 일                                       | 할 것                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 있던 module 폴더 안에 새 파일                 | 할 것이 없다. 다른 context가 import해야 하는 파일이면 manifest의 그 context `public`에 적는다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 새 최상위 module                              | manifest의 그 context `modules`에 한 줄을 더하고 밖에서 쓰는 파일만 `public`에 적는다. 그다음 `pnpm --dir apps/api context:specifiers`로 `package.json`의 `imports`를 맞춘다. `src/` 바로 아래에 새 파일을 두지 않는다. 새 module의 기본 자리는 그 context의 있던 module보다 위다: user의 새 module은 accounts·profiles·account-lifecycle과 auth 내부를 import하지 못하고, accounts·auth·profiles·members는 그 새 module을 import하지 못한다. compliance의 새 module은 retention이 import하지 못한다. 이 기본을 바꿔야 하면 앞의 것은 그 restriction의 `except`에, 뒤의 둘은 `allow`에 module을 더하고 PR 본문에 이유를 적는다 |
| import 적는 방법이 틀렸다는 실패              | `pnpm --dir apps/api context:specifiers`를 실행한다. 맞는 줄은 그대로 두므로 여러 번 돌려도 같다. `--check`를 붙이면 고칠 파일만 알리고 쓰지 않는다                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| dev를 받다 import 줄이 충돌함                 | 어느 쪽이든 파일로 풀리는 줄을 고른 뒤 `pnpm --dir apps/api context:specifiers`를 실행한다. 남은 줄은 이 명령이 규칙대로 고친다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 위 층이나 공개 entry 밖 import가 필요함       | 기준선에 더하지 않는다. 아래 context가 정한 port를 위 context가 구현하게 하거나 공개 entry를 거친다. 공개 entry를 넓히면 PR 본문에 이유를 적는다                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `restrictions` 위반                           | 기준선에 적을 자리가 없다. 실패 줄 끝의 문장이 가리키는 port나 owner로 바꾼다. module이 그 port의 새 사용자이면(보존 archive에 넘기는 새 module, 탈퇴 hold 원천을 가진 새 기능 등) 그 restriction의 `except`에 더하고 PR 본문에 이유를 적는다. 금지를 지우거나 `to`를 좁히려면 결정 기록을 함께 고친다                                                                                                                                                                                                                                                                                                                         |
| 위반을 고침, 또는 dev를 받은 뒤 test가 실패함 | `pnpm --dir apps/api context:baseline`을 실행하고 줄어든 기준선을 commit한다. 이 명령은 고친 줄을 지우기만 하고, 새 위반이 있으면 파일을 그대로 두고 실패한다. 기준선을 다시 만드는 명령은 이것 하나다                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 기준선에 있는 파일을 옮기거나 이름을 바꿈     | 그 줄의 경로만 새 경로로 직접 고친다. 줄 수는 늘리지 않는다                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
