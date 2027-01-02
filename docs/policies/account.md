# 계정 정책

## 문서 범위

이 문서는 계정 식별 체계, 회원가입 단계, 계정 상태·종류와 계정 변경 기록을 다룬다.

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

**AC-R10** `POST /auth/signup`은 lifestyle, condition, `intro`, profile object를 받지 않는다. Auth/signup은 계정과 그에 딸린 비밀번호, 성별·캠퍼스, 표시 identity, account academic identity를 원자적으로 만들고, 같은 transaction에 드는 나머지 기록은 `AC-R12`가 정한다. 탈퇴 전 계정에서 이어지는 기록이 있으면 같은 transaction에서 함께 잇는다([IE-R10](./incident-enforcement.md)). 가입 경로는 서비스 이용 통계를 세는 동안에만 가입이 끝난 뒤 따로 저장하고, 저장하지 못해도 가입은 그대로다([DR-R30](./data-retention.md), [LB-R13](./legal-basis.md)). Season profile draft/lifestyle/condition/intro는 season-participants/profile owner가 별도 흐름에서 소유한다.

**AC-R11** `POST /auth/signup/validate-nickname`은 활성 `SIGNUP` 이메일 인증 grant를 가진 브라우저가 닉네임 형식·금칙어·현재 사용 가능 여부만 사전 확인하는 보조 API다. 이 결과는 닉네임을 예약하지 않으며, 최종 소유권은 `POST /auth/signup` transaction과 `nicknameNormalized` unique constraint가 결정한다.

**AC-R22** 가입 단계 밖의 선택 수집 항목은 복구 이메일(학교 밖 주소 하나, 이메일 찾기 전용) 하나다. 가입을 마친 회원이 설정에서 항목·목적·보유 기간을 보고 따로 동의한 뒤 인증 코드로 확인해 등록하며, 동의하지 않아도 가입과 다른 기능은 그대로다. 등록·바꾸기·지우기와 찾기 규칙은 [authentication.md AU-R159~AU-R162](./authentication.md), 보유 기간은 [data-retention.md DR-R25](./data-retention.md)가 소유한다.

### Registration atomic baseline

- **AC-R12** Signup은 verification grant purpose lock/consume을 첫 authoritative write로 수행하고 account, 비밀번호, 성별·캠퍼스, display identity, academic identity, 계정 변경 기록, legal acceptance, initial session, 필수 `ACCOUNT_SIGNUP_SUCCEEDED` security event를 같은 transaction에서 commit한다. 서로 다른 사람의 가입이 서로를 실패시키지 않도록 Read Committed로 하고, 같은 이메일과 닉네임은 unique constraint가, 겹친 탈퇴와 차단 풀기는 문장 순서와 행 lock이 지킨다.
- **AC-R13** Signup transaction의 display/academic identity, legal acceptance, session, 필수 event append 중 하나라도 실패하면 verification grant consume과 account 생성까지 모두 rollback한다. 계정만 생성되고 로그인이 필요한 부분 성공 응답은 public contract에 두지 않는다.
- **AC-R14** 닉네임 사전 확인은 active `SIGNUP` grant가 있는 브라우저에 현재 format/moderation/availability만 알려 주며 reservation을 만들지 않는다. Final signup은 `nicknameNormalized` unique constraint 충돌을 `AUTH_NICKNAME_ALREADY_TAKEN`으로 반환해 사용자를 닉네임 입력 단계로 복구한다.

## 계정 상태와 종류

- **AC-R16** 계정 상태는 정상(`ACTIVE`)·이용 정지(`SUSPENDED`)·영구정지(`BANNED`)다. 이용 정지에만 끝 시각(`suspendedUntil`)을 두고, 기간을 정하지 않은 정지는 끝 시각이 비어 있다. 탈퇴는 상태 값이 아니라 탈퇴 시각(`deletedAt`)이 가른다. 모든 계정은 정상으로 시작한다. 상태는 운영자의 제재 결정과, 끝 시각이 지난 정지를 끝내는 정리 작업만 바꾼다. 제재가 겹치면 영구정지, 끝 시각 없는 정지, 가장 늦게 끝나는 정지 차례로 남는다. 제재로 상태를 바꾸는 기준은 [incident-enforcement.md](./incident-enforcement.md), 상태별 로그인·session 판정은 [authentication.md](./authentication.md)가 소유한다.
- **AC-R17** 계정 종류는 회원(`MEMBER`)·무인 합성(`SYNTHETIC_UNATTENDED`, 배포 smoke와 정기 확인이 로그인하는 계정)·Owner 점검 합성(`SYNTHETIC_OWNER_CHECK`)이다. 회원가입(AC-R5~AC-R9)으로 생긴 계정은 모두 회원이다.
- **AC-R18** 합성 계정은 다른 회원에게 보이거나 회원으로 세어지지 않는다. 회원 목록, 매칭 후보와 룸메이트 검색, 제품 집계(회원·참여자 수), 중대 판 개정 안내 대상, 보존 처리에서 빠지고, 다른 회원 data를 읽는 기능(프로필 탐색·매칭·북마크·채팅·신고·차단)의 대상이 되지 않는다. 보존 처리 대상은 탈퇴·시즌 참여에서 생기므로 AC-R19가 그 route를 거부하는 합성 계정에는 생기지 않는다. 이 '활성 회원' 조건(탈퇴 시각 없음, 종류 회원)은 계정 owner 한 곳에 둔다. 인증 운영 지표(로그인 시도·비밀번호 확인 시간·session 갱신·메일 발송)는 합성 계정도 나누지 않고 함께 센다. 보안 사건 감시도 합성 계정을 세며, 백오피스의 날짜별 건수는 회원과 합성 계정을 갈라 보인다.
- **AC-R19** 합성 계정 session은 허용 표시가 있는 route만 쓴다: session 읽기, 로그아웃, 비밀번호 변경, 자기 기기 목록과 다른 기기 끊기, 현재 사용자 읽기와 안내 닫기, 재동의, 홈 대시보드, 실시간 연결 ticket 발급, 자기 문의 목록 읽기, 자기 알림 목록과 안 읽은 수 읽기, 자기 조치 고지 목록 읽기. 그 ticket으로는 합성 계정 허용으로 등록된 실시간 namespace에만 붙고, 허용하지 않은 namespace(채팅)는 연결을 거부한다. 시즌·공지 안내는 공개 route로 읽는다. 그 밖의 route(탈퇴·시즌 참여·프로필 수정·매칭·룸메이트 검색·북마크·차단·신고·채팅·문의 상세와 쓰기·조치 고지 상세·알림 읽음 표시)는 선택 인증 route까지 `AUTH_SYNTHETIC_ACCOUNT_NOT_ALLOWED`(403)로 거부하고, 새 route도 허용 표시가 없으면 거부한다. 계정 종류를 확인하지 못한 session도 거부한다.
- **AC-R20** 합성 계정은 회원가입 단계 대신 합성 계정 만들기 command로만 생긴다. 로그인 메일 주소는 강원대 이메일(AC-R2)이 아니라 메일 발송 provider(SES)의 수신 성공 simulator 주소이고, 메일 인증을 거치지 않으므로 인증 시각이 비어 있다. 닉네임 예약어 예외는 [profile-model.md](./profile-model.md) PM-R170이 소유한다. 비밀번호 다시 두기 command는 합성 계정에만 쓰이며 그 계정의 모든 session을 끝낸다. 두 command는 행위자 종류 system으로 계정 변경 기록(AC-R21)을 남긴다.
- **AC-R21** 계정 생성, 비밀번호 변경, 비밀번호 재설정, 탈퇴 요청, 이용 정지, 영구정지, 정지 끝, 운영자의 접속 모두 끝내기([authentication.md](./authentication.md) `AU-R155`)·정보 변경 기회 열기·닉네임 강제 변경과 되돌리기, 회원의 캠퍼스·성별 정정([profile-model.md](./profile-model.md) `PM-R171`), 합성 계정 만들기·비밀번호 다시 두기는 같은 transaction에서 계정 변경 기록(`AccountChangeEvent`)을 남긴다. 기록은 고치거나 지우지 않고(append-only), 행위자는 본인(`USER`), system(`SYSTEM`), 운영자(`ADMIN`)다. 운영자 조치 행은 운영자 신원과 사유를 담지 않고 백오피스 관리자 감사 사건 id만 담는다. 기록의 보존은 [data-retention.md](./data-retention.md) `DR-R10`이 소유한다.
- **AC-R23** 회원은 탈퇴할 때 이유를 하나 고를 수 있고, 고르지 않아도 탈퇴할 수 있다. 고른 이유와 이유를 고르지 않은 탈퇴는 기간마다 건수로만 세고 누가 언제 골랐는지는 남기지 않으므로 AC-R22의 수집 항목에 들지 않는다. 운영자가 처리한 탈퇴는 세지 않는다. 건수의 보관은 [data-retention.md](./data-retention.md) `DR-R28`이 소유한다. '그 밖의 이유'를 고르면 200자까지 글을 쓸 수 있고, 쓰지 않아도 탈퇴할 수 있다. 글은 시행 중인 처리방침이 '탈퇴할 때 직접 쓴 글(선택)'을 적고 있을 때만 받는다. 받은 기간만 함께 두고 누가 언제 썼는지는 남기지 않는다. 글을 저장하지 못해도 탈퇴는 그대로 된다. 글의 보관은 `DR-R31`이 소유한다.

## 백엔드 강제 항목

| 항목                 | 구현 원칙             |
| -------------------- | --------------------- |
| **AC-R15** UUID 생성 | 회원가입 시 서버 생성 |

## 변경 이력

| 날짜       | 변경 내용                                                                                                                                                                                                                                                                                                             | 관련 이슈     |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| 2026-12-06 | `account-authentication.md`를 계정(이 문서, AC)·인증(`authentication.md`, AU)·프로필(`profile-model.md`, PM)로 나눴다. 이 문서는 계정 식별 체계·회원가입 기본 단계·가입 transaction 원자성·UUID 생성을 옮겨 받고 규칙 id(AC)를 붙였다. 규칙 뜻은 바꾸지 않았다. 나누기 전 이력은 `authentication.md` 변경 이력에 있다 | #1154         |
| 2026-12-11 | 계정 상태·종류와 계정 변경 기록 절(AC-R16~AC-R21)을 더했다: 정상·일시정지·영구정지와 일시정지 끝 시각, 회원·무인 합성·Owner 점검 합성 종류, 합성 계정의 회원 목록·후보·집계·개정 안내·보존 처리 제외와 허용 route 밖 거부, 합성 계정 만들기의 메일 주소·가입 단계 예외, append-only 계정 변경 기록                    | #1194         |
| 2026-12-20 | `AC-R19` 합성 계정 허용 route에 실시간 연결 ticket 발급을 더하고, 그 ticket이 합성 계정 허용으로 등록된 실시간 namespace에만 붙으며 채팅 namespace는 연결을 거부한다고 적었다                                                                                                                                         | #1138         |
| 2026-12-20 | 가입 단계 밖의 선택 수집 항목 `AC-R22`(복구 이메일: 설정에서 따로 동의하고 인증 코드로 확인해 등록, 동의하지 않아도 다른 기능은 그대로)를 더했다                                                                                                                                                                      |               |
| 2026-12-21 | `AC-R19` 합성 계정 허용 route에 자기 문의 목록 읽기를 더했다. 문의 상세·작성·이어 쓰기·이메일 회신 끄기는 그대로 거부한다                                                                                                                                                                                             | #1358         |
| 2026-12-22 | `AC-R19` 합성 계정 허용 route에 자기 알림 목록과 안 읽은 수 읽기를 더했다. 알림 읽음 표시(하나·여러 개·전체)는 그대로 거부한다                                                                                                                                                                                        | #1372         |
| 2026-12-23 | `AC-R19` 합성 계정 허용 route에 자기 조치 고지 목록 읽기를 더했다. 조치 고지 상세는 거부한다                                                                                                                                                                                                                          | #1434         |
| 2026-12-23 | `AC-R21` 계정 변경 기록에 운영자(`ADMIN`) 행위자를 더하고, 운영자 조치 행은 운영자 신원과 사유 없이 백오피스 관리자 감사 사건 id만 담는다고 적었다(Owner 확인)                                                                                                                                                        | #1454         |
| 2026-12-24 | `AC-R16`에 계정 상태를 바꾸는 두 경로(운영자의 제재 결정, 정지를 끝내는 정리 작업)와 제재가 겹칠 때 남는 차례를 적고, `AC-R21` 계정 변경 기록에 이용 정지·영구정지·정지 끝을 더했다(Owner 확인)                                                                                                                       | #264          |
| 2026-12-27 | 탈퇴할 때 고르는 이유를 건수로만 세는 `AC-R23`을 더하고, `AC-R10`에 가입이 탈퇴 전 계정의 기록을 잇는 것(`IE-R10`)을 적었다(Owner 확인)                                                                                                                                                                               | #1565 / #1569 |
| 2027-01-01 | `AC-R23`에 '그 밖의 이유'를 고른 회원이 쓰는 글을 더했다: 받는 때, 남기지 않는 것, 탈퇴와의 관계(Owner 확인)                                                                                                                                                                                                          | #1658         |
| 2027-01-02 | `AC-R21` 계정 변경 기록에 회원이 캠퍼스나 성별을 고친 일을 더했다(Owner 확인)                                                                                                                                                                                                                                         | #1709         |
| 2027-01-02 | 가입 transaction이 만드는 것, 계정 변경 기록의 사건, 합성 계정의 지표, 이유를 고르지 않은 탈퇴를 지금 동작대로 적는다. 다른 문서가 고친 사실을 같은 말로 맞춘다(Owner 확인)                                                                                                                                           | #1711         |
| 2027-01-02 | `AC-R12`에 가입 transaction이 Read Committed이고 같은 이메일·닉네임, 겹친 탈퇴와 차단 풀기를 무엇이 지키는지 적었다. 회원에게 보이는 규칙은 같음(Owner 확인)                                                                                                                                                          | #1707         |
