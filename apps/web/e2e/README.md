# Web Playwright E2E

Web Playwright는 두 lane으로 분리한다. 사용자 API·DB나 백오피스와 함께 도는 흐름(로그인 사용자 `/main`, API 게시본 열람,
Legal 게시 journey)은 최상위 [`e2e/`](../../../e2e/README.md) workspace다.

## Web-only smoke

```bash
pnpm web:e2e
```

- `apps/web/playwright.config.ts`를 사용한다.
- production-like standalone Web server를 띄우고 `API_URL=http://127.0.0.1:9`로 고정한다.
- 목적은 public route와 unauthenticated protected-route redirect를 API/DB 없이 확인하는 것이다.
- auth route smoke는 `/login`, `/find-email`, `/signup`, `/password-reset`의 shell 렌더링, 접근성 locator, public handoff link, neutral 안내 copy를 확인한다.
- API/DB가 없는 lane이므로 `POST /api/auth/session/resolve`는 Playwright route/fetch smoke seam으로 `{ status: "unauthenticated" }`를 반환하게 고정한다.
- `/privacy`·`/terms`는 API 대신 Web의 법적 문서 마지막 성공본 파일로 그린다. global setup
  (`e2e/support/legal-last-success-fixture.ts`)이 API legal seed로 만든 시행 중 두 문서를 Web 저장소 형식 그대로
  OS 임시 디렉터리에 쓰고, server는 `DORMDURI_LEGAL_LAST_SUCCESS_DIR`로 그 디렉터리를 읽는다. 판 주소는 파일이 없어
  '불러올 수 없음'이다. seed 문서는 Node 자식 과정(TypeScript type stripping)이 만든다: Playwright loader가 Legal library
  (`@repo/legal-contract`·`@repo/legal-util`)의 ES module build를 CommonJS로 읽다가 실패하기 때문이다.
  실제 이메일 인증 코드 발송, signup/reset happy path, cookie가 필요한 로그인 성공 journey는 최상위 `e2e/` 또는 별도 auth E2E에서 다룬다.

## Storybook story 검사

```bash
pnpm --dir apps/web ci:storybook:build
pnpm --dir apps/web ci:storybook:visual
```

- `apps/web/playwright.storybook.config.ts`를 사용하고 `e2e/storybook/*.storybook.ts`만 수집한다. 기본 `playwright.config.ts`는 이 접미사를 수집하지 않는다.
- Storybook static build(`storybook-static/`)를 `e2e/storybook/static-server.ts`(`node:http`)로 열고, `index.json`에서 `importPath`가 `./src/screens/`·`./src/styles/tokens/`인 story만 검사한다. 기존 story는 대상이 아니다. 대상 story는 meta `tags`에 `knu-layer`를 둬 새 layer 배경·글꼴에서 판정되게 하고, 없으면 검사가 실패한다.
- story마다 page error·console error 0과, `document.fonts.ready` 뒤 `#storybook-root`의 axe(`wcag2a`·`wcag2aa`·`wcag21a`·`wcag21aa`·`wcag22aa`) 위반 0을 본다.
- `token-values` tag story(토큰 견본)는 견본마다 browser가 계산한 값(색·글자 크기·줄 높이·굵기·폭·radius·focus 표시)을 `toMatchSnapshot`으로 `e2e/storybook/stories.storybook.ts-snapshots/<story id>.txt`와 비교하고, 제목 글꼴이 새 층 글꼴로 적재됐는지 본다. 계산값은 OS·viewport와 무관해 story마다 기준 파일 하나를 모든 platform과 두 project가 함께 쓴다(`snapshotPathTemplate`).
- `loading-layout.storybook.ts`는 불러오는 중 story와 읽은 뒤 story에 함께 보이는 글이 같은 높이에 있는지 본다. 내용이 와도 화면이 밀리지 않게 하는 검사이고, 길이를 읽기만 아는 상자 아래의 글은 목록에 적은 만큼까지만 밀릴 수 있다. 자료를 읽는 새 화면은 그 목록에 더한다.
- `large-text.storybook.ts`와 `page-text.storybook.ts`는 글자 200%를 본다. 앞의 것은 browser의 글자 설정을, 뒤의 것은 page의 글자만 키운다. 둘 다 `<기능>/Page/` story를 상태마다 하나씩(색만 다른 story는 하나로) 폭
  320·390px에서 열어 화면과 창이 옆으로 넘치지 않고 글이 화면 밖으로 나가지 않는지 본다. `page-text`는 화면마다 story 하나를 1024px에서도 보고, 비밀번호 규칙이 한 줄씩 서는지도 본다. 스크롤 막대가 화면의 자리를 차지하지 않는 휴대전화를 재므로 이 부분은 `mobile-chromium`에서만 돈다.
- story 목록은 `built-stories.ts`의 `builtStories()`로 읽는다. 로컬에서 `src`·`.storybook`의 파일이 build보다 새롭거나 story 파일이 사라졌으면 옛 화면을 재지 않도록 멈추고 다시 build하라고 알린다. CI는 바로 앞에서 build하므로 보지 않는다.
- 픽셀 스크린샷은 비교하지 않는다. 글자 가장자리 픽셀이 Chromium 판마다 달라져 Playwright를 올릴 때마다 기준 그림이 실패했다(#1249). 의도한 token 값 변경은 어느 OS에서든 `--update-snapshots`로 기준 파일을 다시 만들어 함께 commit하고, 바뀐 줄이 의도한 token인지 diff로 확인한다.
- Storybook build는 저장소의 글꼴 파일(`src/styles/fonts`)을 담는다. 그래서 이 검사는 외부 network가 필요 없고, 글꼴 파일이 build에 들지 않으면 글꼴 적재 단언이 실패한다.
- CI는 Storybook 변경(`.storybook`·story, `src/styles`·`src/screens`, token CSS를 import하는 `src/app/globals.css`와 `postcss.config.mjs`, 이 config와 `e2e/storybook`)에서 화면 검사 행 셋(`web-storybook-1-of-3`~`3-of-3`)이 `ci:storybook:visual:shard`를 나눠 실행한다. 행마다 Storybook을 먼저 build하고, 행 표가 준 `DORMDURI_WEB_STORYBOOK_SHARD`(`1/3`~`3/3`)를 Playwright `--shard`에 넘긴다. CI의 worker는 행마다 둘이다. 로컬에서는 나누지 않는 `ci:storybook:visual`을 쓴다.

## Boundary

- Web-only smoke는 PR 기본 Web 검사 후보로 가볍게 유지한다. CI에서는 `web-browser-1-of-2`·`2-of-2` 행이 `ci:e2e:shard`로 반씩 돌고, 행 표가 준
  `DORMDURI_WEB_BROWSER_SHARD`(`1/2`, `2/2`)를 Playwright `--shard`에 넘긴다. 로컬에서는 나누지 않는 `ci:e2e`를 쓴다.
- API/DB/Docker가 필요한 흐름은 최상위 `e2e/`다(CI는 plan이 고른 그 project target만 돌고, browser 실행은 e2e workspace나 app 제품 code를 바꾼 PR에서 `e2e` 행과 `e2e-operations` 행이 나눠 돈다).
- Web dev server를 띄운 뒤(최상위 `e2e/` 포함) `apps/web/next-env.d.ts`가 `.next/dev/types`로 바뀔 수 있다. 이 generated drift는 commit하지 않고 원복한다.
- Home UI state를 빠르게 시각 비교하는 용도는 Storybook/visual workshop에서 다루고, 실제 auth/API/DB 정합성은 최상위 `e2e/`가 담당한다.
- Password Reset의 controller→transaction recovery evidence는 API의 disposable-schema HTTP E2E가 소유하고, Web test(`web-unit`·`web` 행)는 BFF grant cookie와 production flow reducer/component를 검증한다. 통합 release command는 `infra/release/runbooks/components/auth/password-reset-evidence.md`를 따른다.
