# 계정 정책

## 문서 범위

이 문서는 계정 식별 체계와 회원가입 단계를 다룬다.

- 본인 인증·로그인·세션·비밀번호와 계정 상태별 로그인·session 판정: [authentication.md](./authentication.md)
- 프로필 기본 정보(캠퍼스·성별)와 학업 identity: [profile-model.md](./profile-model.md)
- 탈퇴 처리·보존·비식별화: [data-retention.md](./data-retention.md)
- 이용 자격과 시즌별 기능 허용 범위: [access-eligibility.md](./access-eligibility.md), [season-lifecycle.md](./season-lifecycle.md)

## 계정 식별 체계

| 항목                       | 정책                                                  |
| -------------------------- | ----------------------------------------------------- |
| **AC-R1** 유저 id          | UUID. 서버 생성                                       |
| **AC-R2** 로그인 ID        | 강원대 이메일 직접 사용                               |
| **AC-R3** 이메일과 id 관계 | 이메일은 인증/로그인용, UUID는 시스템 식별용으로 분리 |
| **AC-R4** 별도 login ID    | 두지 않음                                             |

## 회원가입 기본 단계

| 단계             | 수집 항목                                                 | 비고                                                                                                                |
| ---------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| **AC-R5** Step 1 | 이메일 인증                                               | 필수                                                                                                                |
| **AC-R6** Step 2 | 약관 동의                                                 | 필수                                                                                                                |
| **AC-R7** Step 3 | 계정 정보: `nickname`, `password`                         | 필수                                                                                                                |
| **AC-R8** Step 4 | 학적 정보: `campus`, `gender`, `collegeCode`, `birthYear` | 필수. `collegeCode`/`birthYear`는 `UserAcademicIdentity`로 저장. 필드 규칙은 [profile-model.md](./profile-model.md) |
| **AC-R9** Step 5 | 완료                                                      | 가입 후/시즌 중 season profile draft journey로 이동한다. 필드 상세는 [profile-model.md](./profile-model.md)         |

**AC-R10** `POST /auth/signup`은 lifestyle, condition, `intro`, profile object를 받지 않는다. Auth/signup은 계정 row, 표시 identity, account academic identity까지만 원자적으로 만든다. Season profile draft/lifestyle/condition/intro는 season-participants/profile owner가 별도 흐름에서 소유한다.

**AC-R11** `POST /auth/signup/validate-nickname`은 활성 `SIGNUP` 이메일 인증 grant를 가진 브라우저가 닉네임 형식·금칙어·현재 사용 가능 여부만 사전 확인하는 보조 API다. 이 결과는 닉네임을 예약하지 않으며, 최종 소유권은 `POST /auth/signup` transaction과 `nicknameNormalized` unique constraint가 결정한다.

### Registration atomic baseline

- **AC-R12** Signup은 verification grant purpose lock/consume을 첫 authoritative write로 수행하고 account, display identity, academic identity, legal acceptance, initial session, 필수 `SIGNUP_SUCCEEDED` security event를 같은 serializable transaction에서 commit한다.
- **AC-R13** Signup transaction의 display/academic identity, legal acceptance, session, 필수 event append 중 하나라도 실패하면 verification grant consume과 account 생성까지 모두 rollback한다. 계정만 생성되고 로그인이 필요한 부분 성공 응답은 public contract에 두지 않는다.
- **AC-R14** 닉네임 사전 확인은 active `SIGNUP` grant가 있는 브라우저에 현재 format/moderation/availability만 알려 주며 reservation을 만들지 않는다. Final signup은 `nicknameNormalized` unique constraint 충돌을 `AUTH_NICKNAME_ALREADY_TAKEN`으로 반환해 사용자를 닉네임 입력 단계로 복구한다.

## 백엔드 강제 항목

| 항목                 | 구현 원칙             |
| -------------------- | --------------------- |
| **AC-R15** UUID 생성 | 회원가입 시 서버 생성 |

## 변경 이력

| 날짜       | 변경 내용                                                                                                                                                                                                                                                                                                             | 관련 이슈 |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| 2026-12-06 | `account-authentication.md`를 계정(이 문서, AC)·인증(`authentication.md`, AU)·프로필(`profile-model.md`, PM)로 나눴다. 이 문서는 계정 식별 체계·회원가입 기본 단계·가입 transaction 원자성·UUID 생성을 옮겨 받고 규칙 id(AC)를 붙였다. 규칙 뜻은 바꾸지 않았다. 나누기 전 이력은 `authentication.md` 변경 이력에 있다 | #1154     |
