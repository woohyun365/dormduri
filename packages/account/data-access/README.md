# @repo/account-data-access

회원 찾기, 회원 상세, 닉네임, 코드 메일 읽기와 두 API가 함께 쓰는 메일 HMAC 함수를 담은 domain data-access library(`type:data-access-api`,
`scope:account`)입니다. 읽기 함수와 코드 요청 제한의 기본값은 백오피스 API가, HMAC 함수는 두 API가 씁니다. library 이름·type·tag의 기준은 결정 기록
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
- `member-nicknames.ts`: 탈퇴하지 않은 회원의 닉네임을 id 차례로 나눠 읽거나(`readMemberNicknamePage`) 정한 회원만 읽습니다
  (`readMemberNicknames`). 닉네임 재검사와 검토 닫기가 씁니다. 함께 주는 `identityUpdatedAt`은 닉네임이 바뀔 때마다 바뀌는 값이고,
  `synthetic`은 점검용 합성 계정인지입니다.
- `code-mail-lookup.ts`: `readCodeMail(tx, subjectKey, requestLimit, now)`가 메일 주소 하나의 최근 7일 코드 요청(100건까지)과 그 메일의
  처리 상태, 목적마다 요청 제한까지의 수를 읽습니다.
  - 요청 기록과 코드 행은 사용자 API가 한 transaction에서 같은 시각으로 쓰므로 목적과 시각으로 잇습니다. 코드 행이 없는 요청은 `mail`이
    `null`입니다. 대부분 보낼 대상이 없던 요청이고, 복구 메일을 지우거나 탈퇴해 다른 주소로 요청한 복구 메일 코드만 지워진 요청도
    그렇습니다. 제한에 막힌 요청은 행이 없고 `limits`로만 보입니다.
  - 제한은 사용자 API와 같은 typed SQL(`getVerificationBackstopRetryAfterSeconds`)로 셉니다. 코드 hash·메일 본문·요청 IP는 읽지 않습니다.
- `auth-persistence-dimension.ts`: 사용자 API가 메일 주소와 요청 IP를 저장할 때 쓰는 HMAC(`hashAuthPersistenceDimension`)과 local 기본값.
  계산을 바꾸면 저장된 값을 더 찾지 못하므로 두 API가 이 함수 하나만 씁니다.
- `code-request-limits.ts`: 코드 요청 제한의 기본값(창 600초, production 5·그 밖 20).
- 사용자 API의 `auth.config.ts`는 배포 env 목록 검사가 database client 없이 불러오므로 이 library를 import하지 않고, 제한과 HMAC의 기본값을
  같은 값으로 따로 적습니다. `apps/api/src/auth/config/auth.config.spec.ts`가 두 값이 같은지 봅니다.

열람 감사와 응답 형식은 부르는 app이 소유합니다. 이 library는 감사 없이 회원 정보를 주므로, 부르는 쪽이 같은 transaction에서 열람 감사를
씁니다.

## 의존 규칙

- dependency는 `@repo/account-contract`(메일·닉네임 정규화)와 `@repo/database`(Prisma client type·enum·typed SQL)뿐이고, Node 내장
  module은 `node:crypto`만 씁니다. framework와 app을 import하지 않습니다. `eslint.config.mjs`의 import 허용 목록이 이를 막습니다.
- project 사이 의존은 `package.json` `nx.tags`와 project graph 검사(`scripts/ci/lanes/project-graph-boundary.mjs`)의 tag 허용
  표가 막습니다. 두 Web은 의존할 수 없습니다.

## 명령

- build: `pnpm --dir packages/account/data-access build`. `@repo/account-contract`와 `@repo/database` client를 만든 다음에 build합니다.
  두 API의 `ci:prepare`와 root `pnpm account:build`가 부릅니다.
- test: `pnpm --dir packages/account/data-access test`(spec은 `src` 안 source 옆). 실제 PostgreSQL의 권한·정확 일치·감사는
  `apps/backoffice-api/test/integration/`의 `users.integration.spec.ts`·`code-mail-lookup.integration.spec.ts`가 확인합니다.
- lint·typecheck: `pnpm --dir packages/account/data-access lint`, `pnpm --dir packages/account/data-access typecheck:test`. root
  `pnpm lint`·`pnpm typecheck`·`pnpm check`가 함께 돌립니다.
