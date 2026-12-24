# Profiles API module architecture

This document is the server-side boundary map for `apps/api/src/profiles`. It explains the product responsibility, public surface, and canonical change locations for profile detail/read projection, account display/academic identity, and the current-user screen.

## Public boundary

Imports into profiles follow the [API module boundary](../../README.md#9-모듈-경계) checked by the context graph test. Contexts above user import
only `ports/` from profiles, to implement the season ports, and read its public contracts through `members`. Contexts below user (platform, compliance, moderation) import neither
profiles nor `members`. In user, `members` and `account-lifecycle` use the public contracts and providers below, not `details/`, `targets/` or
`mappers/`; `accounts`, `auth` and `identity` import nothing from profiles. The stable surface is:

- `ProfilesModule`: profile detail and current-user routes and provider wiring.
- `CurrentUserController`: `GET`·`PATCH /api/users/me`, `PATCH /api/users/me/onboarding` delegation. `CurrentUserService` is its thin
  controller-facing facade, not a cross-domain user data access point. Account deletion (`POST /api/users/me/delete`) is
  `account-lifecycle`.
- `CurrentUserNicknameCheckController`: `POST /api/users/me/nickname/check`, the signed-in member's nickname check before a
  save. `CurrentUserNicknameCheckQuery` spends the member's budget, then asks `DisplayIdentityNicknamePolicyService` in the
  save order without the season lock and change cooldown; it saves and reserves nothing.
- `CurrentUserViewModule` / `CurrentUserViewService`: the current authenticated user read model assembly (no mutation), re-exported to
  feature read models by `members/current-user/current-user-view*.ts`.
- `ProfileSeasonPortsModule` (`ports/`): the two season answers profiles needs from matching. `IdentityEditLockRegistry` says whether a season
  registration locks the nickname and academic identity, with the caller's transaction client; `season-participants` implements it.
  `CurrentUserSeasonStatusRegistry` gives the season and matching part of the current-user screen; `matches` implements it. Both are
  [required ports](../platform/README.md): the app does not start without an implementation.
- `DisplayIdentityModule`: the canonical nickname parse/moderation/current availability provider. Signup (`account-lifecycle`) and the
  current-user nickname update use the same provider without sharing workflow orchestration.
- `IdentityRetentionTargetRegistration`: registers the nickname/academic identity audit archive handlers with the retention handler
  registry.
- `GET /api/profiles/:targetUserId`: public profile detail read. The route validates the viewer context and the search entry context before returning full detail or a tombstone shell.
- Profile detail compatibility is a privacy-safe extension of FULL detail only. `profiles` may attach `compatibility` only when match scoring is visible and the shared compatibility-scoring algorithm can compute the same `overallScore` as `matchScore`; API scoring projection remains the visibility/policy owner.
- Profile public target reader port: the narrow read surface used by result-read/search consumers when a domain needs profile target materialization without depending on profile internals.

`profiles` owns profile detail/read projection, account display/academic identity writes and audit, and the current-user screen. It does not own roommate-search summary/list orchestration, season profile draft writes, account state or credentials, match scoring authority, social-safety relations, or Web rendering.

## Directory responsibilities

The product boundary is:

- `application/`: controller-facing facade. Public read surfaces live under `contracts/`.
- `composition/`: provider/export grouping for `ProfilesModule`.
- `details/`: `GET /api/profiles/:targetUserId` use case, detail entry token verification wrapper, latest policy recheck, and tombstone fallback.
- `targets/`: public profile viewer context, target materialization, and block visibility read seam.
- `mappers/`: public profile presenter and lifestyle read projection mapper.
- `errors/`: user-facing profile and current-user error contracts.
- `current-user/`: current-user route, facade, read model query/presenter (the account row read is `accounts/records/user-with-display-identity.*`), composition of the
  season status port's answer with the identity edit reasons, and the update-current-user orchestration (`user-update-owner.ts`).
- `identity/display/`: live display identity, nickname format/moderation/cooldown, edit-unavailable reasons, display nickname update.
- `identity/academic/`: account academic identity correction, birth-year registration snapshot guard, college correction allowance, use of the birth-year correction an operator opened (`docs/policies/profile-model.md` PM-R51).
- `identity/audit/`: display/academic identity change audit append/query helpers.
- `identity/retention/`: nickname/academic identity audit archive handlers and their registration, and the policy-enforced nickname
  change read that account deletion uses as a hold source.
- `ports/`: season ports that matching implements. They answer in current-user vocabulary and carry no season row.
- `contracts/`: stable API-local public surfaces for profile readers, detail-entry token helpers, and presenter helpers. Shared package layout fitness is owned by architecture specs.

`roommate-search` is a separate product boundary. Search summary list, manifest, scope, filters, sorting, cursor pagination, availability notice, bookmark metadata composition, and search response presentation belong in a top-level `roommate-search/` module rather than in `profiles/`.

## Hard rules

- `profiles` does not handle `SeasonParticipantProfile` writes. Current season profile draft/write/registration completeness stays in `season-participants`.
- Current-user refactors must not change route paths, response shapes, error codes, or token/session policy.
- Signup nickname pre-check is not a reservation. `DisplayIdentityRepository` current availability and the final signup
  `nicknameNormalized` unique constraint own the query and the final ownership.
- `ModerationModule` stays an explicit non-global dependency for public text validation such as nickname checks.
- Campus service state, season registration and the active match belong to matching. The current-user screen and the identity updates read them
  only through `ports/`. Profile detail imports matching directly.
- `profiles` does not handle roommate-search summary/search. Search discovery and post-match cohort review belong to `roommate-search`.
- Profile detail entry token is context proof, not authorization by itself. Detail reads must re-check latest public target policy at request time.
- Full detail unavailability after a valid summary entry can degrade to a tombstone shell. Direct/probing access without valid context fails closed.
- Do not restore retained vault payload for user-facing profile detail. Restricted recovery belongs to the retention/disclosure boundary.
- Do not expose `drinkingFrequency`, `drinkingTolerance`, target roommate condition fields, raw lifestyle values, scoring matrix keys, or debug fields through profile detail or compatibility payloads. Public compatibility axes must come from `packages/profile/contract/src/compatibility.ts`.
- Do not introduce compatibility re-export paths for the profile contract or the shared roommate-search contract.
- Do not add Web/BFF/rendering/hook/page/component behavior here.
- Do not add Redis/cache/materialized search projection from this module without operational evidence and the owning follow-up decision.

## Architecture guard

Architecture specs own cross-cutting fitness rules:

- root production files allow only `profiles.module.ts` and `profiles.controller.ts`;
- root legacy responsibility-suffix production files are not part of the final product layout;
- who may import profiles is judged by `test/architecture/contexts/context-graph.spec.ts` from `context-manifest.json`, and `test/architecture/domains/profiles-boundary.spec.ts`
  keeps signup and nickname mutations on the one display identity policy owner;
- the profile contract and score rule libraries (`packages/profile/contract`, `packages/profile/util`) keep one `.` entry each, guarded by their package manifests, renderer-neutral boundary specs and the project graph boundary check; the shared roommate-search contract stays under the shared package's renderer-neutral boundary spec.

## Where to change profile behavior

- HTTP route parsing and controller delegation: `profiles.controller.ts`.
- Controller-facing facade delegation: `application/profiles.service.ts`.
- Detail token verification, latest policy recheck, and tombstone decision: `details/`.
- Viewer/target materialization and profile target read port implementation: `targets/`.
- Public profile response mapping and lifestyle projection: `mappers/`.
- User-facing profile errors: `errors/`.
- Roommate-search summary/search behavior: `apps/api/src/roommate-search`.
- Season profile draft/write/registration completeness: `apps/api/src/season-participants`.
- Current-user routes and facade: `current-user/current-user.controller.ts`, `current-user/current-user.service.ts`; nickname
  check: `current-user/current-user-nickname-check.controller.ts`, `current-user/current-user-nickname-check.query.ts`,
  `current-user/current-user-nickname-check-admission.service.ts`; read model:
  `current-user/current-user-view.service.ts`, `current-user/current-user.query.ts`, `current-user/current-user.presenter.ts`.
- Display nickname update: `identity/display/update-display-identity.command.ts`, `identity/display/display-identity.repository.ts`,
  `identity/display/display-identity-edit.policy.ts`, `identity/display/nickname-cooldown.policy.ts`; shared nickname invariant
  provider: `identity/display/display-identity-nickname-policy.service.ts`, `identity/display/display-identity.module.ts`.
- Academic identity correction: `identity/academic/`.
- Season lock on nickname and academic identity: `apps/api/src/season-participants/identity-lock`; season and matching part of the current-user
  screen: `apps/api/src/matches/application/current-user-season-status.query.ts`.
- Identity audit and its retained payload archive handlers: `identity/audit/`, `identity/retention/`.
- Onboarding notice dismissal: `apps/api/src/accounts/onboarding`; account deletion: `apps/api/src/account-lifecycle/account-deletion`.
- Match score authority is split deliberately: `packages/profile/util/src/compatibility-scoring.ts` (`@repo/profile-util`) owns the pure scoring matrices/normalization used by API and Storybook fixtures, while `apps/api/src/matches/scoring` owns visibility, projection, and ports. Web runtime must render API payloads and must not reimplement scoring matrices.
- Bookmark/block relation authority: `apps/api/src/social-safety`.
- Policy source of truth: `docs/policies/profile-model.md`, `docs/policies/roommate-searching.md`, and `docs/policies/season-participation.md`; current-user route access `docs/policies/authentication.md`.
- Shared API contract source of truth: `packages/profile/contract` (`@repo/profile-contract`) for profile contracts, `packages/shared` for the roommate-search contract surface.

## Useful verification

For README/policy-only changes:

```bash
pnpm exec prettier --check apps/api/src/profiles/README.md
git diff --check
```

For profile/roommate-search refactors, add the relevant targeted checks:

```bash
pnpm --dir apps/api exec vitest run --config ./vitest.config.unit.ts --maxWorkers=50% \
  test/architecture/domains/profiles-boundary.spec.ts \
  src/architecture/roommate-search/roommate-search-boundary.spec.ts \
  src/architecture/module-boundary.spec.ts \
  src/architecture/contracts/layout/shared-contract-source-of-truth-layout.spec.ts \
  src/profiles \
  src/roommate-search \
  test/integration/roommate-search/roommate-search-lifecycle.integration.spec.ts \
  test/integration/profiles/profile-match-score.integration.spec.ts
pnpm api:typecheck
pnpm --dir apps/api exec eslint src/profiles src/roommate-search
git diff --check
```
