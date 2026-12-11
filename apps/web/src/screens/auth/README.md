# Auth

`apps/web/src/screens/auth`는 인증 화면(로그인·가입·비밀번호 찾기·재동의)의 view와 renderer 중립 model을 소유합니다. route 파일
(`src/app/{login,signup,password-reset}/**`)과 인증 controller(`src/auth/`의 hook·page client·BFF client)는 공개 entry `index.ts`만
import합니다. data 읽기·BFF 호출·session 판단은 [Web auth](../../auth/README.md)가 소유하고, 이 디렉터리는 props로 받은 상태를
그리고 그 판단에 쓰는 순수 규칙을 둡니다. 화면 계층 공통 규칙(구조, import, lint, token)은 [새 화면 계층 README](../README.md)를
따릅니다.

## 제품 책임

- 로그인한 사람이 도착하는 곳은 model 상수 `AUTH_ARRIVAL_PATH` 하나입니다(`model/arrival.ts`). Main 화면이 열릴 때까지 계정 영역의
  준비 중 화면 `/account`이고, Main을 여는 작업이 이 상수를 `/main`으로 바꿉니다. 로그인 성공, 로그인한 사람이 로그인·가입·비밀번호
  찾기를 열었을 때 모두 이 상수로 갑니다.
- 로그인 뒤 `next`는 보호 화면(`LOGIN_RETURN_PATH_ROOTS`, [`src/proxy.ts`](../../proxy.ts)의 보호 경로와 같음)과 그 아래 경로만
  따릅니다. 다른 사이트·API·인증 경로, 빈·점 조각, encode 글자, query, backslash는 도착 화면으로 갑니다(`model/loginRedirect.ts`).
- 로그인 실패 문구는 계정이 있는지와 상태를 드러내지 않는 한 문장입니다(AU-R28). 잠금·요청 제한·처리 용량 초과는 남은 시간을
  함께 보이고, 화면 낭독기에는 남은 시간을 낱말(`4분 32초`)로 읽힙니다(`model/remainingTime.ts`).

## 문구

- 문구는 기능별 `model/*Copy.ts` 상수이고 해요체입니다([fe.ds.copy-style](../../../../../docs/architecture/decisions/fe.md#fedscopy-style)).
  지금 화면에 있던 문장은 글자를 바꾸지 않고 옮겼고, API가 정한 문장(처리 용량 초과)은 그 글자 그대로입니다. test와 story는 문구를
  글자로 되풀이하지 않고 이 상수를 가져옵니다.
- 가입 행동의 이름은 서비스 전체에서 하나("학교 이메일로 시작하기")입니다.
- 독립 서비스 고지와 문의 주소는 [`../ui/model/serviceNotices.ts`](../ui/model/serviceNotices.ts) 원본을 import합니다
  ([fe.ds.copy-authority](../../../../../docs/architecture/decisions/fe.md#fedscopy-authority)).

## model

| 파일                        | 책임                                                                               |
| --------------------------- | ---------------------------------------------------------------------------------- |
| `model/arrival.ts`          | 로그인한 사람의 도착 경로                                                          |
| `model/loginCopy.ts`        | 로그인 화면 문구                                                                   |
| `model/loginForm.ts`        | 로그인 form 값·칸 오류·결과 상태 type, 칸 검사(`@repo/account-contract` 학교 메일) |
| `model/loginResult.ts`      | BFF 응답과 요청 실패를 결과 상태(일반 실패·잠금·요청 제한·처리 용량·서버·연결)로   |
| `model/loginRedirect.ts`    | 로그인 뒤 `next` 허용 목록                                                         |
| `model/loginRouteStatus.ts` | 로그인 주소의 `reset=success` 안내                                                 |
| `model/remainingTime.ts`    | 남은 시간의 보이는 숫자와 읽는 낱말                                                |

## 검사

- model unit: `model/*.test.ts`(칸 검사, 결과 변환, 허용 목록 VL-21, 남은 시간 VL-04, 처리 용량 VL-22).
