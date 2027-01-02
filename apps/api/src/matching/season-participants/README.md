# Season Participants API module architecture

이 문서는 `apps/api/src/matching/season-participants`의 제품 책임 경계, public surface, final directory ownership을 빠르게 찾기 위한 server-side boundary map이다.

## Public boundary

외부 domain production code는 season-participants 내부 command/query/repository 구현을 직접 import하지 않는다. 필요한 surface는 아래로 제한한다.

- `SeasonParticipantsModule`: current season profile/participation route와 public provider wiring을 제공한다.
- `SeasonParticipantsService`: controller-facing facade와 lifecycle sweep facade다. 직접 Prisma/Dormitories/Chat concrete dependency를 조립하지 않는다.
- `CurrentSeasonParticipationViewQuery`: current-user response의 season participation segment를 만든다.
- `SeasonIdentityEditLock`: 등록을 마친 참가자의 닉네임·학업 정보·캠퍼스·성별 잠금 판정이다. profiles가 정한 `user/profiles/ports/identity-edit-lock.port.ts`에
  구현으로 등록하므로 profiles의 닉네임·학업 정보 수정 code는 이 module을 import하지 않는다. 받은 transaction client로 참가자를 읽는다.
- `AccountDeletionSeasonQuery`: 탈퇴가 묻는 지금 시즌과 그 시즌의 참여다. account-lifecycle의 port에 구현으로 등록하므로 탈퇴 code는 이 module과
  seasons를 import하지 않는다.
- `BLOCK_PARTICIPATION_PORT`(`ports/block-participation.port.ts`): 차단이 묻는 지금 시즌의 차단하는 회원·차단할 상대·목록에 보일 닉네임이다. 차단하는 회원과 상대의
  참여 행은 받은 transaction client로, 지금 시즌과 목록의 닉네임은 이 module의 연결로 읽는다. safety의 차단 code는 이 port만 import한다.
- `CurrentSeasonParticipantContextGuard`: route-level current-season participant context를 준비한다.
- `capabilities/index.ts`, `policies/index.ts`, `public-target-policy/index.ts`: 외부 domain이 사용할 수 있는 pure policy/capability barrel이다.
- Registration readiness는 `user/identity/account-identity-invariant.ts` pure vocabulary와 `user/identity/account-identity-invariant.error.ts` HTTP adapter를 소비한다. Users route error namespace를 import하지 않는다.

## Directory responsibilities

- `application/`: public facade, current-user view query, season action user query, season context assertion/query, use-case provider tokens/deps.
- `composition/`: `SeasonParticipantsModule` provider/export grouping. Write/public-target/source owner factory providers와 public module export surface를 module decorator에서 분리해 유지한다.
- `context/`: `@RequireCurrentSeasonParticipant()`, `@SeasonParticipant()` decorator/guard/resolver/types.
- `profile-draft/`: current season profile draft read/write command, mapper, completeness/write-lock policy.
- `dormitory-selection/`: selectable dormitory query, selection update command, readiness evaluator, mapper, selection write-lock policy.
- `registration/`: finalize registration command, readiness evaluator, profile history mapper, registration policy.
- `deregistration/`: deregister command and deregistration fail-closed policy. 이용이 제한된 회원의 탈퇴 앞에서 운영자 대신 철회하는 진입점(`deregisterRestrictedMember`)도 여기 있다. 회원용 철회와 조건·쓰기를 함께 쓰고, 같은 transaction에서 계정이 아직 제한됐는지 다시 확인하며, lifecycle event의 행위자를 운영자로 남긴다.
- `ports/`: 위 context가 쓰는 port와 token.
- `participants/`: participant record select/mapper/container command/source policy와 `BlockParticipationQuery`(차단 port의 구현), `unregistered-participation.writer.ts`(회원이 성별을 고치면 끝나지 않은 시즌의 등록한 적 없는 참여에서 성별 사본을 맞추고 기숙사 선택을 비우는 profiles port의 구현, `docs/policies/profile-model.md` PM-R172). 정정하는 동안 옛 성별로 만들어진 등록 전 참여는 container command가 다음에 읽거나 쓸 때 같은 방법으로 맞춘다.
- `public-targets/`: public target read snapshot query.
- `public-target-policy/`: public exposure/relation/action/result pure policy. DB query를 넣지 않는다.
- `capabilities/`: current-user capability input/mapper/policy.
- `identity-lock/`: profiles의 identity 수정 잠금 port 구현과 등록.
- `account-rejoin/`: 탈퇴한 계정이 끝나지 않은 시즌의 참여를 철회했는지 답하고, 다시 가입한 계정에 그 철회와 lifecycle event를 잇는 account-lifecycle port 구현(`docs/policies/incident-enforcement.md` IE-R10).
- `account-deletion/`: 탈퇴의 시즌 port 구현과, 그 구현과 `retention/`의 제재 참여 조회, `account-rejoin/`의 구현을 account-lifecycle의 port에 넣는 등록.
- `policies/`: participant status/selection/identity lock pure policy barrel.
- `lifecycle/`: lifecycle event writer/repository/types and current-season participant backfill command.
- `lifestyle/`: season participant lifestyle persistence mapper.
- `metrics/`: 제품 분석의 시즌 묶음 원천 등록. 매칭이 시작된 시즌과, 물은 구간(세기 시작한 날부터 그 주 끝까지)에 등록한 회원 id를 답하고, 뒤에 철회하거나 탈퇴한 회원도 남긴다.
- `retention/`: 계정 삭제 archive의 시즌 프로필 이력 handler와 계정 삭제 보존 판정(`DR-R7`)이 읽는 운영 숨김·비활성 조회.
- `errors/`: user-facing season-participants error contract.
- `test-support/`: season-participants test fixtures only.

## Hard rules

- Root production TypeScript file은 controller/module만 허용한다.
- root `.owner.ts` 파일로 경계를 우회하지 않는다.
- `SeasonParticipantsService`는 provider-injected facade이며 direct dependency assembler가 아니다.
- `season-participant-use-case.deps.ts`는 deps/type만 소유하고 DB-backed helper 구현은 owner-adjacent query files에 둔다.
- `season-participants` production code는 concrete `DormitoriesService`를 import하지 않는다.
- `season-participants` production code는 `matchRequest`를 직접 mutate하지 않는다. 참여 취소 시 pending match request cancellation은 `MATCH_PARTICIPANT_WITHDRAWAL_PORT`에 active transaction client를 전달해 matches owner가 수행한다.
- `dormitories` production code는 `season-participants`를 import하지 않는다.
- public target policy는 pure policy로 유지하고 Prisma/Nest provider를 import하지 않는다.
- hidden/deactivated/withdrawn/expired/deleted/deidentified projection은 profile draft, dormitory selection, registration, public target/action에서 fail-closed다.
- `SeasonParticipantLifecycleEvent`는 audit/debug trace이며 current-state timestamp columns가 user-facing source of truth다.
- Account identity invariant failure는 profiles 현재 사용자 route error가 아니라 identity shared-kernel vocabulary와 platform HTTP adapter로 표현한다.

## Architecture guard

- Final structure boundary: `apps/api/test/architecture/domains/matching/season-participants-boundary.spec.ts`.
- Route/domain context inventory: `apps/api/test/architecture/domain-context/domain-context-route-matrix.spec.ts`.
- Shared contract behavior: `packages/shared/test/contracts/season/season-participation-contract.spec.ts`.
- Root spec surface는 controller spec만 허용한다. Module/provider/export fitness는 architecture guard와 `composition/` source-of-truth가 소유한다. Slice behavior spec은 owner-adjacent directory에 둔다.

## Where to change

- Route delegation: `current-season-participation.controller.ts`.
- Facade method delegation: `application/season-participants.service.ts`.
- Use-case composition and provider factory wiring: `application/season-participant-write-owner.ts` and `composition/`.
- Verified season action user and season context assertion/query: `application/season-action-user.query.ts`, `application/season-context.query.ts`.
- Current-user season segment: `application/current-season-participation-view.query.ts`.
- 닉네임·학업 정보·캠퍼스·성별 시즌 잠금: `policies/identity-lock.policy.ts`, `identity-lock/`.
- Current-season participant guard/context: `context/`.
- Profile draft behavior: `profile-draft/`.
- Dormitory selection behavior: `dormitory-selection/` plus `matching/dormitories/selection-catalog/` port implementation.
- Registration finalize behavior: `registration/`.
- Registration account identity invariant mapping: `registration/season-registration-readiness.evaluator.ts`, `user/identity/account-identity-invariant.ts`, `user/identity/account-identity-invariant.error.ts`.
- Deregistration behavior: `deregistration/`; chat thread withdrawal과 pending match request cancellation은 owner ports로 위임하고 같은 transaction 안에서 lifecycle event count만 기록한다.
- Lifecycle event/backfill behavior: `lifecycle/`.
- Public exposure/action policy: `public-target-policy/`.
- Shared contract: `packages/shared/src/season/participation/**` and public imports from `@repo/shared/season/participation` or `@repo/shared/season`.

## Useful verification

```bash
pnpm --dir apps/api exec vitest run --config ./vitest.config.unit.ts --maxWorkers=50% \
  test/architecture/domains/matching/season-participants-boundary.spec.ts \
  test/architecture/domains/matching/dormitories-boundary.spec.ts \
  src/matching/season-participants
pnpm api:typecheck
git diff --check
```
