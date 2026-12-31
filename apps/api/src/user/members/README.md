# Members API module architecture

이 문서는 `apps/api/src/user/members`의 server-side boundary map이다. `members`는 기능 domain이 회원 문맥을 읽는 창구다. 쓰지 않고, 계정
module(accounts·profiles)의 공개 읽기를 기능 domain에 다시 내보낸다. 계정 module 순서와 공개 port는
[API README 모듈 경계](../../../README.md#9-모듈-경계)가 소유한다.

## Public boundary

- `context/member-context.reader.ts`: caller의 client를 받는 회원 문맥 읽기 함수. 활성 여부·email 인증·성별·캠퍼스(`findMemberContext`),
  시즌 등록이 snapshot하는 표시·학업 identity(`findMemberWithIdentities`), 캠퍼스의 인증 회원 목록(`listVerifiedMembersOnCampus`), 메일을 보낼 활성 회원의 로그인 주소(`findActiveMemberEmail`), 여러 회원 가운데 탈퇴한 회원(`findWithdrawnMemberIds`, 계정 행이 없는 id도 탈퇴로 셈). 다른 회원을
  대상으로 찾는 읽기(`findActiveMemberContext`)·메일 주소 읽기와 회원 목록은 합성 계정을 빼고, actor 자신을 읽는 `findMemberContext`는 종류와 무관하게 그
  계정을 읽는다. client를 받으므로 caller transaction에 들어가고 Nest import가 필요 없다.
- `relations/member-relation.fragments.ts`: 기능 domain이 자기 row의 계정 relation(`user`·`blockedUser`·`targetUser` 등)에 넘기는 select·where
  조각과 결과 변환 함수. '활성 회원'(`activeMemberWhere`: 탈퇴 시각 없음·종류 `MEMBER`, 성별·캠퍼스 선택), 탈퇴 상태·id·기본 정보
  select와 `toMemberBasics`·`isWithdrawnMember`·`memberWithdrawnAt`, 누가 했는지 보여 주는 기능(알림의 보낸 사람)이 쓰는 표시 이름 select
  (`memberDisplayNameRelationSelect`)와 `toMemberDisplayName`(탈퇴했거나 계정이 지워진 회원은 탈퇴 표시). 탈퇴 transaction이 기본 정보 행을 지우므로 탈퇴한 회원도 찾는
  읽기는 성별·캠퍼스를 시즌 참여 snapshot(`campusCodeSnapshot`·`genderSnapshot`)으로 맞추고, `toMemberBasics`는 탈퇴 판정 뒤에 부른다.
- `activity/member-activity.query.ts`: 제품 분석이 세는 회원을 읽는 함수. 한 기간에 접속한 회원(`findSeenMembers`), 가입한 회원(`findSignedUpMembers`),
  탈퇴한 회원 수(`countWithdrawnMembers`)와, 세지 않는 계정의 id(`findUncountedAccountIds`)를 낸다. 합성 계정과 통계에서 뺀 회원은 모두
  빠진다. 어떤 인증 사건을 접속으로 보는지는 `activity/member-activity.policy.ts`가 사건 종류마다 정하고, 새 종류를 더하면 정할 때까지 compile되지 않는다.
- `current-user/current-user-view.ts`(service)·`current-user/current-user-view.module.ts`(Nest module): 현재 사용자 read model(profiles)
  재수출. service만 쓰는 파일이 module graph를 불러오지 않도록 둘로 나눈다.
- 다른 회원의 공개 프로필은 여기 없다. matching의 [public-profiles](../../matching/public-profiles/README.md)가 소유한다.

## Hard rules

- 기능 domain은 계정 row delegate(`prisma.userAccount`·`tx.userAccount`)를 직접 쓰지 않고 `members`로 읽는다. 기능 domain에 계정 row를
  읽어 주는 곳은 이 module뿐이다.
- 기능 domain은 자기 row의 계정 relation 안에 계정·프로필 기본 정보 열 이름(탈퇴 시각·인증 시각·상태·정지 끝 시각·종류·성별·캠퍼스)을 쓰지
  않고 `relations/` 조각을 넘기며 결과는 변환 함수로 읽는다. 탈퇴·합성 계정 제외처럼 여러 기능이 함께 쓰는 회원 조건은 where 조각 하나에
  둔다(`docs/policies/account.md` AC-R18).
- `members`는 쓰기를 두지 않는다.
- `members`는 `account-lifecycle`과 기능 module을 import하지 않는다([API README 모듈 경계](../../../README.md#9-모듈-경계)). 시즌 참여 노출 같은 기능 규칙을 두지 않는다(조건은 caller가 넘김).
- `members`는 보존 payload disclosure(이름에 `disclosure`가 든 retention 파일, retention의 `disclose*` 함수)를 import하지 않는다([API README 모듈 경계](../../../README.md#9-모듈-경계)의 `restrictions`).

## Where to change members behavior

- 기능 domain이 relation으로 고르거나 거르는 회원 열과 '활성 회원' 조건: `relations/member-relation.fragments.ts`.
- 기능 domain이 읽는 회원 문맥 field나 목록 조건: `context/member-context.reader.ts`. 계정 module 안 읽기(`user/accounts/records/account-records.reader.ts`)와
  같은 field면 그 port를 재사용한다.
- 제품 분석이 세는 회원과 접속의 뜻: `activity/`.
- 재수출 surface: `current-user/`의 재수출 파일.

## Useful verification

```bash
pnpm --dir apps/api exec vitest run --config ./vitest.config.unit.ts --maxWorkers=50% src/user/members src/matching/chat src/matching/matches src/matching/season-participants src/safety
pnpm --dir apps/api exec eslint src/user/members
pnpm api:typecheck
```
