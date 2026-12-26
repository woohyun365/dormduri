# Accounts API module architecture

이 문서는 `apps/api/src/user/accounts`의 server-side boundary map이다. `accounts`는 계정 module 순서의 맨 아래로, 계정 row(`UserAccount`)의 식별·상태 읽기
port, '활성 회원' 계정 조건, 계정 변경 기록 쓰기와 계정이 소유한 onboarding 알림 닫기 쓰기를 소유한다. 계정 module 순서와 공개 port는
[API README 모듈 경계](../../../README.md#9-모듈-경계)가 소유한다.

## Public boundary

- `records/account-records.reader.ts`: `profiles`·`members`가 쓰는 계정 읽기 port. caller의
  client(`PrismaService` 또는 transaction client)를 받아 caller transaction에 들어간다. 활성 여부·email 인증·상태·정지 끝 시각·종류와 프로필 기본 정보의 성별·캠퍼스
  (`findAccountContext`, 활성 회원만이면 `findActiveMemberAccountContext`)와 보존 snapshot이 암호화하는 식별자(`findAccountIdentifiers`)를
  읽는다. 뒤의 것은 `retention`이 정한 원천 port의 구현이고 `account-lifecycle`이 등록한다. '활성 회원' 계정 조건 `activeMemberAccountWhere`(탈퇴 시각 없음·종류 `MEMBER`, `docs/policies/account.md` AC-R18)는 members
  where 조각과 auth 개정 안내 대상 찾기가 함께 쓴다. 기능 domain은 같은 문맥을 `members`로 읽는다.
- `events/account-change-event.writer.ts`: append-only `AccountChangeEvent` 쓰기(AC-R21). caller transaction client를 받고, 행위자는
  사용자나 system이다. 가입·탈퇴(account-lifecycle), 비밀번호 변경·재설정(auth), 합성 계정 command가 부른다. 운영자(`ADMIN`) 행은 백오피스가
  [`@repo/account-data-access`](../../../../../packages/account/data-access/README.md)로 쓰고 이 API는 쓰지 않는다.
- `records/user-with-display-identity.reader.ts`·`.select.ts`: 현재 사용자 화면과 self-service identity 갱신(profiles)이 읽는 계정 row와 표시·학업
  identity·닫은 알림 projection. 없으면 `null`을 돌려 caller가 자기 실패 문구를 정한다.
- `onboarding/dismiss-onboarding-notice.command.ts`: `UserDismissedNotice` 쓰기. 응답 view는 caller(profiles 현재 사용자)가 조립해 넘긴다.
- `errors/accounts.errors.ts`: 계정 patch 입력 오류 contract.

Nest module은 없다. 읽기·쓰기는 client를 받는 함수라 위 module이 Nest import 없이 쓴다. root에는 이 README만 두고 code는 하위
디렉터리(`records/`·`events/`·`onboarding/`·`errors/`, spec 도움 `test-support/`)에 둔다.

## Hard rules

- `accounts`는 user 안 위 module(`auth`·`profiles`·`members`·`account-lifecycle`)과 user 위 context를 import하지 않는다. 예외는
  user 안 module이 쓸 수 있는 auth 접근 port다([API README 모듈 경계](../../../README.md#9-모듈-경계)).
- 읽기 port는 `UserAccount` row와 profiles 소유 프로필 기본 정보(`UserProfileBasics`)를 읽는다. 호출자는 row 모양이 아니라 port의 반환
  type에 기대므로 table 배치가 바뀌어도 port 안만 고친다. 비밀번호 자격 증명(`UserPasswordCredential`)은 auth와 account-lifecycle만 읽는다.
- 계정 변경 기록은 고치거나 지우지 않는다. 운영자 행은 백오피스 관리자 감사 사건 id만 담고, 이 API는 그 열을 쓰지 않는다.

## Where to change accounts behavior

- 계정 문맥·식별자 읽기와 '활성 회원' 계정 조건: `records/account-records.reader.ts`.
- 계정 변경 기록 종류·행위자: `events/account-change-event.writer.ts`.
- 현재 사용자 계정 row projection: `records/user-with-display-identity.select.ts`, `records/user-with-display-identity.reader.ts`.
- Onboarding notice dismiss: `onboarding/`.

## Useful verification

```bash
pnpm --dir apps/api exec vitest run --config ./vitest.config.unit.ts --maxWorkers=50% src/user/accounts src/user/profiles/current-user
pnpm --dir apps/api exec eslint src/user/accounts
pnpm api:typecheck
```
