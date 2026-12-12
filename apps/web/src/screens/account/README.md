# Account

`apps/web/src/screens/account`는 로그인한 사람의 계정 영역 화면 view와 renderer 중립 model을 소유합니다. 지금은 로그인 뒤 도착
화면 `/account`(Main 화면이 열릴 때까지 '준비 중' 안내와 로그아웃)입니다. route 파일(`src/app/account/**`)과 그 controller
(`src/auth/flows/`)는 공개 entry `index.ts`만 import합니다. session 확인과 로그아웃 호출은 [Web auth](../../auth/README.md)가 소유합니다.
화면 계층 공통 규칙(구조, import, lint, token)은 [새 화면 계층 README](../README.md)를 따릅니다.

## 제품 책임

- 도착 화면은 로그인한 사람만 엽니다. 로그인하지 않은 사람은 로그인 화면으로 가고 로그인 뒤 돌아옵니다([Auth](../auth/README.md)
  `next` 허용 목록).
- 도착 화면은 서비스가 준비 중이라는 사실과 로그아웃만 보입니다. 계정 메뉴(비밀번호 변경·로그인한 기기·탈퇴)는 그 화면을 여는 작업이
  더합니다.

## 골격

`components/AccountFrame.tsx`는 골격 K입니다(Owner 2026-12-09). 로그인 뒤 상단 막대(로고) 아래 골격 A의 화면 카드를 두고,
계정 메뉴를 받으면 1024 이상에서 카드 왼쪽에 704px 한 묶음으로 세우며 그보다 좁으면 돌아가기를 그 자리에 둡니다. 상단 막대와
메뉴 자리는 Main 겉틀이 정해질 때 다시 봅니다. palette·글꼴 문맥과 화면 열, 카드의 높이 분기는 `@/screens/ui/form`·
`@/screens/ui/frame`을 씁니다. Storybook은 `Account/Page/<화면>`과 `Account/Components/Account Frame`입니다.

## 도착 화면

`components/ArrivalScreen.tsx`는 골격 K의 상단 막대(`AccountBar`) 아래 가운데에 그림 카드(`@/screens/ui/frame`의
`PictureCard`)를 둡니다. 카드 위 액자에 입주 날 새벽 그림을, 그 아래 카드 면에 '서비스 준비 중' 안내와 로그아웃 단추 하나를
둡니다(Owner 2026-12-12 "C 액자로 하고"). 카드와 상단 막대는 OS 색 설정을 따르고 그림 액자만 두 판 모두 어둡습니다. 404·오류 화면도
같은 카드를 씁니다. 단추는 유일한 행동이고 다시 로그인하면 되돌릴 수 있어 서비스의 다른 로그아웃과 같은 보조 단추 모양입니다(빨간
글자는 탈퇴·다른 기기 로그아웃 확인 몫). 로그아웃이 서비스에 닿지 못하거나 서비스가 오류로 답하면
랜딩으로 나가지 않고 알림 상자를 보입니다. 로그아웃 중에는 단추가 누름을 받지 않고(초점은 그대로) 화면 낭독기에 알립니다. 로그인 상태를 확인하지 못하면 controller가 [Auth](../auth/README.md)의 로그인 상태 확인 실패
화면을 그립니다.

## 문구

- 문구는 `model/arrivalCopy.ts` 상수이고 해요체입니다([fe.ds.copy-style](../../../../../docs/architecture/decisions/fe.md#fedscopy-style)).
  제목은 기능 하나가 아니라 서비스 전체를 말하고 설명은 기다려 달라는 한 줄입니다(Owner 2026-12-12). test와 story는 문구를 글자로
  되풀이하지 않고 이 상수를 가져옵니다.

## 검사

- component: `components/ArrivalScreen.test.tsx`(안내와 로그아웃 하나, 로그아웃 중·실패, 액자 그림은 두 판 모두 dark).
- controller: [`src/auth/flows/account-arrival`](../../auth/flows/account-arrival/AccountArrivalPageClient.tsx)의 test(로그인하지
  않은 사람은 `next`를 담아 로그인으로, 상태 확인 실패는 회복 화면과 다시 확인의 진행·재실패, 로그아웃 뒤 랜딩과 실패 안내).
