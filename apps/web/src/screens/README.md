# 새 화면 계층

`apps/web/src/screens/`는 새 화면의 표현 계층 한 root입니다. 아직 옮기지 않은 기존 기능 디렉터리(`src/main` …)의 화면은 그대로
둡니다. 인증·계정 화면은 이 계층으로 옮겼고, `src/auth`에는 상태를 정해 화면에 넘기는 controller만 남았습니다
([Web auth](../auth/README.md)). URL을 정하는 route 파일은 `src/app/`에 남고 이 계층의 공개 entry를 import합니다.

## 구조

```text
src/screens/
├── <기능>/                 # 예: landing. 기능 단위 디렉터리
│   ├── README.md           # 기능 owner 문서(제품 책임, 정책 원본, 문구·고지 규칙)
│   ├── index.ts            # 공개 entry. 기능 밖은 이 파일만 import합니다
│   ├── <기능>Screen.tsx    # 기본은 shared-responsive 한 component
│   ├── desktop/ mobile/    # split-presentation 판정일 때만
│   ├── components/         # 이 기능 전용 표현. 페이지 섹션은 components/sections/에 하나씩
│   ├── model/              # DOM·React·Next.js와 무관한 순수 model·use-case
│   └── __stories__/        # Storybook(아래 Storybook과 검토)
└── ui/                     # 두 기능 이상이 쓰는 부품
    ├── model/              # 두 기능 model이 함께 쓰는 순수 module(판단 함수·공용 고지 문구 등)
    └── test-support/       # test가 함께 쓰는 확인 함수. 제품 code는 import하지 않습니다
```

- 기본은 Desktop·Mobile이 같은 부품을 responsive class로 조정하는 shared-responsive입니다. 탐색·정보 위계·상호작용이 실질적으로
  다를 때만 그 subtree를 `desktop/`·`mobile/`로 나눕니다(split-presentation). 판정 기준은
  [표현 책임·device 검증](../../../../docs/development/agent-workflows/visual-design/device-presentation-and-verification.md)입니다.
- `model/`은 React·DOM·Next.js·browser API를 import하지 않는 renderer 중립 범위입니다. lint가 막는 범위와 한계는 아래
  [model 경계](#model-경계)입니다.
- 한 기능 안에서만 쓰는 부품은 그 기능의 `components/`에 둡니다. 두 번째 기능이 같은 부품을 쓰게 되면 `ui/`로 옮기고 두 기능이
  `@/screens/ui/...`로 import합니다. 두 기능의 `model/`이 같은 순수 규칙이나 문구를 함께 써야 하면 `ui/model/`에 둡니다.
  `ui/model/`도 `model/` 경계 규칙을 받습니다.
- `src/screens` root에는 이 README와 시안 안내([mockup-guide.md](./mockup-guide.md))만 둡니다.
- test는 그 source 옆에 `<source>.test.ts(x)`로 둡니다(예: `LandingScreen.test.tsx`). 여러 source를 함께 보는 test는 그 source들의
  가장 가까운 공통 디렉터리에 둡니다. 계층 전체 lint 규칙 test는 app 정적 계약이라 `apps/web/test/architecture/`에 있습니다
  (저장소 test 배치는 [Web infra CI/test/config 기준](../../../../docs/architecture/frontend/web-infra-ci-test-config.md#테스트-경계)).

## import 규칙

- 기능 밖에서는 `@/screens/<기능>`(공개 entry)와 `@/screens/ui/**`만 import합니다. 인증처럼 화면마다 route가 다르고 code를 나눠 받아야
  하면 공개 entry를 흐름마다 더 둡니다([Auth](./auth/README.md)의 `@/screens/auth/login` 등). `src/screens` 안의 파일이
  `@/screens/<기능>/components/...` 같은 다른 기능의 내부 경로를 import하면 lint error입니다.
- `src/app` route 파일처럼 `src/screens` 밖에 있는 파일에도 같은 규칙이 적용되지만, lint 블록은 `src/screens/**`에만 걸려 있습니다.
  그 밖 파일의 import는 리뷰에서 확인합니다.
- 기능 안에서는 상대 경로를 씁니다. 기능 root 밖으로 나가는 상대 경로(`../다른기능/...`, `../../ui/...`)는 lint error입니다.
  파일 깊이별 검사는 기능 root 아래 다섯 단계까지이고, 그보다 깊은 파일은 alias 규칙만 받습니다. 예외는 하나입니다. 기능
  `model/` 파일은 `ui/model/`로 가는 상대 경로(`../../ui/model/…`)를 씁니다([model 경계](#model-경계)). `model/`은 `@/` alias를
  쓸 수 없기 때문입니다.
- 이 계층의 제품 파일(test·story·`ui/test-support/` 제외)은 `@/screens/**` 밖의 `@/` 경로(`@/legal`·`@/auth`·`@/app` 같은 기존
  기능 디렉터리)를 import하지 않습니다. import 선언·re-export와 동적 `import()` 모두 lint error입니다. 필요한 값은 route가 props로
  넘기거나 이 계층 안에 둡니다. test·story는 `@/legal/test-support` 같은 test 보조를 import할 수 있습니다. `ui/test-support/`는 test
  전용이라 제품 code가 import하면 lint error입니다. 다른 `test-support/` 디렉터리를 두려면 이 예외와 그 zone을 함께 바꿉니다.
- `@sentry/nextjs` 제한은 앱 전체와 같습니다.
- `model/` 파일은 이보다 좁은 허용 목록을 받습니다. `@/screens/**`와, 기능 안이지만 `model/` 밖인 상대 경로도 막힙니다
  ([model 경계](#model-경계)).

## 화면 root와 큰 창

page 전체를 그리는 frame은 다음을 갖춥니다. 랜딩, 인증 화면(골격 H·A), 계정 화면, 도착 화면이 이렇게 하고, 새 화면도 처음부터
따릅니다(Owner 2026-12-13).

- 문서 배경: page root 안에 `@/screens/ui/frame`의 `DocumentBackground`를 둡니다. 브라우저는 page 밖(당겨 넘긴 자리, 휴대폰의 상태
  줄과 아래 막대 뒤)을 `html`·`body` 배경으로 칠하고 그 기본값은 흰색이라, 두지 않으면 어두운 화면의 위아래가 희게 남습니다. section
  story에는 두지 않습니다.
- 높이: `min-h-svh`를 씁니다. `min-h-screen`(100vh)은 휴대폰에서 막대를 뺀 화면보다 커서, 내용이 짧아도 스크롤이 생기고 맨 아래
  고지가 막대에 가립니다.
- 줄바꿈: 제목은 `text-balance`이고, 나머지 글은 root(`authRootProps`·`paletteRootProps`)의 `break-keep`·`text-pretty`·`wrap-break-word`를
  물려받습니다([한국어 줄바꿈](../styles/tokens/README.md#한국어-줄바꿈)).
- 큰 창: 그림 위에 서비스 문구를 두는 골격(인증 화면의 골격 H)은 `2xl`(1536px)부터 그림 위 서비스 문구만 랜딩 첫 문구 크기로 키웁니다(제목 `text-display-1`,
  설명 `text-title-3`). form의 제목·label·입력 칸·단추는 창이 커져도 그대로입니다. 읽는 거리와 form 폭이 같기 때문입니다.
- 그림 위 글자: 제목은 `text-lift`, 강조 낱말은 `text-glow`입니다. 그림이나 글자 자리·크기를 바꾸면 화소 대비를 다시 잽니다.
- 랜딩에만 두는 것: 등장 motion(`line-rise`·`card-in`·`media-settle`)과 빛나는 알약 단추(`depth-glow`·`lift-on-hover`). 할 일을
  하러 온 화면에서는 기다리는 시간이 되고, 단추의 비활성·처리 중 상태와 섞입니다.

예외 화면(404·오류)은 `DocumentBackground` 대신 page root의 `::before`에 root 배경의 고정 층을 화면 밖까지 깔아 CSS만으로 page 밖을
칠합니다(`@/screens/ui/frame/pageBackdrop`). 404 화면은 모든 page에 실려 client code를 두지 않고, 오류 화면도 모든 page와 함께
내려받아 code를 늘리지 않기 때문입니다. 높이와 줄바꿈은 위와 같습니다.

## 회원 머리

랜딩, 법적 문서, 인증 화면이 아닌 서비스 화면은 모두 같은 자리에 로고와 아이콘이 있는 상단 막대를 씁니다
([fe.ds.member-bar](../../../../docs/architecture/decisions/fe.md#fedsmember-bar)). 화면을 옮겨도 막대가 움직이지 않게 하려는 것입니다.

- frame: 새 화면은 `ActivityPage`(`@/screens/ui/nav`)나 `ServicePage`(`@/screens/ui/frame`)를, 목록과 그 상세가 나란한 화면은 `ListDetailPage`([목록과 상세](#목록과-상세))를,
  계정 화면은 `AccountFrame`을 씁니다. 화면이 막대를
  따로 그리지 않습니다.
- 폭: 막대의 폭은 `ui/frame/serviceBarWidth.ts` 하나이고 `ServiceBar`와 없는 주소·오류 화면의 `LogoBar`가 씁니다. 본문이 좁거나 넓어도 막대는 그대로입니다. 막대 위아래의 띠(`aboveBar`, `topNotice`)는 frame이
  넘기는 폭 class를 그대로 씁니다.
- 붙는 막대: 화면을 내려도 막대는 맨 위에 붙어 있습니다(Owner 2026-12-30). 막대 위의 개정 안내 띠와 아래의 공지 띠는 함께 올라갑니다. 높이가 480px(글자를 키우면
  그만큼 더)보다 낮은 창과 인쇄에서는 붙지 않습니다. 막대가 가리는 자리는 page의 `scroll-padding` 하나(`utilities.css`의 `service-bar`)가 비워 두므로 화면은 막대 높이를 따로
  더하지 않고, `scroll-mt-*`에는 자기 여백만 적습니다. 화면 위쪽에 `fixed`로 띄우는 것은 `bar-stays:`로 막대 아래에 두고(끝났다는 알약만 예외로 막대 위에 겹칩니다), 칸 위로 열 수 있는 것은 그 자리에서 `barRoom()`(`ui/frame/barRoom.ts`)을 뺍니다. 로고만 있는 `LogoBar`는 붙지 않습니다.
- 큰 글자: 휴대폰에서 글자를 200%로 키우면 막대의 아이콘·간격은 화면 폭이 허락하는 만큼만 커집니다(`utilities.css`의 `service-bar`, 본문과 함께 쓰는 것은 아래 [큰 글자](#큰-글자)).
- 아이콘: 회원 화면은 `barActions`에 `ActivityBarLinks`를 두고, 아이콘이 여는 화면이나 그 아래 화면이면 `current`를 줍니다. 아이콘을 더하거나 빼려면 화면이 아니라
  `ActivityBarLinks`를 고칩니다.
- 종: 1024px부터는 누르면 화면을 옮기지 않고 그 아래에 최근 알림 창을 엽니다(Owner 2026-12-28). 그보다 좁은 화면과 알림함에서는 알림함으로 가는 link입니다. 창의
  내용은 root layout의 provider가 넘깁니다([notifications](../notifications/README.md)). provider가 없는 자리(story·test)에서는 어느 폭에서나 link입니다.
- 고객센터 메뉴: 고객센터, 내 문의, 신고·제재 기록 셋은 `ActivityPage`와 `ListDetailPage`가 제목 위(1024px부터 오른쪽 위)에 글자 셋으로 된 메뉴(`ActivityMenu`)를 두고
  뒤로 가기는 두지 않습니다(Owner 2026-12-28). 그 아래 화면(문의·신고·조치 하나)은 1024px부터 메뉴가 그대로 있고, 그보다 좁으면 메뉴 대신
  '고객센터 ›'로 시작하는 경로입니다. 로그인하지 않은
  사람과 이용이 제한된 회원에게는 메뉴가 없습니다. 화면마다 들어가는 길은 하나입니다(1024 미만의 약관 두 화면만 예외, [설정](settings/README.md)). 알림은 종, 공지는 도착 화면, 차단 관리는 내 정보에서만
  엽니다.
- 안 읽은 수: controller가 `useUnreadNotifications(page.signedIn)`으로 읽어 `unreadCount`로 넘깁니다. 종의 숫자는 9까지 적고 10부터는 `9+`이며, `9+`는 종을 덜 가리게 조금 더 오른쪽에 둡니다(Owner
  2027-01-01). 실제 개수는 종의 이름(화면 낭독기)에 있습니다. 서비스가 거절할 회원(재동의를 기다리는 회원의 탈퇴
  화면)에는 읽지 않습니다.
- 로그인 cookie를 바꾸는 요청: 막대가 있는 화면에서는 안 읽은 수를 읽는 요청이 늘 함께 돕니다. 비밀번호 변경처럼 cookie를 바꾸는 요청은
  `duringLoginChange`로 감쌉니다([Web auth](../auth/README.md#ownership)).
- 검사: `e2e/storybook/member-bar.storybook.ts`가 page마다 story 하나를 네 폭에서 열어 로고와 아이콘 자리를 내 정보 화면과 견줍니다. story를 build에서 읽으므로
  새 화면은 page story를 두면 저절로 듭니다. 첫 story는 로그인한 회원의 것으로 둡니다. 아이콘 넷이 없으면 실패합니다. 다른 머리를 쓰는 기능이나 아이콘을 두지
  않는 화면을 새로 만들 때만 그 목록에 이유와 함께 더합니다. 붙는 것과 초점이 막대에 가리지 않는 것은 `e2e/storybook/service-bar.storybook.ts`, 화면을 옮길 때와
  주소로 열 때의 자리는 `e2e/service-bar.spec.ts`가 봅니다.

## 탭 화면의 틀

로그인한 뒤의 새 화면(홈, 찾기, 대화, 매칭, 프로필)은 `@/screens/ui/shell`의 `MemberShell`에 섭니다([fe.ds.member-shell](../../../../docs/architecture/decisions/fe.md#fedsmember-shell)).
아직 어느 route도 쓰지 않습니다. 지금 있는 서비스 화면은 위의 회원 머리를 그대로 씁니다.

- 자료: 틀은 값만 받습니다. 탭의 주소(`paths`), 회원이 고른 곰두리(`bear`), 안 읽은 알림 수, 안 읽은 대화 수, 답할 요청 수는 그리는 쪽이 넘깁니다. 로고가 가는 곳도 같습니다.
- 매칭 탭: 받은 요청과 보낸 요청, 정해진 룸메이트, 지난 기록이 들어갈 자리입니다(Owner 2027-01-02). 숫자는 답할 요청 수입니다.
- 탭의 자리: `tabs-on-top:`(1024px 이상이고 글자 크기에 견주어 들어갈 때)부터 막대 가운데, 그보다 좁으면 화면 아래입니다. 둘 다 그리고 폭이 하나를 보입니다. 화면의 두 칸 배치도
  `tabs-on-top:`에 맞춥니다.
- 안쪽 화면: 탭의 첫 화면에서 연 화면은 `inside`를 줍니다. 아래에 떠 있는 탭이 없고, 넓은 창의 막대에는 그대로 있습니다. 그 화면의 막대는 `bar`에 `InsideBar`를 넘깁니다. 뒤로 가는 길, 가운데의
  제목(page의 `h1`), 끝의 할 일 하나입니다. 끝의 할 일은 제 폭을 지키고, 제목이 남은 자리보다 길면 접힙니다. 얼굴과 이름처럼 제목이 글만이 아니면 `start`로 뒤로 가는 길 옆에 둡니다. 휴대전화에서는 로고 막대의 자리에, 넓은 창에서는 막대 아래 첫 줄에 섭니다.
- 아래 자리: 떠 있는 탭은 화면의 마지막 부분이라 본문이 그 위에서 끝납니다. 화면은 탭 높이를 더하지 않습니다. iPhone의 아래 막대는 `tab-dock`이 비킵니다. 연결 안내는 탭 위에 섭니다.
- 탭의 면: 연한 파란 유리처럼 뒤가 비칩니다(Owner 2027-01-03). 고른 탭과 키보드의 초점이 선 탭, 마우스를 올린 탭은 밝은 바탕 위에 섭니다. 바탕은 화면 아래에서는 크기가 고정된 타원이고, 막대 가운데에서는 탭의 폭을 채웁니다. 고른 이름은 `fg-brand`이고 더 굵습니다. 탭 아래로 지나간 내용은 화면의 맨 아래에서만 바탕색으로 옅어집니다.
- 초점: 막대와 탭이 가리는 자리는 page의 `scroll-padding`(`utilities.css`의 `:root:has(.shell-bar)`)이 비웁니다. iPhone의 아래 막대도 더합니다.
- 탭 이름: 글자를 키우면 가장 긴 이름이 320px 휴대전화의 한 칸에 들어가는 만큼만 커집니다(`tab-name`).
- 아이콘: `ShellIcons.tsx`의 선 그림이고, 고객센터는 헤드셋(lucide `Headset`)입니다(Owner 2027-01-03). 고른 홈은 채운 그림입니다. 프로필은 회원의 곰두리이고 고르면 파란 고리를 두릅니다.
- 바탕: page의 바탕은 `layer-shell` token 하나입니다.
- 판: 내용은 그 바탕에 선 판에 둡니다. 판의 면, 모서리, 그림자는 `panel-surface` 하나이고, 고른 판은 `picked-panel`을 더합니다. 판 안에 판을 두지 않습니다. 판 안의 회색은 판의 것으로 바뀌므로, 판 안의 단추가 여는 창도 판 밖에 그립니다.
- 판 안의 줄: 이름이 있는 묶음은 `PanelSection`이고 줄은 `PlainRow`에 `size="panel"`을 줍니다. 값이 길면 값이 먼저 접히고, 이름은 줄 폭의 3/5까지 한 줄을 지킵니다. 이름이 그보다 길거나 글자가 아주 크면 이름도 접힙니다.
- 아직 없는 것: 막대 아래의 공지 띠, 막대 위의 개정 안내 띠, 넓은 창에서 종이 여는 최근 알림 창의 자리, 가로로 든 휴대전화의 옆 safe area. route를 열 때 더합니다.
- 지키는 검사: `e2e/storybook/member-shell.storybook.ts`(폭마다의 자리, 이름과 누르는 자리, 큰 글자, 아래 막대, 초점, 연결 안내, 자료가 오는 동안의 겹침, 안쪽 화면의 막대), `ui/shell/MemberShell.test.tsx`(탭과 막대의 link, 읽히는 이름), `ui/shell/InsideBar.test.tsx`.

### 곰두리

회원이 고르는 얼굴은 아홉이고 고르지 않으면 첫째입니다(Owner 2027-01-01). 이름과 차례는 `ui/model/bears.ts`, 얼굴은 `@/screens/ui/bear`의 `BearFace`입니다. 얼굴은 장식이라 화면 읽기
프로그램이 읽지 않습니다. 그림(`ui/bear/art`)은 Codex CLI의 그림 생성으로 이 서비스에 맞게 새로 만들고(2027-01-01) 바탕을 지운 뒤 머리의 크기와 자리를 맞춘 336px webp입니다. 원 바탕은
그림에 없고 `bear-<색>` token으로 그립니다.

앉은 모습은 `SittingBear`입니다. 방 그림 위에 놓을 때 씁니다. 같은 방법으로 만든 270×330 webp이고, 아홉 모두 같은 틀에 발을 맞춰 그려 자리 하나에 바꿔 놓을 수 있습니다. 회원이 바꾸는 창은
[프로필](profile/README.md#곰두리-변경)이 소유합니다. 둘을 모두 보는 story는 'UI/Bears'입니다.

## 회원 화면의 틀

목록과 본문을 상자에 넣지 않습니다(Owner 2026-12-28). 큰 제목 하나 아래에 줄과 글을 바로 놓고, 묶음은 가는 선과 간격으로 나눕니다. 화면은 폭과 여백을 정하지 않고
`ServicePage`의 `layout`을 고릅니다.

| `layout`  | 쓰는 화면                                                                                      |
| --------- | ---------------------------------------------------------------------------------------------- |
| `menu`    | 고객센터처럼 제목 위에 글자 메뉴가 있는 화면. 자기 왼쪽 열을 둔 화면은 `wide`                  |
| `side`    | 설정에서 여는 화면. 1024px부터 왼쪽 메뉴가 길이고, 그보다 좁으면 메뉴 대신 경로('설정 ›')를 둠 |
| `column`  | 이름과 값의 줄로 된 화면(내 정보, 내 프로필, 이용 제한)                                        |
| `field`   | 값 하나를 바꾸는 화면(닉네임, 단과대와 출생연도)                                               |
| `single`  | 메뉴 없이 좁은 한 열                                                                           |
| `reading` | 메뉴 없이 글을 읽는 폭의 한 열                                                                 |

- 제목: 회원 화면의 제목은 `ui/frame/pageTitleText` 하나입니다(휴대전화 28px, 768px부터 36px, 굵기 800). 공지처럼 쓴 사람이 있는 제목은 `titleSize="record"`로
  작게 두고, 문의의 제목은 대화 위의 `PaneTitle`이 그립니다. 휴대전화에서
  첫 부분이 제목을 대신하는 화면(내 정보)은 `titleOnPhone={false}`입니다.
- 이름과 값의 줄: `@/screens/ui/list`의 `PlainSection`·`PlainList`·`PlainRow`입니다. 다른 화면을 여는 줄은 link 하나이고, 읽는 동안은
  `BlankPlainRow`입니다. 값이 그 화면을 연 이유면 진하게(`strong`, 굵기 600), 이름에 딸린 것이면 옅게(`quiet`) 둡니다. 줄 이름은 한 줄이면 500, 아래에 딸린 글이
  있으면 600입니다. 지금 바꿀 수 없는 값의 줄은 `LockedRow`입니다. 화살표 자리에 자물쇠가 있고, 줄을 누르면 이유가 말풍선으로 열립니다. 문의로 풀리는 이유에만
  '문의하기'를 두고, 줄 아래에 규칙이나 이유를 적지 않아 줄의 높이가 상태와 상관없이 같습니다(Owner 2026-12-29). 기록의 상태는
  상자 없이 색 글자 하나(`@/screens/ui/feedback`의 `StatusWord`)이고, 상세 옆 목록은 공지가 `PaneList`·`PaneRow`, 문의와 기록이
  `SideRow`입니다([목록과 상세](#목록과-상세)).
- 더 보기: 나눠 읽는 목록은 `@/screens/ui/list`의 `MoreRows`로 감쌉니다. 단추는 상자가 아니라 목록의 마지막 줄이고(목록 폭, 위에 가는 선 하나, 가운데 글과 아래 화살표),
  읽는 동안 같은 자리에서 글만 바뀝니다. 실패 안내는 그 위에, 누른 뒤의 초점은 새로 온 첫 줄에 둡니다(Owner 2026-12-29).
- 골라 지우기: 목록에서 여럿을 지우는 일은 한 방법뿐입니다(Owner 2027-01-01). 제목 줄 끝의 '지우기'가 '전체 선택'과 '취소'로 바뀌고 줄 앞에 둥근 체크가 섭니다. 고르는
  동안에는 줄 전체가 체크 칸이고 다른 화면을 열지 않습니다. 고른 수를 적은 빨간 단추는 휴대전화에서 화면 아래, `md`부터 목록의 맨 아래에 붙고(낮은 창에서는 붙지 않음),
  설명 없는 확인 창 한 줄과 알약이 이어집니다. 지우지 못하면 고른 것을 그대로 두고 단추 위에 알립니다. 지운 뒤의 초점은 화면 제목입니다. 부품은 `ui/list/Picking.tsx`, 글은
  `ui/model/pickCopy.ts`, 상태는 controller의 `src/hooks/usePicking.ts`입니다.
- 날짜: 올해가 아닌 날짜에만 연도를 적습니다. 목록의 줄은 두 자리('26년 12월 2일'), 상세는 네 자리입니다. 기간은 같은 해면 연도를 앞에 한 번만, 해를 넘기면 둘 다
  적습니다(Owner 2027-01-01, `ui/model/seoulTime.ts`의 `formatListDay`·`formatPeriod`). 공지와 법적 문서, 차단 목록은 네 자리 그대로입니다.
- 탭: 보이는 목록을 바꾸는 글자 줄은 `ui/controls/tabLine.ts`의 `tabLine`·`tabLook` 하나입니다. 같은 화면 안에서 목록을 바꾸면 `Tabs`(tablist), 주소가 바뀌면 link 묶음(공지의
  `KindNav`)이고 모양은 같습니다. 고른 것은 굵기 700과 아래 선, 나머지는 500 `fg-quiet`입니다(Owner 2026-12-29).
- 단추에 딸린 안내: 누르기 전에 알아야 하는 권리나 기한은 숨기지 않고 `Info` 그림과 글 한 짝으로 둡니다. 한 줄에 들어가는 폭(`sm`)부터는 단추 옆, 휴대전화는 단추 아래입니다(이의 신청의 `appealWay`와 `AppealKnown`, Owner 2026-12-29).
- 입력 칸: 회원 화면의 form은 `FormField`의 `look="tall"`(선 없는 회색 칸)입니다. 선은 초점과 오류에만 있습니다([token](../styles/tokens/README.md)). 값 하나를 바꾸는
  화면(`field`)과 한 화면에 한 가지를 묻는 인증 화면(로그인·가입·찾기)의 칸은 큰 글자와 밑줄 하나로 된 `look="line"`이고, 높이는 어느 화면에서나 54px, `md`부터 60px입니다(Owner 2026-12-30).
  여러 줄 칸은 `TextAreaField`이고(모양은 회색 칸 하나) 쓴 만큼 늘며 크기를 끄는 손잡이가 없습니다. 쓴 글자 수는 이름 줄 끝의 `count`입니다. 다른 선택 옆에 짧게 쓰는 칸은 낮은 `short`이고, 안내와 글자 수가 칸 아래 양쪽에 있습니다. 몇 가지 가운데 하나를 고르는 칸은 `ChoiceGroup`의 `look="chips"`입니다. 고른 것만 브랜드 색이고
  검은 바탕을 쓰지 않습니다(Owner 2026-12-28).
- 단추: 할 일 하나는 `tallPrimaryButton`, 지우는 일은 `tallDangerButton`, 그 밖은 `tallQuietButton`입니다(`@/screens/ui/controls`). 큰 단추의 모서리는 어느 화면에서나 `rounded-action`입니다(Owner 2026-12-30). 휴대전화에서 값 하나를 바꾸는 화면의 단추는
  `BottomAction`이 화면 아래에 둡니다.
- 체크해야 할 수 있는 일(동의, 되돌릴 수 없는 일의 확인)의 단추는 체크하기 전까지 꺼진 모양(`aria-disabled`, 회색)이고 눌러도 보내지
  않습니다. 화면에는 안내 글이나 상자를 보이지 않고, 이유는 `sr-only` 글을 `aria-describedby`로 이어 화면 읽기 프로그램에만 말하며, 누르면
  남은 칸으로 초점을 옮깁니다(Owner 2026-12-31). 빈 입력 칸은 다릅니다. 그 때문에 단추를 끄지 않고, 누른 뒤 칸 아래에 이유를 말합니다.
- 이름과 설명의 줄: 무엇이 어떻게 되는지 알리는 글(탈퇴하기, 탈퇴 요청)은 상자 없이 `ui/list`의 `FactRows`입니다. `lg`부터 이름 옆에,
  그보다 좁으면 이름 아래에 설명이 옵니다(Owner 2026-12-30).
- 큰 그림 하나로 끝나는 화면(없는 주소, 오류 둘, 탈퇴를 마친 화면)은 `ui/frame/PictureStage`입니다. `md`부터는 막대 아래
  남는 높이를 위 2, 아래 3으로 나눠 가운데보다 조금 위에 두고, 휴대전화는 위쪽에서 시작합니다. 창이 낮으면 위 여백 36px을 지키고
  스크롤합니다. 서버가 직접 보여 주는 [정적 안내 화면](../../../../infra/user-host/README.md#정적-안내-화면) 다섯도 같은 모양이라 함께
  고칩니다(Owner 2026-12-30).
- 보이는 글: 제목과 줄 이름이 말하는 것을 다시 설명하지 않습니다. 맥락을 알리는 글이 필요하면 `sr-only`로 화면 읽기 프로그램에만 둡니다(Owner 2026-12-29).

## 불러오는 동안

자료를 읽는 화면은 스켈레톤을 쓰고, 비어 있을 수 있는 목록은 비워 두었다가 작은 원을 보입니다([fe.ds.loading-skeleton](../../../../docs/architecture/decisions/fe.md#fedsloading-skeleton)). 단추를
누른 뒤의 처리 중 표시는 그 단추가 하고, 여기에 들지 않습니다.

- 상자 단위로 비움: 카드나 목록 묶음 안에 읽어 와야 할 값이 하나라도 있으면 그 상자의 글·아이콘·화살표를 줄 이름과 단추 글까지 모두
  비웁니다. 읽을 값이 없는 상자는 처음부터 그대로 그립니다. 비운 상자 안에는 link와 단추를 두지 않습니다. 메뉴 줄이나 아이콘
  옆에 따로 늦게 오는 수(막대 종의 안 읽은 알림 수)는 그 상자를 비우지 않고, 줄을 더하지 않게 이름 오른쪽에 둡니다.
- 처음부터 보이는 것: 제목, 경로, 뒤로 가기, 탭, 종류 고르기, 상자 밖의 칸 이름, 비운 상자의 테두리와 줄 나눔입니다. 제목도 읽어 와야 하면 frame의 `reading`에 화면 종류 이름을 제목으로 넘깁니다. 처음 읽을 때만 막대로 두도록 `useFirstReading`을 거칩니다.
- 부품: `@/screens/ui/feedback`의 `Skeleton`(화면 읽기 프로그램에서 숨긴 빈 상자) 안에 `WordsBar`(아는 글의 자리. 그 글과 같은 폭과 줄
  수), `Bar`(모르는 값 한 줄), `Spot`(둥근 아이콘·아바타), `ButtonBar`(단추)를 둡니다. 이름과 값의 줄은 `@/screens/ui/list`의
  `BlankPlainRow`입니다. 막대가 올 글과 같은 줄·간격에 서야 내용이 와도 화면이 밀리지 않습니다.
- 비어 있을 수 있는 목록: 답이 없으면 `EmptyState`를 보이는 목록(알림함, 내 문의, 공지, 신고·조치 기록, 차단 목록)은 막대도 상자도 그리지 않고 `WaitingMark`를
  둡니다. 0.5초까지는 비어 있고, 넘기면 빈 안내의 그림 자리에 원이 돕니다. 답이 와야 있을지 아는 것(알림함의 탭)도 목록과 함께 놓습니다. 늘 내용이 있는 목록(자주
  묻는 질문)과 줄 수를 아는 목록, 기록 하나를 여는 화면은 막대입니다. `ui/feedback/WaitingMark.test.ts`가 `EmptyState`와 막대를 함께 쓰는 파일을
  막고, 둘 다 맞는 화면은 까닭과 함께 그 목록에 적습니다.
- 줄 수: 알면(기록 수) 그만큼, 모르면 흔한 만큼 둡니다. 길이를 읽기만 아는 상자(회원이 쓴 글, 끝난 신고의 결과) 아래의 칸 이름은 내용이 올 때
  밀릴 수 있습니다. `e2e/storybook/loading-layout.storybook.ts`가 읽기 전후의 같은 글이 같은 높이에 있는지 보고, 밀릴 수 있는 화면은
  얼마까지인지 그 목록에 적습니다. 새 화면은 그 목록에 더합니다.
- 시간: 빈 자리가 그려진 때부터 답이 온 때까지 세고, 아래 표대로 보입니다. '빠르다'의 기준 0.5초는 `utilities.css`의
  `--loading-quiet` 하나이고, 화면 읽기 프로그램용 `LOADING_QUIET_MS`가 그것과 같은지 `src/hooks/__tests__/loadingQuiet.test.ts`가 봅니다.
  화면은 timer도 View Transition도 직접 두지 않습니다. 답을 그리는 쪽은 `src/hooks/skeletonRest.ts`의 `afterSkeleton`을 거칩니다.
  `usePageRead`를 쓰면 이미 들어 있고, 읽기 없이 session이 알려 주는 값은 `useAfterSkeleton`을 거칩니다.
- 실패와 다시 불러오기: 읽지 못하면 상자를 비워 두지 않고 아는 줄 이름과 메뉴를 보입니다. 그 뒤 다시 불러올 때는 이미 보인 것을 그대로
  둡니다. `src/hooks/__tests__/pageReads.test.tsx`가 화면마다 이 규칙을 보므로 새 화면은 그 표에 더합니다.
- 알림: `LoadStatus`가 화면 읽기 프로그램에 읽는 중(0.5초를 넘긴 읽기만), 오래 걸림(5초), 끝남을 알리고, 실패 안내와 다시 시도를 그립니다. 화면에는
  오래 걸린다는 글을 따로 그리지 않습니다. 답이 없어 다시 하는 동안의 안내는 모든 화면이 함께 씁니다([연결이 느리거나 끊길 때](#연결이-느리거나-끊길-때)). 막대가 밝아졌다 돌아오는 것이 아직 읽는 중임을 보입니다. 스켈레톤은 그 children입니다.
  읽기가 끝난 뒤에도 같은 자리에 두고 내용을 그 다음에 그립니다. 분기 안에 두어 함께 사라지면 '불러왔어요'를 읽지 못합니다. 보일 것이 없이
  끝난 읽기는 `missing`으로 알립니다. 본문 옆에서 따로 읽는 자리(옆 목록, 이의 대상 기록)는 `side`를 줍니다. 알림은 같고, 읽지
  못하면 화면 읽기 프로그램에만 알리며 그 자리가 스스로 짧게 보입니다. 다시 시도는 없습니다. 실패 안내를 화면이 따로 그리면(접속 기기, 가입
  동의, 재동의) `LoadAnnouncement`를 씁니다. 문구는 `model/`의 `LoadCopy`이고 `loading`·`slow`·`done`은 화면 읽기 프로그램만 읽습니다.
- 같은 자리의 다른 자료: 주소의 조건만 바뀌는 목록(공지 종류)은 `key`로 화면을 새로 만들지 않습니다. `usePageRead`의 `stale`을 `LoadStatus`의
  `changing`과 목록의 `aria-busy`에 넘기면 앞 목록이 남고, 0.5초를 넘기면 `dim-late`로 옅어집니다.
- 동작 줄이기: 막대가 나타나고 글로 바뀌는 0.2초가 0이 되고 막대가 밝아지지 않습니다. 0.5초 기다림은 그대로입니다. 기다림은 움직임이 아니라 깜빡임을 막는 시간이기 때문입니다.
- story: 읽는 중, 실패, 빈 목록을 둡니다.

| 읽는 데 걸린 시간 | 화면                                                                                                                          | 화면 읽기 프로그램       |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| 0.5초까지         | 빈 상자에 글이 바로 놓임. 막대도 움직임도 없음                                                                                | 말하지 않음              |
| 0.5~0.8초         | 막대가 나타나 0.3초는 머물고, 본문과 옆 목록이 0.2초 동안 글로 바뀜(머리는 그동안에도 눌림). 막대가 막 나타나는 중이어도 같음 | 읽는 중, 끝남            |
| 0.8~5초           | 막대가 2초마다 함께 밝아졌다 돌아오고, 읽자마자 0.2초 동안 글로 바뀜                                                          | 읽는 중, 끝남            |
| 5초부터           | 위와 같음                                                                                                                     | 읽는 중, 오래 걸림, 끝남 |

0.2초 바뀜은 지원하지 않는 browser와 동작 줄이기에서는 바로 바뀝니다.

이 절은 그 탭에서 처음 여는 화면의 규칙입니다. 한 번 읽은 화면에는 아래 절이 먼저입니다.

## 큰 글자

글자를 200%로 키워도 320px 휴대폰에서 화면이 옆으로 넘치거나 글이 잘리지 않습니다. 회원·공개 화면의 뿌리(`ui/form/authRoot.ts`, 랜딩과 법적 문서의 frame)가 모두 `phone-fit`과 `wrap-break-word`를
갖고 있어 새 화면도 그 뿌리를 쓰면 따릅니다(Owner 2027-01-01). 로그인 뒤 핵심 화면(`/main`)은 아직 따르지 않습니다.

- `phone-fit`: rem으로 센 여백·아이콘·누를 자리와 창의 모서리는 320px 휴대폰에서 갖는 화면 폭의 몫까지만 커지고, 가장 큰 글 둘(`text-title-1`, `text-display-3`)은 일곱 글자 낱말이 한 줄에 드는 크기까지만
  커집니다. 확인 창의 제목(`question-title`)은 여덟 글자 낱말과 물음표가 한 줄에 드는 크기까지입니다. 보통 글자 크기에서는 아무것도 바꾸지 않습니다. 그보다 작은 글은 그대로 두 배가 됩니다.
- 나란한 것이 좁아지면: 부모에 `@container`를 두고 `cramped:`로 위아래에 놓습니다(신고의 단계, 이용 제한의 이름과 값, 비밀번호 규칙, 탈퇴의 `FactRows`). 한 줄에 두는 묶음은 `flex-wrap`을 씁니다.
- 가운데로 모은 세로 묶음(`items-center`)의 글에는 `w-full`이나 `max-w-full`을 줍니다. 없으면 가장 긴 낱말의 폭으로 늘어나 양쪽으로 넘칩니다.
- browser의 글자 설정을 키운 때와 page의 글자만 키운 때가 같습니다. `e2e/storybook/large-text.storybook.ts`와 `page-text.storybook.ts`가 `<기능>/Page/`로 시작하는 모든 화면의 상태마다 폭 320·390px에서 보고, `page-text`는 화면마다 하나를 두 칸이 시작되는 1024px에서도 봅니다. 새
  화면은 목록에 더하지 않아도 봅니다.

## 창과 안내

확인 창, 고르는 창, 상자, 빈 화면, 못 불러온 화면, 끝났다는 알약은 모양을 부품 한 자리에만 둡니다(Owner 2026-12-29). 새 화면도 이 부품을 쓰고 class로 다시
만들지 않습니다. 결정과 이유는 [fe.ds.windows-and-notices](../../../../docs/architecture/decisions/fe.md#fedswindows-and-notices)가 갖습니다.

| 알릴 것                        | 부품                                               |
| ------------------------------ | -------------------------------------------------- |
| 하기 전에 묻기                 | `@/screens/ui/overlay` `QuestionDialog`            |
| 긴 글을 화면 위에서 읽기       | `@/screens/ui/overlay` `ReadingDialog`             |
| 끝났다는 말                    | `@/done/doneNotice` `sayDone`(controller가 부름)   |
| 누른 일이 실패했거나 막힌 이유 | `@/screens/ui/form` `ResultNote`                   |
| 본문 곁에서 계속 알릴 것       | `@/screens/ui/form` `Callout`·`FormMessage`        |
| 비어 있는 목록, 사라진 글      | `@/screens/ui/feedback` `EmptyState`               |
| 읽지 못함                      | `@/screens/ui/feedback` `LoadStatus`·`LoadFailure` |

- 창: 모든 폭에서 화면 가운데에 서고 모양은 `windowBox` 하나입니다. 휴대폰에서 아래에서 올라오는 창은 두지 않습니다. 글을 읽는 창만 휴대폰에서 화면을 채우고, 768px부터는
  모서리 16px에 옅은 테두리가 있는 자기 상자를 씁니다.
- 확인 창: 두 단추가 같은 폭으로 나란하고 왼쪽이 지금대로 두는 답입니다. 이름이 길어 절반에 들어가지 않으면 위아래로 놓입니다. 처음 초점은 왼쪽 답이고 Esc도
  같은 답입니다. 되돌릴 수 없거나 무엇을 잃는 일은 `danger`입니다. 보내는 동안은 `running`에 읽어 줄 말을 넘기면 두 단추가 누름을 받지 않고 초점은 남습니다.
  더 물을 것은 children으로 둡니다. 그런 창은 화면 위아래의 좁은 가장자리만 남기고 커지며, 그래도 다 안 보이면 제목과 단추는 남고 그 부분만 스크롤합니다. 더 이어지는 쪽의 끝 28px은
  흐려지고(`fade-above`·`fade-below`, Owner 2027-01-01), 키보드로 옮겨 간 줄과 쓰고 있는 줄은 흐린 자리 밖에 섭니다. 제목과 단추만으로 차는 화면(400% 확대, 작은 휴대폰의 아주 큰 글자)에서는 창 전체가 스크롤하고, 열릴 때는 제목부터 보입니다.
- 끝났다는 알약: 창 맨 위에서 14px 아래 가운데에, 붙어 있는 막대 위에 겹쳐 5초 떴다가 사라지고 내용을 밀지 않습니다. mouse로 가리키거나 탭이 뒤에 있으면 시간이 멈추고, 누르면 바로 사라집니다. 하나만 보이고
  다음 것이 앞 것을 대신합니다. 화면을 옮겨도 남은 시간만큼 따라가고, 새로고침에는 뜨지 않으며, 로그아웃하거나 회원이 바뀌면 바로 사라집니다. 화면 읽기
  프로그램에는 `role="status"` 한 줄로 한 번 알립니다. root layout의 `src/done/DoneWatch.tsx`가 한 번 그립니다.
- 알약에는 회원이 방금 한 일만 적고 마침표를 두지 않습니다. 놓치면 다음에 할 일을 모르게 되는 말은 화면에 남기고 `sayDone`의 둘째 인자로도 넘겨 화면 읽기
  프로그램이 이어 듣게 합니다. 누른 단추나 줄이 사라졌으면 초점은 `@/screens/ui/frame`의 `TitleFocus`로 화면 제목에 둡니다.
- 알리는 자리가 모양을 정합니다(Owner 2026-12-31). 본문을 대신하면 가운데 큰 그림, 누른 일이 실패했거나 막혔으면 그 단추 바로 위의 바탕 없는 글(`ResultNote`), 본문 곁에서
  계속 알리면 상자입니다. 로그인 뒤 핵심 화면(`/main`)만 아직 따르지 않습니다.
- 단추 곁의 글: 아이콘, 색 제목, 회색 설명이고 `alert`로 읽힙니다. 막는 때가 정해져 있으면 그동안 단추를 끄고, 때가 지나면 글을 거두고 단추를 켭니다.
  거둔 글에 초점이 있었으면 단추로 옮깁니다(`ui/form/focus.ts`의 `useFocusAfterResult`).
  누른 곳이 목록의 줄이면 글은 그 줄 아래에 섭니다(차단 해제, 기기 로그아웃). 휴대폰 화면 아래에 선 단추면 `BottomAction`의 `note`로 넘겨 그 단추 위에 함께 뜨게 합니다.
- 제목에는 마침표를 두지 않습니다. 단추 곁의 글, 가운데 그림, 상자가 모두 같습니다(Owner 2026-12-31). `resultTitles.test.ts`가 지킵니다.
  제목 없이 혼자 서는 짧은 글, 빈 칸의 흐린 글, 연결 알림도 같습니다. 제목 아래 설명, 입력 오류, 입력 칸 아래 도움말은 문장이라 마침표를 둡니다.
- 상자: 테두리 없이 옅은 바탕만 씁니다. 뜻은 색과 함께 종류마다 다른 그림으로 전합니다. 누를 것은 상자 밖에 둡니다.
- 빈 화면: 가운데에 그림, 한 줄, 설명, 회색 단추를 둡니다. 그림은 공지가 확성기, 알림이 종, 내 문의가 봉투, 찾기가 돋보기,
  바꿀 수 없는 값이 자물쇠, 신고·제재 기록이 방패, 차단한 회원이 막힌 말풍선, 없는 공지·문의·기록이 빈 문서이고 나머지는 빈 상자입니다.
  PC에서 목록과 상세가 나란한 화면(내 문의, 신고·제재 기록)도 목록을 대신하는 그림과 기다리는 원은 page 본문의 가운데입니다(Owner 2026-12-31). 못 불러온 화면도 같습니다.
- 못 불러온 화면: 본문에 보일 것이 하나도 없으면 빠진 플러그 그림과 작은 파란 단추를, 본문에 무엇이든 남아 있으면(앞 값, 줄 이름, 메뉴 줄, 더 보기 위의 목록) 그 위 상자를
  씁니다. PC에서 늘 남는 왼쪽 메뉴는 세지 않습니다. `LoadStatus`는 앞 값이 있는지 스스로 알고, 값 없이도 줄 이름이 남는 화면은 `rowsStand`를 줍니다.
- 주 행동 곁의 단추는 모두 선 없는 회색 면입니다(`secondaryButton`·`tallQuietButton`). 글 위에 떠 있는 '새 답변 보기'만 회색 말풍선에 묻히지 않게
  알약과 같은 바탕과 그림자를 씁니다.

## 다시 연 화면

한 번 읽은 화면은 다시 열 때 첫 그림부터 앞에 읽은 값을 보이고, 접속 확인과 읽기는 뒤에서 처음처럼 합니다
([fe.state.last-value-first](../../../../docs/architecture/decisions/fe.md#festatelast-value-first)). 빈 상자도 막대도 0.2초 바뀜도 없습니다.
`usePageRead`가 하고, 화면은 무엇을 기억할지만 `keep`으로 고릅니다. 빠뜨리면 type 오류입니다.

| `keep`                    | 언제                                                                   | 새로 읽지 못하면                                                  |
| ------------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `{ name }`                | 대부분의 회원 값. 잠깐 옛 값이 보여도 회원이 잘못 판단하지 않는 것     | 앞 값을 두고 그 위에 실패 안내. 다시 불러오기가 성공하면 사라짐   |
| `{ name, everyone }`      | 누구에게나 같은 값(공지, 자주 묻는 질문). 로그아웃해도 남음            | `{ name }`과 같음                                                 |
| `{ name, dropOnFailure }` | 보안에 쓰는 값(접속 기기, 복구 이메일)                                 | 앞 값을 지우고 실패만 보임. 서비스가 답하지 않은 동안에는 읽는 중 |
| `{ name, unless }`        | 읽은 뒤에야 기억하면 안 되는 것을 아는 값(문의 가운데 이의)            | 기억한 값이면 `{ name }`과 같음. 기억하지 않은 값이면 실패만 보임 |
| `'never'`                 | 옛 값이 잠깐만 보여도 안 되는 것(이용 제한, 조치 상세, 이의 대상 기록) | 실패만 보임                                                       |

- 이름: 같은 값을 읽는 화면은 같은 이름을 씁니다(내 정보 화면들은 `member` 하나). 기록 하나를 읽으면 id를, 조건이 있으면 조건을 이름에 넣습니다. 둘
  넘는 화면이 함께 읽는 값은 기능 디렉터리의 `keptReads.ts`처럼 한 곳에 둡니다.
- 기억하지 않는 것: 쓰던 글, 인증 code, 비밀번호, 펼친 목록의 다음 쪽, 스크롤 자리.
- 지우기: 화면이 하지 않습니다. 언제 지우는지는 [인증 정책](../../../../docs/policies/authentication.md) `AU-R76`이고, 접속 확인과 로그인을 바꾸는 요청의
  공통 자리가 [`auth/pageMemory.ts`](../auth/pageMemory.ts)로 지웁니다. 읽은 값을 module 변수나 browser 저장소에 따로 두지 않습니다.
- 접속 확인보다 먼저 눌린 단추: 앞 값이 보이는 동안에도 누를 수 있고, `signedInRequest`와 `accountApi`가 확인이 끝난 뒤에 보냅니다. 다른 회원이거나 로그인이
  끝났으면 보내지 않습니다. 누구나 읽는 것만 `besideCheck`로 기다리지 않습니다.
- 바뀐 값: 저장이 끝나면 `usePageRead`의 `change`로 고칩니다. 기억한 값도 함께 바뀌고, 그 전에 나간 읽기의 답은 버리고 다시 읽습니다. 실패 안내가 떠 있었으면
  화면 뒤에서 다시 읽어, 성공하면 안내가 사라지고 실패하면 남습니다. 다음 쪽처럼 기억하지 않을 것은 `extend`로 더합니다. 이 화면이 스스로 읽은 값이
  꼭 있어야 하는 일(다음 쪽의 cursor)은 `latest`를 기다립니다.
- 실패 안내: `LoadStatus`의 `status`에 `phaseOf(읽기 상태)`를 넘깁니다. 앞 값 위에서 다시 불러오는 동안(`retrying`)에도 안내는 그대로 있고, 0.5초를
  넘기면 옅어지며 화면 읽기 프로그램에 읽는 중을 알립니다. 그동안 단추는 다시 눌리지 않고, 또 실패하면 안내를 새로 읽습니다.
- 앞 값이 새 값으로 바뀌는 것은 회원이 한 일이 아닙니다. 초점과 스크롤을 옮기지 않습니다. '더 보기' 뒤의 초점은 `@/screens/ui/list`의
  `useNextRowFocus`가 누른 때만 옮깁니다. 실패 안내가 있던 앞 값이 로그인이 바뀌어 지워지면 읽지 못한 화면과 다시 불러오기가 남습니다.
- 지키는 검사: `src/auth/reopenedPages.test.tsx`가 `*PageClient.tsx`를 source에서 모두 찾아, 다시 열 때 첫 그림에 값이 있는지 또는 읽는 값이 없는 까닭이
  적혔는지 봅니다. 새 화면은 그 표에 더합니다. 새로 읽지 못했을 때와 다시 불러오는 동안
  안내와 앞 값이 함께 남는지도 그 표의 화면마다 봅니다. 지우는 때, 다른 회원에게 보이지 않는 것, 확인 전의 누름도 이 test가 봅니다. `usePageRead`를 거치지 않고
  `afterSkeleton`을 쓰는 읽기는 기억을 쓰거나 그 까닭을 적습니다. 장면마다 빈 자리가 없는 것은 `e2e/reopened-pages.spec.ts`가 봅니다.

## 목록과 상세

내 문의와 신고·제재 기록은 1024px부터 목록과 고른 것을 나란히 두고, 그보다 좁으면 화면 하나씩입니다(Owner 2027-01-01,
[fe.ds.list-beside-detail](../../../../docs/architecture/decisions/fe.md#fedslist-beside-detail)).

- 틀은 `@/screens/ui/nav`의 `ListDetailPage`입니다(머리와 메뉴 없이 두 칸만 쓰는 것은 `ui/frame/PanesPage.tsx`). 목록 route의 `layout`이 이 틀과 목록을 그리고, `page`는 고른 것이나 '고른 것이
  없음'(`NothingOpen`)만 그립니다. 그래서 줄을 옮겨도 목록을 다시 읽지 않고 스크롤과 더 본 줄이 남습니다.
- `open`은 주소가 연 것입니다. `talk`(대화)는 모든 폭에서 틀을 고정하고, `record`(기록)는 좁은 화면에서 화면째 움직입니다. `alone`은 목록을 읽는 중이거나 비었거나 읽지 못해 고를 것이 없을 때입니다.
- 상세는 `PaneTitle`로 제목을 두고 `TalkFrame`(대화)이나 `RecordPane`(기록)에 담습니다. 큰 화면 제목은 목록의 이름이고, 그때도 `h1`은 연 것의 제목입니다.
- 목록의 줄은 `SideRow`, 묶음은 `SideSection`입니다. 고른 줄은 회색 면과 `aria-current`로 알립니다. 상세 옆에서 읽지 못하면 `SideListStatus`가 회색 한 줄로 알리고 본문은 그대로입니다.
- 모양은 창이 아니라 `panes:`로 나눕니다. 1024px 이상이고 글자 크기에 견주어 두 칸이 들어갈 때입니다. 고정은 `holds-window`이고, 창 높이가 34rem(544px)보다 낮으면(글자를 키우면 그만큼
  더) 화면째 움직입니다. 좁은 창에서는 상세가 목록을 읽지 않습니다(`useWideWindow('lg')`).
- 안에서 움직이는 칸은 키보드로 들어갈 수 있고 이름이 있어야 합니다. Safari는 저절로 해 주지 않습니다.
- 지키는 검사: `e2e/list-detail.spec.ts`(줄을 옮길 때의 목록), `e2e/storybook/list-detail.storybook.ts`(폭별 자리, 낮은 창, 큰 글자, 키보드).

## 대화를 여는 자리

글이 차례로 쌓이는 화면(문의 상세, 나중의 채팅)은 마지막 글에서 엽니다
([fe.state.talk-opens-last](../../../../docs/architecture/decisions/fe.md#festatetalk-opens-last)).

- 틀은 `@/screens/ui/talk`의 `TalkFrame`입니다. 제목(`head`)은 위에, 쓰는 칸(`foot`)은 아래에 고정되고 그 사이의 대화 칸만 움직입니다. 낮은 창과 큰 글자에서는 화면째 움직입니다.
- 자리는 `useTalkPlace({ talk, talkRef, lastRef, topFirst })`가 정합니다. `talk`는 글을 읽은 뒤의 id이고 읽는 동안은 `null`입니다. `lastRef`는 마지막 글, `topFirst`는 맨 위에 먼저 읽을 것이
  있는지입니다. 처음 자리는 글이 처음 놓일 때의 `topFirst`로 한 번만 정합니다. 그 뒤에 맨 위의 것이 없어져도 스크롤하지 않습니다.
- 열어 둔 사이 온 글은, 끝(48px 안)을 보고 있으면 따라 보이고 위를 읽고 있으면 옮기지 않습니다. 위를 읽는 회원에게 새 글을 알리는 단추는 화면이 `over`에 둡니다. 대화 칸보다 긴 글은 첫 줄부터 보입니다.
  끝을 보고 있으면 창이나 내용의 높이가 바뀌어도 끝에 두고, 마지막 글 아래의 단추와 안내까지 모두 맨 위에서 보이게 되면 맨 위로 갑니다.
- 휴대전화의 자판은 화면 위를 덮고 보이는 높이만 줄입니다. 글을 쓰는 동안 틀은 보이는 높이에 맞춰 서서 제목, 마지막 글, 쓰는 칸이 함께 보입니다(`ui/frame/useKeyboardRoom.ts`). 그 높이가
  34rem보다 낮으면 상단 막대와 위 경로가 자리를 내줍니다. 그때 함께 빠질 것은 화면이 `group-data-low/page:hidden`으로 정합니다. 자판은 browser test에 없어 보이는 창의 값을 바꿔 흉내 냅니다.
  이 동작을 고치면 iOS 시뮬레이터의 Safari로도 봅니다.
- 글에는 `scroll-mt-*`로 자기 위 여백만 둡니다. 화면째 움직일 때 위에 붙는 막대의 높이는 page의 `scroll-padding`이 비워 둡니다([회원 머리](#회원-머리)).
- 지키는 검사: `e2e/inquiry-opening.spec.ts`(실제 이동, 다시 열기, 바뀌는 장면), `e2e/storybook/inquiry-thread.storybook.ts`(폭별 자리와 예외),
  `e2e/storybook/list-detail.storybook.ts`(고정한 틀, 새 글을 따라가는 때).

## 연결이 느리거나 끊길 때

서비스가 답하지 않은 확인과 읽기는 실패가 아닙니다. 화면은 보이던 값이나 막대를 그대로 두고, 뒤에서 답을 받을 때까지 다시 합니다
([fe.state.quiet-retry](../../../../docs/architecture/decisions/fe.md#festatequiet-retry), [인증 정책](../../../../docs/policies/authentication.md) `AU-R54`).

- 화면이 할 일은 없습니다. 읽기는 `usePageRead`로 하고, 회원이 누구인지는 `useAuthSession`으로 묻습니다. 그 둘이 아닌 자리의 읽기는 `connection/readUntilReached.ts`를 씁니다.
  다시 하는 loop나 안내를 화면이 따로 만들지 않습니다.
- 두 읽기로 상자 하나를 채우는 화면은, 덧붙는 값의 읽기가 답을 받지 못하면(`usePageRead`의 `unanswered`) 그 값만 빼고 먼저 보이고 답이 오면 채웁니다. 읽지 못한 값
  하나가 이미 읽은 값을 가리지 않습니다.
- 안내는 root layout의 `connection/ConnectionWatch.tsx` 하나입니다. 5초를 넘기면 화면 아래에 뜨고, 30초를 넘기면 '다시 시도' 단추가 생기고, 연결되면 사라집니다. 문구는
  `@/screens/ui/model/connectionCopy`, 모양은 `@/screens/ui/connection`에 있습니다.
- 안내는 화면을 밀지 않고 위에 뜹니다. 아래에 꼭 보여야 하는 줄(독립 운영 고지와 약관 link)이 있는 화면은 그 줄에 `data-notice-floor`를 걸면, 자리가 있을 때 안내가 그 위에 섭니다.
  그 줄 바로 위에 단추가 붙어 있는 화면은 단추를 싼 상자에 `data-notice-over`를 걸면 단추 위의 빈자리에 섭니다.
  그 밖에는 page 끝에 여백이 생겨 마지막 줄을 안내 위로 올려 볼 수 있습니다. 그림 위에 뜬 판은 `data-notice-column`을 걸어 그 판 가운데에 둡니다.
  휴대전화에서 화면 아래에 선 단추(`ui/frame`의 `BottomAction`)가 있으면 안내는 그 단추 위에 섭니다.
  종이 여는 알림 창처럼 화면 아래 끝까지 닿을 수 있는 떠 있는 창은 안내(`z-50`)보다 위(`z-60`)에 둡니다. 그 창을 품은 막대도 `z-60`입니다.
- 서비스가 거부한 답(권한, 없는 기록, 서버 오류)은 다시 묻지 않습니다. 화면의 실패 안내와 다시 불러오기가 받습니다.
- 저장·보내기·탈퇴처럼 바꾸는 요청은 저절로 다시 보내지 않습니다. 적은 글을 남기고 누른 자리에서 실패를 알립니다.
- 지키는 검사: `connection/connection.imports.test.ts`가 안내가 layout 한 곳뿐이고 다시 하는 loop를 쓰는 자리가 정해진 곳뿐인지 봅니다. 다시 하기를
  거치지 않는 읽기도 그 test의 목록과 같아야 하고, 새 줄에는 그래도 되는 까닭을 적습니다. 화면이 그대로 이어지는지와 안내가 알림 창을 가리지 않는지는
  `e2e/unsteady-connection.spec.ts`가 봅니다.

## 그림

처음 보이는 자리의 그림은 글자와 같은 장면에 나와야 합니다([fe.ds.picture-with-words](../../../../docs/architecture/decisions/fe.md#fedspicture-with-words)). 한
장면 늦으면 첫 방문과 새로고침마다 깜빡입니다.

- 큰 그림: `<img>`에 `decoding="sync"`와 `fetchPriority="high"`를 줍니다. `next/image`의 `Image`는 기본이 `async`라 저장된 그림도 한 장면 늦으므로,
  `getImageProps`로 주소를 얻어 직접 그립니다. 큰 그림 하나로 끝나는 화면은 `ui/frame/PictureStage`가 하고, 오류 화면은 파일 주소를
  그대로 넘깁니다.
- 어떤 폭에서만 보이는 그림: `<picture>`의 `<source media>`에만 주소를 두고 `<img>`에는 빈 그림을 둡니다. 보이지 않는 폭에서 받지 않습니다(`auth/components/ArtPanel`).
  같은 그림이 화면마다 다른 폭으로 서면 `sizes`에 그 폭을 적어 맞는 크기를 받습니다.
- 글 옆의 작은 그림(알림 줄의 종류 그림): 보이는 크기의 세 배를 넘는 webp 파일을 `<img>`에 바로 주고 `decoding="sync"`를 줍니다. 몇 KB라 크기를 고르는 `next/image`가
  줄일 것이 없습니다. 자리와 바탕색을 그림 없이도 그려, 늦게 와도 글이 움직이지 않습니다.
- 빈 화면·못 불러온 화면·알약의 그림(`ui/feedback/art`의 11개): Codex CLI의 그림 생성으로 이 서비스에 맞게 새로 만들고 흰 바탕을 지운 240px webp입니다(종·봉투
  2026-12-28, 자물쇠·방패·막힌 말풍선·빈 문서 2026-12-31, 나머지 2026-12-29). 84px이나 92px로 `decoding="sync"`를 주어 글과 함께 그립니다. 이름은 `ui/feedback/pictures.ts`가 갖습니다.
- 스크롤해야 보이는 그림은 `next/image` 기본대로 둡니다.
- 로고: 곰은 전역 style의 `brand-mark`(어두운 면은 `brand-mark-on-dark`)이고 `BrandLogo`가 씁니다. 그림 위에 놓이는 로고는 `tone="picture"`로 글자까지 모두 흰색입니다(Owner 2026-12-30). 화면이 로고 파일을 따로 읽지 않습니다. `ui/brand/art`의 원본을
  바꾸면 `apps/web`에서 `node scripts/build-brand-mark.mjs`로 style을 다시 만듭니다. `src/styles/brandMark.test.ts`가 원본과 견줍니다.
- 확인: 화면 배율 2로 봅니다. 배율 1에서는 거의 드러나지 않습니다.

### 살아 있는 그림

랜딩과 인증 화면의 그림은 `@/screens/ui/livingPicture` 하나로 움직입니다([fe.ds.living-picture](../../../../docs/architecture/decisions/fe.md#fedsliving-picture)). 화면은
어느 그림이고 언제 무엇이 달라지는지만 정합니다.

- 멈춘 `<img>`가 먼저 서고, 그 위에 겹친 canvas가 첫 장면을 그린 뒤 나타납니다. 그리는 code(`livingScene`)는 공개 entry에 없습니다. `whenQuiet` 안에서
  `loadLivingScene`으로 받아 화면의 script를 늘리지 않습니다.
- 멈춘 그림만으로도 화면이 온전해야 합니다. WebGL이 없는 기기와 motion 줄이기에서 보이는 것이 그 화면입니다.
- 등불·눈·김의 자리는 원본 그림의 화소 좌표(`SceneLayout`)입니다. 그림을 바꾸면 다시 잽니다. 그림에 없는 것은 `nowhere`입니다.
- 계속 움직이는 그림이 있는 화면에는 멈춤 버튼(`PauseButton`)을 하나 둡니다. 할 일을 하러 온 화면에는 버튼을 두지 않고 `spells`로 그립니다. 한 번에
  5초를 넘지 않고 저절로 멎으며(WCAG 2.2.2), 회원이 무엇을 했을 때만 `stir()`로 다시 움직입니다(Owner 2026-12-29). 보이지 않는 그림은 `setVisible(false)`로 쉬게 합니다.

## 뒤로 가기

- 윗 화면이 있으면 제목 위 한 줄 경로(`ServicePage`의 `back={[…]}`, `ui/nav`의 `crumbs`)입니다('내 정보 › 내 프로필 ›', 모든 폭. `side`는 메뉴가 있는 1024px부터 두지 않음). 화면 이름만 넣고 회원이
  쓴 제목은 넣지 않아 한 줄을 넘지 않습니다. 이 화면의 이름은 넣지 않습니다. 바로 아래 제목이 그것입니다.
- 윗 화면이 하나로 정해지지 않으면(약관·처리방침, 공지, 알림) 제목 앞 화살표(`back`, `BackButton`)이고 방문 기록을 되돌립니다.
- 윗 화면으로 가는 link는 `UpLink`입니다. 바로 앞 기록이 그 화면이면 기록을 되돌리고, 아니면 지금 항목을 바꿉니다. 새 항목을 쌓지 않으므로
  브라우저의 뒤로 가기가 떠난 화면으로 돌아가지 않습니다(`ui/model/stepsUp.ts`). 새 탭과 키보드는 link 그대로입니다.

## Storybook과 검토

새 화면은 Storybook에서 만들고 검토합니다. story는 [Storybook story 검사](../../e2e/README.md)의 렌더·axe 대상입니다.

- 위치: 기능의 `__stories__/`. 페이지 story는 그 root, 섹션 story는 `__stories__/sections/`, 부품 story는 `__stories__/components/`에
  둡니다. `ui/` 부품 story는 `src/screens/ui/__stories__/`에 둡니다.
- title: `<기능>/Page`(전체 화면) → `<기능>/Sections/<섹션>`(페이지 순서) → `<기능>/Components/<부품>`입니다. 화면이 여럿인
  기능(auth·account)은 페이지 story를 `<기능>/Page/<화면>`으로 화면마다 둡니다. 예외 화면 기능(not-found·error)은 함께 보도록
  `Exception/Page/<화면>`으로 묶습니다(Owner 2026-12-12). token 문서·견본은 `Foundations/*`, `ui/` 부품은 `UI/<부품>`입니다.
  `.storybook/main.ts`의 `storySorts`가 Foundations → UI → 기능 → 나머지 → `Old` 순서와 기능 안 순서를 정하므로, 새 기능·섹션·`ui/`
  부품은 그 목록에 더합니다.
- tag: 모든 story 파일에 `knu-layer`(새 층 배경·글꼴. 없으면 검사가 실패)와 `autodocs`(Docs page)를 답니다. `visual`은 Linux 기준
  스크린샷을 둘 story에만 답니다.
- story는 제품 component를 import해 그립니다. story만의 복사본이나 대체 component를 두지 않습니다. 화면이 감싸는 문맥(palette, 글꼴,
  스크롤 등장)은 제품 frame component(예: `LandingFrame`)를 decorator로 씁니다. 그래야 섹션 story와 페이지가 같은 코드로 보입니다.
  `ui/` 부품은 기능 frame을 import할 수 없으므로 story 파일의 decorator가 제품 frame과 같은 `data-palette` 속성과 층 배경·본문 글꼴
  class로 문맥을 주고, 부품이 쓰이는 판(어두운 판·밝은 판·판 없음)을 모두 story로 둡니다.
- 화면을 고치는 변경은 바뀐 부품과 화면의 story, 그 설명을 함께 고치고 story가 제품과 맞는지 봅니다(Owner 2026-12-31). 아무 데서도 쓰지 않게 된 부품은
  같은 변경에서 story와 함께 지웁니다.
- 옛 화면(`/main` 아래)은 맨 뒤의 `Old` 묶음에 둡니다. 화면은 `Old/Main`, 그 화면만 쓰는 부품은 `Old/Parts`이고 story는
  [`src/main/components/__stories__`](../main/components/__stories__)에 부품마다 한 파일입니다. 파일마다 쓰는 화면과 대신 쓸 새 부품을 적습니다. 새 화면도 쓰는 부품은
  넣지 않습니다. 옛 화면이 쓰지 않게 된 부품은 그 story와 함께 지웁니다(Owner 2026-12-31).
- 고를 시안은 기본 story를 바꾸지 않는 비교 story로 보입니다. 비교안도 기본안과 같은 검사(대비, axe, motion 줄이기)를 통과한 뒤
  보입니다. 고른 뒤에는 고르지 않은 시안·story·arg·utility를 같은 변경에서 지웁니다. 시안을 여러 회차에 걸쳐 explore branch에서
  탐색했다면 이 "같은 변경"은 그 branch의 정리 commit입니다([시각 탐색 branch](../../../../docs/development/agent-workflows/visual-design/design-task-orchestration.md#시각-탐색-branch)).
- HTML로 만든 시안은 [시안을 만들고 넘기고 견주는 방법](./mockup-guide.md)을 따릅니다. 고른 뒤 story로 먼저 옮기고, 화면을 보이기 전에
  시안과 값으로 견줍니다(Owner 2026-12-30).
- 시안 코드도 처음부터 `src/screens/<기능>/` 아래에 두고 이 문서의 lint·token 규칙을 지킵니다. 그러면 고른 시안을 제품 route로
  올릴 때 구조를 다시 짜지 않습니다.
- MDX 문서는 `*.mdx` 파일이고 `.storybook/main.ts`의 stories glob에 그 경로를 더합니다. Storybook은
  `*.stories.mdx`를 index하지 못해 build가 실패합니다. MDX는 GFM 표를 그리지 않으므로(`remark-gfm` 없음) 목록으로 쓰고, 값은 옮겨
  적지 않고 견본 story를 `Canvas`로 보입니다.
- 화면을 바꾸지 않는다고 하는 변경(파일 이동·분리·이름 변경, 쓰지 않는 token 정리)은 같은 story × viewport 전체 화면 캡처의 전후
  hash가 같음을 보입니다.

## lint와 값 규칙

`apps/web/eslint.config.mjs`의 screens 블록이 `pnpm lint`·`pnpm check`·CI에서 error로 막습니다. 규칙 test는
[`apps/web/test/architecture/presentation-lint.spec.ts`](../../test/architecture/presentation-lint.spec.ts)입니다.

- 색·글자·간격·폭·radius·motion 값은 [token](../styles/tokens/README.md)에서만 가져옵니다. 문자열·template literal 안의 다음 이름은
  error입니다(test 파일 제외, token 견본 story `src/styles/tokens/**/*.stories.tsx` 포함).
  1. Tailwind 기본 색 팔레트(`slate`~`rose`와 4.2에서 더해진 `mauve`·`olive`·`mist`·`taupe`, `black`, `white`)를 쓰는 색 utility
  2. 기본 글자 크기(`text-xs`·`sm`·`base`·`lg`·`xl`·`2xl`~`9xl`)
  3. 기본 radius(`rounded`, `rounded-{xs,sm,md,lg,xl,2xl,3xl,4xl}`과 방향 변형)
  4. 기본 shadow 이름(`shadow`, `shadow-{2xs..2xl}`, `shadow-inner`, `inset-shadow-{2xs,xs,sm}`, `drop-shadow`,
     `drop-shadow-{xs..2xl}`, `text-shadow-{2xs..lg}`. 색 변형은 1번이 막습니다)
  5. 임의 값 `-[…]`과 임의 속성 `[prop:value]`(임의 variant `data-[…]:` 포함)
  6. CSS 변수 축약 `-(--…)`
  7. raw 색: hex, `rgb(`·`rgba(`·`hsl(`·`hsla(`·`oklch(`·`oklab(`·`lab(`·`lch(`·`hwb(`·`color(`
  8. 기존 `globals.css` theme 색(`background`·`foreground`·`card`·`popover`·`primary`·`secondary`·`muted`·`accent`·`destructive`·
     `border`·`input`·`ring`과 `-foreground` 변형)을 쓰는 색 utility
  9. `font-sans`·`font-serif`·`font-mono`
  10. 기본 container 이름(`3xs`~`7xl`)을 쓰는 `w`·`min-w`·`max-w`·`inline`·`min-inline`·`max-inline`·`basis`·`columns`
  11. `leading-{tight,snug,normal,relaxed,loose}`, `text-*/tight` 같은 이름 줄 간격 modifier, `ease-{in,out,in-out}`
- 허용: token utility(`bg-layer-basement`, `text-fg-muted`, `text-body`, `font-body`, `max-w-page`, `rounded-panel`,
  `ease-standard`, `focus-visible:focus-ring` …), static utility(`rounded-full`·`rounded-none`, `shadow-none`, `bg-transparent`·
  `bg-current`), spacing 배수(`p-4`, `gap-0.5`).
- 센서(test 포함 `src/screens/**` 전체): 위 import 규칙(기존 기능 디렉터리 import 금지는 test·story·`ui/test-support/` 제외),
  `eslint-plugin-jsx-a11y` recommended 규칙과 그 option error(`alt-text`는 기본 element에 `next/image`의 `Image`를 더함), 빈
  block(`no-empty`, 빈 catch 포함) error.
- 막혔거나 처리 중인 단추와 입력은 누름만 막고 커서 모양을 바꾸지 않습니다(Owner 2026-12-26). `cursor-not-allowed`·`cursor-wait`
  등은 회원 Web과 백오피스의 `src` 전체에서 error입니다([`packages/eslint-config/next.mjs`](../../../../packages/eslint-config/next.mjs)).
- `src/screens` 아래에는 `.css` 파일을 두지 않습니다. 값이 lint 밖 CSS로 숨지 않게 하려는 것이고, lint test가 파일 목록으로 확인합니다.
- 한계: 문자열을 조합해 만든 class(`` `text-${size}` ``), `style` 속성의 숫자 값, 임의 at-rule variant(`[@media(…)]:`)는 lint가
  보지 못합니다. at-rule variant는 breakpoint token으로 나타낼 수 없는 조건에만 씁니다(예: Landing 첫 화면의 세로 그림 비율
  `max-aspect-ratio:3/5`). 리뷰에서 확인합니다.

## model 경계

`src/screens/<기능>/model/**`(test 파일 제외)는 다른 renderer(native app 등)와 함께 쓸 수 있게 둔 순수 model·use-case 자리입니다.
`apps/web/eslint.config.mjs`의 model 블록이 `pnpm lint`·`pnpm check`·CI에서 error로 막습니다. 규칙 test는 위와 같은
[`apps/web/test/architecture/presentation-lint.spec.ts`](../../test/architecture/presentation-lint.spec.ts)입니다.

- import 허용 목록: 같은 `model/` 안 상대 경로, 공용 순수 module `src/screens/ui/model/`로 가는 상대 경로, `@repo/shared/**`,
  renderer 중립 type의 domain library(`@repo/<domain>-contract`·`@repo/<domain>-util`, 예: `@repo/legal-contract`·`@repo/legal-util`.
  하위 경로 없이 package 이름만. 그 이름의 project는 같은 type tag를 갖고 외부 runtime 의존이 `zod`뿐이라는 것을
  `scripts/ci/lanes/project-graph-boundary.mjs`가 검사합니다), `zod`. domain library의 다른 type(`@repo/<domain>-feature-web`·`-ui-web`·`-data-access-web` 등)과
  그 밖(Next.js·React·React DOM·React Native·Expo·Node builtin·`@/` alias·목록 밖 package)은 값 import뿐 아니라
  `import type`·inline `type`·`export … from`·`export *`·`import x = require()`도 error입니다. 기능의 공개 entry(`@/screens/<기능>`)도
  React 화면을 끌고 오므로 막힙니다. `ui/model/`도 alias(`@/screens/ui/model/…`)로는 막힙니다.
- 상대 경로: `model/` 밖으로 나가는 상대 경로(`../components/...`, 기능 root를 가리키는 `'./..'`·`'../..'`)는 error입니다. 파일 깊이별
  검사는 `model/` 아래 네 단계까지입니다. 예외는 `ui/model/`로 가는 경로입니다. `model/` 바로 아래 파일은 `'../../ui/model/…'`이고,
  한 단계 깊어질 때마다 `../`를 하나 더 씁니다. 그 경로라도 `ui/model/` 뒤에 `..`가 오거나 단계 수가 다르면 error입니다.
  디렉터리 index는 `'.'`·`'..'` 대신 `'./index'`·`'../index'`처럼 파일 경로로 씁니다(허용 목록이 `'.'`·`'..'`를 막습니다).
  `model/` 파일은 `.ts`·`.tsx`입니다. `.js`·`.mjs`는 type 정보 project 밖이라 lint가 parsing error로 실패합니다.
- 전역: `window`·`document`·`navigator`·`location`·`history`·`localStorage`·`sessionStorage`·`indexedDB`·`globalThis`·`self`·`process`는
  error입니다. 같은 이름의 지역 변수·매개변수는 통과합니다. 필요한 값은 `model/` 밖 Web 표현이 인자로 넘깁니다.
- 문법: 동적 `import()`, `import('…')` type 표현, `require()`, JSX는 error입니다.
- 위 import 규칙(Sentry 제한·기능 내부 import 금지)과 값 규칙도 `model/` 파일에 그대로 걸립니다.
- renderer 중립 package도 package마다 자기 `eslint.config.mjs`에서 같은 전역·문법 규칙과 허용 목록을 받습니다.
  `packages/shared/src/**/*.ts`는 package 안 상대 경로, `zod`, 공유 package가 쓰는 Legal contract(`@repo/legal-contract`),
  `packages/legal/contract/src/**/*.ts`는 package 안 상대 경로와 `zod`, `packages/legal/util/src/**/*.ts`는 package 안 상대 경로,
  `@repo/legal-contract`, `zod`입니다. 규칙 test는 package마다 `test/architecture/renderer-neutral-boundary.spec.ts`이고, 그 spec이
  실제 src 전체를 lint해 `pnpm shared:test`·CI `shared` 행에서 위반을 막습니다. `pnpm shared:lint`(`pnpm lint`·`pnpm check`가
  부름)도 세 package의 src·test 전체를 lint합니다. package 밖 상대 경로는 lint가 아니라 `tsc`의 `rootDir`(TS6059)가 `.ts` 파일에서
  막고, package 밖 `.d.ts`를 가리키는 `import type`은 둘 다 통과합니다.
- 경로 소속:
  - `portable-now`: `src/screens/*/model/**`, `packages/shared/src/**/*.ts`, renderer 중립 type domain library의
    `packages/*/contract/src/**/*.ts`·`packages/*/util/src/**/*.ts`(모두 test 파일 제외)
  - `web-only`: `src/screens`의 `model/` 밖 파일과 그 밖 `apps/web/src/**`(BFF·navigation·storage·route 포함)
  - `second-consumer-candidate`: 지금 없음. 두 번째 renderer를 승인할 때 정합니다
  - `not-worth-sharing`: 기존 화면 계층 model(`apps/web/src/main/model/**`). 검사하지 않습니다
- 한계: 이 검사는 선언한 범위에서 정한 import·전역·문법을 막을 뿐이고, React Native에서 동작함을 보장하지 않습니다. 목록 밖 전역
  (`matchMedia`·`getComputedStyle` 같은 이름), type 위치의 DOM 참조(`HTMLElement`·`MouseEvent` 같은 type 이름, `typeof window`),
  문자열로 만든 경로, 상대 경로 중간의 `..`, `model/` 아래 네 단계보다 깊은 파일의 `model/` 밖 상대 경로, `import.meta`,
  `/// <reference …>` 지시문, `require` 별칭 호출과 `require.resolve`는 lint가 보지 못합니다.
  `URL`·`URLSearchParams`·`fetch`·timer·`console`은 막지 않습니다. 리뷰에서 확인합니다.
- 결정과 기각한 대안은 [FE 결정 기록](../../../../docs/architecture/decisions/fe.md#component-architecture)입니다. 허용 목록 밖 package가
  필요하면 그 결정을 개정합니다.

## 새 기능 디렉터리와 경로 표

새 기능 디렉터리를 처음 만드는 PR은 같은 PR에서 [`docs/policies/path-domains.json`](../../../../docs/policies/path-domains.json)에 그
디렉터리의 행을 더합니다. 도메인은 같은 기능의 기존 디렉터리 행을 기준으로 정하고(예: `src/screens/auth/**`는 `src/auth/**` 행의 도메인), 추적 파일에 맞지
않는 glob은 stale 경고가 되므로 파일과 함께 더합니다. 이 파일을 바꾸면 Owner 확인이 필요합니다
([경로 → 정책 도메인 표](../../../../docs/policies/README.md#경로--정책-도메인-표)).
