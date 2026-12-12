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
- 로그인 실패 문구는 계정이 있는지와 상태를 드러내지 않는 한 문장입니다(AU-R28). 이메일·비밀번호를 확인하라는 문장은 서비스가
  틀렸다고 답할 때(`AUTH_INVALID_CREDENTIALS`)만 보이고, 점검 화면이나 모르는 code처럼 화면이 알지 못하는 답은 모두 서버 실패
  문장입니다(Owner 2026-12-12). 잠금과 요청 반복 제한은 남은 시간을 함께 보이고 화면 낭독기에는 낱말(`4분 32초`)로
  읽힙니다(`model/remainingTime.ts`). 처리 용량 초과는 시간 없이 '잠시 후'라고 합니다.

## 골격

Owner가 확정한 디자인(2026-12-09, #1198)의 골격을 제품 component로 둡니다. 모든 골격은 `@/screens/ui/form`의
`authRootProps`로 OS 색 설정(`data-palette='auto'`)과 인증 글꼴을 쓰고, 화면 열은 `@/screens/ui/frame`의 `FormColumn`(단계,
제목, form, 보조 link, 다른 흐름 안내 순서)입니다.

| 파일                                   | 책임                                                                                                      |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `components/AuthSplitFrame.tsx`        | 골격 H(로그인·가입·비밀번호 찾기·로그인 상태 확인 실패): 1024 이상 form 열과 그림 면, 768~1023 한 열 카드 |
| `components/AuthCardFrame.tsx`         | 골격 A(재동의): 모든 폭 한 열 카드                                                                        |
| `components/ArtPanel.tsx`              | 골격 H의 그림 면(그림 N2 `art/rug-notebook-tall.webp`, 두 색 판 모두 dark 면)                             |
| `components/StepBar.tsx`               | 흐름의 단계 막대                                                                                          |
| `components/AuthServiceFooter.tsx`     | 독립 운영 고지와 이용약관·개인정보 처리방침 link(로그인·가입)                                             |
| `components/SessionRecoveryScreen.tsx` | 서비스·계정 화면의 로그인 상태 확인 실패: '다시 확인'과 그 진행·재실패 안내만 두고 로그아웃은 두지 않음   |

- 높이도 폭과 함께 정합니다. 카드는 md 이상이면서 화면 높이 600px 이상일 때만 그리고(휴대폰 가로는 카드 없는 한 열), 골격 H는
  1024 이상에서 높이 800px 미만이면 위아래 여백을 한 단계 줄여 로그인 실패·잠금의 약관 줄이 첫 화면에 듭니다. 높이 기준점 token이
  없어 at-rule variant로 씁니다([새 화면 계층 README](../README.md) lint 한계).
- 그림은 `next/image`(`sizes="50vw"`)로 그리고, 1024 미만에서는 그림 면을 그리지 않아 지연 그림을 받지 않습니다. 그림을 바꾸면 그림
  면 위 글자의 화소 대비를 다시 잽니다.

## 로그인 화면

`components/LoginScreen.tsx`는 골격 H의 로그인 화면이고, 상태는 controller([`src/auth/flows/login`](../../auth/flows/login/README.md))가
props로 넘깁니다.

- form은 시도 전에 막지 않습니다. 빈 칸은 제출 때 검사하고 그 칸으로 focus를 옮깁니다. 이메일 칸은 `autocomplete="username"`, 비밀번호
  칸은 `current-password`이고 붙여넣기를 막지 않습니다.
- 서버가 보낸 첫 HTML의 form은 script가 붙을 때까지 입력을 받지 않고(`preparing`, `inert`) `method="post"`입니다. 그 전의 제출은
  브라우저가 직접 보내므로, GET form이면 비밀번호가 주소에 남습니다. link는 그때도 움직입니다.
- 로그인하는 동안 칸과 단추가 꺼져 초점을 잃으므로, 결과가 나오면 초점을 그 알림 상자로 옮깁니다. 잠금·요청 제한이 끝나 상자가
  사라지면 단추로 옮깁니다.
- 일반 실패·잠금·서버·연결 실패는 form 안 알림 상자(`role="alert"`) 하나이고, 서버·연결 실패는 입력을 그대로 두고 단추를 켜 둡니다.
  잠금은 남은 시간을 잠긴 단추 글자에 두고(Owner 2026-12-09) 같은 시간을 알림 안에 낱말로 둡니다. 시간이 줄어도 다시 읽지
  않습니다(`aria-live="off"`). 요청 반복 제한(429)은 IP 기준이고 서버가 정확한 남은 시간을 주므로 잠금과 같은 꼴로 단추에 둡니다
  (Owner 2026-12-12). 처리 용량 초과(503)는 서버가 대기열 시간(약 2초)을 줄 뿐 잠금이 아니어서 시간 없이 '잠시 후'라고 하고 그 시간만
  단추를 쉬게 합니다(Owner 2026-12-12). 시간이 남은 동안 비밀번호를 고쳐도 안내와 단추는 그대로이고, 이메일을 고치면 그 계정의
  잠금만 풀립니다. 잠금·요청 반복 제한의 안내는 시간이 끝나면 사라집니다(controller 몫).
- 로그인 상태를 확인하지 못하면 form 위 주의 상자 한 줄이고 재시도 단추는 없습니다(Owner 2026-12-09). 비밀번호 변경 뒤
  안내는 같은 자리의 성공 상자입니다. 주의·성공 상자는 한눈에 읽히도록 선명한 외곽선이 있습니다(`@/screens/ui/form` `Callout`,
  Owner 2026-12-12). 로그인 중과 이동 중은 form을 잠그고 화면 낭독기에 알립니다.
- `components/AuthCheckbox.tsx`(네모 checkbox, 안내 줄을 상자에 묶음)와 `components/textLink.ts`(글자 link 모양)는 인증 화면만 씁니다.

## 문구

- 문구는 기능별 `model/*Copy.ts` 상수이고 해요체입니다([fe.ds.copy-style](../../../../../docs/architecture/decisions/fe.md#fedscopy-style)).
  지금 화면에 있던 문장은 글자를 바꾸지 않고 옮겼습니다. 처리 용량 초과(503)는 API 문장의 '비밀번호 처리' 대신 그 화면의 행동
  이름으로 말합니다('로그인이 잠시 지연되고 있어요.', Owner 2026-12-12). test와 story는 문구를 글자로 되풀이하지 않고 이 상수를
  가져옵니다.
- 가입 행동의 이름은 서비스 전체에서 하나("학교 이메일로 시작하기")입니다.
- 독립 서비스 고지와 문의 주소는 [`../ui/model/serviceNotices.ts`](../ui/model/serviceNotices.ts) 원본을 import합니다
  ([fe.ds.copy-authority](../../../../../docs/architecture/decisions/fe.md#fedscopy-authority)).

## model

| 파일                        | 책임                                                                               |
| --------------------------- | ---------------------------------------------------------------------------------- |
| `model/arrival.ts`          | 로그인한 사람의 도착 경로                                                          |
| `model/frameCopy.ts`        | 법적 안내 link, 단계 막대, 로그인 상태 확인 실패                                   |
| `model/loginCopy.ts`        | 로그인 화면 문구                                                                   |
| `model/loginForm.ts`        | 로그인 form 값·칸 오류·결과 상태 type, 칸 검사(`@repo/account-contract` 학교 메일) |
| `model/loginResult.ts`      | BFF 응답과 요청 실패를 결과 상태(일반 실패·잠금·요청 제한·처리 용량·서버·연결)로   |
| `model/loginRedirect.ts`    | 로그인 뒤 `next` 허용 목록                                                         |
| `model/loginRouteStatus.ts` | 로그인 주소의 `reset=success` 안내                                                 |
| `model/remainingTime.ts`    | 남은 시간의 보이는 숫자와 읽는 낱말                                                |
| `model/signup*.ts`          | 가입 단계와 전환, 입력 값·닉네임 확인 상태·실패 type, 가입 요청 변환               |
| `model/campusOptions.ts`    | 가입의 캠퍼스 선택지                                                               |
| `model/passwordReset*.ts`   | 비밀번호 찾기 단계와 전환, 다시 시작·재시도 시간 판단                              |

그림 면의 문장은 랜딩 첫 화면과 함께 쓰는 [`../ui/model/serviceIntro.ts`](../ui/model/serviceIntro.ts)입니다. 가입과 비밀번호 찾기의
문구와, 그 문구를 쓰는 가입 실패 변환은 옛 화면과 함께 [`src/auth/flows`](../../auth/README.md)에 있고 화면을 옮길 때 함께 옮깁니다.

## 검사

- model unit: `model/*.test.ts`(칸 검사, 결과 변환, 허용 목록, 남은 시간, 처리 용량).
- component: `components/*.test.tsx`(로그인 화면의 칸 속성·focus·실패·잠금과 낭독·주의 한 줄·요청 반복 제한
  단추 시간·처리 용량의 잠시 후·입력 유지, 독립 운영 고지의 `/terms`·`/privacy` link와 내부 낱말 없음, 로그인 상태
  확인 실패의 '다시 확인'과 로그아웃 없음, 단계 막대).
- route: [`src/app/auth-routes.test.ts`](../../app/auth-routes.test.ts)(route 파일과 인증 controller는 공개 entry만 import,
  [fe.comp.route-entry-import-guard](../../../../../docs/architecture/decisions/fe.md#fecomproute-entry-import-guard)).
- Storybook: `Auth/Page/<화면>`, `Auth/Components/Frames`(골격 H·A, dark·light).
