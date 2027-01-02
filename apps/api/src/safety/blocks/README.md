# Social-safety blocks

## Public boundary

- `POST /api/blocks/:targetUserId`: 현재 시즌에서 visible/actionable한 상대를 active block relation으로 생성한다.
- `DELETE /api/blocks/:targetUserId`: active block을 `unblockedAt`으로 닫는다. missing/already-unblocked는 idempotent success다.
- `GET /api/blocks`: 내가 차단한 active relation 목록만 반환한다. 상대가 더 이상 노출 가능하지 않으면 `NO_LONGER_VISIBLE`로 coarse 표시한다.

## Directory responsibilities

- `block.module.ts` / `block.controller.ts`: root entrypoint. root에는 module/controller만 둔다.
- `application/`: thin service facade.
- `commands/`: block/unblock transaction orchestration.
- `queries/`: cursor list read model.
- `eligibility/`: 차단할 수 있는 상대인지 fail-closed로 판단한다. 자기 자신과 지금 매칭된 상대는 여기서 막고, 시즌 참여는 matching의 port `BLOCK_PARTICIPATION_PORT`가 답한다.
- `repositories/`: `UserBlock` / `UserBlockEvent` persistence only. `carried-block.repository.ts`는 다시 가입한 회원의 새 계정에 다른 회원이 건 차단을 잇고, 원래 차단을 풀 때 이어진 행을 지운다(`docs/policies/incident-enforcement.md` IE-R10).
- `side-effects/`: bookmark cleanup, match pending cancel, chat direct-thread close port orchestration.
- `retention/`: 풀렸거나 둘 중 한 명이 탈퇴한 지 3년이 지난 차단을 지우는 파기 작업(`user-block-disposal.task.ts`, `docs/policies/data-retention.md` DR-R16). provider가 아닌 상수라 lifecycle이 import한다.
- `presenters/`: shared contract allowlist response mapping.
- `errors/`: probing-safe user-facing errors.

## Hard rules

- Target user에게 block notification을 보내지 않는다.
- 이어진 차단(`carriedFromBlockId`가 있는 행)은 노출 판정에만 쓴다. 차단한 회원의 목록·수·풀기에는 넣지 않고, 원래 차단을 풀거나 지우면 함께 사라진다. 상대가 다시 가입했다는 단서를 응답에 남기지 않는다.
- 풀기는 원래 차단 행을 조건부로 갱신하는 문장이 첫 문장이고, 이어진 행은 그 뒤에 지운다. 가입도 이을 차단 행을 잠그므로(`carryUserBlocks.sql`) 겹친 가입이 끝난 뒤에 지우게 되어 이어진 행이 남지 않는다.
- Active match 관계는 block으로 자동 종료하지 않고 `ACTIVE_MATCH_BLOCK_NOT_ALLOWED`로 닫는다.
- Block create는 양방향 active bookmark를 soft-delete하지만 unblock은 bookmark/request/thread를 복원하지 않는다. unblock 이후 explicit chat resume/send는 chat owner가 active block absence를 다시 확인한 뒤 lazy 처리한다.
- Pending match request와 direct chat thread close는 matches/chat owner port를 통해서만 수행한다. Chat thread lifecycle audit에는 `UserBlock.id`만 `sourceBlockId` pointer로 전달하고, block note 원문은 social-safety block/event 원장에만 둔다.
- Social-safety code는 `ChatService`, `MatchesService` concrete 또는 chat/match persistence를 직접 mutate하지 않는다.
- Block note는 blocker-only private note이며 target 또는 public search/profile response에 노출하지 않는다.

## Architecture guard

- social-safety Prisma schema/index architecture guard
- `apps/api/test/architecture/security/auth-access-route-matrix.spec.ts`
- `apps/api/test/architecture/platform/module-boundary.spec.ts`

## Where to change

- API shape/response allowlist: `packages/shared/src/social-safety/block.ts` + `presenters/`.
- Block relation/event persistence: `repositories/` + Prisma schema/migration SQL.
- Target availability: 판단 순서, 자기 자신, 지금 매칭된 상대는 `eligibility/block-target.evaluator.ts`. 시즌 참여의 조건(숨김·비활성·탈퇴·만료, 같은 캠퍼스·성별)과 목록에 보일 닉네임은 `matching/season-participants/participants/block-participation.query.ts`.
- Cross-domain side-effect handoff: `side-effects/block-side-effect.service.ts` and owner ports in `matching/matches/` / `matching/chat/`.
- Shared contract regression: `packages/shared/test/contracts/social-safety/block-contract.spec.ts`.
