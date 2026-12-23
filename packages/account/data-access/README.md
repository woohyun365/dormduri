# @repo/account-data-access

회원 찾기와 회원 상세 읽기를 담은 domain data-access library(`type:data-access-api`, `scope:account`)입니다. 지금 쓰는 곳은 백오피스
API뿐입니다. library 이름·type·tag의 기준은 결정 기록
[`infra.arch.code-unit`](../../../docs/architecture/decisions/infra.md#infraarchcode-unit)이 소유하고, 운영자가 회원 정보를 여는 규칙의
원본은 [운영자 접근 정책](../../../docs/policies/operator-access.md)(`OA-R12`)입니다.

## 공개 surface

- `@repo/account-data-access` 하나(`src/index.ts`)만 export합니다.
- `member-lookup.ts`: 학교 메일 전체나 닉네임 전체가 같은 회원 하나의 id를 찾습니다. 정규화는 `@repo/account-contract`의 함수를
  쓰므로 가입 때와 같습니다. 일부 일치 검색은 없고 탈퇴한 회원은 찾지 않습니다.
- `member-detail.ts`: `readMemberDetail(tx, userId, now)`가 회원 하나의 상태, 로그인 실패·잠금, 최근 30일 인증 사건(100건까지), 계정·
  닉네임·학업 변경 이력(50건씩)을 읽습니다.
  - 읽는 열을 모두 이름으로 적습니다. `backoffice_runtime`은 그 열에만 SELECT 권한이 있으므로
    ([grant 표](../../../infra/database/README.md#grant-표)) 열을 더하면 권한 행도 함께 더합니다. 요청 IP·browser hash와 학업 값(단과대·출생
    연도)은 읽지 않습니다.
  - 비밀번호가 틀린 로그인 실패와 잠금 사건에는 회원 id가 없고 메일 hash만 있습니다. 그 회원의 가입·로그인 성공 사건에 남은 메일 hash로
    찾고, 계정을 만들기 전 사건과 다른 회원의 사건은 뺍니다. 가입·로그인 성공 사건이 보존 기간(90일)이 지나 하나도 없으면 hash로 찾는
    사건은 나오지 않습니다. 메일 hash의 key version을 바꾸면, 바꾼 뒤의 실패 사건은 그 회원이 다시 로그인에 성공한 뒤에 나옵니다.
  - 탈퇴한 회원은 id·종류·상태·시각만 주고 이력을 읽지 않습니다.
  - `now`는 부르는 쪽 transaction의 DB 시각입니다.

열람 감사와 응답 형식은 부르는 app이 소유합니다. 이 library는 감사 없이 회원 정보를 주므로, 부르는 쪽이 같은 transaction에서 열람 감사를
씁니다.

## 의존 규칙

- dependency는 `@repo/account-contract`(메일·닉네임 정규화)와 `@repo/database`(Prisma client type·enum)뿐입니다. framework와 app을
  import하지 않습니다. `eslint.config.mjs`의 import 허용 목록이 이를 막습니다.
- project 사이 의존은 `package.json` `nx.tags`와 project graph 검사(`scripts/ci/lanes/project-graph-boundary.mjs`)의 tag 허용
  표가 막습니다. 두 Web은 의존할 수 없습니다.

## 명령

- build: `pnpm --dir packages/account/data-access build`. `@repo/account-contract`와 `@repo/database` client를 만든 다음에 build합니다.
  백오피스 API `ci:prepare`와 root `pnpm account:build`가 부릅니다.
- test: `pnpm --dir packages/account/data-access test`(spec은 `src` 안 source 옆). 실제 PostgreSQL의 권한·정확 일치·감사는
  `apps/backoffice-api/test/integration/users.integration.spec.ts`가 확인합니다.
- lint·typecheck: `pnpm --dir packages/account/data-access lint`, `pnpm --dir packages/account/data-access typecheck:test`. root
  `pnpm lint`·`pnpm typecheck`·`pnpm check`가 함께 돌립니다.
