# Settings

`apps/web/src/screens/settings`는 설정 hub(`/settings`)와 내 정보 hub(`/me`), 두 hub가 여는 화면의 view와 renderer 중립 model을
소유합니다. 상단 막대의 톱니가 설정을 열고(Owner 2026-12-16), 사람 아이콘이 내 정보를 엽니다. route 파일
(`src/app/settings/**`·`src/app/me/**`)과 controller([`src/settings`](../../settings))는 공개 entry `index.ts`만 import합니다
(`src/app/settings-routes.test.ts`). 화면 계층 공통 규칙(구조, import, lint, token)은 [새 화면 계층 README](../README.md)를 따릅니다.

## 제품 책임

- 모든 화면은 로그인한 사람만 엽니다. 로그인하지 않은 사람은 로그인 화면으로, 약관 재동의를 기다리는 사람은 재동의 화면으로 가고 마친
  뒤 돌아옵니다([Auth](../auth/README.md) `next` 허용 목록).
- 설정은 계정·보안(로그인 이메일, 비밀번호 변경, 복구 이메일, 로그인한 기기, 탈퇴), 약관·정책, 서비스 정보와 로그아웃을 둡니다. `/account/*` 화면은
  주소와 내용을 그대로 두고 이 목록에서 엽니다. 회원 정보를 읽지 못해도 모든 행은 자기 화면을 엽니다.
- 내 정보는 프로필 카드와 그 아래 두 행, 차단 관리(`/account/blocks`)와 내 정보 열람·정정 요청(개인정보 분류를 고른 문의 작성)을 둡니다. 화면마다
  들어가는 길을 하나씩만 두므로(Owner 2026-12-28) 다른 길이 있는 화면은 여기에 행을 두지 않습니다. 알림은 종, 공지는 도착 화면, 문의와 신고·제재
  기록은 고객센터 메뉴에서 엽니다.
- 서비스에서 로그아웃하는 곳은 설정 하나입니다(Owner 2026-12-28). 이용이 제한된 회원의 화면과 재동의 화면은 설정에 갈 수 없어 저마다의 로그아웃을
  둡니다.
- 내 프로필(`/me/profile`)은 계정 단위 값(닉네임, 캠퍼스, 성별, 단과대, 출생연도)과 바꾸는 길입니다. 캠퍼스는 관리자 요청으로만
  바뀌고(PM-R32) 성별은 화면에서 바꾸는 길이 없어, 두 값은 고객센터로 안내합니다(Owner 2026-12-16). 시즌 프로필은 시즌 화면의 것이라 안내 상자만 둡니다.
- 닉네임 변경(`/me/nickname`)은 중복 확인을 거친 이름만, 30일 제한을 알리는 창에서 한 번 더 물은 뒤 바꿉니다(PM-R14~R21).
  확인과 저장 사이에 다른 사람이 쓴 이름은 칸으로 돌아와 이유를 말합니다.
- 단과대·출생연도 정정(`/me/profile/college`·`/me/profile/birth-year`)은 새 값 하나를 고르고 창에서 한 번 더 물은 뒤 저장합니다
  (PM-R50~R54). 시즌 등록 잠금은 화면을 열 때 알리고, 나머지 잠금은 저장이 거절될 때 이유를 form 자리에 둡니다(Owner 2026-12-21).
- 복구 이메일(`/settings/recovery-email`)은 로그인 이메일을 잊었을 때만 쓰는 학교 밖 주소 하나입니다(AU-R159). 첫 등록은 선택
  동의를 받고, 바꾸기는 동의를 다시 묻지 않으며 새 주소의 코드가 맞을 때만 주소를 바꾸고, 지우기는 창에서 한 번 묻습니다. 자기
  주소라 가리지 않고 전체를 보입니다(Owner 2026-12-20). 코드 단계의 '이메일 다시 입력'은 적은 주소를 가진 채 앞 칸으로
  돌아가고, 요청이나 확인의 답을 기다리는 동안은 움직이지 않습니다(Owner 2026-12-23). 바꾸는 사이 다른 기기에서 지워졌으면 적은
  주소를 가진 채 첫 등록 form으로 돌아가 이유를 말하고 동의를 받습니다. 지울 때 받은 코드도 지워져 틀린 코드로 거절되므로,
  바꾸기의 코드가 거절되면 등록을 다시 읽어 지워졌는지 봅니다. 설정 행의 값은 그 주소나 '등록하지 않음'이고, 읽지 못하면 값만
  비웁니다(Owner 2026-12-23).
- 서비스 정보(`/settings/about`)는 build한 commit의 앞 일곱 글자를 버전으로 보입니다. 오픈소스 라이선스
  (`/settings/about/licenses`)는 build가 만든 목록(`apps/web/scripts/write-open-source-licenses.mjs`)을 그대로 그립니다.
- 알림 설정 절과 테마 절은 없습니다. 알림 종류를 고르는 계약이 없고(Owner 2026-12-16), 화면은 OS 색 설정을 따릅니다.

## 화면

어느 폭에서나 440px 한 열입니다(`@/screens/ui/frame` `ServicePage` single). 복구 이메일만 비밀번호 변경·접속 기기·탈퇴와 같은 틀과 메뉴를 씁니다
(`@/screens/account` `AccountFrame`·`AccountMenu`).

| 파일                                 | 책임                                                                                   |
| ------------------------------------ | -------------------------------------------------------------------------------------- |
| `components/SettingsScreen.tsx`      | 설정 절 목록, 읽기 상태, 로그아웃                                                      |
| `components/SettingsItem.tsx`        | 설정 행 하나(이름, 읽은 값, 설명 줄, 탈퇴의 위험 표시), 읽는 동안 비우는 상자, 절 제목 |
| `components/MeScreen.tsx`            | 내 정보: 프로필 카드와 두 행                                                           |
| `components/ProfileScreen.tsx`       | 내 프로필: 계정 단위 값과 바꾸는 길, 바꿀 수 없는 이유                                 |
| `components/NicknameScreen.tsx`      | 닉네임 변경: 중복 확인, 30일 제한, 바꾸기 전 확인 창, 결과                             |
| `components/CorrectionScreen.tsx`    | 단과대·출생연도 정정: 새 값, 정정 전 확인 창, 결과와 막힌 이유                         |
| `components/OutcomeCallout.tsx`      | 저장 결과가 form 자리를 대신할 때의 상자. 누른 단추가 사라지므로 초점을 화면 제목에 둠 |
| `components/RecoveryEmailScreen.tsx` | 복구 이메일: 주소와 선택 동의, 코드 단계, 등록된 주소와 바꾸기·지우기                  |
| `components/AboutScreen.tsx`         | 서비스 정보와 오픈소스 라이선스                                                        |

- '바꾸기'·'정정하기'는 꺼지지 않습니다(Owner 2026-12-09). 준비되지 않았으면 누를 때 칸에 이유를 두고 그 칸으로 초점을 옮깁니다.
- 저장이 실패해 다시 할 수 있으면 확인 창을 닫고 알림 상자로 초점을 옮깁니다. 저장이 칸의 이유로 돌아오면 칸으로 옮깁니다.
- 저장 중에는 창의 단추가 누름을 받지 않고(초점은 그대로) 화면 낭독기에 알립니다.
- 처음 읽을 때 안 잠금은 상자만 두고, 저장이 거절되어 안 잠금은 알림(`role="alert"`)과 초점 이동을 더합니다.

## model

| 파일                            | 책임                                                                                                  |
| ------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `model/settingsRows.ts`         | 설정 절과 행 순서, 행이 여는 화면                                                                     |
| `model/meRows.ts`               | 내 정보의 행과 순서                                                                                   |
| `model/profileRows.ts`          | 내 프로필 절, 닉네임 잠금과 정정 불가 문장                                                            |
| `model/memberValues.ts`         | `GET /api/users/me` 답을 화면 값으로 바꿈(닉네임 잠금과 풀리는 날, 정정 막힘 이유)                    |
| `model/saveRefusal.ts`          | 닉네임 확인 답과 저장 거절을 화면 자리(칸, form 자리, 다시 시도)로 바꿈                               |
| `model/recoveryEmailAddress.ts` | 복구 이메일 칸 검사와 주소 때문에 거절된 답을 칸 문장으로 바꿈                                        |
| `model/buildVersion.ts`         | 버전 줄의 글                                                                                          |
| `model/settingsCopy.ts`         | 화면 문구. 말투는 [fe.ds.copy-style](../../../../../docs/architecture/decisions/fe.md#fedscopy-style) |
| `model/settingsPaths.ts`        | 설정·내 정보 화면의 주소                                                                              |

캠퍼스·성별·단과대·출생연도 선택지는 가입 화면과 함께 써서 [`../ui/model/academicOptions.ts`](../ui/model/academicOptions.ts)입니다.

## controller

[`src/settings`](../../settings)의 page client가 상태를 정해 화면에 넘깁니다. 회원 정보는 로그인한 page의 gate가 로그인을 말한 뒤
한 번 읽고(`hooks/useMember.ts`), BFF 호출은 [Web auth](../../auth/README.md)의 `signedInRequest`로 해 401이면 session 확인을 한 번
거칩니다. 설정의 복구 이메일 값은 회원 정보와 따로 읽고, 로그아웃은 요청을 보내기 전에 그 읽기를 끊습니다. 늦게 온 답이 session
cookie를 다시 쓸 수 있습니다. 정정 저장은 두 값을 함께 받으므로, 저장 직전에 회원 정보를 다시 읽어 고치지 않는 값은 그때 값으로 보냅니다.

## 검사

- model unit: `model/*.test.ts`(닉네임이 풀리는 날의 한국 날짜, 잠금 우선순위, 거절마다 화면 자리, 모든 거절 이유에 문구가 있음, 버전
  글).
- controller: `src/settings/*.test.tsx`(로그인·재동의 이동, 읽기 실패와 다시 불러오기, 중복 확인과 늦은 답, 확인 창, 저장 결과와 거절마다
  화면·초점, 정정 저장 직전 다시 읽기, 복구 이메일 등록·바꾸기·지우기와 거절마다 자리, 로그아웃과 도는 동안·실패).
- route: [`src/app/settings-routes.test.ts`](../../app/settings-routes.test.ts)(route 파일과 controller는 공개 entry만 import,
  [fe.comp.route-entry-import-guard](../../../../../docs/architecture/decisions/fe.md#fecomproute-entry-import-guard)).
- Storybook: `Settings/Page/<화면>`.
