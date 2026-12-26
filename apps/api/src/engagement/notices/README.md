# Notices API module architecture

이 문서는 `apps/api/src/engagement/notices`의 server-side boundary map이다. `notices`는 개인 알림함(`notifications`)이 아니라 운영자가 게시한 **global 1:N notice read path**와 회원이 닫은 공지 기록을 소유한다. 사용자별 delivery/read state는 만들지 않고, 게시 중인 공지만 list·detail·띠 묶음으로 노출한다. 공지 쓰기는 하지 않으며 DB 권한도 `SELECT`뿐이다.

## Public boundary

외부 domain production code는 notices 내부 query/repository/mapper를 직접 import하지 않는다. 필요한 surface는 아래로 제한한다.

- `NoticesModule`: global notice HTTP route와 provider wiring을 제공한다.
- `NoticesController`: 공개 읽기 `/api/notices`, `/api/notices/banner`, `/api/notices/:noticeId`와 회원 전용 `/api/notices/dismissals`(읽기·쓰기)의 HTTP route parsing/delegation을 소유한다. 닫기 route는 합성 계정을 받지 않는다.
- `NoticesService`: controller-facing facade다. broad operation center facade가 아니며, 공지 읽기와 닫기 기록 use case delegation만 맡는다.
- `@repo/shared/notices`: Web BFF/API response contract의 source of truth다.

## Directory responsibilities

새 코드는 아래 responsibility owner를 따른다.

- `application/`: controller-facing facade. `NoticesService`는 route response behavior를 유지하는 얇은 delegation surface로 제한한다.
- `cache/`: 공개 읽기 셋의 답을 instance마다 30초까지 다시 쓰는 `GlobalNoticeCache`. query 앞에 두고 회원의 닫기 기록은 담지 않는다. 저장 부분은 `platform/cache`의 `SharedReadCache`다.
- `commands/`: 회원의 닫기 기록 쓰기.
- `composition/`: `NoticesModule` provider/export grouping source of truth. provider 추가는 module decorator에 직접 흩뿌리지 않는다.
- `errors/`: notices user-facing error contract.
- `mappers/`: DB row → shared contract presenter/mapper. Preview response에는 `body`를 넣지 않는다.
- `queries/`: list·detail·띠 묶음·닫기 기록 read use case와 cursor owner.
- `repositories/`: Prisma-backed 공지 읽기와 닫기 기록. 게시 조건은 `buildPublishedNoticeWhere` 하나가 정한다.

## Hard rules

- 공지사항은 개인 알림함의 `SEASON_SYSTEM_NOTICE` filter가 아니다. `notifications` delivery/read-state와 notices 1:N broadcast read path를 섞지 않는다.
- List preview에는 notice `body`를 포함하지 않는다. 상세 body는 `GET /api/notices/:noticeId`에서만 반환한다.
- 게시 상태이고 `publishedAt <= now`, `expiresAt is null or now < expiresAt`(now는 DB 시각)인 공지만 보인다. 나머지(초안, 예약, 내림, 끝남)는 list와 띠에서 빼고, detail과 닫기 쓰기는 없는 공지와 같은 404 `GLOBAL_NOTICE_NOT_FOUND`로 답한다.
- 예약 시작과 게시 끝은 cache가 있어도 그 시각에 맞는다. `GlobalNoticeCache`가 답마다 다음 변화 시각에서 재사용을 끝낸다. 내림·수정·바로 올림은 30초 안에 반영된다(`NI-R9`).
- 닫기 기록 읽기는 회원이 닫은 공지 가운데 보이는 것과 방금 내린 것을 준다. 다시 쓰는 띠 답에 내린 공지가 잠깐 남아도 닫은 회원에게 다시 보이지 않게 하려는 것이다.
- 닫기 기록은 처음 것을 그대로 두고 고치지 않는다(DB 권한 `SELECT INSERT`). 탈퇴 때 지우는 것은 account-lifecycle이 한다(`DR-R21`).
- Home/Web은 fake notice rows를 만들지 않는다. 공지가 없으면 empty state로 수렴한다.
- notice payload에 support body, report evidence, stack/upstream raw error, internal audit payload를 넣지 않는다.
- 새 behavior는 root file을 늘리지 않고 owner directory에 둔다. Root production TypeScript surface는 `notices.controller.ts`, `notices.module.ts`만 유지한다.
- 공지 작성·게시·내림은 백오피스 API가 맡고 이 module은 관여하지 않는다.

## Architecture guard

- Root production TypeScript file은 `notices.controller.ts`, `notices.module.ts`만 허용한다.
- Module provider/export list는 `composition/notices.providers.ts`와 `composition/notices.exports.ts`로 읽을 수 있어야 한다.
- Shared notice contract는 `packages/shared/src/notices/**`와 `@repo/shared/notices` canonical nested package layout을 사용한다.
- Public notice read path는 public route일 수 있지만, user-specific notification/support state와 결합하지 않는다.

## Where to change notices behavior

- HTTP route parsing and delegation: `notices.controller.ts`.
- Controller-facing delegation: `application/notices.service.ts`.
- List/detail/banner read behavior: `queries/global-notice.query.ts`.
- Reuse window and when it ends: `cache/global-notice.cache.ts`.
- Dismissal read/write: `queries/global-notice-dismissal.query.ts`, `commands/dismiss-global-notice.command.ts`, `repositories/notice-dismissal.repository.ts`.
- List cursor encode/decode: `queries/global-notice-list.cursor.ts`.
- Prisma row lookup and published-window SQL: `repositories/global-notice.repository.ts`.
- DB row → response projection: `mappers/global-notice.presenter.ts`.
- User-facing error codes/messages: `errors/notices.errors.ts`.
- Provider/export wiring: `composition/notices.providers.ts`, `composition/notices.exports.ts`.
- Shared API/BFF contract: `packages/shared/src/notices/contract.ts`.

## Policy references

- `docs/policies/notification-inbox.md`: 공지의 표시 자리·닫기 기억·반영 지연(`NI-R7`~`NI-R9`). 개인 알림 payload는 pointer-only를 유지하고 공지/지원 raw body를 섞지 않는다.
- `docs/policies/support-communication.md`: FAQ/support ticket self-only detail과 in-app notification primary 정책을 유지한다.
- `docs/policies/service-boundary.md`: user-facing product path에서 운영 내부 payload를 노출하지 않는다.

## Useful verification

```bash
pnpm --dir apps/api exec vitest run --config ./vitest.config.unit.ts --maxWorkers=50% \
  test/architecture/domains/engagement/notices-boundary.spec.ts \
  src/engagement/notices src/platform/cache \
  test/architecture/security/auth-access-route-matrix.spec.ts
pnpm --dir apps/api exec vitest run --config ./vitest.config.integration.ts --maxWorkers=1 \
  test/integration/engagement/notices/notices.integration.spec.ts
pnpm --dir apps/api exec eslint src/engagement/notices src/app/app.module.ts test/architecture/security/auth-access-route-matrix.spec.ts
pnpm api:typecheck
git diff --check
```
