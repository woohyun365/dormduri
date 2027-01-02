# @repo/safety-data-access

신고 검토, 제재, 참여 숨김, 임시조치(글 가림과 닉네임 변경의 장부)를 쓰고 신고된 글과 제재 이력을 읽는 domain data-access library(`type:data-access-api`,
`scope:safety`)입니다. 백오피스 API만 씁니다. 사용자 API는 신고 접수, 회원이 보는 기록, 3년 뒤 파기를 자기 module에서 합니다. library 이름·type·tag의
기준은 결정 기록 [`infra.arch.code-unit`](../../../docs/architecture/decisions/infra.md#infraarchcode-unit)이 소유하고, 규칙의 원본은
[신고·제재 정책](../../../docs/policies/incident-enforcement.md)입니다.

## 공개 surface

- `@repo/safety-data-access` 하나(`src/index.ts`)만 export합니다. 쓰는 함수는 모두 부르는 쪽 transaction(`tx`)과 그 DB 시각(`now`)을 받습니다.
- `report-review.ts`: 검토 시작(`startReportReview`)과 종결(`resolveReport`). 떠나는 상태를 UPDATE 조건에 넣어 두 운영자 가운데 하나만 옮기고, 신고
  사건 행을 함께 더합니다. 검토를 시작하지 않은 신고도 끝낼 수 있습니다.
- `reported-content.ts`: `readReportedContent`가 신고된 글을 원래 행에서 읽고 어디에도 복사하지 않습니다. 소개나 메모는 그 글 하나, 메시지는 앞뒤
  10개씩, 대화는 신고 전 마지막 20개입니다. 글이 비었으면 까닭을 상태로 알립니다. 작성자가 탈퇴해 원문을 보관하는 글은 `RETAINED`, 지웠거나 보관하던 원문을 파기한
  글은 `DELETED`, 쓴 적 없는 소개나 메모는 `EMPTY`입니다. 보관소로 옮긴 소개는 원래 비어 있었는지 행에 남지 않으므로 `EMPTY`로 답하지 않습니다.
- `sanctions.ts`: `imposeSanction`이 제재 행과 참여 숨김을 씁니다. 이용 정지와 영구정지는 끝나지 않은 시즌의 참여를 모두 숨기고, 콘텐츠 제한은 신고된
  참여만 그 시즌 끝까지 묶습니다. `readMemberRestriction`은 진행 중인 제재 전체에서 계정 상태를 셈하므로 짧은 정지가 무거운 제재를 줄이거나 풀지
  않습니다. `revokeSanction`은 행을 지우지 않고 철회 시각·사유·감사 id를 적고 그 제재가 건 참여 숨김만 풉니다. 이미 철회된 제재만 거절합니다. `replaceSanction`은
  철회와 새 제재를 함께 쓰고 옛 행에 새 제재 id를 남깁니다. 정지를 정지로 바꾸면 처음 시작부터 세고, 그 끝이 이미 지났으면 거절합니다.
  신고 없는 제재는 신고 id를 비우고 근거(`basis`)를 적습니다.
- `running-season.ts`: `findRunningSeasonId`가 오늘 진행 중인 시즌(준비 시작일부터 끝나는 날까지)을 찾습니다. 부르는 쪽이 신고 없는 제재와 닉네임 조치의
  `seasonId`로 적습니다. 캠퍼스마다 시즌이 있으므로 회원이 참여한 진행 중인 시즌이 먼저이고, 없으면 회원 캠퍼스(`UserProfileBasics.campus`)에서
  진행 중인 시즌입니다. 둘 다 없으면 다른 캠퍼스의 시즌이 진행 중이어도 비웁니다.
- `participant-visibility.ts`: 끝난 정지의 숨김을 찾고 풉니다. `SeasonParticipant`의 숨김·비활성 열은 풀리지 않은 숨김 행에서 다시 셈합니다.
- `content-measures.ts`: `hideContent`가 소개(같은 글이 담긴 기록 사본 포함)나 매칭 메모를 숨기고 이의 기간(`@repo/safety-util`의 `CONTENT_MEASURE_APPEAL_DAYS`)의 끝을 적습니다.
  `findDueContentMeasures`와 `deleteHiddenContent`가 기간이 지난 글을 찾아 지웁니다. 지우는 것은 그 조치가 숨긴 글뿐이라 그 뒤에 쓴 글은 남습니다.
  `restoreContent`는 숨기고 있는 조치 하나를 되돌리고 그 조치가 숨긴 글만 다시 보이게 합니다. 다른 조치가 숨긴 글은 그대로입니다.
  `recordNicknameMeasure`는 닉네임을 임시 닉네임으로 바꾼 조치를 적습니다. 대상은 회원이 아니라 그 닉네임 변경 이력의 id입니다. 앞 조치를 확정하기 전에도 같은
  회원의 새 닉네임을 다시 바꿀 수 있어서입니다. 확정과 복원은 글과 같은 두 함수가 하고 장부만 닫습니다. 닉네임은 부르는 쪽이 바꿉니다.
- `enforcement-history.ts`: 지난 3년의 제재와 임시조치. 다음 단계 제안은 `@repo/safety-util`의 `suggestSanctionStep`이 이 값에서 같은 경중의
  제재만 셈합니다. `readCountedMeasures`는 여러 회원의 이력에서 단계에 세는 것(취소하지 않은 경고 이상 제재와 되돌리지 않은 임시조치)만 회원마다 나눠 읽고, 그런
  조치가 없는 회원은 뺍니다.
- `retention-requests.ts`: 탈퇴한 회원의 보존과 재가입 제한을 다시 정해 달라는 요청 행(`requestWithdrawnMemberSettlement`)과, 이용이 제한된 회원의 탈퇴
  요청 행(`requestMemberWithdrawal`, 기다리는 요청은 회원마다 하나)을 남깁니다. 처리는 사용자 API의 정리 작업이 합니다.
- `safety-state-error.ts`: 상태 때문에 거절된 쓰기 `SafetyStateError`입니다. HTTP 응답으로 바꾸는 일은 app이 합니다.

계정 상태, 회원 알림, 감사는 쓰지 않습니다. 부르는 쪽이 같은 transaction에서 감사 행을 먼저 쓰고 그 id를 `operatorAuditEventId`로 넘기며, 이어서
`@repo/account-data-access`와 `@repo/notifications-data-access`를 부릅니다. 운영자 계정 id는 이 table들에 남지 않습니다.

## 의존 규칙

- dependency는 `@repo/safety-util`(신고 상태·제재 단계 규칙)과 `@repo/database`(Prisma client type·enum)뿐입니다. framework와 app을 import하지 않습니다.
  `eslint.config.mjs`의 import 허용 목록이 이를 막습니다.
- project 사이 의존은 `package.json` `nx.tags`와 project graph 검사(`scripts/ci/lanes/project-graph-boundary.mjs`)의 tag 허용 표가 막습니다. 두 Web은
  의존할 수 없습니다.
- 읽는 열은 모두 이름으로 적습니다. `backoffice_runtime`은 그 열에만 권한이 있으므로([grant 표](../../../infra/database/README.md#grant-표)) 열을 더하면
  권한 행도 함께 더합니다.

## 명령

- build: `pnpm --dir packages/safety/data-access build`. `@repo/safety-util`과 `@repo/database` client를 만든 다음에 build합니다. 백오피스 API의
  `ci:prepare`와 root `pnpm safety:build`가 부릅니다.
- test: `pnpm --dir packages/safety/data-access test`(spec은 `src` 안 source 옆). 실제 PostgreSQL의 권한·동시 실행은
  `apps/backoffice-api/test/integration/`의 `reports`·`report-decisions`·`sanctions` integration spec이 확인합니다.
- lint·typecheck: `pnpm --dir packages/safety/data-access lint`, `pnpm --dir packages/safety/data-access typecheck:test`. root
  `pnpm lint`·`pnpm typecheck`·`pnpm check`가 함께 돌립니다.
