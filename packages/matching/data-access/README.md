# @repo/matching-data-access

시즌과 매칭 기록에 남은 닉네임 사본을 바꾸는 domain data-access library(`type:data-access-api`, `scope:matching`)입니다. 운영자가 닉네임을 임시 닉네임으로 바꾸거나
되돌릴 때 백오피스 API만 씁니다. 사용자 API가 등록할 때 사본을 만들고 읽는 일은 그 API의 module이 합니다. library 이름·type·tag의 기준은 결정 기록
[`infra.arch.code-unit`](../../../docs/architecture/decisions/infra.md#infraarchcode-unit)이 소유하고, 규칙의 원본은
[프로필 정책](../../../docs/policies/profile-model.md)(`PM-R13`)과 [커뮤니티 안전 정책](../../../docs/policies/community-safety.md)(`CS-R9`·`CS-R10`)입니다.

## 공개 surface

- `@repo/matching-data-access` 하나(`src/index.ts`)만 export합니다. 두 함수는 부르는 쪽 transaction(`tx`)과 그 DB 시각(`now`)을 받고, 바뀐 사본이 있었는지 답합니다.
- `replaceNicknameSnapshots`: 회원의 시즌 프로필(`SeasonParticipantProfile`), 그 이력(`SeasonParticipantProfileHistory`), 다른 회원의 매칭 이력에 적힌 상대
  닉네임(`SeasonMatchHistoryEntry`)에서 그 닉네임인 사본만 바꿉니다. 다른 닉네임으로 등록한 시즌의 사본은 그대로입니다.
- `restoreNicknameSnapshots`: 임시 닉네임인 사본을 원래 닉네임으로 되돌립니다. 다른 회원이 원래 닉네임을 쓰고 있으면(`originalTaken`) 끝난 시즌의 사본만 되돌립니다.
  끝난 시즌이라도 그 닉네임으로 참여한 다른 회원이 있으면 그 시즌의 사본은 되돌리지 않고 임시 닉네임을 남깁니다. 한 시즌에 같은 닉네임인 회원이 둘로 보이지
  않게 하려는 것입니다.

지금 쓰는 닉네임, 닉네임 변경 이력, 조치 장부, 감사, 알림은 쓰지 않습니다. 부르는 쪽이 같은 transaction에서 다른 library로 씁니다.

## 의존 규칙

- dependency는 `@repo/database`(Prisma client type)뿐입니다. framework와 app을 import하지 않습니다. `eslint.config.mjs`의 import 허용 목록이 이를 막습니다.
- 백오피스 API만 의존할 수 있습니다. `package.json` `nx.tags`와 project graph 검사(`scripts/ci/lanes/project-graph-boundary.mjs`)의 tag 허용 표가 막습니다.
- 읽는 열은 모두 이름으로 적습니다. `backoffice_runtime`은 그 열에만 권한이 있으므로([grant 표](../../../infra/database/README.md#grant-표)) 열을 더하면 권한 행도
  함께 더합니다.

## 명령

- build: `pnpm --dir packages/matching/data-access build`. `@repo/database` client를 만든 다음에 build합니다. 백오피스 API의 `ci:prepare`와 root
  `pnpm matching:build`가 부릅니다.
- test: `pnpm --dir packages/matching/data-access test`(spec은 `src` 안 source 옆). 실제 PostgreSQL의 권한과 transaction은
  `apps/backoffice-api/test/integration/nickname-enforcement.integration.spec.ts`가 확인합니다.
- lint·typecheck: `pnpm --dir packages/matching/data-access lint`, `pnpm --dir packages/matching/data-access typecheck:test`. root
  `pnpm lint`·`pnpm typecheck`·`pnpm check`가 함께 돌립니다.
