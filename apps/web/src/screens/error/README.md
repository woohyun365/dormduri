# Error

`apps/web/src/screens/error`는 화면 하나(`src/app/error.tsx`)나 서비스 전체(`src/app/global-error.tsx`)를 불러오지 못했을 때의 화면을
소유합니다. 두 route 파일은 공개 entry `index.ts`의 `ErrorScreen`만 렌더링하고, 오류와 새로고침 기록은 route 파일이
[`src/observability`](../../observability/operational/client-runtime.ts)로 남깁니다. 화면 계층 공통 규칙(구조, import, lint, token)은
[새 화면 계층 README](../README.md)를 따릅니다.

## 제품 책임

- 무엇이 일어났는지와 할 일(새로고침)을 한국어로 보입니다. 오류 정보(메시지·digest)는 화면에 보이지 않습니다.
- 할 일은 두 화면 모두 새로고침 하나입니다(Owner 2026-12-12 "'새로고침' 하나"). Next의 `reset`은 그 화면만 client에서 다시 그려 server에서 난
  오류나 새 배포 뒤 옛 code 조각 오류를 풀지 못하므로, route 파일이 page 전체를 다시 받습니다(`components/reloadPage.ts`). 끌어
  새로고침이 없는 곳(홈 화면 앱, 일부 앱 안 브라우저, PC)과 키보드·화면 낭독기 사용을 위해 단추로 둡니다. 홈은 위 로고 link입니다.
- 화면이 열리면 제목으로 focus를 옮겨 화면 낭독기가 거기서 시작합니다. 새로고침을 누르면 단추를 쉬게 하고 아이콘을 돌리며 알립니다.
- 오류를 기록하거나 새로고침 결과를 정하지 않습니다(route 파일과 `src/observability`의 몫).

## 화면

- 없는 주소의 화면과 같은 모양입니다(Owner 2026-12-30, 2026-12-12의 그림 카드를 바꿈). 위에 로고
  막대(`@/screens/ui/frame/LogoBar`), 그 아래 카드 없는 큰 그림(`@/screens/ui/frame/PictureStage`)에 입주 날 새벽 그림을
  두고, 제목, 한 줄 안내, 새로고침 단추가 이어집니다. 세로 자리도 그 부품이 정합니다. 페이지는 OS 색 설정을 따르고 그림 자리만 두 판 모두 dark이며 글꼴은 본문
  글꼴입니다.
- root는 404와 같이 [화면 root와 큰 창](../README.md#화면-root와-큰-창)을 따릅니다. 높이는 `min-h-svh`이고, page 밖은 root의
  `::before` 고정 층(`@/screens/ui/frame/pageBackdrop`)이 root 배경으로 칠합니다. 모든 page와 함께 내려받는 code를 늘리지 않게
  `DocumentBackground`를 쓰지 않습니다.
- 새로고침 단추는 돌아가는 화살표 아이콘을 앞에 둔 `pictureStageAction`입니다(Owner 2026-12-30, 2026-12-12의 알약 모양을 바꿈). 누르면
  아이콘이 돕니다(움직임 줄이기 설정이면 돌지 않음). 회전 시간이 token 밖인 이유는
  [Motion 문서](../../styles/tokens/__stories__/Motion.mdx)에 있습니다.
- 문구는 `model/errorCopy.ts` 상수이고 해요체입니다. 두 화면은 제목만 다르고 안내는 같은 한 줄입니다(Owner 2026-12-30.
  입력한 내용·오류 정보를 보이지 않는다는 문장은 Owner 2026-12-12에 뺐습니다).
- 서비스 오류는 root layout 대신 보이고 그 style을 받지 않으므로(Next.js `global-error`) route 파일이 global CSS와 글꼴 변수를
  직접 불러옵니다.

## client 부품

오류 화면은 error boundary라 client component이고, 두 route 파일의 code가 저마다 이 화면을 담아 모든 page의 첫 방문과 함께
내려받습니다. 그래서 `next/link`와 `next/image`(`getImageProps` 포함)를 import하지 않습니다(route test가 지킴). frame 부품은
`next/link`가 든 frame 공개 entry 대신 파일 경로로 import하고, 로고의 홈 link는 일반 `<a>`이고, 그림은
이미지 파일 주소를 그대로 넘깁니다. 로고의 곰은 전역 style 안에 있어 따로 받지 않습니다. 그림 변환 server에 기대지 않으므로 서비스가 흔들릴 때도 그림이 나옵니다. 404는 server에서 그리므로
`getImageProps`를 씁니다.

2026-12-12 측정(gzip, 랜딩 첫 방문 script, 이 화면을 두기 전과 비교): `getImageProps`로 그리면 +12.6KB, 파일 주소로 그리면 +5.0KB.
그림 카드를 큰 그림으로 바꾼 앞뒤(2026-12-31, gzip, 없는 주소의 첫 방문): script +86B, style +29B. 이 화면에 부품을 더하려면 모든 page의
내려받는 양을 먼저 잽니다.

## 검사

- component: `components/ErrorScreen.test.tsx`(제목 focus, 단추는 새로고침 하나, 로고 홈 link, 새로고침 중, 서비스 오류, 색 판, 그림은
  파일 주소).
- route: [`src/app/error-routes.test.ts`](../../app/error-routes.test.ts)(두 route 파일은 공개 entry만 import하고 오류를 기록하며,
  서비스 오류 문서는 global CSS·글꼴을 직접 불러오고, 두 파일이 닿는 module에 `next/link`·`next/image`가 없음), [`src/app/error-boundaries.test.tsx`](../../app/error-boundaries.test.tsx)(오류
  정보를 보이지 않음, 두 화면 모두 새로고침 기록 뒤 page를 다시 받음).
- Storybook `Exception/Page/Route Error`·`Exception/Page/Service Error`(dark·light·auto): 렌더·axe, page 밖 배경 층의 계산 style
  (`apps/web/e2e/storybook/exception.storybook.ts`, dark·light), 다섯 창 크기에서 그림과 글의 세로 자리(같은 파일, light).
