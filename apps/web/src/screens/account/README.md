# Account

`apps/web/src/screens/account`는 로그인한 사람의 계정 영역 화면 view와 renderer 중립 model을 소유합니다. 지금은 로그인 뒤 도착
화면 `/account`(Main 화면이 열릴 때까지 '준비 중' 안내와 로그아웃)입니다. route 파일(`src/app/account/**`)과 그 controller
(`src/auth/flows/`)는 공개 entry `index.ts`만 import합니다. session 확인과 로그아웃 호출은 [Web auth](../../auth/README.md)가 소유합니다.
화면 계층 공통 규칙(구조, import, lint, token)은 [새 화면 계층 README](../README.md)를 따릅니다.

## 제품 책임

- 도착 화면은 로그인한 사람만 엽니다. 로그인하지 않은 사람은 로그인 화면으로 가고 로그인 뒤 돌아옵니다([Auth](../auth/README.md)
  `next` 허용 목록).
- 도착 화면은 매칭이 준비 중이라는 사실과 로그아웃만 보입니다. 계정 메뉴(비밀번호 변경·로그인한 기기·탈퇴)는 그 화면을 여는 작업이
  더합니다.

## 문구

- 문구는 `model/arrivalCopy.ts` 상수이고 해요체입니다([fe.ds.copy-style](../../../../../docs/architecture/decisions/fe.md#fedscopy-style)).
  test와 story는 문구를 글자로 되풀이하지 않고 이 상수를 가져옵니다.
