# Social Safety API module architecture

Social-safety 도메인의 server-side boundary map이다. 이 문서는 bookmark, block, report, safety projection handoff를 구현할 때 다음 세션이 수정 위치와 금지 경계를 빠르게 파악하기 위한 orientation note다.

## Public boundary

- `bookmarks`: viewer-private saved candidate relation을 소유한다. Public target projection은 읽지만 profile/match/chat concrete service에 직접 결합하지 않는다. Campus operated/current-season service-state는 `seasons/runtime/campus-service-state.query.ts`를 소비한다. HTTP surface는 `GET /api/bookmarks`, `POST /api/bookmarks/:targetUserId`, `DELETE /api/bookmarks/:targetUserId`다.
- `blocks`: viewer-specific block relation을 소유한다. Block target policy는 campus operated/current-season service-state를 `seasons/runtime/campus-service-state.query.ts`로 확인한다. Block create는 bookmark 제거와 non-matched direct thread close side-effect를 orchestration port로 요청한다.
- `reports`: report intake 원장과 내 신고 목록·상세를 소유한다. Intake만으로 participant hidden/deactivated projection이나 계정 제재를 직접 변경하지 않는다.
- `records`: 회원의 신고·조치 기록 요약(`GET /api/records/summary`)을 소유한다. 시즌마다 끝난 신고 수와 끝난 조치 수를 최신 시즌부터 주고, 시즌이 없거나 없어진 기록은 시즌 밖 한 줄로 준다. 진행 중인 신고와 조치는 세지 않으며, 끝남은 두 목록의 끝난 것 거름과 같은 조건이다.
- `enforcements`: 회원 조치 고지 목록·상세(`GET /api/enforcements`, `GET /api/enforcements/:enforcementNoticeId`)와 탈퇴 보존 판정이 읽는 제재 기록 원천을 소유한다. 제재(`Sanction`)와 임시조치(`ContentMeasure`) 두 장부를 읽기만 한다. 장부는 백오피스 API가 `packages/safety/data-access`로 쓴다.

## Directory responsibilities

- `social-safety.module.ts`: social-safety slice modules를 re-export한다. Product policy/use-case logic을 두지 않는다.
- `bookmarks/`: 독립 bookmark slice다. root production TS는 `bookmark.module.ts`, `bookmark.controller.ts`만 둔다. `README.md`는 docs 예외이며, facade/use-case entrypoint는 `application/`, write use case는 `commands/`, read model은 `queries/`, DB-backed target evaluation은 `policies/`, Prisma access는 `repositories/`, response allowlist는 `presenters/`, probing-safe errors는 `errors/`가 소유한다.
- `blocks/`: 독립 block slice다. root production TS는 `block.module.ts`, `block.controller.ts`만 둔다. `README.md`는 docs 예외이며, facade/use-case entrypoint는 `application/`, block/unblock/list, event history, bookmark/match/chat side-effect, 끝난 차단의 파기 작업(`retention/`)은 하위 디렉토리로 분리한다.
- `reports/`: 독립 report intake slice다. root production TS는 `report.module.ts`, `report.controller.ts`만 둔다. `README.md`는 docs 예외이며, facade/use-case entrypoint는 `application/`, target resolver, risk/dedupe/privacy policy, retention bridge, notification publisher, persistence는 하위 디렉토리로 분리한다.
- `enforcements/`: 조치 고지 slice다. root production TS는 `enforcement-notice.module.ts`, `enforcement-notice.controller.ts`만 둔다. 두 장부를 한 줄로 잇는 읽기는 `repositories/`, cursor와 목록·상세 조회는 `queries/`, 회원에게 보일 문구는 `presenters/`, 탈퇴 보존 원천과 탈퇴 때의 재가입 제한 판단(`policies/registration-block.policy.ts`, `docs/policies/incident-enforcement.md` IE-R5)은 `retention/`이 넘기고, 신고가 끝나거나 조치가 취소된 뒤 그 판단을 다시 하는 `settle-registration-block.command.ts`도 거기 있다. 고지 id(`sanction.<id>`·`content-measure.<id>`)와 진행 상태 규칙은 `@repo/safety-util`이 소유한다.
- `account-deletion-hold-sources.ts`: 탈퇴 보존 판정에 넘기는 신고·제재 장부 원천의 공개 entry다.
- `retention/`: 탈퇴한 회원의 보존 요청(`SafetyRetentionRequest`)과 신고·제재 기록의 파기다. 요청은 접수 transaction(보류 걸기)과 백오피스의 신고 종결과 조치 취소·복원(보류 풀기·재가입 제한 다시 정하기)이 남긴다. retention sweep이 걸기와 재가입 제한은 `safety-retention-request.task.ts`로, 풀기는 그다음 `safety-hold-release-request.task.ts`로 처리한다. 보류를 걸고 푸는 code는 retention의 `requests/`가 소유한다. `safety-record-disposal.tasks.ts`는 3년이 지난 신고·제재·임시조치를 지운다(`docs/policies/data-retention.md` DR-R5). 끝나지 않은 신고와 제재, 끝나지 않은 보류의 근거인 신고는 남는다.
- `records/`: 기록 요약 slice다. 수는 `reports`·`enforcements` repository가 센다.
- `queries/`: 신고·조치 기록이 함께 쓰는 시즌 이름 조회(`record-season.query.ts`)와 본인 이의 문의 조회(`member-appeal.query.ts`).
- child `contracts/`: API/shared contract regression spec은 root가 아니라 `bookmarks/contracts/`, `blocks/contracts/`가 각각 소유하고, 신고 contract regression spec은 `packages/safety/contract/test/contracts`가 소유한다. Architecture-wide layout specs는 `apps/api/src/architecture`를 우선한다.

## Hard rules

- `social-safety` production code는 `ChatService`, `ProfilesService`, `MatchesService` concrete를 import하지 않는다.
- `social-safety` production code는 chat table을 직접 mutate하지 않는다. Chat side-effect는 `CHAT_BLOCK_SIDE_EFFECT_PORT` 같은 purpose-specific port를 사용한다.
- `social-safety` production code는 `SeasonParticipant.hiddenByAdminAt`, `hiddenReasonCode`, `deactivatedAt`를 직접 mutate하지 않는다. 이 열은 참여 숨김 행(`ParticipantVisibilityHold`)에서 나온 projection이고, 그 행과 열은 백오피스 API가 `packages/safety/data-access`로 함께 쓴다.
- Report intake는 제재 outcome이 아니다. Intake command는 participant hidden/deactivated projection을 변경하지 않는다.
- Retained vault/RRPD disclosure internals는 report/support product path에서 직접 import하지 않는다.
- User-facing report/bookmark/block response에는 hidden reason detail, raw lifecycle timestamp, retained/vault payload, deleted identity를 노출하지 않는다.
- Bookmark/block target policy는 viewer 계정 문맥을 `members`로 읽고 profiles helper를 import하지 않으며 seasons runtime service-state query와 owning target projection을 소비한다. Target 참여자의 `user` 관계 select·filter(탈퇴 여부·캠퍼스·성별)는 아직 남아 있고 계정 schema를 나눌 때 소비 port로 옮긴다.

## Architecture guard

- `apps/api/src/architecture/social-safety/social-safety-boundary.spec.ts`가 concrete service import, direct chat persistence, participant projection direct mutation, retained vault disclosure import를 금지한다.
- Shared/API contract specs는 child `contracts/` 아래에서 고정한다.

## Where to change

- Bookmark API and season-end cleanup implementation: `bookmarks/` and `bookmarks/README.md`.
- Report reason/safety contract: `packages/safety/contract/src/report.ts`(`@repo/safety-contract`, 조치 고지는 같은 package `src/enforcement.ts`).
- Bookmark shared contract: `packages/shared/src/social-safety/bookmark.ts`.
- Roommate-search bookmark state projection: `apps/api/src/profiles/roommate-search-owner.ts` reads active `UserBookmark` rows and exposes coarse `{ bookmarked, bookmarkedAt? }` metadata only for already-visible candidates.
- Block shared contract: `packages/shared/src/social-safety/block.ts`.
- Notification kind/payload handoff: `packages/notifications/contract/src/notification.ts` and notification writer port.
- 숨긴 소개·메시지의 대체 문구: `packages/safety/util/src/hidden-content.ts`. 다른 회원에게 소개나 요청 메시지를 주는 자리는 모두 이 함수로 읽는다.

## Useful verification

```bash
pnpm --dir apps/api test -- src/social-safety/bookmarks/contracts/bookmark-contract.spec.ts src/social-safety/blocks/contracts/block-contract.spec.ts src/architecture/social-safety/social-safety-boundary.spec.ts
pnpm api:typecheck
git diff --check
```
