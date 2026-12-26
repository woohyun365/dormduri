# Bookmark slice

`matching/bookmarks/`는 viewer-private saved candidate relation을 소유하는 matching의 module이다. Import 경계는 [API README 모듈 경계](../../../README.md#9-모듈-경계)를 따른다. root production TS에는 `bookmark.module.ts`, `bookmark.controller.ts`만 두고, facade/write/read/policy/persistence/presentation 책임을 하위 디렉토리로 분리한다. `README.md`는 docs 예외다.

## Public surface

- `GET /api/bookmarks`: current season active bookmarks를 cursor list로 반환한다.
- `POST /api/bookmarks/:targetUserId`: visible/actionable target을 active bookmark로 생성하거나 deleted row를 restore한다.
- `DELETE /api/bookmarks/:targetUserId`: active bookmark를 soft-delete한다. missing/already-deleted는 idempotent success다.
- `BookmarkLifecycleService.expireEndedSeasonBookmarks(now)`: ended season active bookmarks를 bounded batch로 `expiredAt` 처리한다. Scheduler 연결은 `LifecycleModule` task adapter가 담당한다.
- `application/ports/bookmark-block-side-effect.port.ts`: 차단 transaction이 두 회원 사이의 active bookmark를 지울 때 부르는 port다. 차단은 `safety/blocks`가 소유한다.
- `application/ports/bookmark-search-metadata-reader.port.ts`: roommate-search가 보이는 후보의 북마크 여부를 읽는 port다.

## Directory map

- `bookmark.module.ts`: provider composition만 담당한다.
- `bookmark.controller.ts`: route, auth actor, param/query parse만 담당한다.
- `application/bookmark.service.ts`: HTTP-facing thin facade. command/query를 조합하지 않고 위임만 한다.
- `application/bookmark-lifecycle.service.ts`: season-end cleanup facade. lifecycle orchestration에서 호출된다.
- `commands/`: create/delete transaction orchestration. Target stale recheck와 idempotency를 여기서 다룬다.
- `queries/`: list read model과 cursor encode/decode. Hidden target을 되살리지 않는다.
- `policies/`: DB-backed target context evaluation + public target policy 조합. Concrete profile/match/chat service import 금지.
- `repositories/`: `UserBookmark` persistence only. Target visibility나 presentation 판단 금지.
- `presenters/`: shared contract response allowlist, empty state, list metadata.
- `errors/`: probing-safe user-facing error mapping.

## Hard rules

- Bookmark response는 hidden reason, deleted identity, registration snapshot raw data, retained/vault payload를 노출하지 않는다.
- Bookmark list는 active row와 visible item을 구분한다. active row가 있지만 모두 숨겨졌으면 `NO_VISIBLE_BOOKMARKS`, active row가 없으면 `NO_BOOKMARKS`다.
- Roommate-search bookmark metadata는 이미 visible한 candidate에만 coarse `{ bookmarked, bookmarkedAt? }`를 붙인다.
- `MATCH_SCORE` list는 bounded active-bookmark scan을 기본 전략으로 사용한다. 대량 ranking/EXPLAIN 튜닝은 production data 관측값이 생길 때 performance owner가 다룬다.

## Useful verification

```bash
pnpm --dir packages/shared exec vitest run test/contracts/social-safety/bookmark-contract.spec.ts
pnpm --dir apps/api test -- src/matching/bookmarks/commands/create-bookmark.command.spec.ts src/matching/bookmarks/commands/delete-bookmark.command.spec.ts src/matching/bookmarks/queries/bookmark-list.query.spec.ts src/matching/bookmarks/queries/bookmark-list.cursor.spec.ts src/matching/bookmarks/policies/bookmark-target-policy.evaluator.spec.ts src/matching/bookmarks/repositories/bookmark.repository.spec.ts src/matching/bookmarks/application/bookmark-lifecycle.service.spec.ts src/matching/bookmarks/presenters/bookmark.presenter.spec.ts
pnpm api:typecheck
git diff --check
```
