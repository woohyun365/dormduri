# Public profiles API module architecture

This document is the server-side boundary map for `apps/api/src/matching/public-profiles`, the matching module that reads another member's public profile. Account identity and the current-user screen belong to [profiles](../../user/profiles/README.md) in user.

## Public boundary

Imports follow the [API module boundary](../../../README.md#9-모듈-경계). The stable surface is:

- `PublicProfilesModule`: route and provider wiring. It exports the public target reader and the block visibility port.
- `GET /api/profiles/:targetUserId`: public profile detail read. The route validates the viewer context and the search entry context before returning full detail or a tombstone shell.
- Profile detail compatibility is a privacy-safe extension of FULL detail only. `public-profiles` may attach `compatibility` only when match scoring is visible and the shared compatibility-scoring algorithm can compute the same `overallScore` as `matchScore`; API scoring projection remains the visibility/policy owner.
- `contracts/`: the public target reader port, the detail entry token codec and the public profile presenter that `matches`, `chat` and `roommate-search` read.
- `BlockVisibilityReaderRegistry` (`ports/`): which targets a block hides from the viewer. `social-safety/blocks` implements it, and roommate-search reads through the same port. It is a [required port](../../platform/README.md): the app does not start without an implementation.

`public-profiles` does not own participants, season profile writes, match scoring authority, bookmarks, blocks or roommate-search list orchestration.

## Directory responsibilities

- `application/`: controller-facing facade.
- `composition/`: providers and exports of `PublicProfilesModule`.
- `config/`: env slice of the detail entry token secret. Its config owner label stays `profiles`, because the deployment env manifest records that name.
- `details/`: `GET /api/profiles/:targetUserId` use case, detail entry token verification wrapper, latest policy recheck, and tombstone fallback.
- `targets/`: public profile viewer context and target materialization.
- `mappers/`: public profile presenter and lifestyle read projection mapper.
- `errors/`: user-facing public profile error contract.
- `ports/`: the block visibility port and its registry.

## Hard rules

- Do not import social-safety. Read blocks only through `ports/`.
- Profile detail entry token is context proof, not authorization by itself. Detail reads must re-check latest public target policy at request time.
- Full detail unavailability after a valid summary entry can degrade to a tombstone shell. Direct/probing access without valid context fails closed.
- Do not restore retained vault payload for user-facing profile detail. Restricted recovery belongs to the retention/disclosure boundary.
- Do not expose `drinkingFrequency`, `drinkingTolerance`, target roommate condition fields, raw lifestyle values, scoring matrix keys, or debug fields through profile detail or compatibility payloads. Public compatibility axes must come from `packages/profile/contract/src/compatibility.ts`.

## Where to change

- HTTP route parsing: `profiles.controller.ts`; facade: `application/profiles.service.ts`.
- Detail token verification, latest policy recheck, and tombstone decision: `details/`.
- Viewer/target materialization and profile target read port implementation: `targets/`.
- Public profile response mapping and lifestyle projection: `mappers/`.
- Block judgment: `apps/api/src/social-safety/blocks/queries/block-visibility.query.ts`.
- Match score authority is split deliberately: `packages/profile/util/src/compatibility-scoring.ts` (`@repo/profile-util`) owns the pure scoring matrices/normalization used by API and Storybook fixtures, while `apps/api/src/matching/matches/scoring` owns visibility, projection, and ports. Web runtime must render API payloads and must not reimplement scoring matrices.
- Policy source of truth: `docs/policies/profile-model.md` and `docs/policies/roommate-searching.md`.

## Useful verification

```bash
pnpm --dir apps/api exec vitest run --config ./vitest.config.unit.ts --maxWorkers=50% src/matching/public-profiles src/matching/roommate-search
pnpm --dir apps/api exec eslint src/matching/public-profiles
pnpm api:typecheck
```
