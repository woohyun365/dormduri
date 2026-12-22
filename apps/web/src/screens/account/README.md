# Account

`apps/web/src/screens/account`는 로그인한 사람의 계정 영역 화면 view와 renderer 중립 model을 소유합니다. 로그인 뒤 도착 화면
`/account`(Main 화면이 열릴 때까지 '준비 중' 안내, 계정 메뉴, 로그아웃)와 계정 화면 셋(`/account/password` 비밀번호 변경,
`/account/devices` 로그인한 기기, `/account/delete` 탈퇴)입니다. route 파일(`src/app/account/**`)과 그 controller(`src/auth/flows/`)는
공개 entry만 import합니다: 화면마다 하나(`password.ts`·`devices.ts`·`delete.ts`, 화면과 그 화면의 model)와 도착 화면·함께 쓰는 값을 둔
`index.ts`(계정 메뉴 문구, 거절 판단 `isReconsentRefusal`·`isSignedOutRefusal`). 한 화면은 다른 화면의 entry를 import하지 않습니다
(`src/app/auth-routes.test.ts`). session 확인과 계정 BFF 호출은 [Web auth](../../auth/README.md)가 소유합니다.
화면 계층 공통 규칙(구조, import, lint, token)은 [새 화면 계층 README](../README.md)를 따릅니다.

## 제품 책임

- 계정 영역은 로그인한 사람만 엽니다. 로그인하지 않은 사람은 로그인 화면으로 가고 로그인 뒤 돌아옵니다([Auth](../auth/README.md)
  `next` 허용 목록). 약관 재동의를 기다리는 사람은 재동의 화면으로 가고 동의 뒤 돌아옵니다. 탈퇴 화면만 재동의 전에도 열립니다
  (AU-R156).
- 화면 위 로고는 도착 화면(`AUTH_ARRIVAL_PATH`, [Auth](../auth/README.md))으로 갑니다. 탈퇴를 마친 화면만 랜딩(`/`)으로 갑니다.
- 도착 화면은 서비스가 준비 중이라는 사실, 계정 메뉴(비밀번호 변경·로그인한 기기·탈퇴) link, 로그아웃을 보입니다. 약관 개정이
  예고되거나 시행되면 상단 막대 위에 랜딩과 같은 개정 예고 띠를 둡니다(`@/screens/ui/frame` `RevisionNoticeBand`). 띠는 route가 요청마다
  짧게 읽은 API 답이 있을 때만 그리고, 읽지 못하면 띠 없이 그립니다.
- 비밀번호 변경은 현재 비밀번호와 새 비밀번호 두 칸입니다. 바꾸면 이 기기는 새 로그인으로 이어지고 다른 기기는 새 비밀번호로 다시
  로그인해야 한다고 말합니다. 현재 비밀번호가 기억나지 않는 사람은 '이메일 인증으로 변경'으로 같은 화면에서 가입 이메일(가린 모양)로
  받은 인증 코드를 확인한 뒤 새 비밀번호로 바꿉니다(`AU-R157`). 코드 단계는 가입·비밀번호 찾기와 같은 부품
  (`@/screens/ui/form/EmailCodeForm`)이고, 새 비밀번호를 보낼 때 인증이 끝나 있으면 코드부터 다시 받습니다. 로그인이 더는
  유효하지 않으면 단추 자리에 다시 로그인 link를 두고 그 바로 위에 이유를 둡니다.
- 로그인한 기기는 이 기기를 먼저, 나머지는 마지막 사용이 최근인 순으로 보입니다. 다른 기기만 줄마다 로그아웃할 수 있고 그 줄 안에서
  한 번 묻습니다. 그사이 이미 끝난 기기는 목록에서 빼고 그렇다고 말합니다. 다른 기기가 있으면 목록 아래 '다른 기기 모두 로그아웃'이
  있고, 같은 꼴로 몇 대인지 물은 뒤 이 기기를 뺀 모든 기기를 한 번에 끝내며 끝낸 수를 알리고 목록을 다시 읽습니다(끝낸 수 0도 성공,
  AU-R155). 끝내지 못했다는 답이나 답을 잃은 뒤에도 실패를 알리고 목록을 다시 읽습니다. 다른 기기가 없으면 그 단추가 없습니다.
- 탈퇴는 무엇이 어떻게 처리되는지 세 줄과 비밀번호 확인입니다. 시즌에 참여 중이면 서비스가 거절하고(409), 화면은 그 이유를 막힘 상자로
  두고 칸과 단추를 막습니다. 운영 점검용(합성) 계정이면 서비스가 거절하고(403) 단추 위에 탈퇴할 수 없는 계정이라는 상자를 두며 칸과
  단추는 그대로 둡니다(Owner 2026-12-16). 탈퇴하면 BFF가 로그인 cookie를 지우고, 화면은 도착 화면과 같은 그림 card에 고마움, 모든 기기 로그아웃과
  같은 학교 이메일로 다시 가입할 수 있다는 사실, '홈으로'를 그립니다. 로고와 '홈으로' 모두 전체 새로 읽기로 랜딩에 갑니다.

## 골격

`components/AccountFrame.tsx`는 골격 K입니다(Owner 2026-12-09). 로그인 뒤 상단 막대(로고) 아래 골격 A의 화면 카드를 두고,
계정 메뉴(`components/AccountMenu.tsx`, 지금 화면은 `aria-current`)를 받으면 1024 이상에서 카드 왼쪽에 704px 한 묶음으로 세우며
그보다 좁으면 돌아가기(`components/FrameBack.tsx`)를 그 자리에 둡니다. 상단 막대(`AccountBar`)는 1024 이상에서 늘 그 묶음
폭(`accountGroupWidth`)을 따라, 도착 화면·탈퇴 완료 화면에서 계정 화면으로 넘어가도 로고 자리가 같습니다(Owner 2026-12-14). 도착
화면의 개정 예고 띠도 같은 폭이라 1024 이상에서 줄마다 한 줄에 듭니다. 1024 이상이고 높이 600~799px인 노트북 창에서는 카드 위
page 여백과 카드 안 여백을 40px에서 24px로 줄여, 가장 긴 탈퇴 화면(시즌 참여 상자가 있을 때)의 단추도 768 높이의 첫 화면에
듭니다(Owner 2026-12-14). 높이 600 미만 창은 카드 테두리를 그리지 않아 이 축소가 해당하지 않습니다. 화면 root는
문서 배경과 화면 높이를 [화면 root와 큰 창](../README.md#화면-root와-큰-창)대로 둡니다. 상단 막대와
메뉴 자리는 Main 겉틀이 정해질 때 다시 봅니다. palette·글꼴 문맥과 화면 열, 카드의 높이 분기는 `@/screens/ui/form`·
`@/screens/ui/frame`을 씁니다. Storybook은 `Account/Page/<화면>`과 `Account/Components/Account Frame`·`Account Menu`입니다.

## 도착 화면

`components/ArrivalScreen.tsx`는 골격 K의 상단 막대(`AccountBar`) 아래 가운데에 그림 카드(`@/screens/ui/frame`의
`PictureCard`)를 둡니다. 카드 위 액자에 입주 날 새벽 그림을, 그 아래 카드 면에 '서비스 준비 중' 안내, 계정 메뉴 link 목록(탈퇴만
빨간 글자), 로그아웃 단추를 둡니다(Owner 2026-12-12 "C 액자로 하고"). 카드와 상단 막대는 OS 색 설정을 따르고 그림 액자만 두 판 모두 어둡습니다. 404·오류 화면도
같은 카드를 씁니다. 로그아웃은 다시 로그인하면 되돌릴 수 있어 서비스의 다른 로그아웃과 같은 보조 단추 모양입니다(빨간
글자는 탈퇴·다른 기기 로그아웃 확인 몫). 로그아웃이 서비스에 닿지 못하거나 서비스가 오류로 답하면
랜딩으로 나가지 않고 알림 상자를 보입니다. 로그아웃 중에는 단추가 누름을 받지 않고(초점은 그대로) 화면 낭독기에 알립니다. 로그인 상태를 확인하지 못하면 controller가 [Auth](../auth/README.md)의 로그인 상태 확인 실패
화면을 그립니다.

`activity`를 받으면 상단 막대에 활동 화면 link(알림·고객센터·내 정보·설정, `@/screens/ui/nav` `ActivityBarLinks`)를 두고 카드의 계정
메뉴 자리에 공지 한 행을 둡니다. 계정 화면의 행은 설정 hub([Settings](../settings/README.md))에 있습니다. route는 `/settings`와 `/me`를
운영에서 여는 변경까지 `activity`를 넘기지 않습니다. 이 화면은 이미 운영에 열려 있어, 먼저 바꾸면 계정 화면으로 가는 길이 없어지기
때문입니다(Owner 2026-12-21). 서비스 공지는 `activity`와 상관없이 상단 막대 아래 띠(`topNotice`, 막대 열의 폭 class를 받음)와 화면 위
창(`overlay`)으로 옵니다. 무엇을 보일지는 controller가 정하고([notices](../../notices/README.md)), 띠를 닫으면 초점이 이 화면의
제목으로 옵니다.

## 계정 화면

세 화면은 골격 K에 계정 메뉴를 두고 카드 안 열은 `@/screens/ui/frame`의 `FormColumn`입니다. 상태는 controller
([`src/auth/flows/account-*`](../../auth/README.md#final-directory-contract))가 props로 넘기고, 화면은 controller가 부탁한 초점을 옮깁니다.

| 파일                                  | 책임                                                                                                                                |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `components/PasswordChangeScreen.tsx` | 현재 비밀번호와 새 비밀번호 두 칸(`@/screens/ui/form` `NewPasswordFields`), 바꾼 뒤 성공 상자, 다시 로그인 link, 재설정으로 가는 길 |
| `components/DevicesScreen.tsx`        | 기기 목록(종류 그림, 이름과 '이 기기', 종류·마지막 사용), 줄 안·모두 로그아웃 확인, 결과 한 줄, 불러오는 중과 다시 불러오기         |
| `components/DeleteAccountScreen.tsx`  | 처리 내용 세 줄, 비밀번호 칸, 시즌 참여 막힘 상자, 탈퇴 단추(빨간 채움), 완료 그림 card(`DeleteAccountDoneScreen`)                  |

- 칸 검사는 제출 때 하고 첫 오류 칸으로 초점을 옮깁니다. 서비스가 통째로 거절하면 알림 상자(`SubmitResultMessage`)가 초점을 받고, 요청
  반복 제한(429)의 남은 시간은 단추 글자에 둡니다(`WaitLabel`).
- 기기 줄의 로그아웃 단추 이름은 기기 이름을 함께 읽습니다('로그아웃 (Safari · iOS)'). 확인을 열면 '취소'가, 닫으면 다시 그 줄의
  로그아웃이 초점을 받습니다. 확인의 로그아웃만 빨간 채움입니다. 다른 기기 모두 로그아웃도 같아서, 확인이 단추 자리에 열리면
  '취소'가, 닫으면 다시 그 단추가 초점을 받고 확인의 '모두 로그아웃'만 빨간 채움입니다. 한 번에 확인 하나만 열리고, 다른 확인이
  열리며 닫힌 확인은 초점을 되가져오지 않습니다. 한쪽 로그아웃이 도는 동안 다른 쪽 단추는 꺼진 표시로 누름을 받지 않습니다.
- 탈퇴 단추는 막힘 상자가 있으면 꺼져 있고 그 이유를 읽습니다. 보내는 중에는 누름을 받지 않고(초점은 그대로) 칸만 꺼집니다.

## 문구

- 문구는 `model/arrivalCopy.ts`·`accountCopy.ts`(계정 메뉴와 돌아가기)·`passwordChangeCopy.ts`·`devicesCopy.ts`·`deleteCopy.ts`
  상수이고 해요체입니다([fe.ds.copy-style](../../../../../docs/architecture/decisions/fe.md#fedscopy-style)).
  제목은 기능 하나가 아니라 서비스 전체를 말하고 설명은 기다려 달라는 한 줄입니다(Owner 2026-12-12). test와 story는 문구를 글자로
  되풀이하지 않고 이 상수를 가져옵니다.
- 계정 메뉴의 이름은 각 화면 제목 그대로입니다. 탈퇴 처리 세 줄은 서비스가 하는 일로 말하고(Owner 2026-12-09), 시즌 참여 중인 사람에게는
  지금 탈퇴할 수 없는 이유와 언제 할 수 있는지를 말합니다(Owner 2026-12-09). 매칭이 끝났거나 확정 상대가 있으면 시즌 참여를 철회할
  수 없으므로([시즌 참여](../../../../../docs/policies/season-participation.md)) 모두에게 철회를 권하지 않고, 철회할 수 있는지 먼저
  확인하고 아니면 시즌이 끝난 뒤 탈퇴하라고 말합니다(Owner 2026-12-13).

## model

| 파일                      | 책임                                                                                                                                                                        |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `model/accountRefusal.ts` | 계정 BFF 거절의 모양과 재동의 대기·로그인 끝남 판단                                                                                                                         |
| `model/passwordChange.ts` | 비밀번호 변경 칸 이름, 확인 방식(현재 비밀번호·이메일 인증), 가린 주소, 거절 변환(현재 비밀번호 틀림, 새 비밀번호 거절, 다시 로그인, 재동의, 처음부터 다시, 제한·용량·서버) |
| `model/devices.ts`        | 기기 목록 상태, 순서, 마지막 사용 날짜 표기(한국 시간, 올해가 아니면 연도), 기기·모두 로그아웃 거절 변환                                                                    |
| `model/deleteAccount.ts`  | 탈퇴 거절 변환(비밀번호 틀림, 시즌 참여 막힘, 운영 점검용 계정, 이미 탈퇴함, 로그인 끝남, 제한·용량·서버)                                                                   |

계정 화면의 경로는 재동의 화면도 함께 써서 [`../ui/model/accountPaths.ts`](../ui/model/accountPaths.ts)입니다.

## 검사

- model unit: `model/*.test.ts`(거절 변환, 기기 순서와 날짜 표기, 모든 문구에 내부 낱말 없음, 시즌 참여 막힘 상자가 철회할 수 없는 경우와
  시즌 끝을 말함).
- component: `components/ArrivalScreen.test.tsx`(안내와 계정 메뉴 link, 로그아웃, 로그아웃 중·실패, 개정 예고 띠, 액자 그림은 두 판
  모두 dark, 활동 화면이 열린 모양의 공지 행과 막대 link, 공지 띠·창 자리), `PasswordChangeScreen.test.tsx`·`DevicesScreen.test.tsx`·`DeleteAccountScreen.test.tsx`(칸·초점·실패 안내·다시 로그인 link,
  줄 안 확인과 초점 되돌림, 막힘 상자와 꺼진 단추, 완료 화면).
- controller: [`src/auth/flows/account-arrival`](../../auth/flows/account-arrival/AccountArrivalPageClient.tsx)의 test(로그인하지
  않은 사람은 `next`를 담아 로그인으로, 재동의를 기다리는 사람은 재동의 화면으로, 상태 확인 실패는 회복 화면과 다시 확인의 진행·재실패,
  로그아웃 뒤 랜딩과 실패 안내)와 `account-password`·`account-devices`·`account-delete`의 page test(성공·거절마다 화면과 이동, API 403
  재동의, 401 로그인).
