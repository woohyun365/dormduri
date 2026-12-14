# Not found

`apps/web/src/screens/not-found`는 이 사이트에 없는 주소의 화면을 소유합니다. route 파일(`src/app/not-found.tsx`)은 공개 entry
`index.ts`의 `NotFoundScreen`만 렌더링합니다. 화면 계층 공통 규칙(구조, import, lint, token)은 [새 화면 계층 README](../README.md)를
따릅니다.

## 제품 책임

- 없는 주소에 한국어로 무엇이 일어났는지 알립니다. 카드에는 단추를 두지 않고 위 로고 link(홈 `/`)와 브라우저 뒤로 가기가 돌아갈
  길입니다(Owner 2026-12-12 "'홈으로', '이전 화면으로' 버튼은 없애는건 어때? 로고로 이동시키거나 직접 이동하게"). 홈은 로그인 여부와 관계없이
  `/`입니다.
- 응답 코드는 404입니다. Next가 404 응답에 `noindex`를 넣으므로 이 화면은 검색 색인에 오르지 않습니다.
- 로그인 여부를 읽지 않고, 다른 route의 `notFound()` 호출도 이 화면이 정하지 않습니다.

## 화면

- 위에 로고 막대(`@/screens/ui/frame/LogoBar`, 홈 `/` 링크), 가운데 도착 화면과 같은 그림 카드(`@/screens/ui/frame/PictureCard`)입니다.
  카드 위 액자에 Owner가 만든 입주 날 새벽 그림('Cozy Dawn Dorm Move-In' 사본 `ui/frame/art/move-in-dawn-tall.webp`)을, 그 아래
  카드 면에 제목과 문장마다 줄을 바꾼 안내를 둡니다(Owner 2026-12-12 예외 화면 요청 "Arrival 처럼 더 디자인을 다듬기를 원해", 도착 화면과 같은
  구조·그림). 페이지와 카드는 OS 색 설정을 따르고(`data-palette="auto"`, `@/screens/ui/form/authRoot`의 `paletteRootProps`) 그림
  액자만 두 판 모두 dark입니다. 글꼴은 본문 글꼴 그대로입니다(Owner 2026-12-09).
- root는 [화면 root와 큰 창](../README.md#화면-root와-큰-창)을 따릅니다. 높이는 `min-h-svh`이고, page 밖(당겨 넘긴 자리, 휴대폰
  브라우저 막대 뒤)은 root의 `::before` 고정 층(`@/screens/ui/frame/pageBackdrop`)이 root 배경으로 칠합니다. client code가 없으므로
  `DocumentBackground`를 쓰지 않습니다.
- 문구는 해요체입니다(`model/notFoundCopy.ts`, [fe.ds.copy-style](../../../../../docs/architecture/decisions/fe.md#fedscopy-style)). test는
  문구를 글자로 고정하지 않고 이 상수를 가져옵니다.

## client 부품

Next는 root `not-found` 파일이 import한 client 부품을 모든 page와 함께 내려받습니다. 그래서 이 화면은 client 부품을 두지 않습니다.
로고(`@/screens/ui/brand`)와 카드 그림은 `getImageProps`로 server에서 그려 `next/image` 부품의 client code를 이 묶음에 넣지 않습니다.
frame 부품은 `next/link`가 든 frame 공개 entry(`@/screens/ui/frame`) 대신 파일 경로로 import합니다. 로고의 홈 link도 `next/link` 대신
일반 `<a>`입니다(404에서 홈으로는 전체 load로 충분). 2026-11-17 측정(gzip, 모든 page): 처음 초안(`next/link`·`next/image` 부품·router)
`/` +8.9KB, `next/link`만 남기면 +3.9KB, 이전 화면으로 단추(`src/screens/ui/controls/BackButton.tsx`)만 남긴 구성 +0.8KB. 그 단추는
Owner 2026-12-12 결정으로 빠졌습니다. client 부품을 더하려면 모든 page의 내려받는 양을 먼저 잽니다(측정 방법은 #913 PR).

## 검사

- component `NotFoundScreen.test.tsx`: 제목, 문장마다 줄을 바꾼 안내, 카드에 link·단추 없음, 로고 홈 link, 그림 액자만 dark인 색 판.
- e2e `apps/web/e2e/not-found.spec.ts`: 404 응답, 탭 제목, 제목, `noindex`, 로고 홈 link, 카드에 link·단추 없음.
- route test `apps/web/src/app/not-found.test.ts`: route 파일이 공개 entry만 import하고 이 화면만 그림
  ([fe.comp.route-entry-import-guard](../../../../../docs/architecture/decisions/fe.md#fecomproute-entry-import-guard)).
- Storybook `Exception/Page/Not Found`(dark·light·auto, 다른 예외 화면과 함께): 렌더·axe, page 밖 배경 층의 계산 style
  (`apps/web/e2e/storybook/exception.storybook.ts`, dark·light).
