# Auth

`apps/web/src/screens/auth`는 인증 화면(로그인·가입·비밀번호 찾기·재동의·로그인 상태 확인 실패)의 view와 renderer 중립 model을
소유합니다. route 파일(`src/app/{login,signup,password-reset}/**`)과 인증 controller(`src/auth/`의 hook·page client·BFF client)는
공개 entry `index.ts`만 import합니다. data 읽기·BFF 호출·session 판단은 [Web auth](../../auth/README.md)가 소유하고, 이 디렉터리는
props로 받은 상태를 그리고 그 판단에 쓰는 순수 규칙을 둡니다. 화면 계층 공통 규칙(구조, import, lint, token)은
[새 화면 계층 README](../README.md)를 따릅니다.

## 제품 책임

- 로그인한 사람이 도착하는 곳은 model 상수 `AUTH_ARRIVAL_PATH` 하나입니다(`model/arrival.ts`). Main 화면이 열릴 때까지 계정 영역의
  준비 중 화면 `/account`이고, Main을 여는 작업이 이 상수를 `/main`으로 바꿉니다. 로그인 성공, 로그인한 사람이 로그인·가입·비밀번호
  찾기를 열었을 때 모두 이 상수로 갑니다.
- 로그인 뒤 `next`는 보호 화면(`LOGIN_RETURN_PATH_ROOTS`, [`src/proxy.ts`](../../proxy.ts)의 보호 경로와 같음)과 그 아래 경로만
  따릅니다. 다른 사이트·API·인증 경로, 빈·점 조각, encode 글자, query, backslash는 도착 화면으로 갑니다(`model/loginRedirect.ts`).
- 로그인 실패 문구는 계정이 있는지와 상태를 드러내지 않는 한 문장입니다(AU-R28). 잠금·요청 제한·처리 용량 초과는 남은 시간을
  함께 보이고, 화면 낭독기에는 남은 시간을 낱말(`4분 32초`)로 읽힙니다(`model/remainingTime.ts`).

## 골격

확정 디자인(탐색 `explore/auth` tip `545bb2f9`, Owner C-Q54)의 골격을 제품 component로 둡니다. 모든 골격은 `@/screens/ui/form`의
`authRootProps`로 OS 색 설정(`data-palette='auto'`)과 인증 글꼴을 쓰고, 화면 열은 `@/screens/ui/frame`의 `FormColumn`(단계,
제목, form, 보조 link, 다른 흐름 안내 순서)입니다.

| 파일                                   | 책임                                                                                                      |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `components/AuthSplitFrame.tsx`        | 골격 H(로그인·가입·비밀번호 찾기·로그인 상태 확인 실패): 1024 이상 form 열과 그림 면, 768~1023 한 열 카드 |
| `components/AuthCardFrame.tsx`         | 골격 A(재동의): 모든 폭 한 열 카드                                                                        |
| `components/ArtPanel.tsx`              | 골격 H의 그림 면(그림 N2 `art/rug-notebook-tall.webp`, 두 색 판 모두 dark 면)                             |
| `components/StepBar.tsx`               | 흐름의 단계 막대                                                                                          |
| `components/AuthServiceFooter.tsx`     | 독립 운영 고지와 이용약관·개인정보 처리방침 link(로그인·가입)                                             |
| `components/SessionRecoveryScreen.tsx` | 서비스·계정 화면의 로그인 상태 확인 실패(VL-14): '다시 확인'만 두고 로그아웃은 두지 않음                  |

- 높이도 폭과 함께 정합니다. 카드는 md 이상이면서 화면 높이 600px 이상일 때만 그리고(휴대폰 가로는 카드 없는 한 열), 골격 H는
  1024 이상에서 높이 800px 미만이면 위아래 여백을 한 단계 줄여 로그인 실패·잠금의 약관 줄이 첫 화면에 듭니다. 높이 기준점 token이
  없어 at-rule variant로 씁니다([새 화면 계층 README](../README.md) lint 한계).
- 그림은 `next/image`(`sizes="50vw"`)로 그리고, 1024 미만에서는 그림 면을 그리지 않아 지연 그림을 받지 않습니다. 그림을 바꾸면 그림
  면 위 글자의 화소 대비를 다시 잽니다.

## 문구

- 문구는 기능별 `model/*Copy.ts` 상수이고 해요체입니다([fe.ds.copy-style](../../../../../docs/architecture/decisions/fe.md#fedscopy-style)).
  지금 화면에 있던 문장은 글자를 바꾸지 않고 옮겼고, API가 정한 문장(처리 용량 초과)은 그 글자 그대로입니다. test와 story는 문구를
  글자로 되풀이하지 않고 이 상수를 가져옵니다.
- 가입 행동의 이름은 서비스 전체에서 하나("학교 이메일로 시작하기")입니다.
- 독립 서비스 고지와 문의 주소는 [`../ui/model/serviceNotices.ts`](../ui/model/serviceNotices.ts) 원본을 import합니다
  ([fe.ds.copy-authority](../../../../../docs/architecture/decisions/fe.md#fedscopy-authority)).

## model

| 파일                        | 책임                                                                                   |
| --------------------------- | -------------------------------------------------------------------------------------- |
| `model/arrival.ts`          | 로그인한 사람의 도착 경로                                                              |
| `model/frameCopy.ts`        | 그림 면 문구(랜딩 첫 화면 문장 사본), 법적 안내 link, 단계 막대, 로그인 상태 확인 실패 |
| `model/loginCopy.ts`        | 로그인 화면 문구                                                                       |
| `model/loginForm.ts`        | 로그인 form 값·칸 오류·결과 상태 type, 칸 검사(`@repo/account-contract` 학교 메일)     |
| `model/loginResult.ts`      | BFF 응답과 요청 실패를 결과 상태(일반 실패·잠금·요청 제한·처리 용량·서버·연결)로       |
| `model/loginRedirect.ts`    | 로그인 뒤 `next` 허용 목록                                                             |
| `model/loginRouteStatus.ts` | 로그인 주소의 `reset=success` 안내                                                     |
| `model/remainingTime.ts`    | 남은 시간의 보이는 숫자와 읽는 낱말                                                    |

## 검사

- model unit: `model/*.test.ts`(칸 검사, 결과 변환, 허용 목록 VL-21, 남은 시간 VL-04, 처리 용량 VL-22).
- component: `components/*.test.tsx`(독립 운영 고지의 `/terms`·`/privacy` link와 내부 낱말 없음, 로그인 상태 확인 실패의 '다시 확인'과
  로그아웃 없음, 단계 막대).
- Storybook: `Auth/Page/<화면>`, `Auth/Components/Frames`(골격 H·A, dark·light).
