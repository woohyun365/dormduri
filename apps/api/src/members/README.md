# Members API module architecture

이 문서는 `apps/api/src/members`의 server-side boundary map이다. `members`는 기능 domain이 회원 문맥을 읽는 창구다. 쓰지 않고, 계정
module(accounts·profiles)의 공개 읽기를 기능 domain에 다시 내보낸다. 계정 module 순서와 공개 port는
[API README 모듈 경계](../../README.md#9-모듈-경계)가 소유한다.

## Public boundary

- `member-context.reader.ts`: caller의 client를 받는 회원 문맥 읽기 함수. 활성 여부·email 인증·성별·캠퍼스(`findMemberContext`), 시즌
  등록이 snapshot하는 표시·학업 identity(`findMemberWithIdentities`), 탈퇴하지 않은 회원 id(`findActiveMemberId`), 캠퍼스의 인증 회원
  목록(`listVerifiedMembersOnCampus`), 탈퇴하지 않은 회원 page(`listActiveMembers`). client를 받으므로 caller transaction에 들어가고 Nest
  import가 필요 없다.
- `public-profile.presenter.ts`·`profile-public-target-reader.port.ts`·`profile-detail-entry-token.codec.ts`: profiles 공개 contract 재수출.
- `current-user-view.ts`(service)·`current-user-view.module.ts`(Nest module): 현재 사용자 read model(profiles) 재수출. service만 쓰는
  파일이 module graph를 불러오지 않도록 둘로 나눈다.
- `MembersModule`: profiles provider(공개 프로필 target reader 등)를 주입받는 기능 module이 import한다.

## Hard rules

- 기능 domain은 계정 row(`prisma.user`·`tx.user`)를 직접 읽지 않고 `members`로 읽는다. 계정 module 밖에서 `User`를 읽는 곳은 이 module뿐이다.
- `members`는 쓰기를 두지 않는다.
- `members`는 `account-lifecycle`과 기능 module을 import하지 않고, profiles는 공개 contract·provider만 쓴다(`details/`·`targets/`·`mappers/`
  금지, ESLint).

## Where to change members behavior

- 기능 domain이 읽는 회원 문맥 field나 목록 조건: `member-context.reader.ts`. 계정 module 안 읽기(`accounts/account-records.reader.ts`)와
  같은 field면 그 port를 재사용한다.
- 재수출 surface: 해당 profiles 공개 contract 파일.

## Useful verification

```bash
pnpm --dir apps/api exec vitest run --config ./vitest.config.unit.ts --maxWorkers=50% src/members src/chat src/matches src/season-participants src/social-safety
pnpm --dir apps/api exec eslint src/members
pnpm api:typecheck
```
