# Roommate-search API module architecture

This document is the server-side boundary map for `apps/api/src/matching/roommate-search`. It explains the product responsibility, public surface, and canonical change locations for roommate discovery/search work.

## Public boundary

External domain production code should not import roommate-search internals directly. The stable surface is limited to:

- `RoommateSearchModule`: roommate-search route and provider wiring.
- `GET /api/roommate-search`: authenticated roommate discovery/result-read summary list.
- `GET /api/roommate-search/manifest`: authenticated filter/scope manifest for the current viewer context.

`roommate-search` owns search/list orchestration, manifest, scope/filter validation, result sorting, cursor pagination, availability notices, and bookmark metadata composition. It does not own profile detail materialization, season profile draft writes, match score authority, social-safety relation authority, or Web rendering.

## Directory responsibilities

- `application/`: controller-facing facade. Keep orchestration thin and delegate query/policy/presenter work to the owning slices.
- `composition/`: provider/export grouping for `RoommateSearchModule`.
- `candidates/`: current-season candidate query shape and search candidate selection helpers.
- `scope/`: viewer/search scope policy and fail-closed preflight decisions.
- `manifest/`: filter manifest presentation and policy version output.
- `filters/`: query validation, discovery filter, and score threshold policy.
- `sorting/`: search result ordering policy.
- `pagination/`: cursor pagination and signed token codec.
- `presentation/`: search response and availability notice presenters.
- `integration/`: read-side composition that joins candidate, profile target, bookmark/block metadata, and presentation dependencies.
- `observability/`: `RoommateSearchModule`이 등록하는 bounded request/duration/candidate-count metric definition catalog. Request lifecycle timing과 candidate pipeline recording은 실제 orchestration owner인 `integration/roommate-search.reader.ts`에 둔다.
- `errors/`: user-facing roommate-search error contract.

## Hard rules

- Keep `/api/roommate-search` and `/api/roommate-search/manifest` route behavior, response shape, and error code stable during structure refactors.
- Do not import `profiles` directly. Use the public target reader of `public-profiles/contracts/` for profile materialization.
- Do not make roommate-search the authority for bookmark/block relation rules. `bookmarks` and `social-safety/blocks` own those relations, and search reads blocks through the `public-profiles` port; search only consumes the minimal metadata needed for the visible result set.
- Do not leak block direction or raw social-safety metadata in user-facing search responses.
- Do not add Redis/cache/materialized search projection without operational evidence and an owning design decision.
- Do not add Web/BFF/rendering/hook/page/component behavior here.

## Architecture guard

Architecture specs own cross-cutting fitness rules:

- Root production TypeScript files are limited to `roommate-search.module.ts` and `roommate-search.controller.ts`.
- Roommate-search source files do not live under `profiles/` root.
- External production code should not import roommate-search slice internals unless a narrow public surface is explicitly exported.
- Read bookmarks through the `bookmarks` search metadata port and blocks through the block visibility port of `public-profiles`; search code does not interpret either table.

## Query and cost boundaries

- Candidate discovery starts from `SeasonParticipant`, not `UserAccount`. Keep season, campus, gender, registration, dormitory, participant-status, and profile-completeness filters in the candidate query so the broad search set is reduced before profile/social-safety composition.
- Use `SeasonParticipant.campusCodeSnapshot` and `SeasonParticipant.genderSnapshot` for same-season cohort matching. The account relation is still checked through the `members` active-member fragment (not withdrawn, member kind, so synthetic accounts never become candidates) because deleted/deidentified identity state is the fail-closed source of truth; do not name account columns inside the relation.
- Bookmark and block lookups must be bounded to the visible target subset after profile target materialization. Do not ask the bookmark or block ports for hidden/deactivated/withdrawn/expired/deleted targets or unmaterialized raw candidate rows.
- Match score calculation authority remains in `matches/scoring`. Roommate-search may apply score sorting or `minScore` filtering only after visible summaries are materialized; it should not persist or cache score state here.
- Do not add broad indexes only because a query is read-heavy. Add or change a Prisma index only when the actual `where`/`orderBy` shape and production-like `EXPLAIN`, RDS IOPS/CPU, or Performance Insights evidence show that existing indexes are insufficient.
- Redis, materialized projection, or bounded score cache is a performance optimization, not a correctness source. Introduce it only with an owner, invalidation strategy, and measured candidate-count/latency threshold.

## Where to change roommate-search behavior

- HTTP route parsing and controller delegation: `roommate-search.controller.ts`.
- Controller-facing facade delegation: `application/roommate-search.service.ts`.
- Candidate query shape: `candidates/`.
- Scope and fail-closed preflight: `scope/`.
- Filter manifest output: `manifest/`.
- Query/filter/threshold validation: `filters/`.
- Sort order: `sorting/`.
- Cursor and signed token behavior: `pagination/`.
- Response and notice projection: `presentation/`.
- Read-side composition across profile/social-safety metadata: `integration/`.
- Search metric definition catalog: `observability/roommate-search-metric.definitions.ts`.
- Search request/candidate metric recording: `integration/roommate-search.reader.ts`.
- Profile target materialization: `apps/api/src/matching/public-profiles/contracts` public reader surface.
- Bookmark relation authority: `apps/api/src/matching/bookmarks`; block relation authority: `apps/api/src/social-safety/blocks`.
- Match score authority: `apps/api/src/matching/matches/scoring` and match score ports.

## Useful verification

```bash
pnpm --dir apps/api exec vitest run --config ./vitest.config.unit.ts --maxWorkers=50% \
  test/architecture/contexts/context-graph.spec.ts \
  test/architecture/domains/user/profiles-boundary.spec.ts \
  test/architecture/platform/module-boundary.spec.ts \
  src/matching/roommate-search \
  test/integration/matching/roommate-search/roommate-search-lifecycle.integration.spec.ts \
  test/integration/user/profiles/profile-match-score.integration.spec.ts
pnpm api:typecheck
pnpm --dir apps/api exec eslint src/matching/roommate-search
git diff --check
```
