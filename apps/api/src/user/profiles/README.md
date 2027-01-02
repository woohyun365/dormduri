# Profiles API module architecture

This document is the server-side boundary map for `apps/api/src/user/profiles`. It explains the product responsibility, public surface, and canonical change locations for account display/academic identity and the current-user screen. Public profile reads belong to [public-profiles](../../matching/public-profiles/README.md) in matching.

## Public boundary

Imports into profiles follow the [API module boundary](../../../README.md#9-모듈-경계) checked by the context graph test. Contexts above user import
only `ports/` from profiles, to implement the season ports, and read the current-user view through `members`. Contexts below user (platform, compliance, moderation) import neither
profiles nor `members`. In user, `accounts`, `auth` and `identity` import nothing from profiles. The stable surface is:

- `ProfilesModule`: current-user routes and provider wiring.
- `CurrentUserController`: `GET`·`PATCH /api/users/me`, `PATCH /api/users/me/onboarding` delegation. `CurrentUserService` is its thin
  controller-facing facade, not a cross-domain user data access point. Account deletion (`POST /api/users/me/delete`) is
  `account-lifecycle`.
- `CurrentUserProfileBasicsController`: `GET`·`PATCH /api/users/me/profile-basics`, whether the signed-in member can correct the campus or
  gender now and the correction itself. It is a route of its own: an earlier Web reads `/users/me` with a strict schema and refuses a field it
  does not know. `CurrentUserProfileBasicsService` owns the Serializable transaction.
- `CurrentUserNicknameCheckController`: `POST /api/users/me/nickname/check`, the signed-in member's nickname check before a
  save. `CurrentUserNicknameCheckQuery` spends the member's budget, then asks `DisplayIdentityNicknamePolicyService` in the
  save order without the season lock and change cooldown; it saves and reserves nothing.
- `CurrentUserViewModule` / `CurrentUserViewService`: the current authenticated user read model assembly (no mutation), re-exported to
  feature read models by `members/current-user/current-user-view*.ts`.
- `ProfileSeasonPortsModule` (`ports/`): what profiles needs from matching's seasons. `IdentityEditLockRegistry` says whether a season
  registration locks the nickname and academic identity, with the caller's transaction client; `season-participants` implements it.
  `CurrentUserSeasonStatusRegistry` gives the season and matching part of the current-user screen; `matches` implements it.
  The unregistered participation port (`ports/unregistered-participation.port.ts`) carries a corrected gender to a participation that was never
  registered; `season-participants` implements it. All are
  [required ports](../../platform/README.md): the app does not start without an implementation.
- `ProfileSafetyPortsModule` (`ports/`): `NicknameMeasureRegistry` says whether a measure that replaced a nickname still stands;
  `social-safety` implements it, and it is a required port as well. `ReplacedNicknamePolicy` (`identity/display/`) finds the measures in the
  nickname history and refuses the nickname to that member as a blocked word (`docs/policies/community-safety.md` CS-R9), in the check and in
  the save transaction.
- `DisplayIdentityModule`: the canonical nickname parse/moderation/current availability provider. Signup (`account-lifecycle`) and the
  current-user nickname update use the same provider without sharing workflow orchestration.
- `IdentityRetentionTargetRegistration`: registers the nickname/academic identity audit archive handlers with the retention handler
  registry.

`profiles` owns account display/academic identity writes and audit, and the current-user screen. It does not own public profile reads, roommate-search, season profile draft writes, account state or credentials, match scoring authority, social-safety relations, or Web rendering.

## Directory responsibilities

The product boundary is:

- `composition/`: provider/export grouping for `ProfilesModule`.
- `errors/`: user-facing current-user error contract.
- `current-user/`: current-user route, facade, read model query/presenter (the account row read is `accounts/records/user-with-display-identity.*`), composition of the
  season status port's answer with the identity edit reasons, and the update-current-user orchestration (`user-update-owner.ts`).
- `identity/display/`: live display identity, nickname format/moderation/cooldown, edit-unavailable reasons, display nickname update.
- `identity/academic/`: account academic identity correction, birth-year registration snapshot guard, college correction allowance, use of the birth-year correction an operator opened (`docs/policies/profile-model.md` PM-R51),
  and why neither can change now (`academic-identity-edit.query.ts`). That query answers the current-user screen by the rules the save uses and writes nothing. Under the season lock it
  answers that reason alone and reads no more; `canEditAcademicIdentity` is false only when both the college and the birth year are closed.
- `identity/basics/`: campus and gender correction with the chance an operator opened (`docs/policies/profile-model.md` PM-R171, PM-R172). The
  campus takes a college of the new campus with it. The same value again changes nothing and spends nothing, so a repeated save succeeds.
- `identity/audit/`: display/academic identity change audit append/query helpers.
- `identity/retention/`: nickname/academic identity audit archive handlers and their registration.
- `ports/`: season ports that matching implements, which answer in current-user vocabulary and carry no season row, and the nickname measure
  port that safety implements.

## Hard rules

- `profiles` does not handle `SeasonParticipantProfile` writes. Current season profile draft/write/registration completeness stays in `season-participants`.
- Current-user refactors must not change route paths, response shapes, error codes, or token/session policy.
- Signup nickname pre-check is not a reservation. `DisplayIdentityRepository` current availability and the final signup
  `nicknameNormalized` unique constraint own the query and the final ownership.
- `ModerationModule` stays an explicit non-global dependency for public text validation such as nickname checks.
- Campus service state, season registration and the active match belong to matching. The current-user screen and the identity updates read them
  only through `ports/`.
- Do not introduce compatibility re-export paths for the profile contract or the shared roommate-search contract.
- Do not add Web/BFF/rendering/hook/page/component behavior here.

## Architecture guard

Architecture specs own cross-cutting fitness rules:

- the only root production file is `profiles.module.ts`;
- root legacy responsibility-suffix production files are not part of the final product layout;
- who may import profiles is judged by `test/architecture/contexts/context-graph.spec.ts` from `context-manifest.json`, and `test/architecture/domains/user/profiles-boundary.spec.ts`
  keeps signup and nickname mutations on the one display identity policy owner;
- the profile contract and score rule libraries (`packages/profile/contract`, `packages/profile/util`) keep one `.` entry each, guarded by their package manifests, renderer-neutral boundary specs and the project graph boundary check; the shared roommate-search contract stays under the shared package's renderer-neutral boundary spec.

## Where to change profile behavior

- Season profile draft/write/registration completeness: `apps/api/src/matching/season-participants`.
- Current-user routes and facade: `current-user/current-user.controller.ts`, `current-user/current-user.service.ts`; nickname
  check: `current-user/current-user-nickname-check.controller.ts`, `current-user/current-user-nickname-check.query.ts`,
  `current-user/current-user-nickname-check-admission.service.ts`; read model:
  `current-user/current-user-view.service.ts`, `current-user/current-user.query.ts`, `current-user/current-user.presenter.ts`.
- Display nickname update: `identity/display/update-display-identity.command.ts`, `identity/display/display-identity.repository.ts`,
  `identity/display/display-identity-edit.policy.ts`, `identity/display/nickname-cooldown.policy.ts`; shared nickname invariant
  provider: `identity/display/display-identity-nickname-policy.service.ts`, `identity/display/display-identity.module.ts`.
- Academic identity correction: `identity/academic/`; campus and gender correction: `identity/basics/`.
- Season lock on nickname, academic identity, campus and gender: `apps/api/src/matching/season-participants/identity-lock`; season and matching part of the current-user
  screen: `apps/api/src/matching/matches/application/current-user-season-status.query.ts`.
- Identity audit and its retained payload archive handlers: `identity/audit/`, `identity/retention/`.
- Onboarding notice dismissal: `apps/api/src/user/accounts/onboarding`; account deletion: `apps/api/src/user/account-lifecycle/account-deletion`.
- Policy source of truth: `docs/policies/profile-model.md` and `docs/policies/season-participation.md`; current-user route access `docs/policies/authentication.md`.
- Shared API contract source of truth: `packages/profile/contract` (`@repo/profile-contract`) for profile contracts.

## Useful verification

For README/policy-only changes:

```bash
pnpm exec prettier --check apps/api/src/user/profiles/README.md
git diff --check
```

For identity or current-user changes, add the targeted checks:

```bash
pnpm --dir apps/api exec vitest run --config ./vitest.config.unit.ts --maxWorkers=50% \
  test/architecture/domains/user/profiles-boundary.spec.ts \
  src/user/profiles
pnpm --dir apps/api exec eslint src/user/profiles
pnpm api:typecheck
git diff --check
```
