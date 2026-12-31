# Web Auth Boundary

`apps/web/src/auth`는 사용자 Web의 인증·계정 controller 경계다. 로그인·이메일 찾기·회원가입·비밀번호 찾기·약관 재동의·로그인 뒤
도착 화면·계정 화면(비밀번호 변경·로그인한 기기·탈퇴)의 page client와 hook, browser auth API client, server render의 session 읽기를
소유한다. 화면(view)과 문구, 단계와 전환·칸 검사·결과 변환·이동 대상 같은 순수 규칙은
[`@/screens/auth`](../screens/auth/README.md)·[`@/screens/account`](../screens/account/README.md)가 소유하고, controller는 그 공개
entry만 import해 상태를 정한 뒤 화면에 props로 넘긴다. auth BFF helper는 BFF 공용 helper와 같은 층인 `apps/web/src/app/api/_bff/auth/`에
둔다. API/NestJS auth domain, DB/session/token/메일 발송/Redis/BackOffice 구현은 이 경계의 소유 범위가 아니다.

이 README는 지금 지켜야 할 경계만 적는다. 옮겨 온 내력은 Git history에 있다.

## Final directory contract

```text
apps/web/src/auth/
  README.md
  api/                 # browser auth·계정·재동의 API client (공개 facade @/auth/api)
  server/              # RSC 전용 read-only session 읽기 (공개 facade @/auth/server)
  hooks/               # 여러 흐름이 함께 쓰는 session·page gate·redirect·대기 시간·이메일 코드·초점 hook과 page 이동
  pageMemory.ts        # 이 탭이 앞에 읽은 화면 값과 지우는 때 (AU-R76)
  model/               # session 확인 상수 (칸 검사는 화면 model: 비밀번호 확인 칸은 @/screens/ui/model/passwordConfirm)
  test-support/        # test·story 전용 인증 메일 렌더 결과 (제품 code는 import하지 않음)
  RestrictedMark.tsx   # 정지 표시 cookie를 읽어 layout의 page에 넘기는 server component
  flows/
    login/             # /login controller
    find-email/        # /find-email controller
    signup/            # /signup controller
    password-reset/    # /password-reset controller
    reconsent/         # /reconsent controller
    account-arrival/   # /account controller (로그인 뒤 도착 화면)
    account-password/  # /account/password controller
    account-devices/   # /account/devices controller
    account-delete/    # /account/delete controller
```

- 흐름 디렉터리에는 page client(`<이름>PageClient.tsx`)와 그 흐름만 쓰는 hook(`hooks/`)·단계 controller(`steps/`)를 둔다. 단계
  controller는 단계 하나의 상태와 동작을 화면 하나에 잇고, 그리는 일은 화면 계층의 view가 한다.
- 화면 부품·story·화면 전용 hook은 이 경계에 두지 않는다. 로그인·이메일 찾기·가입·비밀번호 찾기·약관 재동의 화면은
  `@/screens/auth`, 도착 화면과 계정 화면은 `@/screens/account`가 그리고 [새 화면 계층](../screens/README.md)의 규칙을 따른다. story는
  controller를 복제하지 않고 production 화면에 상태를 주입해 router·session 확인·API 호출 없이 그린다.
- 흐름의 단계와 전환도 화면 model에 있다(가입 `signupFlowReducer`, 비밀번호 찾기 `passwordResetFlowReducer`). controller hook은 그
  reducer를 돌리고 지금 시각이나 BFF 응답처럼 순수 함수 밖의 값만 넘긴다.
- 파일 이름은 바뀔 수 있다. 지킬 것은 위 디렉터리의 소유와 아래 import 규칙이다.

## Ownership

- `auth`는 인증·계정 화면의 controller와 account identity/session gate를 소유한다.
- `useAuthSession`은 `POST /api/auth/session/resolve`의 browser tri-state를 계정 identity로 다룬다. authenticated user는 `AuthenticatedSessionUser` 범위이며 `UserProfile`이 아니다.
- 재동의를 기다리는 session(AU-R156)은 로그인 응답·browser session 확인·API 403 `AUTH_RECONSENT_REQUIRED`·server render session
  read·Main bootstrap 어디서 알아도 `/reconsent?next=<돌아올 경로>`로 보낸다. 로그인한 page의 gate(`useSignedInPage`)가 이를 맡고, 그
  session에 열린 길인 탈퇴(`/account/delete`)만 gate를 지난다. 재동의 화면은 남은 동의 목록을 진실로 삼아 목록이 비면 `next`로 돌아간다.
- 로그인 cookie를 바꾸는 요청(비밀번호 변경, 로그아웃, 탈퇴)은 `duringLoginChange`로 감싼다. 끝난 로그인으로 물은 session 확인은 cookie를 지우므로, 그
  요청은 다른 호출이 시작한 확인이 끝난 뒤에 나가고, 요청이 도는 동안 401을 받은 호출은 확인하지 않고 기다렸다가 새 cookie로 다시 부른다. 화면 자신의 확인은 요청 전에
  `useAuthSession`의 `cancel`로 끊는다.
- 다시 연 화면이 먼저 보이는 앞 값(AU-R76)은 `pageMemory.ts`가 탭의 메모리에만 갖는다. 값을 읽고 고르는 일은 화면의 `usePageRead`가 하고
  ([새 화면 계층](../screens/README.md#다시-연-화면)), 지우는 일은 이 경계만 한다. session 확인의 답(`api/session-check.ts`)이 로그인이 끝남, 다른
  회원, 정지, 재동의를 말할 때와 로그인한 호출이 그렇게 거부될 때 지우고, 로그인을 바꾸는 요청(로그인, 가입, `duringLoginChange`)은 다른 탭에도 알려 함께 지운다.
- 한 탭의 session 확인은 하나다(`api/session-check.ts`). 화면(`useAuthSession`)과 401을 받은 호출이 여기에 묻고, 도는 동안 물은 쪽은 같은 답을 듣는다. 화면을 닫아도 보낸
  확인은 끊지 않고 다음 화면이 이어 듣는다. 이 탭의 로그인을 바꾸는 요청은 확인을 끊고(`cancel`), 다른 탭이 로그인을 바꾸면 도는 요청을 끊고 바로 다시 묻는다.
- 확인이 도는 동안 로그인한 호출은 확인이 끝날 때까지 기다린다. 확인이 다른 회원이나 끝난 로그인을 말하면 나가지 않는다. 회원이 누른 호출은 확인의 시도 하나가 실패하면
  더 기다리지 않고 실패로 답하고, 화면이 스스로 하는 읽기는 답을 받을 때까지 기다린다. 누구나 읽는 것(자주 묻는 질문, 공지)만 `besideCheck`로 기다리지 않는다.
- 창이나 고르는 목록이 열린 채 회원을 다른 page로 보낼 때는 그것이 쌓은 방문 기록이 되돌아간 뒤에 보낸다(`afterWindowReturn`. 확인의 답은 `useSignedInPage`가, 읽기와 요청의 거부는 `useSendAway`가 거친다). 먼저 보내면
  browser의 되돌리기가 그 이동을 취소해 빈 화면이 남는다.
- 이용이 정지된 회원의 session(AU-R164)은 같은 자리들이 `/restricted`로 보낸다. 정지가 재동의보다 먼저다. 그 session으로 여는 page는
  `@/screens/auth` `isOpenWhileRestricted` 한 곳이 정한다(정지 안내, 고객센터와 내 문의, 공지, 조치 하나의 상세). 받을 수 있다는 요청
  header는 BFF의 공통 header(`app/api/_bff/security.ts`)와 server read가 싣는다. header를 받지 않는 이전 API의 답은 지금처럼 로그인 화면의
  단추 위 글이 받는다. 화면을 열어 둔 사이 정지되면 로그인한 호출이 403 `AUTH_ACCOUNT_RESTRICTED`를 받을 때 `api/session-renewal.ts`가 알리고
  `useAuthSession`이 확인을 한 번 더 해 같은 gate를 지난다. 다른 403은 알리지 않는다. 그래서 화면은 이 거부를 따로 처리하지 않아도 된다.
  스스로 `/restricted`로 보내는 화면(비밀번호 변경, 탈퇴, 로그인한 기기, 재동의)은 그대로 둔다. 정지 중에도 열리는 새 문의 화면은 gate가
  옮기지 않으므로 스스로 보내야 한다.
- 정지 표시 cookie(AU-R164, `auth-restricted`)는 첫 화면의 틀만 고르고, 로그인 cookie가 함께 있을 때만 쓴다. 정지라고 답한 로그인과 session 확인의 BFF가 값 없는
  표시로 남기고, 정지가 아니라는 답과 로그인을 끝내는 답이 지운다. 표시의 수명은 로그인과 갱신이 정하고 그때의 갱신 cookie와 같다. 갱신 없이 정지를 처음 안 확인이
  남긴 표시는 다음 갱신까지 브라우저와 함께 끝난다. 정지 중에 열리는 `/support`는 layout이 `RestrictedMark`로 읽어 넘기고 `useAuthSession`의 `expectsRestriction`이
  이 탭의 첫 확인이 답하기 전에만 써서 처음부터 정지 틀로 그린다. 정지 중에 닫힌 알림함(`/notifications`)은 Proxy(`src/proxy.ts`)가 같은 주소에서 `/restricted`
  화면을 그리고, 그 화면의 확인이 정지라고 답하면 `/restricted`로 옮기고 아니라고 답하면 알림함을 다시 연다(`useRestrictedOnly`). 로그인이 끝났으면 표시가 없을
  때처럼 로그인 뒤 알림함으로 돌아온다. 그래서 알림함 자체는 요청을 읽지 않고 build 때 한 번 그린다. 표시만 보고 회원을 다른 page로 보내거나 자료를 읽지 않는다.
- session 확인이 답을 받지 못하면 화면에 알리지 않고 답을 받을 때까지 뒤에서 다시 한다(AU-R54, [연결이 느리거나 끊길 때](../screens/README.md#연결이-느리거나-끊길-때)). 그동안
  `useAuthSession`의 상태는 `loading`이고, logout으로 해석하거나 auth cookie를 삭제하지 않는다. Browser의 한도는 BFF의 한도보다 길고, 확인 하나가 service에 묻는 여러 요청은
  BFF의 한도 하나를 나눠 쓴다.
- session 확인과 갱신의 BFF는 로그인 cookie가 든 요청에만 로그인 cookie를 지우는 답을 보낸다. 로그아웃과 비밀번호 재설정은 끝나면 늘 지운다.
- 15분 access cookie는 session 확인만 갱신한다(AU-R16·AU-R76). 그래서 로그인한 page의 자기 읽기(기기 목록, 재동의 문서)는 session
  확인이 로그인을 말한 뒤에 시작하고(`useSignedInPage`의 `signedIn`), 계정·재동의 호출(`accountApi`·`reconsentApi`)과 다른 기능의 로그인한 호출(`signedInRequest`)이
  401을 받으면 session 확인을 한 번 거쳐 다시 부른다(`api/session-renewal.ts`). 401은 확인이 로그아웃을 말할 때만 남고, 확인이 답하지 못하면 로그인이
  아니라 요청 실패다(AU-R54).
- 확인이 끝나지 않은 동안 로그인한 화면은 보이던 것을 그대로 두고, Login/Signup/Password Reset/이메일 찾기는 흐름을 그대로 쓸 수 있다. 길어지면 모든 화면이 같은 안내 하나를
  보인다. Main만 자기 확인 실패 화면을 둔다.
- 이용 정지·영구 정지 계정의 로그인은 session을 받아 정지 안내로 간다. 이전 API가 제한 code로 거부하면 문의 주소를 보이고, 내용을 읽지
  못하면 서버 실패 문장으로 둔다(`flows/login`, `@/screens/auth` `mapLoginResponseToErrorState`).
- `auth`는 Display Identity와 Academic Identity를 signup/account setup 입력 및 account/session response 표시 범위로만 다룬다. 생성·검증의 source-of-truth는 API auth/user identity owner다.
- `UserProfile`, 생활패턴, 자기소개, 기숙사 선택, 시즌 참여 상태는 Main/profile/season read path가 소유한다.
- `/main`은 auth session gate 이후 Home dashboard/current-user read path를 Main owner가 별도로 수행한다. profile/season 데이터를 auth 성공 조건으로 합성하지 않고, 각 Main/profile/season owner가 자신의 fallback/error state를 표시한다.
- profile 변환 mapper(`toUserProfile` 같은 것)는 두지 않는다. mock/dev profile 변환이 필요하면 profile/main owner 쪽에 둔다.

## Public/private import rule

External Web features should consume auth through a small public facade:

- `@/auth/api` for browser-side auth client calls such as login, logout, session, signup, the email finding,
  and reset, and `signedInRequest` for a signed-in BFF call of another feature: the same session renewal and refusal shape as the account
  calls, with the caller's own path and response schema.
- `@/auth/server` for server-only, read-only session resolution. It never renews or mutates cookies.
- `@/auth/hooks`, `@/auth/model` only for explicitly exported auth-wide hook/model helpers.
- `@/auth` only if a broader facade becomes necessary.

Private implementation areas should not be deep-imported by non-auth features:

- `@/auth/server/*` (the public `@/auth/server` facade is the only external server import)
- `@/auth/flows/*/steps/*`
- `@/auth/flows/*/hooks/*`

External browser consumers use public facades instead of deep private paths.
The screen layer's product files (`src/screens/**` without its tests and stories) never import `@/auth`: the
controller hands them state as props (screens lint). Tests and stories, there too, may import `@/auth/test-support`,
which is for tests and stories only (see [Test support](#test-support)).
Only App Router auth route adapters (`app/api/auth/**/route.ts`) import the auth BFF, and only through the facade
`@/app/api/_bff/auth`, never a file under it; auth UI code and other routes never import it.
The shared upstream core `sendBffUpstreamRequest` (`app/api/_bff/forward.ts`) is called only by the generic forward
helper and `forwardAuthRequest`, which check the method and filter headers before it; the boundary test pins those two callers.
App Router page adapters may import their single route client entrypoint under `@/auth/flows/*/*PageClient`.
`app/api/_bff/auth/index.ts`는 route adapter가 실제 사용하는 helper만 명시적으로 export하고, boundary test가 그 이름 목록을
정확히 단언한다.
wildcard export와 route 미사용 transport type export는 허용하지 않는다.
옛 import 경로를 지키려는 compatibility re-export나 wrapper는 두지 않는다. 밖 feature가 auth 동작이 필요하면 공개 facade로 내보낸다.

## App Router exception

Next.js App Router entrypoints must remain under `apps/web/src/app`.
Do not move these files into `auth/`:

- `app/api/auth/<route>/route.ts`
- `app/login/page.tsx`
- `app/find-email/page.tsx`
- `app/signup/page.tsx`
- `app/password-reset/page.tsx`
- `app/reconsent/page.tsx`
- `app/account/page.tsx`
- `app/account/{password,devices,delete}/page.tsx`

Instead, keep route/page files thin: each auth page hands the request to its controller.

```text
app/login/page.tsx -> auth/flows/login/LoginPageClient
app/find-email/page.tsx -> auth/flows/find-email/FindEmailPageClient
app/signup/page.tsx -> auth/flows/signup/SignupPageClient
app/password-reset/page.tsx -> auth/flows/password-reset/PasswordResetPageClient
app/reconsent/page.tsx -> auth/flows/reconsent/ReconsentPageClient
app/account/page.tsx -> auth/flows/account-arrival/AccountArrivalPageClient
app/account/password/page.tsx -> auth/flows/account-password/AccountPasswordPageClient
app/account/devices/page.tsx -> auth/flows/account-devices/AccountDevicesPageClient
app/account/delete/page.tsx -> auth/flows/account-delete/AccountDeletePageClient
app/api/auth/<route>/route.ts -> app/api/_bff/auth helpers + route-local schema/policy
```

The boundary test keeps these entrypoints in place and checks each page's controller import; a new auth route adds its
pair to that list and here. Route files and controllers import the screens only through their public entries
(`src/app/auth-routes.test.ts`).
Route handlers must preserve upstream status, `Retry-After`, cookie mutation, and token-like response redaction.

## Protected server reads

`@/auth/server` reads incoming cookies and verifies the access session through configured upstream
`GET /auth/session`. It returns only a safe identity/status union. It does not call renewal, clear or
set cookies, expose tokens, or turn transport/schema/timeout failures into logout. Any rejected cookie
material renders a token-free client recovery boundary; the existing response-capable auth BFF remains
the sole renewal/cleanup owner. Requests with no auth material redirect before private content.

## Test support

`test-support/auth-mail-fixtures.ts`는 API가 렌더한 인증 메일의 결과 fixture(`apps/api/src/user/auth/mail/__fixtures__/*.json`)를 이름으로
묶어 메일 미리보기 story(`@/screens/auth`의 `Auth/Mail`)와 test에 준다. 메일은 API가 렌더해 보내므로 제품 code는 이 디렉터리를 읽지
않는다(`apps/web/eslint.config.mjs` 제한 zone, `test/architecture/auth-mail-fixtures-import-lint.spec.ts`).

- 이 파일의 이름 목록과 내용이 API fixture 디렉터리와 같은지는 `test-support/auth-mail-fixtures.test.ts`가 본다. 새 메일은 API
  fixture와 이 파일의 항목을 함께 더한다.
- fixture가 바뀌면 Web test·typecheck·lint와 Storybook target이 함께 돈다(`nx.json` `webAuthMailFixtures`). reader가 fixture를
  type 있는 module로 읽어 모양을 검사하기 때문이다.
- 제품 형식 검사 program(`tsconfig.product.json`, `next build`가 검사)은 `test-support/`를 뺀다. Web image build 단계에는
  `apps/web`과 workspace package만 있어 `apps/api` fixture가 없다. 그 program이 build context 밖 파일을 읽지 않는지는
  `test/architecture/web-image-type-program.spec.ts`가 본다.

## Security and accessibility invariants

- Browser-visible state must not store access tokens, renewal tokens, verification codes, reset passwords, or reset secrets in local/session storage or URL history.
- BFF responses must redact token-like fields from JSON bodies and use httpOnly cookie transport for session materialization.
- Access cookie는 로그인 유지 선택과 무관하게 session cookie다. Renewal cookie만 미체크 시 session cookie, 체크 시 7일 persistent cookie로 설정한다.
- 동시 tab renewal의 stale 응답은 auth cookie를 변경하지 않는다. Browser client는 bounded delay 뒤 최신 cookie로 session resolve를 한 번만 재시도하고, 계속 stale이면 답을 받지 못한 확인으로 보고 뒤에서 다시 한다(AU-R54).
- Password reset and email finding copy for the code request and verification must avoid account enumeration.
- Signup payloads must not include lifestyle/profile fields owned by season profile flows.
- Redirect helpers must allow internal safe targets only.
- Auth forms and status messages should be tested through accessible role/name/text queries.
- Error/status UI should expose user-friendly copy and not raw upstream stack or provider messages.
- Field validation stays attached to its input and moves focus to that field. The result of a submit
  (network, throttle, lockout, submission failures) takes the focus when it appears. The controller asks
  for the focus (`useFocusRequests`) and the screen moves it. Passive session/status information (the
  caution line over the form) must not steal focus.
- A request that sets or clears the auth cookies (login, signup, password reset, password change, account
  deletion, logout) first cancels a running session check (`useAuthSession` `cancel`): that check's late answer can renew or clear the cookies.
  While a logout, a password change or a withdrawal is on its way, a call refused for a restriction starts no check
  either (`api/restricted-refusal.ts` `duringLoginChange`); once it is answered the next refusal does.

## Verification map

Boundary guards (auth imports and entrypoints, route and screen entries, the test-only mail fixtures):

```bash
pnpm --dir apps/web exec vitest run \
  src/auth/__tests__/auth-boundary.imports.test.ts \
  src/app/auth-routes.test.ts \
  src/app/main/__tests__/main-route-boundary.test.ts \
  test/architecture/auth-mail-fixtures-import-lint.spec.ts
```

Controller and BFF regression suites (screens and their model are checked in their own READMEs):

```bash
pnpm --dir apps/web exec vitest run \
  src/app/api/auth/__tests__ \
  src/app/api/_bff/auth \
  src/auth
```

Web-only auth smoke:

```bash
pnpm --dir apps/web exec playwright test -c playwright.config.ts e2e/smoke.spec.ts
```

This smoke keeps `/login`, `/signup`, `/password-reset`, and unauthenticated `/main` redirect visible without requiring a live API/DB.
Full API-backed signup/reset journeys belong to a separate full-stack E2E lane.

Broader verification when auth boundary or route behavior changes:

```bash
pnpm --dir apps/web exec eslint src/auth src/app/api/auth src/app/api/_bff/auth src/app/login/page.tsx src/app/signup/page.tsx src/app/password-reset/page.tsx src/app/reconsent src/app/account src/app/main
pnpm web:typecheck
pnpm api:typecheck
pnpm exec prettier --check --ignore-unknown apps/web/src/auth apps/web/src/app/api/auth apps/web/src/app/api/_bff/auth
git diff --check
```

## Source documents

- `apps/web/src/auth/api/*`
- `apps/web/src/auth/flows/login/README.md`
- `apps/web/src/auth/flows/signup/README.md`
- `apps/web/src/auth/flows/password-reset/README.md`
- `apps/web/src/screens/auth/README.md`
- `apps/web/src/screens/account/README.md`
- `docs/policies/account.md`
- `docs/policies/authentication.md`
- `docs/policies/profile-model.md`
- `docs/policies/access-eligibility.md`
- `docs/policies/legal-basis.md`
- `docs/architecture/backend/auth/jwt-vs-opaque-session-transport-decision.md`
- `docs/architecture/backend/auth/auth-reset-timing-defense.md`
- `docs/architecture/backend/business/auth-business-failure-monitoring-strategy.md`

If README guidance and official policy conflict, official policy wins and auth README/tests should be updated in the same change.
