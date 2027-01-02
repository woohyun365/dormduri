# 프로필 모델 정책

## 문서 범위

이 문서는 사용자-facing profile 필드의 구조, 닉네임 표시 identity, 프로필 기본 정보(캠퍼스·성별), 학업 identity, season profile 작성/잠금, 필드 레벨 public 노출 원칙을 다룬다.

- 계정 식별 체계와 회원가입 단계: [account.md](./account.md)
- 본인 인증·로그인·세션·비밀번호: [authentication.md](./authentication.md)
- 시즌별 기능 on/off: [season-lifecycle.md](./season-lifecycle.md)
- 시즌 참여자 등록과 시즌 참여 프로필: [season-participation.md](./season-participation.md)
- 매칭 계산 공식: [matching-lifecycle.md](./matching-lifecycle.md)
- 룸메이트 찾기 탭의 검색/필터 계약: [roommate-searching.md](./roommate-searching.md)

## 기본 식별/표시 필드

| 필드                    | owner                                                        | 정책                                                                                                                                                                           |
| ----------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **PM-R1** `nickname`    | `UserDisplayIdentity`                                        | 사용자 표시 이름. service-wide case-insensitive unique                                                                                                                         |
| **PM-R2** `gender`      | `UserProfileBasics` / `SeasonParticipant.genderSnapshot`     | 가입 identity이며, 시즌 참여 row 생성 시 snapshot으로 고정해 matching/search 조건에 사용. 회원이 성별을 고치면 아직 등록하지 않은 이번 시즌 참여의 값도 함께 바꾼다(`PM-R172`) |
| **PM-R3** `campus`      | `UserProfileBasics` / `SeasonParticipant.campusCodeSnapshot` | 계정 레벨 속성이며, 시즌 참여 row 생성 시 snapshot으로 고정                                                                                                                    |
| **PM-R4** `collegeCode` | `UserAcademicIdentity` / registration snapshot               | 계정 학업 identity. registration finalize 시 season profile/history snapshot에 복사                                                                                            |
| **PM-R5** `birthYear`   | `UserAcademicIdentity` / registration snapshot               | 계정 학업/연령 identity. registration finalize 시 season profile/history snapshot에 복사하고 search `ageBand` 계산 source로 사용                                               |

**PM-R6** `UserProfile`은 더 이상 profile owner가 아니다. Signup/auth는 계정과 표시 identity, 학업 identity를 생성할 뿐, lifestyle/condition/intro를 orchestration하지 않는다. Auth API와 auth module은 lifestyle parser를 소유하지 않으며, lifestyle/condition validation source는 shared lifestyle contract와 season-participants/profile domain이다.

### live 표시 identity와 registration snapshot

- **PM-R7** `UserDisplayIdentity`는 계정의 live display identity owner다. current-user 계정/설정 화면과 닉네임 변경 정책은 이 값을 사용한다.
- **PM-R8** draft/registration 준비 UI가 닉네임을 보여줘야 할 때는 `SeasonProfileDraftResponse`의 내부 snapshot을 기대하지 않고 `CurrentUserResponse.displayIdentity.nickname`을 표시 source로 사용한다. `SeasonProfileDraftResponse`는 season draft fields만 반환하며 nickname/display identity를 포함하지 않는다.
- **PM-R9** `SeasonParticipantProfile.nicknameSnapshot`은 registration finalize 시점의 season-facing 표시 이름 snapshot이다.
- **PM-R10** registration 완료 target의 roommate-search summary/detail, matched partner history read, past season result read는 `nicknameSnapshot`을 우선 사용한다.
- **PM-R11** registration 전 draft self read는 live `UserDisplayIdentity`를 함께 보여줄 수 있지만, finalize 전까지 public target snapshot으로 취급하지 않는다.
- **PM-R12** 일반 사용자 닉네임 변경은 current season에서 현재 registration 완료 상태인 동안 잠긴다. Registration 전 draft/selection-only 사용자는 기존 닉네임 정책을 통과하면 변경할 수 있고, 철회/거절 상태는 같은 시즌 재등록이 불가능하므로 current registration snapshot lock 대상에서 제외한다.
- **PM-R13** 닉네임 변경은 이후 registration snapshot에만 반영된다. 이미 확정된 season registration history snapshot을 일반 사용자 변경으로 자동 변경하지 않는다. 운영자가 이용 기준을 어긴 닉네임을 임시 닉네임으로 바꾸거나 되돌릴 때만(PM-R23) 등록한 시즌의 snapshot과 다른 회원의 매칭 이력에 남은 그 닉네임도 함께 바꾼다.

## 닉네임 규칙

| 항목                    | 정책                                                                                                                                                                                                                                                                       |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **PM-R14** 길이         | NFKC canonicalization 이후 2자 이상 8자 이하                                                                                                                                                                                                                               |
| **PM-R15** 허용 문자    | 완성형 한글 또는 ASCII 영문 중 한 문자 체계만 사용. 숫자는 함께 사용할 수 있지만 숫자만으로 구성할 수 없음                                                                                                                                                                 |
| **PM-R16** 혼합 문자    | `안녕hi`, `헬로world`처럼 한글과 영문을 섞은 닉네임은 moderation 전에 구조 오류로 거절                                                                                                                                                                                     |
| **PM-R17** 공백         | 앞뒤 공백은 제거하며 내부 공백·구두점·기호·emoji·단독 자모는 허용하지 않음                                                                                                                                                                                                 |
| **PM-R18** 중복         | NFKC canonical value의 lowercase normalized key를 기준으로 서비스 전체 unique. DB `nicknameNormalized` unique constraint가 경쟁 상태의 최종 방어선                                                                                                                         |
| **PM-R19** moderation   | 구조 검증을 통과한 뒤 PostgreSQL active moderation term을 적용. 사용자 오류에는 탐지된 금칙어를 노출하지 않음                                                                                                                                                              |
| **PM-R20** 예약어       | 서비스 운영·tombstone 표시와 혼동되는 닉네임은 차단. 아래 표는 기본 목록이며, 운영자는 정확·포함·앞부분 일치 가운데 하나를 골라 예약어를 더할 수 있다                                                                                                                      |
| **PM-R21** 변경 주기    | 30일 1회. 단, current season에서 현재 registration 완료 상태이면 일반 사용자 닉네임 변경 action은 registration snapshot lock으로 거부한다. 현재 API error code는 `NICKNAME_LOCKED_BY_SEASON`을 유지한다                                                                    |
| **PM-R22** lock 해제    | registration 전 draft/selection-only, current season 없음/OFF_SEASON, 철회/거절 상태는 registration snapshot lock 대상이 아니며 기존 30일/중복/예약어 정책만 따른다                                                                                                        |
| **PM-R23** 제재 시 예외 | 신고/제재/개인정보 노출 대응을 위한 운영자 override path에서 임시 닉네임 대체와 30일 cooldown / registration snapshot lock 우회가 가능하다. 바꾸기·확정·복원은 [community-safety.md](./community-safety.md) `CS-R9`·`CS-R10`을 따른다. 일반 사용자 API에는 노출하지 않는다 |

### 예약어 규칙

| 언어                        | 매칭 방식 | 예시                           |
| --------------------------- | --------- | ------------------------------ |
| **PM-R24** 한글 (기본 목록) | 포함 검사 | 관리자, 운영자, 운영팀, 테스트 |
| **PM-R25** 영문 (기본 목록) | 정확 일치 | admin, system, test, demo      |

**PM-R170** 합성 계정([account.md AC-R17](./account.md)) 만들기 command만 예약어 차단(PM-R20, PM-R24·PM-R25)을 건너뛴다. 그 닉네임은 `운영자점검`과 숫자 한 자여서 사람 회원이 가질 수 없고, 구조 규칙(PM-R14~PM-R17)·parser(PM-R26)·중복(PM-R18)·금칙어(PM-R19)는 그대로 적용한다. 회원가입, 사용자 변경, 운영자 override(PM-R23)에는 이 예외가 없다.

### canonicalization과 이력

- **PM-R26** Shared `parseDisplayIdentityNickname`이 canonical display value, normalized key, 문자 체계를 함께 결정한다.
- **PM-R27** 회원가입, 사용자 변경, 운영자 정책 변경은 같은 parser와 moderation owner를 사용한다.
- **PM-R28** 새 정책은 신규 가입과 이후 변경부터 적용한다. 이미 확정된 시즌 프로필·매칭 이력의 닉네임 snapshot은 당시 표시값이므로 일괄 재작성하지 않는다.

## 프로필 기본 정보

### 캠퍼스 정책

| 항목                 | 정책                                                                         |
| -------------------- | ---------------------------------------------------------------------------- |
| **PM-R29** 수집 시점 | 회원가입 학적 정보 단계([account.md AC-R8](./account.md))                    |
| **PM-R30** 타입      | `CHUNCHEON`, `SAMCHEOK`, `DOGYE` 등 확장 가능 구조                           |
| **PM-R31** 현재 운영 | `CHUNCHEON`만 매칭 서비스 운영. 타 캠퍼스는 가입 가능하나 매칭 서비스 미제공 |
| **PM-R32** 변경      | 운영자가 고칠 기회를 열면 회원이 한 번 고친다(`PM-R171`)                     |

**PM-R33** 캠퍼스는 계정 레벨 속성으로 취급한다.
매칭 필터링과 기숙사 건물 범위를 결정하며, 회원이 아무 때나 바꾸는 값은 아니다.
캠퍼스 운영 상태, 비운영 캠퍼스 기능 범위, 매칭 참여 자격 상세는 [access-eligibility.md](./access-eligibility.md)를 참조한다.

### 성별

**PM-R34** `gender`는 회원가입 학적 정보 단계([account.md AC-R8](./account.md))에서 필수로 받는다. 가입한 뒤에는 운영자가 고칠 기회를 열면 회원이 한 번 고친다(`PM-R171`).

### 캠퍼스와 성별을 고칠 기회

1. **PM-R171** 캠퍼스와 성별은 평소에 회원이 바꿀 수 없다. 잘못 고른 회원이 문의하면 운영자가 확인하고 캠퍼스나 성별을 고칠 기회를 한 번 열고, 회원이 설정에서 직접 고친다. 기회는 값마다 한 번에 하나만 열리고, 회원이 쓴 뒤에는 다시 열 수 있다. 운영자는 값을 보거나 정하지 않는다. 기회를 열 때마다 관리자 감사와 계정 변경 기록이 남고, 회원이 고치면 무엇을 고쳤는지만 계정 변경 기록에 남는다. 기회가 없으면 API는 `PROFILE_BASICS_GRANT_REQUIRED`를 반환한다. 단과대는 캠퍼스에 딸린 값이라(`PM-R40`) 캠퍼스를 고칠 때 새 캠퍼스의 단과대를 함께 고르며, 이 단과대 변경은 `PM-R52`의 횟수를 쓰지 않고 학업 변경 이력에 남는다.
2. **PM-R172** 이번 시즌에 등록한 회원은 참여를 먼저 거두어야 캠퍼스와 성별을 고칠 수 있다. 정해진 룸메이트가 있으면 해제가 먼저이고, 참여를 거둘 수 없는 때([season-participation.md](./season-participation.md#시즌-참여-철회--재등록--계정-삭제와의-분리))에는 시즌이 끝난 뒤에 고친다. 등록한 동안 API는 `PROFILE_BASICS_LOCKED_BY_REGISTRATION`을 반환하고, 거절된 정정은 기회를 쓰지 않는다. 성별을 고치면 끝나지 않은 시즌에서 등록한 적이 없는 참여의 성별을 함께 바꾸고 고른 건물을 비운다. 등록했던 참여와 지난 시즌의 캠퍼스·성별은 바뀌지 않는다.

## 학업 identity 정책

**PM-R35** `UserAcademicIdentity`는 계정 레벨의 학업/연령 identity를 소유한다. 이 값은 닉네임처럼 사용자가 자신을 나타내는 기본 정보지만, season profile draft의 선택 필드가 아니다.

| 필드                     | 수집 시점              | 정책                                                                                                                                                                                                                                                                                            |
| ------------------------ | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **PM-R36** `collegeCode` | 회원가입/account setup | viewer campus의 active college catalog 안에서 선택한다. 전과/학적 변경 가능성을 고려해 registration 전 self-service correction allowance를 둔다                                                                                                                                                 |
| **PM-R37** `birthYear`   | 회원가입/account setup | exact birth year로 저장한다. 신규 입력/정정 UI guard는 현재 연도 기준 18–30세(`currentYear - 30` – `currentYear - 18`) 범위로 제한한다. `ageBand`는 roommate-search filter에서 한국식 나이 code를 season reference year 기준 birthYear bucket으로 변환하는 derived value이며 DB 입력값이 아니다 |

### 단과대 catalog baseline

**PM-R38** 단과대는 자유 입력 문자열이 아니라 shared catalog와 `CollegeMaster`가 함께 소유하는 reference data다.

- **PM-R39** FE는 선택한 캠퍼스의 active catalog만 사용자용 이름으로 노출한다.
- **PM-R40** Contract는 알려진 `collegeCode`와 `campus` 조합을 함께 검증한다.
- **PM-R41** Signup transaction은 `CollegeMaster(code, campusCode, isActive = true)`를 다시 확인한 뒤 `UserAcademicIdentity`를 생성한다.
- **PM-R42** 같은 이름의 단과대가 여러 캠퍼스에 있어도 persistence의 campus ownership이 오염되지 않도록 code는 캠퍼스별로 분리한다.
- **PM-R43** 조직 개편으로 이름이나 소속이 바뀌면 공식 학사/입학 자료를 확인해 shared catalog와 seed를 같은 변경 단위로 갱신한다.

**PM-R44** 2026학년도 사용자용 catalog는 다음을 기준으로 한다.

| 캠퍼스          | 사용자에게 보이는 단과대                                                                                                                                            |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **PM-R45** 춘천 | 간호대, 경영대, 농업생명대, 동물생명대, 문화예술·공대, 사범대, 사회과학대, 산림환경대, 수의대, 약대, 의대, 의생명과학대, 인문대, 자연과학대, IT대, 글로벌미래융합대 |
| **PM-R46** 삼척 | 공학대, 인문사회대, 디자인스포츠대                                                                                                                                  |
| **PM-R47** 도계 | 공학대, 인문사회대, 보건과학대, 자유전공학부                                                                                                                        |

**PM-R48** 세 캠퍼스 catalog의 공식 기준은 강원대학교의 [2026학년도 수시모집요강](https://admission.kangwon.ac.kr/DATA/download/admission/2026%ED%95%99%EB%85%84%EB%8F%84%20%EA%B0%95%EC%9B%90%EB%8C%80%ED%95%99%EA%B5%90%20%EC%88%98%EC%8B%9C%EB%AA%A8%EC%A7%91%EC%9A%94%EA%B0%95%28%EC%B1%85%EC%9E%90%29.pdf), [2026학년도 정시모집요강](https://itcall.kangwon.ac.kr/DATA/cmmAtchmnfl/tn_entsch_book/20251205/20251205134615102Hsm.pdf)의 캠퍼스·단과대·모집단위 표와 [강원대학교 춘천캠퍼스 조직도](https://kangwon.ac.kr/www/contents.do?key=1092)다. 춘천의 수의과·약학·의과대학은 각각 독립 단과대로 분리하고, 자유전공학부가 속한 글로벌미래융합대학도 별도 단과대로 반영한다. 도계 자유전공은 공식 단과대 분류가 `독립학부`이지만, 가입 화면에서는 실제 소속을 알아보기 쉬운 `자유전공학부`로 표시한다.

Readiness / correction 규칙:

1. **PM-R49** 이메일 인증이 끝난 active verified user에게 `UserAcademicIdentity`가 없으면 current-user도 `ACCOUNT_IDENTITY_INCOMPLETE / USER_ACADEMIC_IDENTITY_REQUIRED`로 fail-closed한다. 이는 registration readiness incomplete가 아니라 account invariant 위반이다.
2. **PM-R50** 최초 season registration finalize 전에는 `birthYear`를 account setup mistake correction으로 정정할 수 있다. 이 정책은 별도 1회 카운터가 아니라 `SeasonParticipantProfileHistory(source = SEASON_REGISTRATION)` snapshot 존재 여부 기준이다. 따라서 아직 한 번도 registration finalize를 완료하지 않았다면 self-service 정정은 횟수로 잠그지 않는다.
3. **PM-R51** registration snapshot이 한 번이라도 확정된 뒤에는 일반 사용자 self-service `birthYear` 변경을 막고, API는 `ACADEMIC_BIRTH_YEAR_LOCKED_AFTER_REGISTRATION`을 반환한다. 운영자가 정정 기회를 열면 회원이 한 번 고칠 수 있다. 기회는 한 번에 하나만 열리고, 회원이 쓴 뒤에는 다시 열 수 있다. 운영자는 값을 보거나 정하지 않으며, 열 때마다 관리자 감사와 계정 변경 기록이 남는다. 지난 시즌 snapshot의 출생 연도는 바뀌지 않는다.
4. **PM-R52** `collegeCode`는 전과 가능성을 고려해 학년도마다 1회의 self-service allowance를 둔다. 학년도는 캠퍼스의 현재 시즌에서 읽고, 현재 시즌이 없으면 가장 가까운 다음 시즌에서 읽는다. 단, current season registration 완료 이후에는 registration snapshot 정합성을 위해 일반 사용자 변경을 막는다. Allowance를 다 쓴 회원에게는 운영자가 변경 기회를 한 번 다시 열 수 있고, 회원이 그 기회를 쓴 뒤에는 또 열 수 있다. 운영자가 값을 보거나 정하지 않는 것과 남는 기록은 PM-R51과 같다. 운영자가 연 단과대·출생 연도 기회는 모두 registration snapshot lock 중에는 쓸 수 없고, 거절된 변경은 기회를 쓰지 않는다.
5. **PM-R53** College correction allowance는 season-transition scheduler가 모든 사용자를 bulk reset하는 모델이 아니라, 변경 요청 transaction 안에서 `consumeAcademicCollegeChangeAllowanceTx`가 current/upcoming academic cycle을 계산해 lazy rollover 후 atomic decrement하는 모델을 canonical로 둔다. Scheduler는 correctness source가 아니며, 필요 시 관측/prewarm/오래된 row 정리 보조 작업으로만 둔다.
6. **PM-R54** 해당 academic-cycle allowance를 모두 사용한 뒤 일반 사용자 `collegeCode` 변경을 요청하면 API는 `ACADEMIC_COLLEGE_CHANGE_ALLOWANCE_EXHAUSTED`를 반환한다. Campus의 current/upcoming academic cycle을 산출할 수 없으면 calendar year fallback 없이 `ACADEMIC_CORRECTION_CYCLE_UNAVAILABLE`로 fail-closed한다.
7. **PM-R55** `UserAcademicIdentity` 변경 정책은 nickname의 30일 cooldown을 재사용하지 않는다. Birth year는 최초 등록 전 snapshot-existence guard와 등록 뒤 운영자가 연 정정 기회(PM-R51), college는 academic-cycle allowance라는 field-specific correction policy를 따른다. 다만 nickname과 academic identity 모두 registration 완료 후에는 season-facing snapshot과 live source 불일치를 막기 위한 **registration snapshot lock**을 공유한다.
8. **PM-R56** registration snapshot lock으로 일반 사용자 `UserAcademicIdentity` 변경이 막히면 API는 `ACADEMIC_IDENTITY_LOCKED_BY_REGISTRATION`을 반환한다. Nickname의 기존 `NICKNAME_LOCKED_BY_SEASON` code와 같은 잠금 축이지만, 변경 대상과 복구 UX가 다르므로 별도 code를 사용한다.
9. **PM-R57** 이미 저장된 `birthYear`는 해가 바뀌어 사용자의 계산 나이가 변해도 invalidate하지 않는다. 입력/수정 범위 검증은 신규 입력 시점의 guard다. 법적 최소 연령 고지는 만 14세 이상으로 유지하되, 서비스 대상이 대학생인 점을 반영해 회원가입/정정 UI는 현재 연도 기준 만 18–30세 출생연도만 선택하게 한다.
10. **PM-R58** `UserAcademicIdentityChangeAllowance`는 retained payload가 아니라 self-service correction을 제어하는 운영 상태다. 계정 삭제/비식별화 이후 product path에 남기지 않으며, `UserAcademicIdentity` live row와 함께 삭제/cascade된다. allowance row에는 tombstone display나 retained-vault payload를 만들지 않는다.

## Account identity invariant와 registration readiness

**PM-R59** `UserDisplayIdentity`와 `UserAcademicIdentity`는 모두 active verified account가 가져야 하는 account identity row다. 둘 다 signup/account setup transaction에서 원자적으로 생성되어야 하며, 정상 데이터에서는 누락되지 않아야 한다.

**PM-R60** runtime 표현도 동일하게 fail-closed를 기본으로 한다.

| 항목                              | 계정 invariant                                                                                                                   | Current-user / registration readiness 표현                                                                                                                                                                          |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **PM-R61** `UserDisplayIdentity`  | active verified account의 nickname source다. 누락은 계정 표시 identity 자체를 만들 수 없는 데이터 불변식 위반이다                | current-user/session summary를 안전하게 만들 수 없으므로 `ACCOUNT_IDENTITY_INCOMPLETE` + `USER_DISPLAY_IDENTITY_REQUIRED`로 fail-closed한다                                                                         |
| **PM-R62** `UserAcademicIdentity` | active verified account의 academic identity source다. 누락은 signup/account setup atomicity 위반 또는 migration gap으로 취급한다 | current-user/account summary를 정상 계정으로 만들 수 없으므로 `ACCOUNT_IDENTITY_INCOMPLETE` + `USER_ACADEMIC_IDENTITY_REQUIRED`로 fail-closed한다. Registration finalize와 public/search snapshot도 fail-closed한다 |

**PM-R63** 즉, **account invariant**는 “정상 계정 데이터가 갖춰야 하는 최소 row”이고, **registration readiness incomplete**는 “정상 계정이 가진 입력값을 바탕으로 season registration을 완료할 수 없는 사용자 상태”다. `UserAcademicIdentity`는 registration readiness 계산의 입력이지만, active verified account에서 row 자체가 누락된 것은 readiness incomplete가 아니라 account invariant 위반이다. 복구가 필요하면 product current-user 성공 응답이 아니라 support/admin/migration 경로에서 처리한다.

## Academic identity audit / retention

**PM-R64** `UserAcademicIdentity` 변경은 nickname 변경처럼 audit 대상이다. 감사 이력은 운영 문의, 전과/오입력 정정, 계정 삭제 후 제한 보존을 위해 별도 `UserAcademicIdentityChangeEvent` 계열 모델에서 관리한다. 값은 회원만 바꾸므로 이 이력에는 회원의 변경만 남고, 운영자가 기회를 연 일은 계정 변경 기록(`AccountChangeEvent`)에 남는다.

권장 event 필드:

- **PM-R65** `userId`, `retainedIdentityId`, `retainedVaultObjectId`
- **PM-R66** `source`: `USER_SELF`
- **PM-R67** `reason`: `USER_CORRECTION`, `ACADEMIC_CYCLE_ALLOWANCE`
- **PM-R68** `actorType`, `actorId`
- **PM-R69** `previousCollegeCode`, `nextCollegeCode`, `previousBirthYear`, `nextBirthYear`
- **PM-R70** `seasonId`, `participantId` (칸만 있고 지금은 채우지 않는다)
- **PM-R72** `changedAt`, `redactedAt`, `redactionReason`

**PM-R73** 계정 삭제 시 academic identity event의 원문 payload는 RRPD `RetainedVaultObject(target = ACADEMIC_IDENTITY_AUDIT_EVENT)`로 이동하고 hot row의 직접 식별 가능 값은 redaction한다. Active `UserAcademicIdentity` live row는 삭제해 product path에 `collegeCode`/`birthYear`가 남지 않게 한다. Disclosure는 retained vault 접근 승인/로그 정책을 따른다.

**PM-R74** `UserAcademicIdentityChangeAllowance`는 변경 감사 이력이 아니라 correction 가능 횟수/주기를 나타내는 live operational state다. 따라서 account deletion archive job의 retained-vault 대상이 아니며, 삭제 계정에 대해 별도 tombstone이나 hot marker를 유지하지 않는다. 필요 시 사후 운영 판단은 `UserAcademicIdentityChangeEvent`의 retained audit payload와 access log를 통해 수행한다.

## SeasonParticipantProfile 구조

**PM-R75** 사용자-facing "프로필"은 기본적으로 current season의 `SeasonParticipantProfile`을 뜻한다. 이 row는 current season draft/final aggregate이며, registration 전에는 self read/write draft, registration 후에는 final/read-only aggregate다. 비시즌에는 새 season profile을 생성/수정하지 않고, profile tab에서는 `UserDisplayIdentity`와 과거 season profile history를 읽는다. 다음 시즌은 이전 row를 자동 이월하지 않고 새 `SeasonParticipant`와 새 `SeasonParticipantProfile` draft를 만든다.

### 수면 패턴 (필수 6개)

| 필드                          | 설명                                              |
| ----------------------------- | ------------------------------------------------- |
| **PM-R76** `bedtime`          | 취침 시간                                         |
| **PM-R77** `wakeTime`         | 기상 시간 (`FLEXIBLE` 포함)                       |
| **PM-R78** `sleepHabit`       | 잠버릇                                            |
| **PM-R79** `sleepEnvironment` | 잠들 때 소리 방식 (안 틀어요/이어폰/스피커)       |
| **PM-R80** `screenUsage`      | 잠들 때 활동 (그냥 자요/음악만/영상·게임 등 화면) |
| **PM-R81** `noiseSensitivity` | 잠귀                                              |

**PM-R82** `screenUsage`와 `sleepEnvironment`는 조건부 관계다. `screenUsage`가 음악/영상일 때만 `sleepEnvironment`를 입력하고, 그냥 자요(`NONE`) 선택 시 `sleepEnvironment`는 `QUIET`이어야 한다. 다른 값이면 요청을 거절한다.

### 생활 패턴 (필수 8개)

| 필드                                | 설명                                    |
| ----------------------------------- | --------------------------------------- |
| **PM-R83** `smokingBehavior`        | 흡연 여부                               |
| **PM-R84** `indoorEating`           | 실내 취식                               |
| **PM-R85** `phoneBehavior`          | 실내 통화 (전화, 디스코드 등 음성 대화) |
| **PM-R86** `earphoneUsage`          | 이어폰 사용 (소리 출력 방식)            |
| **PM-R87** `cleanLevel`             | 방 청소                                 |
| **PM-R88** `drinkingFrequency`      | 음주 빈도 (4단계, public non-exposure)  |
| **PM-R89** `relationshipStyle`      | 관계 스타일                             |
| **PM-R90** `temperatureSensitivity` | 온도 민감도                             |

### 원하는 룸메 조건 (8개)

| 필드                               | 설명                | registration complete 요건 |
| ---------------------------------- | ------------------- | -------------------------- |
| **PM-R91** `smokingTolerance`      | 흡연 여부           | 필수                       |
| **PM-R92** `indoorEatingTolerance` | 실내 취식           | 필수                       |
| **PM-R93** `phoneTolerance`        | 실내 통화 여부      | 필수                       |
| **PM-R94** `earphoneExpectation`   | 이어폰 사용 여부    | 필수                       |
| **PM-R95** `cleanExpectation`      | 방 청소             | 필수                       |
| **PM-R96** `drinkingTolerance`     | 음주 (LOW_ONLY/ANY) | 필수, public non-exposure  |
| **PM-R97** `sleepEnvPreference`    | 잘 때 스피커 볼륨   | 필수                       |
| **PM-R98** `screenTolerance`       | 잘 때 화면 밝기     | 필수                       |

### Academic identity / Additional profile fields

| 필드                     | owner                                          | registration complete 요건 | 정책                                                                                                                                                             |
| ------------------------ | ---------------------------------------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **PM-R99** `collegeCode` | `UserAcademicIdentity` → registration snapshot | 필수                       | 계정 학업 identity다. Season profile draft optional field가 아니며, finalize 시 `SeasonParticipantProfile`/`SeasonParticipantProfileHistory` snapshot에 복사한다 |
| **PM-R100** `birthYear`  | `UserAcademicIdentity` → registration snapshot | 필수                       | exact birth year로 저장한다. `ageBand`는 search에서만 season reference year 기준으로 계산한다                                                                    |
| **PM-R101** `grade`      | `SeasonParticipantProfile`                     | 필수                       | 시즌별 학년 additional profile. Registration 이후 다른 season profile field와 함께 잠근다                                                                        |
| **PM-R102** `mbti`       | `SeasonParticipantProfile`                     | 필수                       | 프로필 작성/수정에서는 4자리 full MBTI(`ENFP` 등)를 요구한다. Search filter는 별도 `mbtiTraits` dimension pattern을 사용할 수 있다                               |

**PM-R103** `collegeCode`와 `birthYear`는 더 이상 season draft의 optional additional 입력이 아니다. Account-level `UserAcademicIdentity`가 canonical owner이며, season registration은 해당 값을 snapshot으로 고정한다. Draft/registration 준비 UI가 단과대나 출생연도를 보여줘야 할 때도 `SeasonProfileDraftResponse`가 아니라 `CurrentUserResponse.academicIdentity`를 표시 source로 사용한다. `SeasonProfileDraftResponse`는 `grade`/`mbti` 같은 season additional draft만 반환하고 account academic identity를 포함하지 않는다. `UserAcademicIdentity`는 `UserDisplayIdentity`처럼 active verified account의 account identity invariant에 속한다. 누락은 정상 사용자 상태가 아니라 signup/account setup atomicity 위반 또는 migration gap이며, current-user도 `ACCOUNT_IDENTITY_INCOMPLETE / USER_ACADEMIC_IDENTITY_REQUIRED`로 fail-closed해야 한다. Registration finalize/public snapshot/search도 동일하게 fail-closed해야 한다. Current season registration 완료 후 일반 사용자 `UserAcademicIdentity` 변경도 registration snapshot lock으로 잠기며 API는 `ACADEMIC_IDENTITY_LOCKED_BY_REGISTRATION`을 반환한다. 그 외 correction policy 위반은 `birthYear`는 `ACADEMIC_BIRTH_YEAR_LOCKED_AFTER_REGISTRATION`, `collegeCode`는 `ACADEMIC_COLLEGE_CHANGE_ALLOWANCE_EXHAUSTED`처럼 field-specific code로 구분한다. `birthYear`는 1회 카운터가 아니라 최초 `SEASON_REGISTRATION` snapshot 존재 여부로 잠그며, 아직 한 번도 registration finalize를 완료하지 않았다면 account setup mistake correction을 횟수로 제한하지 않는다. 잠긴 뒤에는 운영자가 연 정정 기회(PM-R51)로만 한 번 고칠 수 있다. `grade`와 full `mbti`는 season additional profile로 남지만 registration complete 필수 요건이다. `messageToRoommate`는 profile field가 아니며 DB·contract·API에 두지 않는다.

### 텍스트

| 필드                | 정책                                                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| **PM-R104** `intro` | season profile 공개 텍스트, max 200. 입력은 optional이며 미작성 시 persistence/response는 빈 문자열 `''`로 normalize한다 |

**PM-R105** Direct match request의 선택 note는 profile field가 아니라 request payload이며, 제한 길이와 moderation은 [matching-lifecycle.md](./matching-lifecycle.md)와 [community-safety.md](./community-safety.md)가 소유한다.

## 프로필 완성도 / 매칭 기능 준비도

| 항목                                      | 정책                                                                                                                                                                                                                                                                                                         |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **PM-R106** season profile draft          | `SEASON_OPEN` / `SEASON_MATCHING` registration 전까지 생성/수정 가능                                                                                                                                                                                                                                         |
| **PM-R107** registration complete 요건    | 수면 6 + 생활 8 + 원하는 룸메 조건 8개 + account `UserAcademicIdentity(collegeCode, birthYear)` + season additional `grade`, full `mbti`가 complete이고, registration 전 저장된 valid dormitory selection draft가 finalize에서 `ASSIGNED`로 확정되어야 함. `intro`는 optional이며 빈 문자열로 normalize 가능 |
| **PM-R108** 매칭/채팅/점수 노출 준비 완료 | registration complete(`REGISTERED + ASSIGNED + registeredAt + complete profile`) 이후 후속 owner가 capability를 계산                                                                                                                                                                                         |
| **PM-R109** optional 텍스트               | `intro`는 optional input이며 completeness 필수 요건이 아니다. `collegeCode`, `birthYear`, `grade`, `mbti`는 registration complete 필수 요건이다                                                                                                                                                              |

## 프로필 계층 / persistence 정합성

| 계층                               | owner                             | 정책                                                                                                                                |
| ---------------------------------- | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| **PM-R110** 표시 identity          | `UserDisplayIdentity`             | `nickname`, `nicknameNormalized`, `nicknameChangedAt`만 소유                                                                        |
| **PM-R111** current season profile | `SeasonParticipantProfile`        | current season draft/final aggregate row를 소유. registration 전 draft write model이고, registration 후 final/read-only aggregate다 |
| **PM-R112** season profile history | `SeasonParticipantProfileHistory` | registration snapshot과 retention snapshot을 소유. current operational write model이 아니다                                         |

- **PM-R113** `UserProfile` / `UserProfileHistory`는 profile canonical model에서 제거한다.
- **PM-R114** `SeasonParticipantProfile`의 lifestyle / roommate condition / `intro` / season additional fields(`grade`, `mbti`)는 이번 scope에서 별도 DB component table로 분리하지 않는다. `collegeCode`/`birthYear`는 account academic identity에서 registration snapshot으로 복사된다.
- **PM-R115** registration 전 current draft는 `updatedAt`만 갱신하고 history row를 만들지 않는다.
- **PM-R116** registration 완료 transaction에서 current `SeasonParticipantProfile`을 final/read-only로 잠그고, 동시에 `SeasonParticipantProfileHistory(source = SEASON_REGISTRATION, registeredAtSnapshot)` row를 만든다.
- **PM-R117** profile 문서의 `read-only`는 profile row의 사용자 write lock 또는 과거 snapshot read를 뜻한다. Roommate-search의 `summary-only` exposure, match/chat action capability, chat `READ_ONLY` thread status와 같은 계층이 아니다.
- **PM-R118** `source = SEASON_REGISTRATION` row는 `registeredAtSnapshot`을 반드시 가진다. retention/admin/manual snapshot처럼 registration event가 아닌 row는 null을 허용한다.
- **PM-R119** `seasonEndDate`는 current `SeasonParticipantProfile` row 삭제 이벤트가 아니다. current row는 해당 시즌의 final/read-only aggregate로 남고, past read는 history snapshot을 우선 사용한다.
- **PM-R120** 다음 시즌 profile은 새 `SeasonParticipant` + 새 `SeasonParticipantProfile` draft로 생성한다. 이전 시즌 current/final row나 history snapshot을 다음 시즌 current profile로 자동 이월하지 않는다.

## 시즌별 작성/잠금 범위

### 기본 원칙

1. **PM-R121** `OFF_SEASON`에는 current season profile create/edit을 열지 않는다. 사용자는 표시 identity와 과거 season profile/history만 읽거나 닉네임 정책에 따라 수정한다.
   - 직전 시즌 shortcut은 `GET /api/seasons/previous/profile`을 사용한다.
   - 종료된 특정 시즌의 자기 registration snapshot은 authenticated owner에 한해 `GET /api/seasons/:seasonId/profile/me`로 읽는다. 해당 시즌 참여자가 아니거나 registration snapshot이 없거나 redacted된 경우 full detail을 합성하지 않고 EMPTY로 응답한다.
2. **PM-R122** `SEASON_OPEN` / `SEASON_MATCHING`에는 registration 전까지 current season profile을 생성/수정할 수 있다.
3. **PM-R123** 기숙사 선택 저장은 registration 전 draft 상태이며 별도 `UserDormitorySelection`/account-level row가 아니라 current `SeasonParticipant` row의 `dormitorySelectionState = SELECTED`, `dormitoryId != null`만 저장한다. 이 단계에서는 complete profile, `REGISTERED`, `registeredAt`, history snapshot을 만들거나 요구하지 않고 registration 전까지 변경 가능하다.
4. **PM-R124** 시즌 registration finalize는 저장된 기숙사 선택과 complete profile을 다시 검증한 뒤 같은 transaction에서 `REGISTERED + ASSIGNED + registeredAt + history snapshot`을 확정한다.
5. **PM-R125** registration 이후에는 `SeasonParticipantProfile` 전체를 잠근다. Season additional fields(`grade`, `mbti`)도 예외 없이 함께 잠긴다. Account academic identity 변경은 일반 사용자 self-service로 registration snapshot에 소급 반영하지 않는다.
6. **PM-R126** registration 이후 current season 동안 일반 사용자 live nickname 변경도 잠긴다. 이 lock은 현재 `isParticipantRegistered` 상태를 기준으로 하며, 철회/거절 상태는 재등록이 불가능하므로 lock 대상에서 제외한다.
7. **PM-R127** `SEASON_POST_MATCH`는 결과 확인/정리 기간이며 current season profile과 등록 완료 사용자의 닉네임은 read-only다.

### 상태별 작성/잠금 매트릭스

| 항목 / 상태                                                       | `OFF_SEASON`        | `SEASON_OPEN` registration 전   | `SEASON_OPEN` registration 완료        | `SEASON_MATCHING` registration 전 | `SEASON_MATCHING` registration 완료    | `SEASON_POST_MATCH`               |
| ----------------------------------------------------------------- | ------------------- | ------------------------------- | -------------------------------------- | --------------------------------- | -------------------------------------- | --------------------------------- |
| **PM-R128** season profile create/edit                            | 불가                | 가능                            | 불가                                   | 가능                              | 불가                                   | 불가                              |
| **PM-R129** `intro`                                               | 불가                | 가능(optional, 빈 문자열 허용)  | 잠금                                   | 가능(optional, 빈 문자열 허용)    | 잠금                                   | read-only                         |
| **PM-R130** 수면/생활/조건 fields                                 | 불가                | 가능                            | 잠금                                   | 가능                              | 잠금                                   | read-only                         |
| **PM-R131** account academic identity(`collegeCode`, `birthYear`) | account 정책에 따름 | registration 전 correction 가능 | snapshot 잠금                          | registration 전 correction 가능   | snapshot 잠금                          | snapshot read-only                |
| **PM-R132** season additional fields(`grade`, `mbti`)             | 불가                | 가능·필수                       | 잠금                                   | 가능·필수                         | 잠금                                   | read-only                         |
| **PM-R133** registration snapshot history                         | 생성 안 함          | 생성 안 함                      | finalize 시 1회 생성                   | 생성 안 함                        | finalize 시 1회 생성                   | 새 생성 없음                      |
| **PM-R134** public target 노출                                    | 없음                | registration 전 노출 없음       | summary/detail capability owner가 계산 | registration 전 노출 없음         | summary/detail capability owner가 계산 | read-only capability owner가 계산 |

## 과거 final matched partner profile history read

**PM-R135** 사용자-facing 과거 시즌 이력에서 “최종 매칭 상대의 당시 프로필”을 열 때는 current season profile draft나 `SeasonMatchHistoryEntry`의 점수 계산용 lifestyle/condition snapshot 컬럼을 full profile source로 재사용하지 않는다. 단, `SeasonMatchHistoryEntry.matchScore` 자체는 profile detail source가 아니라 history result의 viewer 기준 점수 snapshot이므로 `MATCHED_SUCCESS` final counterpart full detail에서 score field로 노출할 수 있다.

| 항목                             | 정책                                                                                                                                                                                |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **PM-R136** owner                | `SeasonParticipantProfileHistory`                                                                                                                                                   |
| **PM-R137** 조회 anchor          | `/api/matches/history`가 반환한 특정 이력 entry의 `entryId`                                                                                                                         |
| **PM-R138** 권한                 | 해당 entry의 `viewerParticipantId` 소유자만 조회 가능                                                                                                                               |
| **PM-R139** 허용 결과            | final matched partner profile read가 의미 있는 최종 매칭(`MATCHED_SUCCESS`) 이력. `UNMATCHED_AFTER_SUCCESS`는 summary history로만 유지                                              |
| **PM-R140** snapshot 기준        | 해당 시즌 종료 시점 이하의 최신 season participant profile history row. 없으면 같은 시즌의 latest registration snapshot fallback                                                    |
| **PM-R141** 비사용 source        | `SeasonMatchHistoryEntry`의 lifestyle/condition snapshot 컬럼은 full profile read source로 쓰지 않음                                                                                |
| **PM-R142** 노출 필드            | detail capability가 허용하는 public fields와 viewer 기준 `matchScore` snapshot. `drinkingFrequency`, `drinkingTolerance`처럼 상대에게 공개하지 않는 필드는 포함하지 않음            |
| **PM-R143** 탈퇴/비식별 우선순위 | target user/participant가 account deletion 또는 de-identification 상태이면 snapshot 존재 여부와 무관하게 user-facing full detail을 반환하지 않고 tombstone/minimal result로 degrade |

**PM-R144** 이 API는 사용자-facing final matched partner profile history read만 다룬다. admin/dispute/debug 조회와 restricted audit query는 이 API가 다루지 않는다. 신고/분쟁/법적 보존용 복원은 user-facing API가 아니라 백오피스의 승인된 열람([operator-access.md](./operator-access.md) `OA-R11`)에서만 가능하다.

### 탈퇴/비식별화와 profile read 우선순위

**PM-R145** Account deletion/de-identification 정책은 matched partner history read보다 우선한다. 정상 탈퇴 요청이 수락되면 current `SeasonParticipantProfile`은 user-facing search/detail/chat/profile-tab 경로에서 제거 또는 비식별화하고, `SeasonParticipantProfileHistory`도 user-facing full detail로 계속 노출하지 않는다. 탈퇴 후 past history는 `탈퇴한 사용자`, season result/status/date, 필요한 minimal summary 같은 tombstone/pseudonymized read model로 degrade하며, `intro`, optional additional, lifestyle/condition detail은 기본적으로 숨김/마스킹한다.

## 필드 레벨 노출 정책

### roommate-search summary card field set

**PM-R146** 룸메이트 찾기 summary card는 [roommate-searching.md](./roommate-searching.md)가 user-facing owner다. `profile-model.md`는 필드 source와 public non-exposure 원칙만 제공한다.

| 필드                            | 정책                                                                                                                                                                                                                                                                        |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **PM-R147** `nickname`          | registration 완료 target summary/detail/history는 `SeasonParticipantProfile.nicknameSnapshot` 우선. current-user 계정/설정 화면은 live `UserDisplayIdentity` 사용. Current season registration 완료 후 일반 사용자 live nickname 변경은 registration snapshot lock으로 잠김 |
| **PM-R148** `intro`             | season profile summary 텍스트                                                                                                                                                                                                                                               |
| **PM-R149** `smokingBehavior`   | 핵심 생활 마찰 정보로 summary 노출                                                                                                                                                                                                                                          |
| **PM-R150** `sleepHabit`        | 핵심 생활 마찰 정보로 summary 노출                                                                                                                                                                                                                                          |
| **PM-R151** `relationshipStyle` | 관계 성향 판단용 summary 노출                                                                                                                                                                                                                                               |

**PM-R152** Direct match request 수신 화면의 프로필 요약은 별도 profile field set을 만들지 않고 roommate-search summary projection을 재사용한다. Request note는 match request payload이며 profile field가 아니다.

**PM-R153** Roommate-search summary에서 profile detail로 진입하는 경우에는 search response가 발급한 `detailEntryToken`으로 정상 entry context를 확인한다. 이 token은 권한 부여 수단이 아니라 “해당 viewer가 해당 season/search summary entry를 정상적으로 받았다”는 context proof이며, profile detail owner는 token 검증 후에도 최신 public target policy를 다시 계산한다. Full detail을 제공할 수 없으면 retained payload를 복원하지 않고 tombstone shell로 degrade할 수 있으며, token이 없거나 위조/만료된 direct/probing 접근은 fail-closed한다. 확정된 매칭 상대는 token 없이도 연다([roommate-searching.md](./roommate-searching.md) `RS-R82`).

### detail field set / public non-exposure

**PM-R154** 상세 열람은 `canViewFull = true` / `detailViewable = true`인 target에 대해서만 가능하다. 상세에는 public non-exposure 필드를 제외한 season profile public lifestyle 필드를 제공한다.

| 필드                            | 매칭 반영 | summary 노출 | detail 노출 | 사유                                |
| ------------------------------- | --------- | ------------ | ----------- | ----------------------------------- |
| **PM-R155** `drinkingFrequency` | O         | X            | X           | 사회적 낙인으로 정직 응답 저해 가능 |
| **PM-R156** `drinkingTolerance` | O         | X            | X           | 조건 노출 시 역추론 가능            |

**PM-R157** 음주 정보는 매칭 점수에는 반영되지만, roommate-search summary와 detail 둘 다에서 표시하지 않는다. 음주 쌍(Pair 2)의 쌍별 점수도 호환성 상세에 표시하지 않는다. 단, self read/write와 completeness 규칙에서는 다른 lifestyle/condition 필드와 동일하게 다룬다.

## Onboarding dismissed notice

**PM-R158** Signup/auth는 profile orchestration을 하지 않는다. 가입 후 서비스 소개/onboarding modal의 “다시 보지 않음” 상태는 profile field가 아니라 `UserDismissedNotice(userId, noticeKey, dismissedAt)` 같은 범용 dismissed notice로 저장한다.

- **PM-R159** 신규 가입자는 해당 notice가 없거나 false/null 상태다.
- **PM-R160** Dismiss API가 호출되면 current-user read model에서 dismissed 상태를 true로 보여준다.
- **PM-R161** 이 flag는 season profile 생성 여부, registration 완료 여부, matching/chat capability와 독립이다.

## 설계 원칙

1. **PM-R162** Profile canonical source는 `SeasonParticipantProfile`이다.
2. **PM-R163** Signup/auth는 profile orchestration을 하지 않는다.
3. **PM-R164** Season profile과 season registration은 분리한다.
4. **PM-R165** Registration snapshot은 season profile 공개/탐색/매칭 참여 시작 시점을 고정한다.
5. **PM-R166** Summary/detail/score/history projection owner를 분리한다.
6. **PM-R167** 필드 구조 변경은 이 문서가 단독 소유하고, search UX는 [roommate-searching.md](./roommate-searching.md)가 소유한다.

## RRPD retained vault와 profile history minimization

**PM-R168** `SeasonParticipantProfileHistory`는 registration evidence와 과거 matched partner profile read의 canonical source지만, 계정 삭제/비식별화 이후에도 full lifestyle/additional snapshot을 hot row에 계속 보존하는 저장소가 아니다. 삭제 사용자의 history 원문 payload는 `RetainedVaultObject(target = SEASON_PROFILE_HISTORY)`로 이동하고, hot history row는 `redactedAt`, `redactionReason`, `retainedVaultObjectId`를 남긴 뒤 nickname tombstone과 nullable detail field로 최소화한다.

**PM-R169** 사용자-facing 과거 matched partner detail은 final history가 `MATCHED_SUCCESS`인 최종 매칭 상대에 한해 `redactedAt IS NULL`인 history row만 full-detail source로 사용할 수 있다. `UNMATCHED_AFTER_SUCCESS`는 summary history로만 유지한다. Redacted row 또는 삭제/비식별 target은 retained vault를 복원하지 않고 `detailState = TOMBSTONE`, `canViewFull = false`인 minimal detail shell로 degrade할 수 있다. 운영/신고/분쟁/법적 보존 목적의 복원은 profile API가 아니라 RRPD disclosure workflow에서 approval/access log를 남기고 수행한다.

## 변경 이력

> Superseded note: 아래 변경 이력의 legacy 용어(`UserProfile`, base profile, `messageToRoommate`, `LIMITED/FULL`, `full/gated`, 자동 `UNASSIGNED` 등)는 historical record다. 현재 정책은 이 문서의 본문과 최신 변경 이력 행을 따른다.

| 날짜       | 변경 내용                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | 관련 이슈      |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------- |
| 2026-03-19 | 룸메 조건 재설계: 조건 선택화(음주만 필수), 음주 가입 시 고정(비시즌 1회 변경), screenTolerance 3옵션(NO_SCREEN/LOW_OK/SCREEN_OK), drinkingTolerance 2옵션(LOW_ONLY/ANY), cleanExpectation 태도 기반 통일                                                                                                                                                                                                                                                                      | #157           |
| 2026-03-19 | 생활 패턴 재설계: indoorEating/phoneBehavior/earphoneUsage/drinkingFrequency enum 변경, indoorEatingTolerance 추가 (조건 8개), cleanLevel 필드명 변경                                                                                                                                                                                                                                                                                                                          | #157           |
| 2026-03-19 | `screenUsage` 필드 추가 (수면 6개), `screenTolerance` 조건 추가 (조건 7개). sleepEnvironment를 소리 전용으로 재정의. 소리/빛 2축 분리                                                                                                                                                                                                                                                                                                                                          | #157           |
| 2026-03-20 | 음주 변경 정책 명확화: "닉네임 정책과 동일 패턴" → "비시즌당 1회 (닉네임 30일 1회보다 엄격, 게이밍 방지)". 음주 쌍별 점수도 호환성 상세 비노출 명시 (역추론 방지)                                                                                                                                                                                                                                                                                                              | Sprint 6       |
| 2026-03-20 | 조건 미입력 게이팅 기준 구체화: "8개 중 하나라도 null이면 해당 사용자의 관점 점수 잠금" 명시. 양방향(A→B, B→A) 독립 판정 기술                                                                                                                                                                                                                                                                                                                                                  | #157           |
| 2026-03-24 | UI 게이팅 3-state 도입: full(양쪽 완성→min) / partial(나만 완성→단방향 perspectiveScore) / gated(내가 미완성→잠금). 완성 유저가 미완성 유저를 볼 때 내 기준 점수 표시 (뱃지 `(!)` + 안내)                                                                                                                                                                                                                                                                                      | #178           |
| 2026-03-25 | 시즌별 수정 가능 범위 테이블 2열(비시즌/시즌) → 3열(비시즌/시즌 오픈/시즌 매칭)로 확장. 시즌 오픈 = 전체 수정 가능, 시즌 매칭 = 잠금. 수정 원칙 갱신                                                                                                                                                                                                                                                                                                                           | #112           |
| 2026-03-25 | 추가 프로필(college, grade, mbti, birthYear) 시즌 중 "고정" → "수정 가능"으로 변경. 매칭 점수에 영향 없는 정보이므로 잠금 불필요                                                                                                                                                                                                                                                                                                                                               | #112           |
| 2026-03-30 | 음주 편집 정책 단순화: drinkingFrequency→일반 생활패턴과 동일, drinkingTolerance→일반 조건과 동일. 전용 행 삭제, 원칙 #2/#3/#6 수정                                                                                                                                                                                                                                                                                                                                            | #186           |
| 2026-03-30 | 음주 수정 기간 3-state 반영: "비시즌당 1회" → "비시즌 + 시즌 오픈 기간에 1회". 시즌 오픈은 매칭 시작 전이므로 변경 허용. 수정 원칙 #6 및 시즌별 수정 가능 범위 테이블 갱신                                                                                                                                                                                                                                                                                                     | #186           |
| 2026-04-22 | 시즌 상태를 `SEASON_PREPARATION` / `SEASON_MATCHING` / `SEASON_POST_MATCH`로 재정의하고, 시즌 마감 정리 기간의 프로필 수정 원칙을 별도 검토 항목으로 분리                                                                                                                                                                                                                                                                                                                      | #194           |
| 2026-04-24 | 닉네임 변경 가능 기간을 시즌 외 30일 1회로 재정의하고, `SEASON_POST_MATCH`에서 프로필 수정은 재허용하되 닉네임은 `seasonEndDate` 전까지 고정하도록 확정                                                                                                                                                                                                                                                                                                                        | #193           |
| 2026-04-30 | direct match request 수신 화면의 프로필 요약 필드를 `nickname`, `intro`, `messageToRoommate(optional)`, `smokingBehavior`, `sleepHabit`, `relationshipStyle`로 명시하고, request note를 프로필 필드와 분리                                                                                                                                                                                                                                                                     | #195           |
| 2026-05-07 | `SEASON_POST_MATCH`를 기본 프로필 복귀 구간이 아니라 **현재 시즌 프로필 read-only 유지 구간**으로 명확화. 포스트매치 동안 프로필 수정은 전면 불가하고, 기본 프로필 수정 재개는 `OFF_SEASON`부터라고 정리                                                                                                                                                                                                                                                                       | #195           |
| 2026-05-11 | 원하는 룸메 조건 8개를 전부 nullable로 재정의하고, 시즌 참여 등록 요건을 핵심 프로필(수면/생활 패턴) 완성으로 분리. 매칭 점수는 viewer 기준 단방향 단일값으로 고정하고 `full/gated` 2-state만 유지하도록 정책 갱신                                                                                                                                                                                                                                                             | #195           |
| 2026-05-12 | 음주 필드(`drinkingFrequency`, `drinkingTolerance`)의 현재 특별취급은 프로필/상세 비노출만 남고, signup/base profile/season profile의 저장·수정·완성도 규칙은 다른 lifestyle/condition 필드와 동일하다고 명확화                                                                                                                                                                                                                                                                | #195           |
| 2026-05-12 | 시즌 참여 등록 요건을 `수면/생활 패턴 + 원하는 룸메 조건` 전체 complete로 확장하고, 시즌 프로필 수정 시 null 재도입을 금지하는 invariant를 추가. `gated`는 persisted score state가 아니라 점수 미생성 상태라고 명확화                                                                                                                                                                                                                                                          | #195           |
| 2026-05-13 | 과거 final matched partner profile history read는 `SeasonParticipantProfileHistory`의 시즌 최종 snapshot을 source로 삼고, score snapshot 컬럼을 full profile source로 재사용하지 않으며 public `FULL` 비노출 필드는 계속 숨긴다고 명시                                                                                                                                                                                                                                         | #212 / #148    |
| 2026-05-13 | `messageToRoommate`를 season-local 필드가 아니라 추가 프로필과 같은 sync 대상 필드로 정리. `SEASON_OPEN`/`SEASON_MATCHING` 등록 사용자의 수정은 base profile과 season profile에 함께 반영되고, 비시즌에도 마지막 공개 메시지가 이어진다고 명시                                                                                                                                                                                                                                 | #195           |
| 2026-05-20 | #195 2026-05-20 결정에 맞춰 base `UserProfile`/signup profile orchestration을 제거하고, profile 개념을 `SeasonParticipantProfile` 중심으로 단일화했다. `messageToRoommate`를 제거하고 `intro`와 optional additional fields(`collegeCode`, `grade`, `mbti`, `birthYear`)를 season profile 필드로 고정했으며, current row와 history snapshot 역할, live `UserDisplayIdentity`와 `nicknameSnapshot`, deletion/de-identification 우선순위, summary/detail capability 용어를 재정의 | #195           |
| 2026-05-21 | dormitory selection draft가 profile completeness와 독립적으로 current `SeasonParticipant` row에 저장되고, registration finalize에서 complete profile과 함께 `ASSIGNED`로 확정된다는 전제를 프로필 완성도/잠금 범위에 정합화했다                                                                                                                                                                                                                                                | #195           |
| 2026-05-25 | RRPD retained vault 기준에 맞춰 `SeasonParticipantProfileHistory`의 원문 payload 분리, hot row minimization, `redactedAt IS NULL` detail source 원칙을 추가                                                                                                                                                                                                                                                                                                                    | #195           |
| 2026-05-26 | 같은 nickname 변경 요청은 error가 아니라 `SAME_NICKNAME` no-op metadata로 성공 반환하며, 이 판정은 registration snapshot lock/cooldown/moderation/unique check보다 먼저 수행한다고 명시                                                                                                                                                                                                                                                                                        | #195           |
| 2026-05-27 | profile read-only 표현을 registration 이후 write lock / snapshot read 의미로 한정하고, summary-only exposure·action capability·chat `READ_ONLY` thread와 구분했다                                                                                                                                                                                                                                                                                                              | #195           |
| 2026-05-27 | 과거 matched partner detail source를 final history `MATCHED_SUCCESS`로 제한하고, `UNMATCHED_AFTER_SUCCESS`는 summary history로만 유지한다고 명시                                                                                                                                                                                                                                                                                                                               | #195           |
| 2026-05-27 | 탈퇴/비식별·redacted target은 retained vault 복원 없이 tombstone detail shell로 degrade할 수 있다고 명시                                                                                                                                                                                                                                                                                                                                                                       | #195           |
| 2026-05-27 | 과거 최종 매칭 상대(`MATCHED_SUCCESS`) full detail에서 `SeasonMatchHistoryEntry.matchScore`를 viewer 기준 과거 점수 snapshot으로 노출할 수 있고 tombstone detail에는 score를 포함하지 않는다고 명시                                                                                                                                                                                                                                                                            | #195           |
| 2026-05-28 | search summary entry 기반 profile detail 진입은 `detailEntryToken`으로 context를 확인하고, full detail 불가 시 retained payload 복원 없이 tombstone shell로 degrade한다고 명시했다                                                                                                                                                                                                                                                                                             | #195           |
| 2026-05-29 | `collegeCode`/`birthYear`를 account-level `UserAcademicIdentity`로 승격하고, `grade`/full `mbti`를 season additional 필수 요건으로 정리했다. `intro`는 optional input + 빈 문자열 response/persistence로 전환하고, MBTI profile write와 search trait filter의 책임을 분리했다. Nickname과 academic identity의 registration 이후 self-service 잠금을 `registration snapshot lock` 용어로 통일하고, academic identity 전용 lock/correction error code를 명시했다                 | #195           |
| 2026-05-29 | `UserAcademicIdentity`를 active verified account invariant이자 registration readiness input으로 명시하고, missing identity는 current-user/registration finalize/public snapshot/search 모두 fail-closed한다고 정리했다                                                                                                                                                                                                                                                         | #195           |
| 2026-05-29 | 정책 문서의 날짜 고정/시간 의존 표현을 문서 본문, 날짜, 맥락 기준 표현으로 정리했다                                                                                                                                                                                                                                                                                                                                                                                            | #195           |
| 2026-05-30 | draft/registration 준비 UI의 account 표시 source를 명확화했다. 닉네임은 `CurrentUserResponse.displayIdentity`, 단과대/출생연도는 `CurrentUserResponse.academicIdentity`를 사용하며 `SeasonProfileDraftResponse`에는 account identity를 포함하지 않는다고 명시했다                                                                                                                                                                                                              | #195           |
| 2026-05-30 | `birthYear` correction은 1회 카운터가 아니라 최초 `SEASON_REGISTRATION` snapshot 존재 여부 기준이며, registration finalize 전에는 횟수 제한 없이 account setup mistake correction을 허용한다고 명시했다                                                                                                                                                                                                                                                                        | #195           |
| 2026-06-04 | Auth 제품 정책 기준을 반영했다. auth/signup은 lifestyle/condition/intro parser를 소유하지 않고, lifestyle validation owner는 shared lifestyle contract와 season-participants/profile domain이라고 명시했다                                                                                                                                                                                                                                                                     | Auth 제품 완성 |
| 2026-07-28 | 닉네임을 NFKC canonicalization 이후 한글 또는 영문 단일 문자 체계로 제한하고, 숫자-only·mixed-script를 구조 오류로 분리했다. Shared parser → DB moderation → normalized unique constraint 순서와 과거 season snapshot 비재작성 원칙을 명시했다                                                                                                                                                                                                                                 | #299           |
| 2026-12-06 | `account-authentication.md`를 나누며 캠퍼스 정책과 가입 단계의 성별 규칙(프로필 기본 정보), 학업 identity 정책·계정 identity 불변식·학업 identity 감사와 보존 절을 옮겨 받고 이 문서 규칙에 id(PM)를 붙였다. 캠퍼스 수집 시점은 회원가입 단계 표를 가리키게 맞췄다(옛 문장 Step 3, 같은 문서 단계 표와 가입 화면은 Step 4). 그 밖의 규칙 뜻은 바꾸지 않았다                                                                                                                    | #1154          |
| 2026-12-11 | 성별·캠퍼스의 저장 table을 프로필 기본 정보(`UserProfileBasics`)로 고치고, 합성 계정 만들기만 예약어 차단을 건너뛰는 예외(PM-R170)를 더했다                                                                                                                                                                                                                                                                                                                                    | #1194          |
| 2026-12-24 | 운영자가 단과대 변경 기회나 출생 연도 정정 기회를 한 번 열 수 있게 하고 `support/admin override` 문장을 바꿨다(`PM-R51`·`PM-R52`·`PM-R55`·`PM-R103`). 학업 변경 이력은 회원의 변경만 담으므로 값 목록과 쓰임을 줄이고(`PM-R64`·`PM-R66`·`PM-R67`) 신고·조치 참조 열을 적은 `PM-R71`을 지웠다. 이 번호는 다시 쓰지 않는다(Owner 확인)                                                                                                                                           | #1151          |
| 2026-12-25 | 운영자가 닉네임을 임시 닉네임으로 바꾸거나 되돌릴 때 시즌 snapshot과 매칭 이력의 닉네임도 바꾼다고 적었다(`PM-R13`·`PM-R23`)(Owner 확인)                                                                                                                                                                                                                                                                                                                                       | #1151          |
| 2027-01-02 | 운영자가 캠퍼스나 성별을 고칠 기회를 한 번 열고 회원이 직접 고치는 규칙(`PM-R171`)과 시즌에 등록한 회원의 처리(`PM-R172`)를 더하고, `PM-R2`·`PM-R32`·`PM-R33`·`PM-R34`를 그에 맞췄다(Owner 확인)                                                                                                                                                                                                                                                                               | #1709          |
| 2027-01-02 | 예약어의 일치 방식, 단과대 변경의 횟수, 그냥 자요의 입력을 지금 동작대로 적는다. 다른 문서가 고친 사실을 같은 말로 맞춘다(Owner 확인)                                                                                                                                                                                                                                                                                                                                          | #1711          |
