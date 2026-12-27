# @repo/retention-data-access

탈퇴 뒤 제한 보존 개인정보(RRPD)의 봉투 암호·key·HMAC·보존 정지(hold)·보관 payload 규칙을 담은 domain data-access
library(`type:data-access-api`, `scope:retention`)입니다. 사용자 API가 봉인하고, 개인키를 가진 백오피스 API만 엽니다. library 이름·
type·tag의 기준은 결정 기록 [`infra.arch.code-unit`](../../../docs/architecture/decisions/infra.md#infraarchcode-unit)이 소유하고,
보존·열람 규칙은 [data-retention 정책](../../../docs/policies/data-retention.md)이 소유합니다.

## 공개 surface

- `@repo/retention-data-access` 하나(`src/index.ts`)만 export합니다.
- `envelope.ts`: 봉투 v2(X25519 ephemeral ECDH, HKDF-SHA256, AES-256-GCM, 호출하는 쪽 AAD)를 봉인하고 엽니다. 열기는 v2와 옛
  대칭 봉투 v1(`aes-256-gcm`)을 함께 받고, 봉인은 v2만 만듭니다. 열 key version이 없으면
  `RetentionEnvelopeKeyUnavailableError`를 던집니다.
- `keys.ts`: 봉인용 공개 key(`createRetentionSealKey`), 열기용 keyring(`createRetentionOpenKeyring`, version 중복 거부), key
  pair 생성, key version 이름 규칙(`[A-Za-z0-9._-]` 1~64자)을 둡니다. `parseRetentionOpenKeyrings`는 용도 일곱의 열 key 목록을 담은
  JSON object를 용도별 keyring으로 읽고, 용도가 빠지거나 비거나 모르는 용도가 있으면 값을 담지 않은 오류를 던집니다. key는 raw 32 byte base64입니다.
- `hmac.ts`: email hash·익명 행위자 key·payload digest를 HMAC-SHA256(domain 분리 접두사 포함)으로 만듭니다. key는 32 byte
  이상이어야 합니다. 저장소에 있는 local key와 그 version 이름 상수도 두며, 두 API는 production에서 이 값을 거부합니다.
- `holds.ts`: 보존 정지를 걸고 풉니다. 마지막 정지가 풀리면 폐기 시각을 푼 시각으로 둡니다.
- `account-carryovers.ts`: `findCarriedAccountIds`가 지금 계정에 이어진 탈퇴 계정의 id를 읽습니다. 보관이 끝난 것은 뺍니다. 부르는
  쪽은 세는 조치가 있는 계정만 응답에 담습니다. 백오피스 API가 씁니다.
- `payloads.ts`: 보관 payload의 schema version별 parser입니다. 닉네임·학적 감사 기록은 version 1(event 원본)과 version 2(필요한
  field만)를 함께 읽습니다.

## 의존 규칙

- dependency는 `@repo/account-contract`(email 정규화), `@repo/database`(Prisma client·enum·TypedSQL), `zod`뿐이고, Node
  API는 `node:crypto`만 씁니다. framework와 app을 import하지 않습니다. `eslint.config.mjs`의 import 허용 목록이 이를 막습니다.
- project 사이 의존은 `package.json` `nx.tags`와 project graph 검사(`scripts/ci/lanes/project-graph-boundary.mjs`)의 tag 허용
  표가 막습니다.
- 사용자 API는 봉인·HMAC·hold만 쓰고 봉투를 열지 않습니다. 열람 경계는 `apps/api/test/architecture`의 retention 봉투 경계
  spec이 지킵니다.

## 명령

- build: `pnpm --dir packages/retention/data-access build`. `@repo/database` client를 만든 다음에 build합니다. API
  `ci:prepare`와 root `pnpm retention:build`가 이 순서로 부릅니다.
- test: `pnpm --dir packages/retention/data-access test`(spec은 `src` 안 source 옆).
- lint·typecheck: `pnpm retention:lint`, `pnpm retention:typecheck`. root `pnpm lint`·`pnpm typecheck`·`pnpm check`가 함께
  돌립니다.
