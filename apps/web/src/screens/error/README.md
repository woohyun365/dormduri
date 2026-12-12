# Error

`apps/web/src/screens/error`는 화면 하나(`src/app/error.tsx`)나 서비스 전체(`src/app/global-error.tsx`)를 불러오지 못했을 때의 화면을
소유합니다. 두 route 파일은 공개 entry `index.ts`의 `ErrorScreen`만 렌더링하고, 오류와 다시 시도 기록은 route 파일이
[`src/observability`](../../observability/operational/client-runtime.ts)로 남깁니다. 화면 계층 공통 규칙(구조, import, lint, token)은
[새 화면 계층 README](../README.md)를 따릅니다.

## 제품 책임

- 무엇이 일어났는지와 할 일(다시 시도·새로고침, 홈으로)을 한국어로 보입니다. 입력한 내용과 오류 정보(메시지·digest)는 화면에
  보이지 않습니다.
- 화면이 열리면 제목으로 focus를 옮겨 화면 낭독기가 거기서 시작합니다. 화면 오류의 다시 시도 중에는 단추를 쉬게 하고 알립니다.
- 오류를 기록하거나 다시 시도 결과를 정하지 않습니다(route 파일과 `src/observability`의 몫).

## 화면

- 404와 같은 꼴입니다(Owner C5-HF2 예외 화면 요청 "Arrival 처럼 더 디자인을 다듬기를 원해"). 위에 로고 막대(`@/screens/ui/frame/LogoBar`), 가운데 예외 화면 그림
  카드(`@/screens/ui/frame/PictureCard`, `exceptionPicture`)의 어두운 벽 위에 제목, 한 줄 안내, 다시 시도(서비스 오류는 새로고침)와
  홈으로를 둡니다. 페이지는 OS 색 설정을 따르고 카드는 두 판 모두 dark 면이며 글꼴은 본문 글꼴입니다.
- 문구는 `model/errorCopy.ts` 상수이고 해요체입니다. 옛 복구 화면의 문장을 글자 그대로 옮겼습니다.
- 서비스 오류는 root layout 대신 보이고 그 style을 받지 않으므로(Next.js `global-error`) route 파일이 global CSS와 글꼴 변수를
  직접 불러옵니다.

## client 부품

오류 화면은 error boundary라 client component이고 그 route의 page와 함께 내려받습니다. 그래서 frame 부품은 `next/link`가 든 frame
공개 entry 대신 파일 경로로 import하고, 홈 link는 일반 `<a>`, 그림은 `getImageProps`로 그려 `next/link`·`next/image` 부품 code를
넣지 않습니다(404와 같은 이유).

## 검사

- component: `components/ErrorScreen.test.tsx`(제목 focus, 다시 시도 호출, 홈 link, 다시 시도 중, 서비스 오류, 색 판).
- route: [`src/app/error-routes.test.ts`](../../app/error-routes.test.ts)(두 route 파일은 공개 entry만 import하고 오류를 기록하며,
  서비스 오류 문서는 global CSS·글꼴을 직접 불러옴), [`src/app/error-boundaries.test.tsx`](../../app/error-boundaries.test.tsx)(오류
  정보를 보이지 않음, 다시 시도 기록).
- Storybook `Exception/Page/Route Error`·`Exception/Page/Service Error`(dark·light·auto): 렌더·axe.
