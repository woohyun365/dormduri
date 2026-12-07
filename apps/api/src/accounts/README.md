# Accounts API module architecture

이 문서는 `apps/api/src/accounts`의 server-side boundary map이다. `accounts`는 계정 module 순서의 맨 아래로, 계정 row의 식별·상태 읽기
port와 계정이 소유한 onboarding 알림 닫기 쓰기를 소유한다. 계정 module 순서와 공개 port는
[API README 모듈 경계](../../README.md#9-모듈-경계)가 소유한다.

## Public boundary

- `records/account-records.reader.ts`: 계정 module(profiles·retention·members)이 쓰는 계정 읽기 port. caller의 client(`PrismaService` 또는
  transaction client)를 받아 caller transaction에 들어간다. 활성 여부·email 인증·성별·캠퍼스(`findAccountContext`)와 보존 snapshot이
  암호화하는 식별자(`findAccountIdentifiers`)를 읽는다. 기능 domain은 같은 문맥을 `members`로 읽는다.
- `records/user-with-display-identity.reader.ts`·`.select.ts`: 현재 사용자 화면과 self-service identity 갱신(profiles)이 읽는 계정 row와 표시·학업
  identity·닫은 알림 projection. 없으면 `null`을 돌려 caller가 자기 실패 문구를 정한다.
- `onboarding/dismiss-onboarding-notice.command.ts`: `UserDismissedNotice` 쓰기. 응답 view는 caller(profiles 현재 사용자)가 조립해 넘긴다.
- `errors/accounts.errors.ts`: 계정 patch 입력 오류 contract.

Nest module은 없다. 읽기·쓰기는 client를 받는 함수라 위 module이 Nest import 없이 쓴다. root에는 이 README만 두고 code는 하위
디렉터리(`records/`·`onboarding/`·`errors/`)에 둔다.

## Hard rules

- `accounts`는 위 계정 module(`auth`·`profiles`·`retention`·`members`·`account-lifecycle`)과 기능 module을 import하지 않는다. 예외는
  모든 module이 쓰는 auth 접근 port다(ESLint).
- 읽기 port는 `User` row를 읽는다. 호출자는 row 모양이 아니라 port의 반환 type에 기대므로 table 배치가 바뀌어도 port 안만 고친다.

## Where to change accounts behavior

- 계정 문맥·식별자 읽기: `records/account-records.reader.ts`.
- 현재 사용자 계정 row projection: `records/user-with-display-identity.select.ts`, `records/user-with-display-identity.reader.ts`.
- Onboarding notice dismiss: `onboarding/`.

## Useful verification

```bash
pnpm --dir apps/api exec vitest run --config ./vitest.config.unit.ts --maxWorkers=50% src/accounts src/profiles/current-user
pnpm --dir apps/api exec eslint src/accounts
pnpm api:typecheck
```
