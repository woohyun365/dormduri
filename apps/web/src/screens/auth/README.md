# Auth

`apps/web/src/screens/auth`는 인증 화면(로그인·이메일 찾기·가입·비밀번호 찾기·재동의)의 view와 renderer 중립 model을
소유합니다. route 파일(`src/app/{login,find-email,signup,password-reset,reconsent}/**`)과 인증 controller(`src/auth/`의 hook·page client·BFF client)는
공개 entry만 import합니다: 흐름마다 하나(`login.ts`·`find-email.ts`·`signup.ts`·`password-reset.ts`·`reconsent.ts`, 화면과 그 흐름의 model)와 함께
쓰는 값만 둔 `index.ts`. 화면 하나를 여는 사람이 다른 흐름의 code를 먼저 받지 않게 나눈 것이라 `index.ts`에는 화면을 두지 않고, 한 흐름은
다른 흐름의 entry를 import하지 않습니다(`src/app/auth-routes.test.ts`). data 읽기·BFF 호출·session 판단은 [Web auth](../../auth/README.md)가 소유하고, 이 디렉터리는
props로 받은 상태를 그리고 그 판단에 쓰는 순수 규칙을 둡니다. 화면 계층 공통 규칙(구조, import, lint, token)은
[새 화면 계층 README](../README.md)를 따릅니다.

## 제품 책임

- 로그인한 사람이 도착하는 곳은 model 상수 `AUTH_ARRIVAL_PATH` 하나입니다(`model/arrival.ts`). Main 화면이 열릴 때까지 계정 영역의
  준비 중 화면 `/account`이고, Main을 여는 작업이 이 상수를 `/main`으로 바꿉니다. 로그인 성공, 로그인한 사람이 로그인·이메일 찾기·가입·비밀번호
  찾기를 열었을 때, 로그인 cookie가 있는 요청이 랜딩(`/`)을 열었을 때([`src/proxy.ts`](../../proxy.ts)) 모두 이 상수로 갑니다.
- 화면 위 로고는 로그인 전 화면(로그인·이메일 찾기·가입·비밀번호 찾기)에서 랜딩(`/`), 로그인한 사람의 재동의 화면에서
  `AUTH_ARRIVAL_PATH`로 갑니다. 재동의를 마치지 않은 사람은 도착 화면의 gate가 재동의 화면으로 되돌립니다.
- 로그인 칸은 메일 형식만 봅니다(API 로그인과 같은 `emailSchema`). 학교 메일 제한은 가입과 비밀번호 찾기의 규칙이고, 학교 메일이 아닌
  운영 점검 계정(`account.md` AC-R20)도 이 화면으로 로그인합니다. 없는 주소는 틀린 비밀번호와 같은 답을 받습니다(AU-R28).
- 로그인 뒤 `next`는 보호 화면(`LOGIN_RETURN_PATH_ROOTS`, [`src/proxy.ts`](../../proxy.ts)의 보호 경로와 같음)과 그 아래 경로만
  따릅니다. 다른 사이트·API·인증 경로, 빈·점 조각, encode 글자, query, backslash는 도착 화면으로 갑니다(`model/loginRedirect.ts`).
  예외는 둘입니다. 로그인 없이 여는 공지(`/notices`)와 고객센터 홈·FAQ(`/support`·`/support/faq`)로도 돌아가고, 문의 작성
  (`/support/inquiries/new`)은 정한 query 넷(분류·이의 종류·대상·출발 FAQ)을 가진 채 돌아갑니다.
- 로그인 실패 문구는 계정이 있는지와 상태를 드러내지 않는 한 문장입니다(AU-R28). 이메일·비밀번호를 확인하라는 문장은 서비스가
  틀렸다고 답할 때(`AUTH_INVALID_CREDENTIALS`)만 보이고, 점검 화면이나 모르는 code처럼 화면이 알지 못하는 답은 모두 서버 실패
  문장입니다(Owner 2026-12-12). 잠금과 요청 반복 제한은 남은 시간을 함께 보이고 화면 낭독기에는 낱말(`4분 32초`)로
  읽힙니다(`@/screens/ui/model/remainingTime.ts`). 처리 용량 초과는 시간 없이 '잠시 후'라고 합니다.
- 이용이 정지된 회원은 로그인하면 정지 안내(`/restricted`, [Safety](../safety/README.md))로 갑니다(AU-R164). 돌아올 주소가 정지 중에 열리는
  화면이면 그 화면으로 갑니다. 어느 화면이 열리는지는 `model/restricted.ts`가 정합니다.
- 제한된 session을 주지 않는 이전 API는 제한 code(`AUTH_ACCOUNT_RESTRICTED`와 `restriction`)로 거부합니다. 이때 단추 위의 글은 이용이 정지된
  계정이라는 것과 문의 주소만 보입니다. 계약이 아는 `restriction`이 없는 제한 code는 서버 실패 문장입니다.
- 약관 재동의를 기다리는 사람(AU-R156)은 서비스 대신 재동의 화면 `/reconsent?next=<돌아올 경로>`에 섭니다. 화면은 다시 동의할 문서만
  보이고, 모두 동의하면 `next`로 돌아갑니다. `next`는 로그인 뒤 `next`와 같은 허용 목록을 따르고, 재동의 화면 자신은 그 목록에 있어
  로그인 화면이 재동의 화면으로 돌아올 수 있습니다.

## 골격

골격은 둘입니다. 골격 H는 로그인·이메일 찾기·가입·비밀번호 찾기의 것으로 한 화면에 한 가지만 묻고(Owner 2026-12-28), 골격 A는 재동의의
것입니다. 두 골격 모두 `@/screens/ui/form`의 `authRootProps`로 OS 색 설정(`data-palette='auto'`)과 인증 글꼴을 씁니다.

| 파일                               | 책임                                                                                                                     |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `components/AuthSplitFrame.tsx`    | 골격 H: 1024 이상은 화면 전체의 밤 그림 위에 뜬 판, 그보다 좁으면 카드 없는 한 열. `picture`를 준 화면은 그 위에 그림 띠 |
| `components/AuthQuestion.tsx`      | 골격 H 안의 화면 하나: 돌아가는 화살표, 단계 막대, 큰 제목인 질문, 답할 자리. 단추 자리 class(`questionStack` 등)도      |
| `components/AuthColumnFrame.tsx`   | 골격 A(재동의): 상단 막대 아래 카드 없는 한 열, 흰 바탕                                                                  |
| `components/ArtPanel.tsx`          | 골격 H의 그림 면과 그림 띠(그림 N2 `art/rug-notebook-tall.webp`, 두 색 판 모두 dark 면)                                  |
| `components/useLivingRug.ts`       | 그 그림을 움직임([살아 있는 그림](../README.md#살아-있는-그림)). 자리와 눈·빛은 `livingRug.ts`                           |
| `components/StepBar.tsx`           | 흐름의 단계 막대. 눈에는 막대만 보이고 몇 단계인지와 단계 이름은 화면 읽기 프로그램이 읽음                               |
| `components/ChoiceRows.tsx`        | 누르면 다음으로 가는 선택 줄(캠퍼스, 성별). `hint`를 주면 이름 아래에 뜻을 한 줄 적음                                    |
| `components/CodeBoxes.tsx`         | 인증 코드의 큰 칸 여섯. 실제 입력 칸은 그 위에 놓인 투명한 칸 하나                                                       |
| `components/AccountNameField.tsx`  | 비밀번호만 묻는 화면에서 비밀번호 관리자에게 계정 이름을 알리는 보이지 않는 칸                                           |
| `components/AuthServiceFooter.tsx` | 독립 운영 고지와 이용약관·개인정보 처리방침 link. 모든 화면의 맨 아래                                                    |

인증 흐름에 화면을 더할 때는 이 모양을 따릅니다.

- 1024부터 판의 폭과 높이는 단계가 바뀌어도 같습니다(`auth-panel`, Owner 2027-01-02). 높이는 화면에서 위아래 여백을 뺀 만큼이고, 내용이 더 길 때만
  늘어나 page가 스크롤합니다. 그림과 문구는 제자리에 남습니다. 어두운 색에서는 판을 한 층 밝게 두고 선을 둘러 밤 그림과 가릅니다. 치수는
  [`utilities.css`](../../styles/tokens/utilities.css)의 `auth-*`가 갖습니다.
- 질문이 제목입니다. `model`의 `QuestionTitle`(줄을 나눌 두 조각)로 적고, 화면 읽기 프로그램과 test는 `questionName()`이 준 한 줄로 읽습니다.
  칸은 밑줄만 있는 `FormField look="line"`이고, 이름은 읽는 프로그램에만 둡니다(`labelHidden`). 여러 칸이 함께 있는 회원 화면의 회색 칸은 쓰지 않습니다.
  목록에서 고르는 답(단과대, 출생연도)은 캠퍼스 줄과 같은 높이와 선의 `Select look="row"`입니다.
- 보이는 글은 답하는 데 필요한 것만 둡니다. 조건을 미리 다 적지 않고, 어긴 것은 그 칸에서 말합니다.
- 휴대전화에서 질문의 단추는 고지 바로 위, 화면 흐름의 끝에 섭니다. 화면에 고정하지 않습니다(Owner 2026-12-29). 그림 띠가 있는 화면과 md부터는
  답 바로 아래입니다.
- 390×664와 360×640에서 고지와 두 link까지 스크롤 없이 보입니다(Owner 2026-12-29). 높이 720px 미만에서는 간격이 줄고(`airy:`), 그림 띠는 남는
  높이만 가져 그림이 먼저 줄어듭니다. 더 낮은 화면에서는 동의 화면처럼 긴 질문만 스크롤합니다.
- 그림 띠는 로그인과 가입·비밀번호 찾기의 마침 화면에만 있습니다(Owner 2026-12-29). 그 밖의 화면은 1024 미만에서 그림을 그리지도 받지도 않습니다. 띠에서 그림을
  잡는 자리는 `band-picture`이고, 높이 600px 이하에서는 얼굴이 보이게 올리고 로고를 왼쪽에 둡니다. 질문 열은 위쪽 모서리를 둥글게 하고 띠의 아랫부분에 겹칩니다.
- 앞 질문과 뒤 질문은 그 방향에서 들어옵니다(`question-next`·`question-back`). 자리만 움직이고 글자는 늘 또렷하며, 처음 연 화면은 움직이지 않습니다.
  도착한 화면의 초점은 제목에 두고, 마우스가 있는 기기에서는 적을 칸에 바로 둡니다.
- 그림의 곰은 비밀번호를 적는 동안 눈을 감습니다. 글자를 보이면 오른쪽 곰만 뜨고, 마침 화면에서는 아침 빛이 듭니다. 비밀번호 칸은
  `autoComplete`가 `current-password`나 `new-password`여야 그림이 알아봅니다. 그림은 화면이 열릴 때와
  단계가 바뀔 때 5초 안쪽으로 움직이다 저절로 멎습니다. 그래서 멈춤 버튼이 없습니다(Owner 2026-12-29). 틀에 `step`을 넘기면 됩니다.
- 그림은 글자와 같은 장면에 나오게 그립니다([그림](../README.md#그림)). 그림을 바꾸면 그 위 글자의 화소 대비를 다시 잽니다.
- 골격 H·A는 문서 배경·화면 높이·줄바꿈을, 골격 H는 1536px부터 큰 그림 면 문구도 [화면 root와 큰 창](../README.md#화면-root와-큰-창)대로
  둡니다. 문구는 곰에 닿지 않게 판 옆의 위쪽에 둡니다. 곰은 그림의 폭만큼 커지므로, 폭에 견주어 낮은 창에서는 그림의 폭을 창 높이에 묶습니다
  (`auth-night-picture`).

## 로그인 화면

`components/LoginScreen.tsx`는 골격 H의 로그인 화면이고, 상태는 controller([`src/auth/flows/login`](../../auth/flows/login/README.md))가
props로 넘깁니다.

- 이메일과 비밀번호는 한 화면의 두 칸입니다. 두 화면으로 나누지 않아 비밀번호 관리자가 둘을 함께 채웁니다(Owner 2026-12-28).
- form은 시도 전에 막지 않습니다. 빈 칸은 제출 때 검사하고 그 칸으로 focus를 옮깁니다. 이메일 칸은 `autocomplete="username"`, 비밀번호
  칸은 `current-password`이고 붙여넣기를 막지 않습니다.
- 서버가 보낸 첫 HTML의 form은 script가 붙을 때까지 입력을 받지 않고(`preparing`, `inert`) `method="post"`입니다. 그 전의 제출은
  브라우저가 직접 보내므로, GET form이면 비밀번호가 주소에 남습니다. link는 그때도 움직입니다.
- 로그인하는 동안 칸과 단추가 꺼져 초점을 잃으므로, 결과가 나오면 초점을 단추 바로 위의 그 글로 옮깁니다. 잠금·요청 제한이 끝나 글이
  사라지면 단추로 옮깁니다.
- 일반 실패·잠금·서버·연결 실패는 단추 바로 위의 글(`role="alert"`, `ResultNote`) 하나이고, 서버·연결 실패는 입력을 그대로 두고 단추를 켜 둡니다.
  잠금은 남은 시간을 잠긴 단추 글자에 두고(Owner 2026-12-09) 같은 시간을 알림 안에 낱말로 둡니다. 시간이 줄어도 다시 읽지
  않습니다(`aria-live="off"`). 요청 반복 제한(429)은 IP 기준이고 서버가 정확한 남은 시간을 주므로 잠금과 같은 꼴로 단추에 둡니다
  (Owner 2026-12-12). 처리 용량 초과(503)는 서버가 대기열 시간(약 2초)을 줄 뿐 잠금이 아니어서 시간 없이 '잠시 후'라고 하고 그 시간만
  단추를 쉬게 합니다(Owner 2026-12-12). 시간이 남은 동안 비밀번호를 고쳐도 안내와 단추는 그대로이고, 이메일을 고치면 그 계정의
  잠금만 풀립니다. 잠금·요청 반복 제한의 안내는 시간이 끝나면 사라집니다(controller 몫).
- 로그인 상태를 확인하지 못해도 form은 그대로이고, 길어지면 모든 화면이 함께 쓰는 안내가 화면 아래에 뜹니다
  ([연결이 느리거나 끊길 때](../README.md#연결이-느리거나-끊길-때), Owner 2026-12-28). 비밀번호를 바꿨다는 말은 화면 위 알약이 하고, 다음에 할 일(새 비밀번호로 로그인)은 form 위 글로 남습니다
  ([창과 안내](../README.md#창과-안내), Owner 2026-12-29). 로그인 중과 이동 중은 form을 잠그고 화면 낭독기에 알립니다.
- 로그인 단추 아래에는 글자 link만 둡니다. 이메일 찾기·비밀번호 찾기·고객센터가 한 줄로 먼저이고 가입이 그다음이라, 단추를
  빗나간 손가락이 가입을 열지 않습니다(Owner 2026-12-21, 2026-12-23).
- `components/textLink.ts`(글자 link 모양)는 인증 화면만 씁니다. 네모 checkbox(`Checkbox`), 선택지 묶음(`ChoiceGroup`)과 직접
  그린 선택 창(`Select`)은 운영 화면 form도 쓰므로 `@/screens/ui/form`에 있습니다. 알림 상자에는 문장 속 link 말고 단추나
  link를 두지 않고, 누를 것은 상자 밖에 둡니다(Owner 2026-12-22).
- 문서에 동의하는 목록(가입의 동의, 재동의)은 둥근 checkbox(`look="round"`)이고, 하나만 켜고 끄는 선택(로그인 유지)은 네모입니다
  (Owner 2026-12-29).

## 가입과 비밀번호 찾기 화면

두 흐름은 골격 H에서 질문 하나씩을 바꿔 그립니다. 상태는 controller
([가입](../../auth/flows/signup/README.md)·[비밀번호 찾기](../../auth/flows/password-reset/README.md))가 props로 넘기고, 질문이 바뀌면
초점을 옮깁니다(`@/screens/ui/form`의 `focus.ts` `useArrivalTitle`).

| 가입의 단계(막대) | 화면                                                                    |
| ----------------- | ----------------------------------------------------------------------- |
| 1 학교 이메일     | `SignupEmailStep`: 이메일, 6자리 코드                                   |
| 2 필수 동의       | `SignupConsentStep`                                                     |
| 3 로그인 정보     | `SignupNicknameStep`, `SignupPasswordStep`                              |
| 4 학교·기본 정보  | `SignupCampusStep`, `SignupGenderStep`, `SignupSchoolStep`(여기서 가입) |
| 5 가입 완료       | `SignupCompleteStep`                                                    |

| 파일                                 | 책임                                                                                                                                                                 |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `components/signup/*.tsx`            | 가입의 골격과 위 화면 아홉, 나가기 확인 창. 이메일 둘의 가입 화면 셋(아래 절)                                                                                        |
| `components/LegalDocumentWindow.tsx` | 가입 동의와 재동의가 함께 쓰는 문서 내용 보기 창. 본문은 공개 문서 화면과 같은 부품(`@/screens/ui/legal`)이 그림                                                     |
| `components/passwordReset/*.tsx`     | 비밀번호 찾기의 골격과 이메일·코드, 새 비밀번호, 완료                                                                                                                |
| `components/EmailCodeForms.tsx`      | 가입과 두 찾기, 이메일을 한 번 권하는 화면이 함께 쓰는 이메일 form, 코드 질문, 메일 도움말. 계정 화면의 코드 form과 단추 곁의 글은 `@/screens/ui/form/EmailCodeForm` |
| `components/SessionNotice.tsx`       | 로그인한 사람을 도착 화면으로 보내는 동안의 한 줄                                                                                                                    |

- 코드는 여섯째 숫자를 적으면 바로 확인합니다. 틀리면 칸을 비우고 이유를 말하며, 확인하는 동안에는 칸이 바뀌지 않습니다(Owner 2026-12-29). 틀린
  동안에는 적을 자리에 글자 커서를 그립니다. 연결이 끊겨 확인하지 못했으면 코드를 남기고 단추로 다시 합니다.
- 캠퍼스와 성별은 누르면 넘어갑니다. 키보드나 화면 읽기 프로그램으로 고르는 동안에는 넘어가지 않고 '다음'으로 갑니다. 춘천 밖의 캠퍼스는 매칭을 제공하지
  않는다는 안내를 보이고 '다음'을 기다립니다(Owner 2026-12-29).
- 화면 읽기 프로그램의 누르기는 browser마다 달리 알려 와서 `ui/form/handPress.ts`가 손으로 누른 것과 가릅니다.
- 고대비 모드(forced colors)에서는 바탕색이 사라지므로 진행 막대를 선의 굵기로, 고른 줄을 체크의 있고 없음으로 구분합니다.
- 닉네임은 '다음'이 쓸 수 있는지 확인하고, 쓸 수 있다는 답이 온 뒤에만 넘어갑니다.
- 코드를 요청하면 이메일은 고칠 수 없는 값이 되고, 바꾸려면 화면 위 뒤로 화살표나 메일 도움말의 '이메일 다시 입력'을 씁니다. 코드를 요청했다는 말만 하고 메일이
  갔다거나 그 이메일로 가입한 계정이 있는지는 말하지 않습니다(AU-R39·AU-R64). 재전송은 30초와 서비스가 준 시간을 단추에 둡니다.
- 다음·제출 단추는 꺼 두지 않습니다(Owner 2026-12-09). 누르면 빠진 칸에 이유를 두고 그 칸으로 초점을 옮깁니다. 닉네임을 확인하는 동안과 가입을 보내는 동안에는 쉽니다. 동의 단계만 세 항목을
  모두 고르기 전에 꺼진 모양이고 이유는 화면 읽기 프로그램에만 말하며, 누르면 남은 첫 항목으로 갑니다. 체크해야 할 수 있는 일은 모든
  화면이 이렇게 합니다([회원 화면의 틀](../README.md#회원-화면의-틀)).
- 동의 문구와 문서 내용은 controller가 읽어 넘긴 문서 묶음에서 옵니다. 묶음을 읽지 못하면 이 단계에서 멈추고 '다시 불러오기'만 둡니다.
  이용약관은 '보기', 개인정보 수집·이용은 한 문장 요약과 '보기'를 두고, 개인정보 처리방침은 checkbox 없이 '보기'만 둡니다. 셋 다 같은 문서 창으로
  엽니다(Owner 2026-12-28). 창이 보이는 판은 묶음이 답한 판, 곧 동의가 기록되는 판입니다.
- 선택 창은 md 미만에서 화면 가운데의 창([창과 안내](../README.md#창과-안내)), md 이상에서 칸 옆 목록(최대 258px)입니다. 목록은 열 때와 스크롤할 때 자리를 다시 재고
  남은 자리보다 크지 않습니다(`@/screens/ui/form`의 `selectList.ts`). 화살표·Home·End·Enter·Space로 고르고 Esc·바깥 누름·뒤로 가기로 닫습니다
  (`@/screens/ui/overlay`의 `useBackDismiss`).
- 문서 내용 보기 창(`LegalDocumentWindow`, 재동의와 함께 씀, `@/screens/ui/overlay`의 `ReadingDialog`)은 md 미만에서 화면 전체, md부터 폭 720px에
  높이 85%까지입니다(Owner 2026-12-28). 제목, 시행일, 주요 내용, 접힌 목차, 본문의 차례이고 모두 함께 스크롤합니다. 제목이 지나가면
  닫기 단추 옆 막대에 제목이 남습니다. 닫기, Esc, 뒤로 가기로 창만 닫히고 입력한 값은 그대로입니다. 열면 초점은 닫기 단추에 있고,
  Tab으로 본문에 가면 화살표·Page Down·End로 내립니다.
- 제출 실패의 모양은 로그인과 같습니다. 요청 반복 제한(429)은 남은 시간을 단추에, 처리 용량 초과(503)는 시간 없이 '잠시 후'입니다.
  입력은 그대로 둡니다.
- 서비스가 거절한 값의 문구는 화면이 code와 칸 이름으로 고릅니다(`model/signupFailure.ts`, `model/passwordResetFailure.ts`, 새 비밀번호는 `@/screens/ui/model/newPasswordRefusal.ts`). 서비스가 보낸 문장은 어느
  칸에도 그대로 보이지 않습니다.
- 가입 화면의 이용약관·개인정보 처리방침 link는 새 탭입니다. 같은 탭에서 열면 입력한 값을 잃습니다.
- 새 비밀번호 두 칸과 조건 목록(`NewPasswordFields`), 제출 실패를 알리는 단추 곁의 글(`SubmitResultMessage`), 쉬는 단추의 남은 시간(`WaitLabel`)과
  단계 제목 초점은 계정 화면도 함께 써서 `@/screens/ui/form`에 있습니다. 제출 실패의 종류·기다릴 시간·같은 실패 문장·초점 부탁 값도
  `@/screens/ui/model`(`submitResult.ts`·`requestCopy.ts`·`focusRequest.ts`)입니다.

## 이메일 찾기 화면

`components/FindEmailScreen.tsx`는 골격 H의 이메일 찾기 화면이고, 상태는 controller
([`src/auth/flows/find-email`](../../auth/flows/find-email/README.md))가 props로 넘깁니다.

- 복구 이메일 → 인증 코드 → 로그인 이메일의 차례입니다. 코드 단계는 가입·비밀번호 찾기와 같은 부품이고, 로그인 이메일은 맞는 코드
  뒤에만 보입니다.
- 어느 단계도 그 주소가 등록된 복구 이메일인지 말하지 않습니다(AU-R160). 메일 도움말은 등록하지 않은 주소면 코드가 오지 않는다는
  일반 안내만 합니다.
- 복구 이메일이 없는 사람에게는 로그인 없이 여는 '자주 묻는 질문'(`/support/faq`)을 둡니다.
- 찾은 이메일은 봉투에서 나온 편지(`LoginEmailLetter`) 위에 글자로 적습니다(Owner 2026-12-29). 그림 안의 글자가 아니라서 고르고 복사할 수 있습니다.
  편지가 이 화면의 그림이라 1024 미만에서 곰 그림 띠를 두지 않습니다. 24자를 넘는 이메일은 한 단계 작은 글자이고 `@` 앞에서 줄을 나누며,
  말줄임표로 자르지 않습니다. 편지는 코드 화면에서 미리 받아 글자와 함께 나옵니다.
- 글자를 크게 키워 자리가 좁으면(`cramped:`) 봉투 그림을 빼고 같은 색의 면에 이메일을 적고, 두 단추는 위아래로 둡니다. 긴 이메일도 다른 글과 겹치지 않습니다.
- 편지 종이는 두 색 판에서 같은 크림색이라 글자색도 바뀌지 않습니다(`fg-on-letter`). 그림이 오지 않으면 같은 색의 면이 글자를 받칩니다.
- '비밀번호 찾기'와 '로그인하기'를 나란히 두고, '로그인하기'는 controller가 로그인 화면의 이메일 칸을 채웁니다.
- 이메일 찾기와 비밀번호 찾기의 첫 화면에서 왼쪽 위 화살표는 로그인으로 갑니다.

## 재동의 화면

`components/reconsent/ReconsentScreen.tsx`는 골격 A의 재동의 화면이고, 상태는 controller
([`src/auth/flows/reconsent`](../../auth/flows/reconsent/ReconsentPageClient.tsx))가 props로 넘깁니다.

- 다시 동의할 문서마다 이름과 적용일, '보기'(동의할 판의 전문, `LegalDocumentWindow`), 둥근 checkbox를 둡니다. 문장은 문서 이름에서 서비스 이름과 끝의 '동의'를
  빼고 씁니다('개인정보 수집·이용에 동의합니다'). 동의 단추는 가입 동의
  단계처럼 모두 고르기 전에 꺼진 모양이고 이유는 화면 읽기 프로그램에만 말하며, 누르면 남은 첫 항목으로 초점을 옮깁니다.
- 동의하는 사이 판이 바뀌었으면(`LEGAL_CONSENT_STALE` 또는 동의 뒤에도 남은 문서) 지금 동의할 목록으로 다시 그리고 그 사실을 주의
  상자로 말합니다(LB-R11). 목록을 읽지 못하면 '다시 불러오기'만 두고 아래 두 길은 남깁니다.
- 동의하지 않는 길은 동의 단추 아래 로그아웃과 탈퇴입니다. 탈퇴(`/account/delete`)는 재동의를 기다리는 session에 열린 유일한 계정 화면입니다.
  둘은 같은 크기의 글자이고 탈퇴만 빨간 글자입니다(Owner 2026-12-29).

## 문구

- 문구는 기능별 `model/*Copy.ts` 상수이고 말투는 [fe.ds.copy-style](../../../../../docs/architecture/decisions/fe.md#fedscopy-style)을 따릅니다.
  처리 용량 초과(503)는 API 문장의 '비밀번호 처리' 대신 그 화면의 행동
  이름으로 말합니다('로그인이 잠시 지연되고 있어요'·'가입이 잠시 지연되고 있어요', Owner 2026-12-12). test와 story는 문구를 글자로 되풀이하지 않고 이 상수를
  가져옵니다.
- 가입 행동의 이름은 서비스 전체에서 하나("학교 이메일로 시작하기")입니다. 아직 걸지 않은 이메일 둘의 로그인 화면은 "가입하기"이고, 주소에 걸 때 모든
  화면의 이름을 그것 하나로 바꿉니다.
- 독립 서비스 고지와 문의 주소는 [`../ui/model/serviceNotices.ts`](../ui/model/serviceNotices.ts) 원본을 import합니다
  ([fe.ds.copy-authority](../../../../../docs/architecture/decisions/fe.md#fedscopy-authority)).

## 이메일 둘의 로그인과 가입

학교 이메일과 자주 쓰는 이메일 가운데 어느 것으로도 로그인하고, 학교 이메일이 아직 없으면 가입 코드로 가입하는 화면입니다. 아직 어느 주소에도 걸지 않았고
Storybook(`Auth/Page/Two emails`)에서 예시 값으로만 그립니다. 지금 화면과 함께 쓰는 부품은 골격에 `bothEmails`를 준 자리에서만 새 글과 새 막대를
보입니다(`components/bothEmails.tsx`).

| 가입의 단계(막대)            | 화면                                                                            |
| ---------------------------- | ------------------------------------------------------------------------------- |
| 1 학교 이메일 또는 가입 코드 | `SignupStartStep`(첫 질문), 이어서 `SignupEmailStep`이나 `SignupCodeStep`       |
| 2 자주 쓰는 이메일           | `SignupLoginEmailStep`: 이메일, 6자리 코드                                      |
| 3~5                          | 지금의 2~4단계와 같은 화면                                                      |
| 모두 채움                    | `SignupCompleteStep`. 가입 코드로 들어온 사람에게는 학교 이메일을 확인할 날짜도 |

- 쓸 수 없는 가입 코드는 까닭을 가르지 않고 한 문장으로 말합니다.
- 캠퍼스 줄 아래의 안내는 그 학기에 룸메이트 찾기를 열지 않는 캠퍼스(`notOpen`)를 고른 사람에게만 보입니다.
- 가입의 메일 도움말은 어느 주소에나 같은 말을 합니다. 이미 가입한 주소에는 코드 대신 안내 메일이 간다는 것까지입니다. 로그인한 회원이 이메일을 더할
  때는 어느 주소에나 코드가 가므로 그 줄이 없습니다.
- `LoginEmailOfferScreen`은 학교 이메일로만 가입한 회원에게 자주 쓰는 이메일을 한 번 권합니다. 적지 않고 넘어가는 단추를 바로 아래에 둡니다.

## model

| 파일                                                   | 책임                                                                               |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| `model/arrival.ts`                                     | 로그인한 사람의 도착 경로                                                          |
| `model/frameCopy.ts`                                   | 법적 안내 link, 단계 막대, 돌아가는 화살표, 로그인한 사람에게 알리는 이동 안내     |
| `model/question.ts`·`codeStepCopy.ts`                  | 질문의 제목과 들어오는 방향, 세 흐름이 함께 쓰는 코드 화면의 문구                  |
| `model/loginCopy.ts`                                   | 로그인 화면 문구                                                                   |
| `model/loginForm.ts`                                   | 로그인 form 값·칸 오류·결과 상태 type, 칸 검사(`@repo/account-contract` 메일 형식) |
| `model/loginResult.ts`                                 | BFF 응답·요청 실패의 결과 상태(실패·잠금·요청 제한·처리 용량·이용 제한·서버·연결)  |
| `model/loginRedirect.ts`                               | 로그인 뒤 `next` 허용 목록                                                         |
| `model/loginRouteStatus.ts`                            | 로그인 주소의 `reset=success` 안내                                                 |
| `@/screens/ui/model/emailCode.ts`·`emailCodeCopy.ts`   | 이메일 코드 단계의 상태와 문구(계정 화면의 비밀번호 변경도 씀)                     |
| `model/signup*.ts`                                     | 가입 단계와 전환, 입력 값 검사, 동의, 가입 요청 변환, 실패 변환, 문구              |
| `model/campusOptions.ts`                               | 가입의 캠퍼스 선택지                                                               |
| `model/findEmailCopy.ts`·`findEmailAddress.ts`         | 이메일 찾기의 문구와 복구 이메일 칸 검사                                           |
| `model/passwordResetCopy.ts`·`passwordResetFailure.ts` | 비밀번호 찾기의 문구와 실패 변환                                                   |
| `model/passwordResetFlow.ts`                           | 비밀번호 찾기의 단계와 전환                                                        |
| `model/reconsent.ts`·`reconsentCopy.ts`                | 재동의 목록의 확인 상태·실패 변환·돌아갈 경로와 문구                               |
| `model/bothEmailsCopy.ts`                              | 이메일 둘로 로그인하고 학교 이메일이나 가입 코드로 가입하는 화면의 문구            |

그림 면의 문장은 랜딩 첫 화면과 함께 쓰는 [`../ui/model/serviceIntro.ts`](../ui/model/serviceIntro.ts)입니다.

## 검사

- model unit: `model/*.test.ts`(칸 검사, 결과·실패 변환, 허용 목록, 처리 용량, 가입·비밀번호 찾기 단계 전환, 동의 문구와 seed 문서 대조, 재동의 확인
  상태와 돌아갈 경로, 모든 문구에 내부 낱말 없음). 남은 시간은 `@/screens/ui/model/remainingTime.test.ts`.
- component: `components/*.test.tsx`(로그인 화면의 칸 속성·focus·실패·잠금과 낭독·요청 반복 제한
  단추 시간·처리 용량의 잠시 후·입력 유지·정지된 계정의 문의 주소, 독립 운영 고지의 `/terms`·`/privacy` link와 내부 낱말 없음, 단계 막대, 그림을 받는 화면, 그림이 움직이지 않는 경우와 눈 감기, 가입 질문과 동의, 눌러 넘어가기와 키보드로 고르기, 이메일 둘의 로그인과 가입, 선택 창의 키보드·닫기, 창의 Esc와 멈춘 뒤 화면, 재동의의 문서
  확인·바뀐 판·로그아웃과 탈퇴 link).
  한도가 끝나 글이 사라진 뒤 초점이 단추로 가는 것은 [`src/auth/focusAfterResult.test.tsx`](../../auth/focusAfterResult.test.tsx)가 form마다 봅니다.
  가입·비밀번호 찾기·이메일 찾기의 흐름은 controller의 page test가 실제 단계 화면으로 봅니다.
- route: [`src/app/auth-routes.test.ts`](../../app/auth-routes.test.ts)(route 파일과 인증 controller는 공개 entry만 import,
  [fe.comp.route-entry-import-guard](../../../../../docs/architecture/decisions/fe.md#fecomproute-entry-import-guard)).
- browser: [`e2e/storybook/auth-reading-window.storybook.ts`](../../../e2e/storybook/auth-reading-window.storybook.ts)(가입 동의와 재동의의
  문서 창 높이, 남는 제목과 닫기, 키보드로 본문 끝까지 내리기),
  [`e2e/storybook/auth-first-screen.storybook.ts`](../../../e2e/storybook/auth-first-screen.storybook.ts)(390×664와 360×640에서 고지까지 첫 화면에
  들어옴, 폭 320에서 옆으로 넘치지 않음, 1024부터 단계마다 같은 판의 크기와 연결 안내의 자리, 낮은 창과 키운 글자에서 판 옆 문구의 자리, 고대비
  색에서도 고른 것이 구분됨),
  [`e2e/storybook/large-text.storybook.ts`](../../../e2e/storybook/large-text.storybook.ts)(browser 글자 설정 200%에서 글과 아이콘이 잘리거나 겹치지
  않음), [`e2e/storybook/page-text.storybook.ts`](../../../e2e/storybook/page-text.storybook.ts)(page의 글자만 200%로 키웠을 때의 막대, 이메일 찾기 결과, 비밀번호 규칙마다 한 줄). 옆으로 넘치지 않는 것은 두 파일이
  모든 화면에서 봅니다([큰 글자](../README.md#큰-글자)). 글끼리 겹치는 것도 볼 인증 화면을 더하면 첫 파일의 목록에 story를 더합니다.
- Storybook: `Auth/Page/<화면>`(재동의는 `Auth/Page/Reconsent`), `Auth/Components/Frames`(골격 H·A, dark·light).
