# Web Auth Boundary

`apps/web/src/auth`는 Web 클라이언트의 auth feature boundary다.
로그인, 회원가입, 비밀번호 재설정, auth API client, auth 전용 UI/hook/model을 소유한다.
auth BFF helper는 BFF 공용 helper와 같은 층인 `apps/web/src/app/api/_bff/auth/`에 둔다.
API/NestJS auth domain, DB/session/token/SES/Redis/BackOffice 구현은 이 경계의 소유 범위가 아니다.

Migration history는 Git commit history에 남긴다.
이 README는 새 작업자가 따라야 할 **최종 auth Web boundary contract**만 설명한다.

## Final directory contract

```text
apps/web/src/auth/
  README.md
  api/                 # browser-side auth API facade
  server/              # RSC 전용 read-only session facade
  components/          # auth-only shared UI
    layout/             # state를 모르는 shared responsive frame/notice
  hooks/               # auth-only session/redirect/countdown hooks
  model/               # auth-wide policy constants/model helpers
  flows/
    login/             # login controller (page client·hook). 화면은 @/screens/auth
    account-arrival/   # 로그인 뒤 도착 화면 controller(/account). 화면은 @/screens/account
    signup/            # signup flow implementation
    password-reset/    # password reset flow implementation
  stories/             # production FlowView 기반 Auth Storybook(signup·password reset)
    fixtures/          # API를 호출하지 않는 view input fixture
    signup/
    password-reset/
```

내부 파일명은 리팩터링 과정에서 바뀔 수 있다.
안정적으로 지켜야 하는 것은 `auth/api`, `auth/components`, `auth/hooks`, `auth/model`, `auth/flows/*`의 소유권과 import boundary다.

`CAMPUS_OPTIONS`는 signup/account identity UI data이므로 [`@/screens/auth`](../screens/auth/README.md) model(`campusOptions.ts`)에 둔다. 흐름의 다른 순수 규칙도
그 model이 소유하고, `flows/**/model`에는 옛 가입·비밀번호 찾기 화면의 문구와 그 문구를 쓰는 변환만 남는다.

## Ownership

- `auth`는 Web auth UI와 account identity/session gate를 소유한다.
- `useAuthSession`은 `POST /api/auth/session/resolve`의 browser tri-state를 계정 identity로 다룬다. authenticated user는 `AuthenticatedSessionUser` 범위이며 `UserProfile`이 아니다.
- session 확인이 지연되거나 실패하면 bounded timeout 후 `unavailable`로 수렴한다. 이 상태는 logout으로 해석하거나 auth cookie를 삭제하지 않는다.
- Main과 계정 화면은 unavailable recovery를 표시하고, Login/Signup/Password Reset은 nonblocking notice와 기존 flow를 함께 제공한다.
- `auth`는 Display Identity와 Academic Identity를 signup/account setup 입력 및 account/session response 표시 범위로만 다룬다. 생성·검증의 source-of-truth는 API auth/user identity owner다.
- `UserProfile`, 생활패턴, 자기소개, 기숙사 선택, 시즌 참여 상태는 Main/profile/season read path가 소유한다.
- `/main`은 auth session gate 이후 Home dashboard/current-user read path를 Main owner가 별도로 수행한다. profile/season 데이터를 auth 성공 조건으로 합성하지 않고, 각 Main/profile/season owner가 자신의 fallback/error state를 표시한다.
- `auth/to-user-profile.ts` 같은 compatibility mapper는 두지 않는다. mock/dev profile 변환이 필요하면 profile/main owner 쪽에 둔다.

## Public/private import rule

External Web features should consume auth through a small public facade:

- `@/auth/api` for browser-side auth client calls such as login, logout, session, signup, and reset.
- `@/auth/server` for server-only, read-only session resolution. It never renews or mutates cookies.
- `@/auth/components`, `@/auth/hooks`, `@/auth/model` only for explicitly exported auth-wide UI/hook/model helpers.
- `@/auth` only if a broader facade becomes necessary.

Private implementation areas should not be deep-imported by non-auth features:

- `@/auth/server/*` (the public `@/auth/server` facade is the only external server import)
- `@/auth/flows/*/components/*`
- `@/auth/flows/*/hooks/*`
- `@/auth/flows/*/model/*`
- `@/auth/components/*` except through an auth-owned facade if one is added.

External browser consumers use public facades instead of deep private paths.
Only App Router auth route adapters (`app/api/auth/**/route.ts`) import the auth BFF, and only through the facade
`@/app/api/_bff/auth`, never a file under it; auth UI code and other routes never import it.
The shared upstream core `sendBffUpstreamRequest` (`app/api/_bff/forward.ts`) is called only by the generic forward
helper and `forwardAuthRequest`, which check the method and filter headers before it; the boundary test pins those two callers.
App Router page adapters may import their single route client entrypoint under `@/auth/flows/*/*PageClient`.
`app/api/_bff/auth/index.ts`는 route adapter가 실제 사용하는 helper만 명시적으로 export하고, boundary test가 그 이름 목록을
정확히 단언한다.
wildcard export와 route 미사용 transport type export는 허용하지 않는다.

## App Router exception

Next.js App Router entrypoints must remain under `apps/web/src/app`.
Do not move these files into `auth/`:

- `app/api/auth/<route>/route.ts`
- `app/login/page.tsx`
- `app/signup/page.tsx`
- `app/password-reset/page.tsx`
- `app/account/page.tsx`

Instead, keep route/page files thin.
Final shape should be:

```text
app/login/page.tsx -> auth/flows/login/LoginPageClient
app/signup/page.tsx -> auth/flows/signup/SignupPageClient
app/password-reset/page.tsx -> auth/flows/password-reset/PasswordResetPageClient
app/account/page.tsx -> auth/flows/account-arrival/AccountArrivalPageClient
app/api/auth/<route>/route.ts -> app/api/_bff/auth helpers + route-local schema/policy
```

Route handlers must preserve upstream status, `Retry-After`, cookie mutation, and token-like response redaction.

## Protected server reads

`@/auth/server` reads incoming cookies and verifies the access session through configured upstream
`GET /auth/session`. It returns only a safe identity/status union. It does not call renewal, clear or
set cookies, expose tokens, or turn transport/schema/timeout failures into logout. Any rejected cookie
material renders a token-free client recovery boundary; the existing response-capable auth BFF remains
the sole renewal/cleanup owner. Requests with no auth material redirect before private content.

## Removed compatibility surfaces

The final auth boundary does not keep compatibility re-export files only to preserve old import paths.
The removed surfaces and their owners (no test keeps them absent; Git history keeps the old files):

| Removed surface                           | Replacement / owner                                             |
| ----------------------------------------- | --------------------------------------------------------------- |
| `src/api/auth.ts`, `@/api/auth`           | `src/auth/api/*`, `@/auth/api`                                  |
| `src/app/api/auth/_shared.ts`             | `src/app/api/_bff/auth/*`                                       |
| `src/app/api/auth/_post-route.ts`         | `src/app/api/_bff/auth/*`                                       |
| `src/app/api/auth/_request-guard.ts`      | `src/app/api/_bff/auth/*`                                       |
| `src/components/AuthHeader.tsx`           | `src/auth/components/*`                                         |
| `src/components/auth/*`                   | `src/auth/components/*`                                         |
| `src/hooks/useCurrentUser.ts`             | `src/auth/hooks/useAuthSession.ts`                              |
| `src/hooks/useRedirectIfAuthenticated.ts` | `src/auth/hooks/*`                                              |
| `src/hooks/useCountdown.ts`               | `src/auth/hooks/useAuthCountdown.ts`                            |
| `src/constants/auth.ts`                   | `src/auth/model/*`, `@/screens/auth` (`model/campusOptions.ts`) |
| `src/login`, `@/login`                    | `src/auth/flows/login` + `app/login/page.tsx`                   |
| `src/signup`, `@/signup`                  | `src/auth/flows/signup` + `app/signup/page.tsx`                 |
| `src/password-reset`, `@/password-reset`  | `src/auth/flows/password-reset` + `app/password-reset/page.tsx` |
| `src/auth/to-user-profile.ts`             | Main/profile owner mock/dev profile mapping if needed           |
| `src/auth/hooks/useCurrentUser.ts`        | `src/auth/hooks/useAuthSession.ts` account identity only        |

If an external feature still needs auth behavior, expose that behavior through the auth public facade instead of adding a compatibility wrapper.

## Security and accessibility invariants

- Browser-visible state must not store access tokens, renewal tokens, verification codes, reset passwords, or reset secrets in local/session storage or URL history.
- BFF responses must redact token-like fields from JSON bodies and use httpOnly cookie transport for session materialization.
- Access cookie는 로그인 유지 선택과 무관하게 session cookie다. Renewal cookie만 미체크 시 session cookie, 체크 시 7일 persistent cookie로 설정한다.
- 동시 tab renewal의 stale 응답은 auth cookie를 변경하지 않는다. Browser client는 bounded delay 뒤 최신 cookie로 session resolve를 한 번만 재시도하고, 계속 stale이면 unavailable recovery로 수렴한다.
- Password reset code request and verification copy must avoid account enumeration.
- Signup payloads must not include lifestyle/profile fields owned by season profile flows.
- Redirect helpers must allow internal safe targets only.
- Auth forms and status messages should be tested through accessible role/name/text queries.
- Error/status UI should expose user-friendly copy and not raw upstream stack or provider messages.
- Field validation stays attached to its input and moves focus to that field. The result of a submit
  (network, throttle, lockout, submission failures) takes the focus when it appears: the login screen
  (`@/screens/auth` `LoginScreen`) moves it to its result box, and signup and password reset use
  `AuthActionFeedback`, which also owns their mobile scroll policy. Passive session/status information
  (`AuthFeedbackStrip`, the login screen's caution line) must not steal focus.
- A request that sets or clears the auth cookies (login, logout) first cancels a running session check
  (`useAuthSession` `cancel`): that check's late answer can renew or clear the cookies.

## Styling and layout invariants

- Auth screens follow Tailwind CSS v4 canonical class suggestions.
  Use CSS variable shorthand such as `text-(--knu-text-primary)`, `bg-(--knu-background-alt)`, and `border-(--knu-border)` instead of `text-[var(--knu-text-primary)]` style arbitrary values.
- Use scale utilities such as `lg:mt-8` or `lg:mt-32` when the intended value already exists in Tailwind's spacing scale.
  Keep bracket syntax for non-token values such as `min-h-[calc(...)]` and `lg:grid-cols-[...]`.
- Signup and password reset service-boundary notices keep their link copy as one mobile tap target with `inline-block whitespace-nowrap`, then relax to normal inline wrapping from `sm` upward.
  The login screen and the arrival screen are drawn by `@/screens/auth`·`@/screens/account` (frames H and K) and follow the screen layer's rules.
- Password reset layout keeps the right form card top-anchored while feedback grows downward.
  The desktop help panel aligns to the right-side title area and does not own account-existence truth.
- Signup, password reset은 `AuthResponsiveFrame`의 같은 `max-w-5xl` 반응형 기준을 사용한다.
  공통 frame은 flow 상태, API 호출, 문구를 소유하지 않고 header/aside/main slot만 배치한다.

## Storybook inventory

Auth Storybook은 PageClient를 복제하지 않고 production `*FlowView`에 제어 가능한 props를 주입한다.
따라서 story는 실제 레이아웃·step component를 사용하면서 router, session probe, live API 호출에는 의존하지 않는다.
로그인·도착·로그인 상태 확인 실패 화면의 story는 `@/screens/auth`·`@/screens/account`의 `Auth/Page/<화면>`·`Account/Page/<화면>`이다.

```text
Auth/
  Signup/
    Step 1 Email/
    Step 2 Legal/
    Step 3 Credentials/
    Step 4 Academic Identity/
    Step 5 Complete/
    Recovery/
  Password Reset/
    Step 1 Email/
    Step 2 Verification/
    Step 3 Password/
    Step 4 Complete/
    Session/
```

단순 문구 길이 차이는 별도 story를 만들지 않는다.
정책 상태, flow 단계, pending/error/success처럼 사용자 행동이나 CTA가 달라지는 상태만 scenario로 유지한다.

## Verification map

Focused architecture and route boundary guard:

```bash
pnpm --dir apps/web exec vitest run \
  src/auth/__tests__/auth-boundary.imports.test.ts \
  src/app/main/__tests__/main-route-boundary.test.ts
```

Auth regression suites:

```bash
pnpm --dir apps/web exec vitest run \
  src/app/api/auth/__tests__ \
  src/app/api/_bff/auth \
  src/auth/api \
  src/auth/hooks \
  src/auth/components \
  src/auth/flows/login \
  src/auth/flows/signup \
  src/auth/flows/password-reset
```

Storybook type/build:

```bash
pnpm --dir apps/web typecheck:storybook
pnpm --dir apps/web storybook:build
```

Web-only auth smoke:

```bash
pnpm --dir apps/web exec playwright test -c playwright.config.ts e2e/smoke.spec.ts
```

This smoke keeps `/login`, `/signup`, `/password-reset`, and unauthenticated `/main` redirect visible without requiring a live API/DB.
Full API-backed signup/reset journeys belong to a separate full-stack E2E lane.

Broader verification when auth boundary or route behavior changes:

```bash
pnpm --dir apps/web exec eslint src/auth src/app/api/auth src/app/api/_bff/auth src/app/login/page.tsx src/app/signup/page.tsx src/app/password-reset/page.tsx src/app/main
pnpm web:typecheck
pnpm api:typecheck
pnpm exec prettier --check --ignore-unknown apps/web/src/auth apps/web/src/app/api/auth apps/web/src/app/api/_bff/auth
git diff --check
```

## Close readiness and follow-ups

#260 can be considered close-ready when these final boundary checks pass:

- only auth route adapters import the auth BFF, through its facade, and non-auth code cannot deep-import flow internals.
- App Router entries stay thin and are the only allowed framework exceptions.
- auth session hook returns account identity only and does not synthesize Main/profile/season view models.
- Web-only smoke proves public auth route shells and unauthenticated `/main` redirect.
- BFF/security regression proves token-like redaction, cookie transport, `Retry-After`, and sensitive storage invariants.

Remaining follow-up candidates are explicitly outside this boundary cleanup:

- full API-backed signup/reset E2E with mail code seam and DB seed.
- `profileApi.getMyProfile()` non-development real endpoint implementation.
- broader visual/manual QA for auth pages.

## Source documents

- `apps/web/src/auth/api/*`
- `apps/web/src/auth/flows/login/README.md`
- `apps/web/src/auth/flows/signup/README.md`
- `apps/web/src/auth/flows/password-reset/README.md`
- `docs/policies/account.md`
- `docs/policies/authentication.md`
- `docs/policies/profile-model.md`
- `docs/policies/access-eligibility.md`
- `docs/policies/legal-basis.md`
- `docs/architecture/backend/auth/jwt-vs-opaque-session-transport-decision.md`
- `docs/architecture/backend/auth/auth-reset-timing-defense.md`
- `docs/architecture/backend/business/auth-business-failure-monitoring-strategy.md`

If README guidance and official policy conflict, official policy wins and auth README/tests should be updated in the same change.
