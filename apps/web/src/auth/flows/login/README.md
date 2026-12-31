# Web login

`apps/web/src/auth/flows/login`은 공개 로그인 화면의 controller다. form state, BFF login 호출, 로그인 뒤 도착 화면 handoff를
소유한다. 화면(view)과 입력 검증·결과 변환·`next` 허용 목록 같은 순수 규칙은 [`@/screens/auth`](../../../screens/auth/README.md)가
소유하고, controller는 그 공개 entry만 import한다.
세션 authority와 token family 정책은 API/Auth domain이 소유하고, Web login은 browser-visible state에 token 값을 저장하지 않는다.

## 제품 책임

- 강원대학교 이메일로 가입한 사용자가 이메일/비밀번호로 로그인할 수 있게 한다.
- invalid credential, lockout, throttle, network/server failure를 사용자에게 안전한 문구로 안내한다.
- `로그인 유지(최대 7일)`는 renewal cookie를 브라우저 종료 후에도 유지할지 선택한다. 미체크 세션도 열린 브라우저에서는 access 만료 후 renewal로 복구된다.
- 로그인 성공 직후 도착 화면(`AUTH_ARRIVAL_PATH`, `@/screens/auth`) 이동 중 상태를 표시하고, route 전환 전 중복 submit과 입력
  변경을 막는다. 허용 목록 안 `next`가 있으면 그 화면으로 간다.
- 이미 로그인된 사용자가 `/login`에 접근하면 도착 화면으로 이동한다. session 확인 중에도 로그인 화면을 그리므로 로그인하지 않은
  사람은 바로 시작할 수 있다.

- 이메일 찾기에서 '로그인하기'로 온 사람의 이메일 칸은 찾은 이메일로 채워 둔다. 탭의 메모리(`@/auth/foundLoginEmail`)에서 한 번 읽고 지우므로
  새로고침하면 빈 칸이다.

## Non-owner boundary

Login은 아래 정책과 데이터를 직접 소유하지 않는다.

- API auth session authority, lockout policy, renewal token rotation, all-session revoke
- `auth-token`, `auth-renewal-token` cookie serialization helper와 upstream token response allowlist
- 회원가입, 비밀번호 재설정, 비밀번호 변경, 메인 홈 dashboard/product state
- 계정 삭제/retention/blocked 상태의 상세 노출 정책

위 항목은 API auth policy, Web BFF shared auth helper, signup/password-reset/main feature owner가 담당한다.
Login 화면은 fail-closed 결과를 일반 사용자 문구로만 표시한다.

## Current flow

1. `app/login/page.tsx` — route metadata, Suspense boundary(fallback은 같은 로그인 화면), server route shell. fallback이 첫 server HTML이고
   그 form은 script가 붙을 때까지 입력을 받지 않는다.
2. `app/login/layout.tsx` — 인증 글꼴(`@/styles/authFont`)을 싣는다.
3. `LoginPageClient.tsx` — authenticated redirect gate, safe redirect target, router handoff, `@/screens/auth`의 `LoginScreen` wiring.
   로그인을 보내기 전에 진행 중인 session 확인을 끊는다. 늦게 온 확인 응답이 방금 받은 auth cookie를 갱신하거나 지울 수 있다.
4. `hooks/useLoginForm.ts` — form state, login submit orchestration, lockout/throttle·처리 용량 countdown(그동안 비밀번호 수정은
   시간과 안내를 지우지 않고, 이메일 수정은 계정 잠금만 푼다), redirect pending state.
   검증·결과 변환은 `@/screens/auth` model을 부른다.

## API/BFF contract

| Surface                                    | Responsibility                                                                                                           |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `apps/web/src/auth/api/*`                  | Web auth client wrapper. 429 `Retry-After`/`retryAfterSeconds`, non-JSON, safe BFF error를 UI가 처리 가능한 shape로 보존 |
| `app/api/auth/login/route.ts`              | login body schema parse, upstream `/auth/login` forward, token response allowlist, auth cookie set                       |
| `app/api/auth/session/resolve/route.ts`    | 명시적 POST bootstrap에서 access 검증, 필요 시 renewal, browser tri-state 응답을 조합                                    |
| `apps/web/src/app/api/_bff/auth/*`         | auth cookie serialize/delete, upstream token body redaction boundary                                                     |
| `auth/hooks/useRedirectIfAuthenticated.ts` | 로그인한 사람만 도착 화면으로 보내고, 확인이 답하기 전에는 흐름을 막지 않음                                              |
| `hooks/useLoginRedirectTarget.ts`          | `next` query를 `@/screens/auth`의 보호 화면 허용 목록으로 normalize                                                      |

Web login은 upstream access/renewal token을 React state, URL, log, response body에 노출하지 않는다.
BFF route가 httpOnly cookie로만 browser session transport를 materialize한다.

## Directory responsibility

| Directory / file                  | Responsibility                                                                              |
| --------------------------------- | ------------------------------------------------------------------------------------------- |
| `app/login/page.tsx`              | route metadata, Suspense fallback, `LoginPageClient` composition only                       |
| `app/login/layout.tsx`            | 인증·계정 화면 글꼴 문맥(`@/styles/authFont`)                                               |
| `LoginPageClient.tsx`             | auth redirect gate, router callback, `LoginScreen` state wiring                             |
| `hooks/useLoginForm.ts`           | submit orchestration, countdown, redirect state, controller types(submit event, login 함수) |
| `hooks/useLoginRedirectTarget.ts` | safe redirect target helper                                                                 |
| `__tests__/`, `hooks/__tests__/`  | controller·hook regression                                                                  |

화면의 문구·결과 안내·잠금 남은 시간 표시는 `@/screens/auth`(`LoginScreen`, `model/loginCopy.ts`·`model/loginResult.ts`)가
소유한다. API `error` 문자열을 그대로 렌더링하지 않고 응답 code와 `remainingSeconds`/`retryAfterSeconds`·`restriction`으로
문구를 정한다. 화면이 알지 못하는 답(점검 화면, 닫힌 경로, 모르는 code)은 서버 실패 문장이고 단추를 막지 않는다
(`hooks/__tests__/loginAnswers.test.tsx`). 일시정지·영구정지 계정의 답은 기간과 이의 주소를 보이고 단추를 막지 않는다
(`hooks/__tests__/loginAnswersRestricted.test.tsx`).

## Test interaction rule

- Browser-visible full flow는 `LoginPageClient.test.tsx`와 Playwright smoke에서 검증한다.
- 화면 상태별 단언은 `@/screens/auth`의 `components/LoginScreen.test.tsx`가 맡는다.
- fake timer/countdown이 있는 hook/page path는 timer 안정성을 우선한다.
- 단순 button action처럼 실제 interaction에 가까운 검증이 안전한 경우 `userEvent`를 사용한다.

## Verification map

```bash
pnpm --dir apps/web exec vitest run src/auth/flows/login src/screens/auth src/auth/hooks/__tests__/useRedirectIfAuthenticated.dom.test.ts
pnpm --dir apps/web exec vitest run src/app/api/auth/__tests__/login-route.test.ts src/auth/api/__tests__/auth-api.client.test.ts
pnpm --dir apps/web typecheck:product
pnpm --dir apps/web typecheck:test
pnpm --dir apps/web typecheck:storybook
pnpm --dir apps/web storybook:build
pnpm --dir apps/api exec vitest run --config ./vitest.config.unit.ts --maxWorkers=50% src/architecture
pnpm --dir apps/web exec eslint src/app/login/page.tsx src/auth/hooks/useAuthSession.ts src/auth/hooks/useRedirectIfAuthenticated.ts src/auth/flows/login src/app/main/__tests__/MainRouteShell.test.tsx src/proxy.test.ts e2e/smoke.spec.ts
pnpm api:typecheck
pnpm exec prettier --check --ignore-unknown apps/web/src/app/login/page.tsx apps/web/src/auth/hooks/useAuthSession.ts apps/web/src/auth/flows/login apps/web/e2e docs/policies/production-runtime-safety.md
pnpm --dir apps/web exec playwright test e2e/smoke.spec.ts --project=desktop-chromium
git diff --check
```

## Storybook

로그인 화면 story는 `@/screens/auth`의 `Auth/Page/Login`이다. controller를 복제하지 않고 production `LoginScreen`에 상태를
주입한다.

최상위 `e2e/`의 login UI locator를 바꾸면 아래 smoke를 추가 실행한다(준비 명령은 `e2e/README.md`).

```bash
pnpm --dir e2e exec playwright test main-home.spec.ts --project=desktop-chromium --grep "로그인 UI 입력"
```

## Operational notes

- 최상위 `e2e/` Playwright/dev server 실행 후 `apps/web/next-env.d.ts`가 `.next/dev/types` 경로로 drift될 수 있다. 생성 파일 drift는 commit하지 말고 revert한다.
- Web-only smoke는 public route와 unauthenticated `/main -> /login` redirect를 API/DB 없이 확인한다.
- 최상위 `e2e/`의 smoke는 DB/API/Web을 함께 띄워 실제 `/login` UI 입력 → BFF cookie → 도착 화면 handoff를 확인한다.
- `e2e/auth-session.spec.ts`는 remember-off access 만료 후 renewal rotation과 logout 후 unauthenticated 수렴을 검증한다.
- Browser 종료 시 session cookie 제거 자체는 jsdom/unit test로 재현하지 않는다. 자동화 테스트는 `Max-Age` 부재와 access 만료 후 renewal 복구를 검증하고, 실제 종료 동작은 browser smoke에서 확인한다.
- 여러 tab이 같은 renewal token을 동시에 사용하면 API가 모두에게 같은 새 token을 준다. 새 token이 쓰인 뒤에 닿은 요청은 stale 응답에서 cookie를 유지하고 browser session resolve를 한 번 재시도한다.
- API 관측은 login outcome, real/dummy password verify p95·in-flight, renewal outcome만 low-cardinality metric으로 남기며 운영 절차는 `docs/runbooks/auth-session.md`를 따른다.

## Source of truth

| 주제                                            | Source                                                                            |
| ----------------------------------------------- | --------------------------------------------------------------------------------- |
| Auth/session policy                             | `docs/policies/authentication.md`                                                 |
| Production deployment/session transport wording | `docs/policies/production-runtime-safety.md`                                      |
| Session transport architecture                  | `docs/architecture/backend/auth/jwt-vs-opaque-session-transport-decision.md`      |
| Auth failure response/observability             | `docs/architecture/backend/business/auth-business-failure-monitoring-strategy.md` |
| Web auth client/BFF helper                      | `apps/web/src/auth/api/*`, `apps/web/src/app/api/_bff/auth/*`                     |
| Signup structure benchmark                      | `apps/web/src/auth/flows/signup/README.md`                                        |

정책 문서와 화면 문구가 충돌하면 정책 문서를 우선하고 login copy/test를 갱신한다.
