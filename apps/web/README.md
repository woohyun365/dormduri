# Web App

Next.js 기반 사용자 화면입니다. Web 변경은 API 데이터베이스나 Prisma 생성물 없이도 자체 CI 게이트를 통과해야 합니다. 상세 기준은 `docs/architecture/frontend/web-infra-ci-test-config.md`를 source of truth로 봅니다.

## Local gate

루트에서 실행합니다.

```bash
pnpm web:lint
pnpm web:typecheck
pnpm web:test
pnpm web:test:coverage
pnpm web:build
pnpm web:e2e
pnpm e2e:test # optional/final-readiness: 최상위 e2e/(API·DB·백오피스와 함께)
pnpm web:storybook # optional: HomeTab visual workshop
pnpm web:storybook:build # optional: HomeTab Storybook static build
pnpm web:check
```

- `web:lint`: Web ESLint 규칙과 Next.js lint 구성을 확인합니다.
- `web:typecheck`: shared package를 빌드한 뒤 Web product/test/e2e TypeScript 타입을 각각 확인합니다.
- `web:test`: Vitest 기반 컴포넌트/훅/BFF route 테스트를 실행합니다.
- `web:test:coverage`: Vitest coverage report(`apps/web/coverage/`)를 생성합니다.
- `web:build`: shared package 빌드 후 Next.js production build를 실행합니다. build 바로 뒤에 `scripts/write-open-source-licenses.mjs`가 browser source map(과 거기 나온 stylesheet의 `@import`)에서 브라우저로 나가는 package를 뽑아 고지 파일 `.next/static/open-source-licenses.txt`(주소 `/_next/static/open-source-licenses.txt`)를 씁니다. 같은 허락 글은 한 번만, 저작권 줄은 package마다 적습니다. 서버만 쓰는 package와, 파일 안에 저작권 줄이 든 글꼴·옛 browser용 polyfill은 담지 않습니다. 라이선스 파일이나 저작권 줄이 없는 package가 나가면 build가 실패합니다. Source map은 읽은 뒤 지우고, Sentry에 올리는 build에서만 남깁니다.
- `web:e2e`: Playwright Chromium desktop/mobile project로 production-like standalone browser smoke를 실행합니다.
- `e2e:test`: 최상위 [`e2e/`](../../e2e/README.md) workspace가 local Postgres의 일회용 schema와 API·Web dev server, 백오피스를 띄워 로그인 사용자 `/main`과 법적 문서 게시·열람 흐름을 실행합니다. 기본 PR gate는 아니지만 `/main`/Home/Auth handoff를 마감할 때는 final-readiness evidence로 실행합니다.
- `web:storybook`: 로그인/DB 없이 HomeTab의 주요 시즌·매칭 UI 상태를 비교하는 visual workshop을 실행합니다.
- `web:storybook:build`: HomeTab Storybook surface가 정적으로 빌드되는지 확인합니다. API/BFF/auth/DB 통합 정합성 근거는 아닙니다.
- `web:check`: Web 전체의 lint, typecheck, test, build를 차례로 실행합니다. Push 전에는 바뀐 곳만 검사하므로 꼭 돌 필요는 없습니다([Pre-PR CI lane preflight](../../docs/development/github/branch-and-pr-strategy.md#pre-pr-ci-lane-preflight)). 최상위 `e2e/` 정적 검사 `pnpm e2e:lint`·`pnpm e2e:typecheck`는 root `pnpm lint`·`pnpm typecheck`·`pnpm check`에 들고, CI에서는 `ci.yml`의 `e2e` 행(정적 검사, 회원 흐름)과 `e2e-operations` 행(게시·운영 여정)이 plan이 고른 e2e target을 돌립니다([`e2e/README.md`](../../e2e/README.md#ci-실행)).

각 public 명령은 fresh checkout에서 단독 실행할 수 있도록 Shared build를 포함합니다. GitHub Actions는 `pnpm web:prepare`를 한 번 실행한 뒤 prepared command를 단계별로 실행해 준비 작업을 반복하지 않고 구간별 시간을 남깁니다.

| 목적                 | 로컬 public command                                       | CI prepared command                       |
| -------------------- | --------------------------------------------------------- | ----------------------------------------- |
| 준비                 | public command가 자동 수행                                | `pnpm web:prepare`                        |
| lint                 | `pnpm web:lint`                                           | `pnpm web:lint:prepared`                  |
| typecheck            | `pnpm web:typecheck`                                      | `pnpm web:typecheck:prepared`             |
| e2e lint             | `pnpm e2e:lint`                                           | `pnpm e2e:lint:prepared`                  |
| e2e typecheck        | `pnpm e2e:typecheck`                                      | `pnpm e2e:typecheck:prepared`             |
| unit                 | `pnpm web:test`                                           | `pnpm web:test:prepared`                  |
| build                | `pnpm web:build`                                          | `pnpm web:build:prepared`                 |
| browser smoke        | `pnpm web:e2e`                                            | `pnpm web:e2e:prepared`                   |
| Storybook static     | `pnpm web:storybook:build`                                | 관련 변경에서 `ci:storybook:build`        |
| Storybook story 검사 | static build 뒤 `pnpm --dir apps/web ci:storybook:visual` | 관련 변경에서 `ci:storybook:visual:shard` |

Prepared command는 CI 내부 capability다. CI의 `web` 행은 Next production build를 한 번만 만들어 정적 검사와 함께 확인하고, desktop/mobile Chromium smoke는 행 둘(`web-browser-1-of-2`, `web-browser-2-of-2`)이 `ci:e2e:shard`로 반씩 돌며 행마다 build를 먼저 합니다. 로컬에서는 나누지 않는 `ci:e2e`(`pnpm web:e2e`)를 씁니다. Storybook static build는 Storybook target을 고르는 변경에서만 추가합니다. Storybook story 검사는 같은 변경에서 화면 검사 행 셋(`web-storybook-1-of-3`~`3-of-3`)이 나눠 돌고, 행마다 Storybook을 먼저 build합니다.

Playwright browser가 로컬에 없으면 먼저 아래 명령을 실행합니다.

```bash
pnpm --dir apps/web exec playwright install chromium
```

## Public metadata and performance smoke

Landing SEO/share metadata는 `apps/web/src/app/metadata.ts`가 소유합니다. 탭 제목은 서비스 이름이 앞인 `돔두리 | 화면 이름`이고
root title template이 붙입니다(root segment인 Landing은 같은 형식을 직접 씁니다).
`NEXT_PUBLIC_APP_URL`은 canonical/robots/sitemap URL의 기준이고, `WEB_APP_URL`은 BFF가 쓰기 요청의 출처를 확인하는 기준입니다.
로컬/CI에서는 `http://localhost:3000`으로 안전하게 degrade하지만, production에는 실제 HTTPS origin을 반드시 주입합니다.
production auth cookie는 `__Host-` prefix, `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`, no `Domain` 규칙을 따릅니다.
FAQ는 검색 rich result 목적의 `FAQPage` JSON-LD를 추가하지 않습니다. 공개 도움말 품질과 canonical/Open Graph/Twitter metadata를 우선합니다.

Landing 성능 smoke는 production build 기준으로 확인합니다.

```bash
NEXT_PUBLIC_WEB_VITALS_DEBUG=1 pnpm web:build
pnpm --dir apps/web start
```

브라우저에서 `/`를 열고 console의 `[web-vital]` payload가 metric `id/name/value/rating/navigationType/attributionKeys` 수준으로만 남는지 확인합니다.
목표 budget은 LCP 2.5s 이하, INP 200ms 이하, CLS 0.1 이하입니다.
Playwright는 desktop/mobile Chromium smoke를 제공하고, trace/screenshot/video는 실패 시 artifact로 남깁니다. Lighthouse hard gate와 strict visual diff는 별도 후속 범위입니다.

## Boundary notes

- Figma에서 받은 TS/TSX 참조 소스는 app root가 아닌 `.artifacts/references/<source>/`에 둡니다.
- 이 참조 소스는 generated reference로 취급해 Git 추적과 Web lint/type 대상에서 제외합니다([Artifact 보존 규칙](../../.artifacts/README.md)).
- Monorepo CI의 Web 행은 DB를 쓰지 않으므로 API 통합 검증은 별도 API 행(`api`, API integration shard 행)이 담당합니다.
- Web Playwright smoke도 기본은 Web-only 경계입니다. Landing E2E webServer는 support API 부재를 fallback으로 검증하기 위해 local invalid `API_URL`로 실행합니다.
- 로그인 사용자 `/main` journey는 최상위 `e2e/` workspace가 API 서버와 일회용 DB schema를 함께 띄워 검증합니다. CI에서는 그 workspace 파일이나 app의 production input이 바뀐 PR에서 `e2e` 행이 정적 검사와 회원 흐름을, `e2e-operations` 행이 게시·운영 여정을 돌립니다([`e2e/README.md`](../../e2e/README.md#ci-실행)).
- HomeTab Storybook은 visual state workshop입니다. Story data는 `src/main/test-support` typed builder를 재사용할 수 있지만, production Home runtime source가 `__stories__`, `test-support`, 삭제된 `src/main/dev-only/fixtures` mock surface를 import하면 안 됩니다.
- `web:storybook:build`가 생성하는 `apps/web/storybook-static/`은 검증 산출물이므로 버전 관리하지 않습니다.
- Web-only smoke의 후속 후보는 Safari/Firefox matrix, Lighthouse hard gate, strict visual diff입니다. 이 항목들은 현재 CI `web`·`web-browser-*` 행 실패가 아니라 별도 제품/인프라 backlog로 봅니다.

## Runtime and test references

- Next production config: `apps/web/next.config.ts`
  - `agentRules: false`, `experimental.agentUpgrade: false`: `next dev`가 `apps/web/AGENTS.md`를 만들지 않습니다. 두 option은 같은 파일에 서로 다른 block을 쓰므로 둘 다 끕니다. 이 저장소의 agent 지침 원본은 root `AGENTS.md`입니다. 전에 생긴 파일은 다음 `next dev`가 Next managed block을 지우고, 그 block만 있던 파일은 파일째 지웁니다.
  - `agentUpgrade`를 끄면 Next CLI의 보안 업그레이드 알림도 나오지 않습니다. Next 보안 업데이트는 Renovate의 `[SECURITY]` PR로 받습니다.
- Runtime env parser: `apps/web/src/config/env.schema.ts`, `apps/web/src/config/env.ts`
- BFF proxy/security helper: `apps/web/src/app/api/_bff/security.ts`, `apps/web/src/app/api/_bff/forward.ts`
  - auth 밖의 쓰기는 `forward.ts`가 다른 출처의 요청을 API에 보내지 않고 403으로 거부합니다. 로컬에서 `http://localhost:3000`이 아닌 주소로 열면 그 주소를 `WEB_APP_URL`로 줘야 쓰기가 됩니다.
- Vitest config/setup: `apps/web/vitest.config.ts`, `apps/web/src/test-setup.ts`
- Playwright config/spec: `apps/web/playwright.config.ts`, `apps/web/playwright.storybook.config.ts`, `apps/web/e2e/*`, `apps/web/e2e/storybook/*`(여러 app을 잇는 흐름은 `e2e/playwright.config.ts`)
- Storybook config/spec: `apps/web/.storybook/*`, `apps/web/tsconfig.storybook.json`, `apps/web/src/main/tabs/home/__stories__/*`, `apps/web/src/styles/tokens/__stories__/*`, `apps/web/src/screens/**/*.stories.tsx`
- Web Vitals seam: `apps/web/src/observability/*`
- 방문자의 경로 신호: `apps/web/src/observability/entry/*`, `apps/web/src/app/api/entry/route.ts`([규칙](../../docs/architecture/frontend/web-observability.md#경로-신호)). 새 비로그인 화면을 더하면 `entry-source.ts`의 첫 화면 목록에도 더합니다(`entry-source.test.ts`가 확인).

## Authoring rules

- 컴포넌트 테스트는 가능한 한 `getByRole`, `getByLabelText`, accessible name 기반 query를 우선 사용합니다.
- `data-testid`는 role/name으로 표현하기 어려운 상태나 구조 검증에 한정합니다.
- 컴포넌트 테스트는 `src/test/render.tsx`의 `renderWithProviders`를 우선 사용합니다.
- BFF route 테스트는 `src/test/bff-route.ts`의 `createBffRequest`, `stubJsonFetch`, `firstFetchInput`, `firstFetchInit` helper를 우선 사용합니다.
- 인증 상태 파일은 secret에 준하는 runtime artifact로 취급해 git에 올리지 않습니다. 로그인 상태를 남기는 setup은 최상위 `e2e/`에만 있고 `e2e/playwright/.auth/`에 씁니다.
