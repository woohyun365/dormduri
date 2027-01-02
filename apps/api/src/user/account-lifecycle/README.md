# Account lifecycle API module architecture

이 문서는 `apps/api/src/user/account-lifecycle`의 server-side boundary map이다. `account-lifecycle`은 계정 module 순서의 맨 위로, 여러 owner를
걸치는 계정 생애 쓰기(가입·탈퇴·합성 계정)를 owner command로 묶는다. 계정 module 순서와 공개 port는
[API README 모듈 경계](../../../README.md#9-모듈-경계)가 소유한다.

## Public boundary

- `AccountLifecycleModule`: 가입·탈퇴 route와 provider wiring. app module이 import한다.
- `RegistrationController`(`POST /auth/signup/validate-nickname`, `POST /auth/signup`)와 `AccountDeletionController`
  (`POST /api/users/me/delete`): route 경로·응답·오류 code는 옮기기 전과 같다. `GET /api/users/me/delete`는 탈퇴 화면이 글 칸을 보일지 답한다.
- `WithdrawalRequestController`(`POST /api/users/me/withdrawal-request`, `POST /api/users/me/withdrawal-request/cancel`): 이용이 제한된 회원의 탈퇴 요청과 철회.
- `SyntheticAccountService`(module export): 합성 계정 만들기와 비밀번호 다시 두기 command(`docs/policies/account.md` AC-R20). route로 열지 않는다.
- `ports/account-deletion-ports.module.ts`(`AccountDeletionPortsModule`): 아래 port 파일의 registry를 내보낸다. 구현하는 module이 이 module을 import하고
  등록 provider의 constructor에서 구현을 넣는다. 하나라도 등록되지 않으면 API가 시작하지 않는다.
- `ports/account-deletion-hold-source.port.ts`: 탈퇴 보존 판정의 hold 원천(`docs/policies/data-retention.md` DR-R7)마다 registry 하나와, 읽어야 할
  원천을 순서대로 적은 목록 `ACCOUNT_DELETION_HOLD_SOURCES`. 신고와 제재·임시조치 장부는 social-safety, 이의 신청은 support, 숨기거나 정지한 참여는
  season-participants, 지운 메시지는 chat이 등록한다. 닉네임 강제 변경은 임시조치 장부의 기록이라
  원천이 따로 없다. 재가입 제한 판단(social-safety)의 registry도 여기 있다.
- `ports/account-deletion-season.port.ts`: 지금 시즌(id·상태·끝나는 날)과 그 시즌의 참여(등록 여부·철회 시각)를 답하는 port. 무엇이 등록인지는
  season-participants가 정하고 구현한다.
- `ports/account-carryover-source.port.ts`: 탈퇴한 계정이 다시 가입한 계정에 이을 기록이 있는지 답하고, 가입할 때 새 계정에 잇는 port다
  (`docs/policies/incident-enforcement.md` IE-R10). 제재·임시조치와 차단은 social-safety, 시즌 참여 철회는 season-participants가 등록한다.
- `ports/account-deletion-reason.port.ts`: 회원이 고른 탈퇴 이유를 건수로 세고 함께 쓴 글을 두는 port이며, 지금 글을 받는지도 답한다(`docs/policies/account.md` AC-R23). engagement의 `member-feedback`이 등록한다.
- `ports/withdrawal-request.port.ts`: 탈퇴 요청 문의를 만들고 읽고 닫는 port다. engagement의 `support`가 등록한다.
- `ports/signup-source.port.ts`: 새 회원의 가입 경로를 남기는 port와 탈퇴 transaction에서 지우는 port다(`docs/policies/data-retention.md` DR-R30). engagement의
  `product-metrics`가 둘 다 등록한다.
- `ports/restricted-member-deregistration.port.ts`: 이용이 제한된 회원의 시즌 참여를 탈퇴 앞에서 철회하는 interface다. season-participants가 구현하고
  돌려주는 값은 결과와 지금 시즌의 id·끝 날짜뿐이다.

## Directory responsibilities

- `registration/`: 가입 nickname 사전 확인 query·admission, 가입 submission admission, 가입 command와 가입 metric recorder. 가입 transaction은
  auth의 grant·session·password policy·hash port(`AuthPasswordHasher`)·보안 사건과 profiles의 `DisplayIdentityModule`, legal 동의 기록을
  한 transaction으로 묶는다.
- `account-deletion/`: 탈퇴 요청 command·service·controller, 선행 조건 policy, hold 원천 조회(`AccountDeletionHoldSourcesQuery`, 회원 탈퇴·운영자 탈퇴와
  `lifecycle`의 보존 풀기가 함께 씀), 즉시 비식별화, retained identity
  snapshot·archive job 생성 위임. 비밀번호 확인은 auth `AuthPasswordVerifier`, 이메일 주소로 찾는 인증 기록 삭제는 auth
  `AuthAddressRecordEraser`만 쓴다. 복원 뒤 다시 적용하는 경로(`replayAccountDeletion`)는 비밀번호를 확인하지 않고 원래 탈퇴 시각과
  system 행위자로 남긴다. 운영자가 실행하는 탈퇴(`withdrawByOperatorTx`, `docs/policies/incident-enforcement.md` IE-R8)도 비밀번호를 확인하지 않고 같은
  transaction 몸통을 쓰며, 계정 변경 기록에 운영자 행위자와 관리자 감사 사건 id를 남긴다. `account-deletion-request.task.ts`가 백오피스가 남긴 요청을
  처리한다. 시즌 참여를 먼저 철회하고 탈퇴시키며, 할 수 없으면 이유를 요청 행에 적고 스스로 다시 시도하지 않는다. 적힌 결과를 지우는 때는
  `docs/policies/data-retention.md`가 정한다.
- `withdrawal-request/`: 이용이 제한된 회원이 운영자에게 하는 탈퇴 요청과 그 철회(`docs/policies/incident-enforcement.md` IE-R8). 비밀번호를 확인한 뒤
  `ports/withdrawal-request.port.ts`로 문의를 만들고, 문의의 글은 서버가 쓴다. 철회할 수 있는지는 백오피스의 실행과 같은
  `@repo/support-data-access`의 `judgeWithdrawalRequest`가 정한다. 실행은 요청 문의의 시각을 옮기므로, 철회는 요청을 먼저 읽고 실행
  여부(`AccountDeletionService.readWithdrawalRun`)를 읽은 뒤 문의가 읽은 그대로일 때만 닫는다. 이 차례를 바꾸면 실행한 요청이 철회된다.
- `rejoin/`: 탈퇴 transaction에서 이을 기록이 있을 때만 재가입 기록을 남기고, 가입 transaction에서 계정 행 뒤에 앞 계정의 기록을 잇는 service.
- `retention/`: 탈퇴한 회원의 세션·보안 기록을 제한 보관소로 옮기고 원래 행을 지우는 archive 처리기(`AUTH_SECURITY_RECORD`,
  `docs/policies/data-retention.md` DR-R12)와 그 등록 provider. auth는 보존 참여 port를 import하지 않으므로 둘 위의 이 module이 잇는다. 같은 이유로
  탈퇴 snapshot이 봉인할 계정 식별자 읽기(`accounts`의 `findAccountIdentifiers`)도 `account-identifier-source.registration.ts`가 retention의 원천
  port에 등록한다. 탈퇴 3년 뒤 계정 행을 지우는
  파기 작업 `user-account-disposal.task.ts`(DR-R15)도 여기 둔다. 어떤 기록이 계정 행을 남기는지는 `lockEndedUserAccounts.sql` 한 곳만 정하고, 계정
  id를 FK 없이 담는 table을 더하면 그 조건이나 지우는 문장에 더한다. 이 작업은 계정을 고른 뒤 지우기 전에 그 회원을 가리키는 새 신고·제재 기록이 생기지 않는다고
  본다. 백오피스 신고 결정은 그 회원의 끝나지 않은 신고 행이 있을 때만 제재·임시조치·보존 요청 행을 쓰고, 그 신고가 계정 행을 남기므로 이 전제에 맞는다. 신고 없는 제재와 제재 변경은
  탈퇴하지 않은 회원에게만 쓰고 그 확인을 쓰는 Serializable transaction 안에서 한다. 탈퇴한 회원의 조치를 취소·복원할 때 쓰는 보존 요청은 이미 있는 제재·임시조치 행이
  계정 행을 남기는 동안에만 생긴다. 탈퇴한 회원의 기록을 쓰는 다른 경로를 더하면 이 전제를 다시 본다.
- `synthetic-accounts/`: 합성 계정 command와 service. 입력(종류·simulator 메일 주소·`운영자점검` 닉네임·catalog 안 캠퍼스·단과대·
  출생연도·Argon2id hash)을 transaction 전에 검사하고, 계정·자격 증명·프로필 기본 정보·표시·학업 identity와 계정 변경 기록을 한
  serializable transaction으로 쓴다. 비밀번호 다시 두기는 합성 계정만 받고 그 계정의 session을 모두 끝낸다. 운영 진입은 API image의
  one-off(`synthetic-account.cli.ts`, 조립 root `src/synthetic-account-cli.ts`와 그 Nest module `src/app/synthetic-account-cli.module.ts`, route 없음)이고 user host SSM document
  `dormduri-api-synthetic-account`가 부른다. 비밀번호 hash는 Owner PC에서 같은 CLI의 `hash`로 만들어 넘기며 평문은 host에 가지 않는다
  (`infra/release/runbooks/components/auth/synthetic-accounts.md`).
- 복원 재적용은 이 폴더가 아니라 조립 root `src/app/restore-replay/`에 있다: 백업 복원 뒤 트래픽 전에 도는 API image의 one-off(`restore-replay.cli.ts`, route 없음). 계정 파일의 탈퇴를 탈퇴
  command의 복원 경로로 다시 적용하고, 모든 session을 끝내고, 나가지 않은 인증 code 메일을 버리고, retention sweep을 기한 지난 행이
  없을 때까지 돌린다. 출력은 건수뿐이다(`infra/database/runbooks/backup-restore.md`).
- `ports/`: 위 context가 구현하는 port와 그 registry.
- `observability/`: 가입과 탈퇴 이유 건수 실패의 metric definition(`DomainMetricDefinitionsModule.register('account-lifecycle', …)`).

## Hard rules

- 가입은 account/password credential/profile basics/display identity/academic identity/legal acceptance/grant consume/initial
  session/필수 audit/계정 변경 기록을 하나의 transaction으로 commit한다. 회원이 적을 때 서로 다른 사람의 가입이 같은 index page를 읽어 서로를
  취소하지 않도록 Read Committed다(#1707). 그래서 차례가 규칙이다: grant lock과 소비가 첫 문장이고, 재가입 제한과 이을 기록은 계정 행을 넣은
  뒤에 읽는다(같은 이메일의 탈퇴가 진행 중이면 그 insert가 탈퇴의 commit을 기다린다).
- 합성 계정 만들기만 닉네임 예약어 차단을 건너뛴다(`docs/policies/profile-model.md` PM-R170). parser·중복·금칙어는 가입과 같다.
- 가입 nickname 확인은 active `SIGNUP` grant를 요구하는 현재 사용 가능 여부 조회이며 예약이 아니다. 최종 소유권은 가입 transaction의
  `nicknameNormalized` unique constraint가 결정한다.
- 재가입이 제한된 이메일(`docs/policies/incident-enforcement.md` IE-R5)의 가입 제출은 이미 가입된 이메일과 같은 응답으로 끝난다. 제한 행은
  탈퇴 transaction이 만들고, 가입 transaction이 계정 행을 넣은 바로 뒤에 대조하고 전체를 되돌린다.
- 가입은 이을 기록이 있든 없든 같은 문장을 실행하고 같은 응답을 낸다(`docs/policies/incident-enforcement.md` IE-R10). 이을 것이 없을 때 건너뛰는 분기를 두지 않는다.
- 탈퇴 이유는 탈퇴가 commit된 뒤에 센다. 세지 못하거나 글을 두지 못해도 탈퇴는 성공이고, 이유나 글과 회원 id를 함께 log나 지표에 남기지 않는다. 운영자가 실행한 탈퇴와 복원 재적용은 세지 않는다.
- 가입 경로는 가입이 commit된 뒤에 넘기고 끝나기를 기다리지 않는다. 남기지 못해도 가입의 답은 같다. 요청 header의 값은 닫힌 목록의 이름으로만 읽고, 읽지
  못한 값은 '알 수 없음'이다.
- Final signup은 grant 기준 5회/10분 admission을 비밀번호 hash 전에 적용한다.
- 비밀번호 hash는 auth hash port로만 계산한다. raw hash(`user/auth/credentials/password-hashing/`)와 auth 정책 export를 import하지 않는다(raw hash는 [API README 모듈 경계](../../../README.md#9-모듈-경계)의 `restrictions`, auth 정책 export는 ESLint).
- 탈퇴는 현재 등록한 참여자면 fail closed한다. 받아들인 탈퇴는 active account identity를 즉시 비식별화하고 user-facing product path로
  retained payload를 복원하지 않는다.
- hold 원천을 더할 때는 `ACCOUNT_DELETION_HOLD_SOURCES`에 registry를 더하고 그 기록의 owner가 구현을 등록한다. 탈퇴 조회는 그 목록만 읽는다. 원천이
  빠진 채 돌면 탈퇴는 남겨야 할 기록을 지우고, 보존 풀기는 이미 건 보존을 푼다.
- `account-lifecycle`은 보존 payload disclosure(이름에 `disclosure`가 든 retention 파일,
  retention의 `disclose*` 함수)를 import하지 않는다([API README 모듈 경계](../../../README.md#9-모듈-경계)의 `restrictions`).

## Useful verification

```bash
pnpm --dir apps/api exec vitest run --config ./vitest.config.unit.ts --maxWorkers=50% src/user/account-lifecycle
pnpm --dir apps/api exec vitest run --config ./vitest.config.integration.ts --maxWorkers=1 \
  test/integration/user/account-lifecycle/account-deletion.integration.spec.ts \
  test/integration/user/account-lifecycle/withdrawal-request.integration.spec.ts \
  test/integration/compliance/retention/withdrawn-member-auth-records.integration.spec.ts \
  test/integration/user/auth/auth-lifecycle.integration.spec.ts
pnpm --dir apps/api exec eslint src/user/account-lifecycle
pnpm api:typecheck
```
