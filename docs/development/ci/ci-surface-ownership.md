# CI surface ownership

변경 경로가 어느 표면(surface)에 속하고 어떤 CI lane을 깨우는지, 그 표면의 owner 문서가 무엇인지 정합니다. 이 문서는
현재 분류 규칙의 책임 표입니다. Product lane(`web`·`api`·`backoffice`·`shared`·`e2e`)은 Nx project graph의 affected
(`scripts/ci/lanes/affected-projects.mjs`)가 고르고, 분류기 `scripts/ci/lanes/classify-changes.mjs`의 경로 규칙은 그 밖의 lane과
project 밖 파일의 교차를 고릅니다. 아래 표의 lane은 둘을 합친 CI 선택이고, `scripts/ci/lanes/classify-changes.test.mjs`가 행마다
대표 경로로 이 tree의 project graph와 분류기를 대조합니다. 설계 결정과 job graph는
[Monorepo CI architecture](../../architecture/platform/monorepo-ci.md), 분류별 누적 측정 표본은
[Monorepo CI baseline](../../evidence/ci/monorepo-ci-baseline.md), 분류 개선의 문제·측정·결정 기록은
[CI change classification evidence](../../evidence/ci/ci-change-classification-evidence.md)가 소유합니다.

## Lane

`.github/workflows/ci.yml`은 pull request와 `main` push에서 실행됩니다. `Classify changed surfaces` job은 root만 설치한 뒤
비교 범위(PR base·head, push before·after)의 변경 경로에 분류기 규칙을 적용하고, 같은 base·head의
`nx show projects --affected`가 고른 project의 lane을 더합니다(`classifyComparison`). Project와 lane은 `web`→`web`,
`api`→`api`, `backoffice-web`·`backoffice-api`→`backoffice`, `@repo/shared`·`@repo/legal-contract`·`@repo/legal-util`→`shared`, `e2e`→`e2e`,
`infra-contract-tests`→`infra`입니다. Library project(`@repo/database`·`@repo/eslint-config`·`@repo/tsconfig`)는 lane이 없고,
Nx가 그것에 의존하는 project를 함께 고르므로 그 project의 lane이 돕니다. Nx 실행이 실패하거나 lane 목록과 library 목록
어디에도 없는 project가 나오면 전체 lane을 켭니다(fail-open, `affected_failed`). Nx는 `.gitignore`에 맞는 파일을 보지 않으므로 project
root 안에서 ignore 규칙에 맞는 tracked 파일은 project lane을 켜지 않습니다. 그런 파일은 어떤 build·test·runtime도 읽지 않는
것(`apps/web/.env.example`)만 두고 `classify-changes.test.mjs`가 그 목록을 고정합니다. Workflow는 켜진 출력의 job만 실행합니다. 모든 경우에
`Classify changed surfaces`와 `CI summary` job은 실행됩니다.
Pull request에서는 분류 출력과 무관하게 `Lifecycle gate` job(PR 본문 `Lifecycle` 절과 정책 우선·영역 기준 존재·리뷰 snapshot 검사,
[작성법](../github/collaboration.md#lifecycle-절))도 실행되고 `CI summary`가 그 결과를 판정합니다. 이 job은 분류 출력이 아니므로
아래 표에 없습니다.
변경 경로가 하나도 없으면 `repoPolicy`와 `agentWorkflow`만 켭니다.

| 출력            | 실행되는 job                                                                                                                                |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `shared`        | Shared contract gate                                                                                                                        |
| `api`           | API validation(core, integration shard 2개)                                                                                                 |
| `backoffice`    | Backoffice validation(API gate: static, unit·route 전수 표, integration, build. Web gate: static, typecheck, unit·BFF route 표, build, e2e) |
| `web`           | Web validation(static/build/browser, unit)                                                                                                  |
| `e2e`           | Cross-app e2e(최상위 `e2e/` 정적 검사, Postgres service와 app 넷을 띄운 browser 실행, project graph 방향 검사)                              |
| `storybook`     | Web validation 안의 Storybook static build와 새 story 렌더·axe·스크린샷 검사                                                                |
| `infra`         | Infrastructure validation(static, container config)                                                                                         |
| `repoPolicy`    | Repository policy gate(policy script test와 formatting 검사)                                                                                |
| `agentWorkflow` | Agent workflow gate(agent workflow test, package install 없음)                                                                              |

표의 "전체"는 아홉 출력을 모두 켜는 경우입니다.

### Policy test suite와 agent workflow lane

`scripts/ci/lanes/run-repo-policy.mjs`는 policy test를 두 suite로 나눠 실행합니다(`scripts/ci/lanes/repo-policy-test-files.mjs`).

- `agent-workflow`: `scripts/ci/agents/**`의 test에서 tree 전체 guard(`agent-guidance-boundary`)를 뺀 것. 저장소 밖 package를 import하지 않아
  Agent workflow gate는 `pnpm install` 없이 실행합니다.
- `repo-policy`: 나머지 전부와 tree 전체 guard. 이 guard는 `prettier`를 import하고 tracked 경로 전체를 읽습니다.
- 인자가 없으면(로컬 `pnpm test:repo-policy`) 두 suite를 모두 실행합니다. Test가 모든 policy test가 정확히 한 suite에 속하는지
  확인합니다.

`agentWorkflow`는 `repoPolicy`가 켜지는 모든 변경에서 켜집니다. Agent workflow test는 agent 표면과 문서·repository 지원 파일을
읽고, 이 경로들이 `repoPolicy`를 켜기 때문입니다. 그래서 agent 표면만 바꾼 PR도 역방향 test(agent 경로를 읽는 비 agent test)와
formatting 검사를 Repository policy gate에서 계속 실행합니다. 이 밖에 agent workflow test가 읽는 product 파일(분류기의
`AGENT_TEST_PRODUCT_INPUTS`, agent suite의 파일 읽기를 trace해 정함)을 바꾸면 그 product lane과 함께 `agentWorkflow`가 켜집니다.
`classify-changes.test.mjs`는 agent test 디렉터리의 파일(agent suite test, helper, fixture)이 이름으로 적거나
`docs/development` 문서가 링크한 tracked product 파일이 모두 이 목록에 있는지 확인합니다.

검사 범위 밖: agent test가 실행하는 `scripts/agents/**` 코드가 이름으로 적은 product 파일, 이름이나 링크 없이 계산된 경로(디렉터리
순회, 문자열 조합)로 읽는 product 파일. 이런 파일을 새로 읽게 하는 변경은 그 PR에서 목록을 갱신해야 하며, 빠지면 그 product
파일만 바꾼 PR이 agent workflow lane을 켜지 않습니다.

API test 파일(`apps/api/test/**`의 JS·TS 파일과 `apps/api`의 `*.spec.*`·`*.test.*`)이 읽는 API lane 밖 저장소 파일(분류기의
`API_TEST_REPOSITORY_INPUTS`)을 바꾸면 그 경로 규칙이 고르는 lane과 함께 `api`가 켜집니다. 목록은 다음 넷입니다.

- test가 저장소 경로로 적은 파일
- test가 적은 디렉터리에 파일 이름을 이어 붙여 읽는 파일
- markdown 링크를 검사하는 test가 이름으로 읽는 문서의 local 링크 대상. 그 test는 대상이 있는지와 링크한 heading이 있는지
  봅니다(예: infra 계약의 `release-evidence-information-architecture.spec.ts`)
- 통째로 읽거나 넘기는 디렉터리(`infra/deploy/**`, `infra/observability/**`). API stress harness
  (`apps/api/test/stress/docker/run-dockerized-smoke.mjs`)가 두 디렉터리를 compose project 디렉터리로 통째로 넘깁니다

`classify-changes.test.mjs`는 API test 파일의 경로 literal에서 이 읽기를 계산해 목록과 양쪽으로 대조합니다. literal의
`#fragment`와 앞의 `../`는 뗍니다. 디렉터리에 이름을 이어 붙이는 template literal(`` `dir/${name}` ``)은 그 디렉터리를 적은
것으로 봅니다. 빠진 파일과 더 읽지 않는 목록 항목이 실패입니다. test가 새 디렉터리를 적으면 그 디렉터리를
prefix(통째로 읽음)로 둘지 이어 붙여 읽는 root(test의 `JOINED_API_TEST_ROOTS`)로 둘지 정해야 통과합니다. 이어 붙인 이름은 그
파일과 그 파일을 import하는 파일의 literal에서 찾습니다. 이 검사는 repo-policy lane에서 돌기 때문에, API test 파일을 바꾸면
repo-policy lane도 켜져 새 읽기를 그 PR에서 잡습니다(Owner 2026-11-11, #788).

검사 범위 밖은 다음과 같습니다.

- 경로 literal 없이 조합한 경로(경로 조각 배열, 계산한 이름)와 디렉터리 접두 없이 `${…}`로 조합한 template literal 경로
- `/`가 없는 root 파일 이름. 지금 읽는 `.dockerignore`·`docker-compose.dev.yml`·root `package.json`은 다른 규칙과 fan-out으로
  `api`를 켭니다
- JS·TS가 아닌 API 파일과 API test가 아닌 `apps/api/src` 파일의 경로 literal
- 링크 대상 문서의 링크(한 단계만 따라감)와 디렉터리 링크 대상. 디렉터리 링크는 디렉터리가 있는지만 검사합니다
- API test가 import·실행하는 저장소 script가 읽는 파일(예: stress harness가 import하는
  `scripts/infra/compose/profile.mjs`가 읽는 `infra/compose-profiles.json`)
- test가 없어야 한다고 확인하는 경로에 새로 생기는 파일

이런 읽기를 새로 넣는 변경은 그 PR에서 목록을 갱신해야 합니다. 빠지면 그 파일만 바꾼 PR이 API lane을 켜지 않습니다.

### Infra 계약 입력

App code 없이 infra·문서·workflow·app 배포 입력만 읽는 계약 test는 infra 계약 project(`infra/contract-tests/`, Nx project
`infra-contract-tests`)에 두고 Infrastructure static gate가 실행합니다. 그 test가 읽는 infra lane 밖 저장소 파일(분류기의
`INFRA_CONTRACT_REPOSITORY_INPUTS`)을 바꾸면 그 경로 규칙과 Nx가 고르는 lane과 함께 `infra`가 켜집니다. `infra/**`는 경로
규칙이 이미 `infra`를 켜므로 목록에 두지 않습니다. 목록을 만드는 방법과 검사 범위는 위 API test 입력과 같고
(`classify-changes.test.mjs`가 같은 도출로 양쪽 대조), 통째로 읽는 디렉터리는 다음 셋입니다.

- `.github/**`: release surface 검사(`release-surface-secrets.spec.ts`)가 `git ls-files .github`의 모든 파일에 장기 access key
  할당이 없는지 보고, backup drill 검사가 workflow 디렉터리를 읽습니다. 그래서 GitHub 문서나 issue template만 바꾼 PR도
  `infra`를 켭니다
- `packages/database/prisma/migrations/**`: DB script TLS 검사가 마지막 migration을 찾습니다
- `packages/database/prisma/role-grants/**`: DB 배포 검사가 grant SQL 이름을 이어 붙여 읽습니다

## 표면 정의

- `API`: NestJS API와 개발·test seed(`apps/api/prisma/`)
- `Web`: Next.js Web과 BFF, Storybook
- `Backoffice API`: NestJS 백오피스 API(관리자 인증·권한·감사, 관리자 기록 정리 작업)
- `Backoffice Web`: Next.js 백오피스 화면과 BFF(운영자 로그인·계정·권한 요청·감사 화면)
- `Cross-app e2e`: 여러 app과 DB를 잇는 browser 흐름(최상위 `e2e/` workspace, Nx project `e2e`)
- `Packages-shared`: Web·API·백오피스 API·백오피스 Web이 함께 쓰는 contract와 schema
- `Packages-database`: API·백오피스 API가 쓰는 Prisma schema·migration·TypedSQL·grant SQL과 생성 client
- `Packages-config`: 공통 lint·TypeScript 설정 package
- `Platform`: CI workflow, container·infra 설정, infra 계약 test(`infra/contract-tests/`), infra·observability script, GitHub 저장소
  설정 파일
- `Root toolchain`: root package manifest, lockfile, Nx 설정(`nx.json`), Node 버전, 편집기 설정
- `Repository policy`: CI·Git·GitHub·dependency·artifact script, repository 문서, formatting 설정
- `Agent workflow`: coding agent 지침·adapter·script·test·fixture와 host 설정
- `Local record`: ignored 디렉터리(`.plans`, `.artifacts`)의 tracked 안내 파일

## 경로 family 표

표의 lane은 경로 규칙이 켜는 lane과 그 경로가 속한 project(와 그것에 의존하는 project)의 lane을 합친 CI 선택입니다. 상태는
세 가지입니다.

- **분류됨**: 규칙과 project graph가 표면에 맞는 lane만 켭니다.
- **의도한 fan-out**: 여러 lane에 실제로 영향을 주는 경로라 전체 lane을 켭니다. 분류기의 `isIntendedFanOut` 목록과
  같아야 하며, test가 행의 상태와 대표 경로를 이 목록과 대조합니다.
- **Nx 판정 fan-out**: product lane 밖의 lane을 모두 켜고, product lane은 Nx가 그 diff로 고르는 경로(lockfile)입니다.
  `isIntendedFanOut` 목록에 있고 경로 규칙은 product lane을 켜지 않습니다. 표의 lane은 경로 규칙이 켜는 lane입니다.

규칙에 맞지 않는 경로는 모르는 경로로 전체 lane을 켭니다(fail-open). Tracked 경로에서는 test가 이를 막으므로 표에는
fail-open 행이 없습니다. 새 경로 family는 규칙을 정한 뒤 "분류됨"으로 추가합니다.

| 경로 family                                                                                                                                                                                                                                                                                   | 표면              | 현재 lane                                                                     | 상태            | Owner                                                                                                                         | 대표 경로                                                                                                                                                                                        |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- | ----------------------------------------------------------------------------- | --------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `apps/api/**`(아래 API test 파일과 infra 계약 입력 파일 제외)(agent test 입력 파일은 `agentWorkflow`도 켬). Nx project `api`와 그것에 의존하는 `e2e`                                                                                                                                          | API               | `api`, `e2e`                                                                  | 분류됨          | `apps/api/README.md`                                                                                                          | `apps/api/README.md`                                                                                                                                                                             |
| API test 파일: `apps/api/test/**`의 JS·TS 파일, `apps/api/**`의 `*.spec.*`·`*.test.*`(repo-policy lane의 API test 입력 대조가 같은 PR에서 돎)                                                                                                                                                 | API               | `api`, `e2e`, `repoPolicy`, `agentWorkflow`                                   | 분류됨          | `apps/api/README.md`                                                                                                          | `apps/api/test/operations/platform/lightsail-secret-delivery.spec.ts`, `apps/api/src/platform/database/prisma.service.spec.ts`                                                                   |
| `apps/backoffice-api/**`(test 파일 포함. 그 test가 읽는 저장소 파일은 `packages/database/**`의 grant SQL뿐이라 이 행과 아래 database 행으로 닫힘)                                                                                                                                             | Backoffice API    | `backoffice`, `e2e`                                                           | 분류됨          | `apps/backoffice-api/README.md`                                                                                               | `apps/backoffice-api/src/main.ts`, `apps/backoffice-api/test/integration/auth-flow.integration.spec.ts`                                                                                          |
| `apps/backoffice-web/**`(test·e2e 파일 포함, 아래 e2e support·Playwright config 제외. e2e가 백오피스 API build와 `packages/database/**`의 role bootstrap·migration·grant SQL을 쓰고, 둘 다 같은 lane이거나 아래 database 행이 이 lane을 켬)                                                   | Backoffice Web    | `backoffice`, `e2e`                                                           | 분류됨          | `apps/backoffice-web/README.md`                                                                                               | `apps/backoffice-web/src/app/api/auth/login/password/route.ts`, `apps/backoffice-web/e2e/backoffice-flow.spec.ts`                                                                                |
| `apps/backoffice-web/e2e/support/**`(최상위 `e2e/`가 import하는 백오피스 e2e 보조. `e2e` project가 `backoffice-web`에 의존해 Cross-app e2e job도 켬)                                                                                                                                          | Backoffice Web    | `backoffice`, `e2e`                                                           | 분류됨          | `apps/backoffice-web/README.md`, `e2e/README.md`                                                                              | `apps/backoffice-web/e2e/support/totp.ts`                                                                                                                                                        |
| `apps/backoffice-web/playwright.config.ts`·`apps/backoffice-web/playwright.storybook.config.ts`(workflow 계약 test가 headless shell 전제를 읽으므로 repo-policy lane도 켬)                                                                                                                    | Backoffice Web    | `backoffice`, `e2e`, `repoPolicy`, `agentWorkflow`                            | 분류됨          | `apps/backoffice-web/README.md`                                                                                               | `apps/backoffice-web/playwright.config.ts`, `apps/backoffice-web/playwright.storybook.config.ts`                                                                                                 |
| `apps/web/**`(Storybook 경로와 아래 ingress 입력 파일·Playwright config 제외)(agent test 입력 파일은 `agentWorkflow`도 켬)                                                                                                                                                                    | Web               | `web`, `e2e`                                                                  | 분류됨          | `apps/web/README.md`                                                                                                          | `apps/web/README.md`                                                                                                                                                                             |
| `apps/web/**`의 `.storybook/`·`stories/`·`__stories__/`·`*.stories.*`, `apps/web/src/styles/`·`apps/web/src/screens/`·`apps/web/e2e/storybook/`·`apps/web/src/app/globals.css`·`apps/web/postcss.config.mjs`·`apps/web/react-compiler.config.ts`(agent test 입력 파일은 `agentWorkflow`도 켬) | Web               | `web`, `e2e`, `storybook`                                                     | 분류됨          | `apps/web/README.md`                                                                                                          | `apps/web/src/main/tabs/chat/__stories__/ChatTab.system.stories.tsx`, `apps/web/src/styles/fonts.ts`                                                                                             |
| `apps/web/src/legal/test-support/legal-seed-source.mjs`(분류기 test가 이 파일의 import로 `WEB_TEST_API_SEED_FILES`를 대조하므로 repo-policy lane도 켬)                                                                                                                                        | Web               | `web`, `e2e`, `storybook`, `repoPolicy`, `agentWorkflow`                      | 분류됨          | `apps/web/README.md`                                                                                                          | `apps/web/src/legal/test-support/legal-seed-source.mjs`                                                                                                                                          |
| `apps/web/playwright.config.ts`(workflow 계약 test가 headless shell 전제를 읽으므로 repo-policy lane도 켬)(agent test 입력 파일이라 `agentWorkflow`도 켬)                                                                                                                                     | Web               | `web`, `e2e`, `repoPolicy`, `agentWorkflow`                                   | 분류됨          | `apps/web/README.md`                                                                                                          | `apps/web/playwright.config.ts`                                                                                                                                                                  |
| `apps/web/playwright.storybook.config.ts`(Storybook 검사 config. workflow 계약 test가 headless shell 전제를 읽으므로 repo-policy lane도 켬)                                                                                                                                                   | Web               | `web`, `e2e`, `storybook`, `repoPolicy`, `agentWorkflow`                      | 분류됨          | `apps/web/README.md`                                                                                                          | `apps/web/playwright.storybook.config.ts`                                                                                                                                                        |
| `apps/web/src/app/**`의 `page.*`·`route.*`, app 루트 metadata 파일(`robots.*`·`sitemap.*`·`icon.*` 등), `apps/web/public/**`(`.gitkeep` 제외). Web 단계 ingress의 허용 목록과 '준비 중' 경로가 이 파일들을 따른다                                                                             | Web               | `web`, `e2e`, `infra`                                                         | 분류됨          | `infra/deploy/README.md`                                                                                                      | `apps/web/src/app/login/page.tsx`, `apps/web/src/app/robots.ts`                                                                                                                                  |
| user host 정적 안내 화면이 복사한 Web 원본(분류기 `STATIC_PAGE_WEB_SOURCES`). 정적 화면 사본 대조 test가 읽는다                                                                                                                                                                               | Web               | `web`, `e2e`, `storybook`, `infra`                                            | 분류됨          | `infra/deploy/README.md`                                                                                                      | `apps/web/src/styles/tokens/tokens.generated.css`, `apps/web/src/screens/ui/brand/art/logo-mark.png`                                                                                             |
| `e2e/**`(정적 검사와 browser 실행은 Cross-app e2e job. 아래 tsconfig·Playwright config 제외)                                                                                                                                                                                                  | Cross-app e2e     | `e2e`                                                                         | 분류됨          | `e2e/README.md`                                                                                                               | `e2e/legal-publication.spec.ts`, `e2e/package.json`                                                                                                                                              |
| `e2e/tsconfig.json`(분류기 test가 이 파일의 `paths`를 읽어 import하는 app 경로마다 e2e lane을 대조하므로 repo-policy lane도 켬)                                                                                                                                                               | Cross-app e2e     | `e2e`, `repoPolicy`, `agentWorkflow`                                          | 분류됨          | `e2e/README.md`                                                                                                               | `e2e/tsconfig.json`                                                                                                                                                                              |
| `e2e/playwright.config.ts`(workflow 계약 test가 headless shell 전제를 읽으므로 repo-policy lane도 켬. CI globalTimeout도 읽음)                                                                                                                                                                | Cross-app e2e     | `e2e`, `repoPolicy`, `agentWorkflow`                                          | 분류됨          | `e2e/README.md`                                                                                                               | `e2e/playwright.config.ts`                                                                                                                                                                       |
| `packages/shared/**`(agent test 입력 파일은 `agentWorkflow`도 켬)                                                                                                                                                                                                                             | Packages-shared   | `shared`, `web`, `api`, `backoffice`, `e2e`                                   | 분류됨          | `docs/architecture/monorepo/lifestyle-contract-sharing.md`                                                                    | `packages/shared/package.json`                                                                                                                                                                   |
| `packages/legal/**`(Legal domain library. Shared contract gate가 공유 package와 함께 build·lint·test)                                                                                                                                                                                         | Packages-shared   | `shared`, `web`, `api`, `backoffice`, `e2e`                                   | 분류됨          | `packages/legal/contract/README.md`, `packages/legal/util/README.md`                                                          | `packages/legal/contract/package.json`, `packages/legal/util/package.json`                                                                                                                       |
| `packages/database/**`(아래 infra 계약 입력 제외)(agent test 입력 파일은 `agentWorkflow`도 켬)                                                                                                                                                                                                | Packages-database | `api`, `backoffice`, `e2e`                                                    | 분류됨          | `packages/database/README.md`                                                                                                 | `packages/database/package.json`                                                                                                                                                                 |
| `packages/eslint-config/**`, `packages/tsconfig/**`(product lane은 Nx가 의존 project로 고름. `packages/shared`·`packages/database`는 `implicitDependencies`로 `@repo/tsconfig`에 이음)                                                                                                        | Packages-config   | 전체                                                                          | 의도한 fan-out  | `docs/architecture/platform/monorepo-ci.md`                                                                                   | `packages/eslint-config/package.json`, `packages/tsconfig/package.json`                                                                                                                          |
| `infra/**`(아래 행 제외), `scripts/infra/**`, `scripts/observability/**`(아래 lane script 제외)                                                                                                                                                                                               | Platform          | `infra`, `repoPolicy`, `agentWorkflow`                                        | 분류됨          | `infra/README.md`                                                                                                             | `infra/aws/iam/host-role.secrets-read.json`, `scripts/infra/check/run.mjs`, `scripts/observability/production/validate-stack.mjs`                                                                |
| `infra/contract-tests/**`(Infrastructure static gate가 실행하는 infra 계약 project. Nx project `infra-contract-tests`)                                                                                                                                                                        | Platform          | `infra`, `repoPolicy`, `agentWorkflow`                                        | 분류됨          | `infra/contract-tests/README.md`                                                                                              | `infra/contract-tests/package.json`, `infra/contract-tests/operations/platform/deployment-infra.spec.ts`                                                                                         |
| infra 계약이 읽는 database 파일(분류기 `INFRA_CONTRACT_REPOSITORY_INPUTS`의 `packages/database/prisma/migrations/**`·`packages/database/prisma/role-grants/**`)                                                                                                                               | Platform          | `api`, `backoffice`, `e2e`, `infra`                                           | 분류됨          | `infra/README.md`                                                                                                             | `packages/database/prisma/role-grants/bootstrap-roles.sql`                                                                                                                                       |
| infra 계약이 읽는 API 파일(분류기 `INFRA_CONTRACT_REPOSITORY_INPUTS`: `apps/api/package.json`, `apps/api/tsconfig.build.json`, stress compose·보고서 template)                                                                                                                                | Platform          | `api`, `e2e`, `infra`                                                         | 분류됨          | `infra/README.md`                                                                                                             | `apps/api/package.json`, `apps/api/tsconfig.build.json`                                                                                                                                          |
| `scripts/artifacts/paths.mjs`, `scripts/infra/compose/profile.mjs`, `scripts/observability/production/environment.mjs`                                                                                                                                                                        | Platform          | `api`, `infra`, `repoPolicy`, `agentWorkflow`                                 | 분류됨          | `infra/README.md`                                                                                                             | `scripts/artifacts/paths.mjs`, `scripts/infra/compose/profile.mjs`, `scripts/observability/production/environment.mjs`                                                                           |
| `scripts/observability/sentry/check-build.mjs`                                                                                                                                                                                                                                                | Platform          | `web`, `infra`, `repoPolicy`, `agentWorkflow`                                 | 분류됨          | `infra/observability/README.md`                                                                                               | `scripts/observability/sentry/check-build.mjs`                                                                                                                                                   |
| `infra/db/**`, `infra/deploy/api/**`, `infra/rehearsal/nginx/**`, `infra/rehearsal/compose.api.yml`, `infra/deploy/scripts/**`                                                                                                                                                                | Platform          | `api`, `infra`, `repoPolicy`, `agentWorkflow`                                 | 분류됨          | `infra/README.md`                                                                                                             | `infra/db/README.md`, `infra/deploy/api/Dockerfile`, `infra/rehearsal/nginx/conf.d/api.conf`, `infra/rehearsal/compose.api.yml`, `infra/deploy/scripts/api-release-smoke.sh`                     |
| `infra/deploy/web/**`, Web env 고정 test가 읽는 `infra/deploy/user/compose.yml`(`infra/deploy/**`는 API test 입력이라 `api`도 켬)                                                                                                                                                             | Platform          | `web`, `api`, `infra`, `repoPolicy`, `agentWorkflow`                          | 분류됨          | `infra/README.md`                                                                                                             | `infra/deploy/web/Dockerfile`, `infra/deploy/user/compose.yml`                                                                                                                                   |
| Web env 고정 test가 읽는 rehearsal compose(`infra/rehearsal/compose.web.yml`)                                                                                                                                                                                                                 | Platform          | `web`, `infra`, `repoPolicy`, `agentWorkflow`                                 | 분류됨          | `infra/README.md`                                                                                                             | `infra/rehearsal/compose.web.yml`                                                                                                                                                                |
| API test가 읽는 `infra/**` 파일: `infra/deploy/**`·`infra/observability/**` 전체(stress harness가 통째로 넘김)와 이름으로 읽는 `infra` 파일(분류기 `API_TEST_REPOSITORY_INPUTS`, 위 Web 행 제외)                                                                                              | Platform          | `api`, `infra`, `repoPolicy`, `agentWorkflow`                                 | 분류됨          | `infra/README.md`                                                                                                             | `infra/deploy/user/api/ssm/secret_bundle.py`, `infra/observability/loki/loki.yml`, `infra/runbooks/release/production-release-evidence.md`, `infra/aws/secrets-manager-checklist.md`             |
| `docker-compose.dev.yml`, `.dockerignore`                                                                                                                                                                                                                                                     | Platform          | `api`, `infra`, `repoPolicy`, `agentWorkflow`                                 | 분류됨          | `infra/README.md`                                                                                                             | `docker-compose.dev.yml`, `.dockerignore`                                                                                                                                                        |
| `.github/workflows/ci.yml`                                                                                                                                                                                                                                                                    | Platform          | 전체                                                                          | 의도한 fan-out  | `docs/architecture/platform/monorepo-ci.md`                                                                                   | `.github/workflows/ci.yml`                                                                                                                                                                       |
| `.github/actions/**`                                                                                                                                                                                                                                                                          | Platform          | 전체                                                                          | 의도한 fan-out  | `docs/architecture/platform/monorepo-ci.md`                                                                                   | `.github/actions/setup-workspace/action.yml`                                                                                                                                                     |
| `.github/workflows/cache-warm.yml`                                                                                                                                                                                                                                                            | Platform          | `infra`, `repoPolicy`, `agentWorkflow`                                        | 분류됨          | `docs/architecture/platform/monorepo-ci.md`                                                                                   | `.github/workflows/cache-warm.yml`                                                                                                                                                               |
| `.github/workflows/api-ci.yml`                                                                                                                                                                                                                                                                | Platform          | `api`, `infra`, `repoPolicy`, `agentWorkflow`                                 | 분류됨          | `docs/architecture/platform/monorepo-ci.md`                                                                                   | `.github/workflows/api-ci.yml`                                                                                                                                                                   |
| `.github/workflows/backoffice-ci.yml`                                                                                                                                                                                                                                                         | Platform          | `backoffice`, `infra`, `repoPolicy`, `agentWorkflow`                          | 분류됨          | `docs/architecture/platform/monorepo-ci.md`                                                                                   | `.github/workflows/backoffice-ci.yml`                                                                                                                                                            |
| `.github/workflows/web-ci.yml`                                                                                                                                                                                                                                                                | Platform          | `web`, `infra`, `repoPolicy`, `agentWorkflow`                                 | 분류됨          | `docs/architecture/platform/monorepo-ci.md`                                                                                   | `.github/workflows/web-ci.yml`                                                                                                                                                                   |
| `.github/workflows/infra-ci.yml`                                                                                                                                                                                                                                                              | Platform          | `infra`, `repoPolicy`, `agentWorkflow`                                        | 분류됨          | `docs/architecture/platform/monorepo-ci.md`                                                                                   | `.github/workflows/infra-ci.yml`                                                                                                                                                                 |
| `.github/workflows/web-cd.yml`, `.github/workflows/api-cd.yml`, `.github/workflows/web-tls-check.yml`                                                                                                                                                                                         | Platform          | `infra`, `repoPolicy`, `agentWorkflow`                                        | 분류됨          | `infra/runbooks/release/web-stage-deploy.md`, `infra/runbooks/release/api-stage-deploy.md`                                    | `.github/workflows/web-cd.yml`, `.github/workflows/api-cd.yml`, `.github/workflows/web-tls-check.yml`                                                                                            |
| `.github/workflows/backoffice-cd.yml`                                                                                                                                                                                                                                                         | Platform          | `infra`, `repoPolicy`, `agentWorkflow`                                        | 분류됨          | `infra/runbooks/release/backoffice-stage-deploy.md`                                                                           | `.github/workflows/backoffice-cd.yml`                                                                                                                                                            |
| `.github/**/*.md`                                                                                                                                                                                                                                                                             | Platform          | `infra`, `repoPolicy`, `agentWorkflow`                                        | 분류됨          | `docs/development/github/README.md`                                                                                           | `.github/PULL_REQUEST_TEMPLATE.md`, `.github/SECURITY.md`                                                                                                                                        |
| `.github/ISSUE_TEMPLATE/**`                                                                                                                                                                                                                                                                   | Platform          | `infra`, `repoPolicy`, `agentWorkflow`                                        | 분류됨          | `docs/development/github/issues-and-work-tracking.md`                                                                         | `.github/ISSUE_TEMPLATE/blocker.yml`, `.github/ISSUE_TEMPLATE/config.yml`, `.github/ISSUE_TEMPLATE/work-item.yml`                                                                                |
| `renovate.json`                                                                                                                                                                                                                                                                               | Platform          | `repoPolicy`, `agentWorkflow`                                                 | 분류됨          | `docs/architecture/platform/dependency-automation.md`                                                                         | `renovate.json`                                                                                                                                                                                  |
| `package.json`, `pnpm-workspace.yaml`, `nx.json`, `.node-version`, `.lintstagedrc.mjs`                                                                                                                                                                                                        | Root toolchain    | 전체                                                                          | 의도한 fan-out  | `docs/architecture/platform/monorepo-ci.md`                                                                                   | `package.json`, `pnpm-workspace.yaml`, `nx.json`, `.node-version`, `.lintstagedrc.mjs`                                                                                                           |
| `pnpm-lock.yaml`(product lane은 Nx가 `projectsAffectedByDependencyUpdates: "auto"`로 해석된 의존이 바뀐 project만 고름)                                                                                                                                                                       | Root toolchain    | `storybook`, `infra`, `repoPolicy`, `agentWorkflow`                           | Nx 판정 fan-out | `docs/architecture/platform/monorepo-ci.md`                                                                                   | `pnpm-lock.yaml`                                                                                                                                                                                 |
| `.vscode/**`                                                                                                                                                                                                                                                                                  | Root toolchain    | `repoPolicy`, `agentWorkflow`                                                 | 분류됨          | `README.md`                                                                                                                   | `.vscode/extensions.json`, `.vscode/settings.json`                                                                                                                                               |
| `scripts/ci/**`(`scripts/ci/agents/**`와 아래 lane script 제외), `scripts/git/**`, `scripts/github/**`, `.husky/**`                                                                                                                                                                           | Repository policy | `repoPolicy`, `agentWorkflow`                                                 | 분류됨          | `docs/architecture/platform/monorepo-ci.md`, `docs/development/github/README.md`                                              | `scripts/ci/lanes/classify-changes.mjs`, `scripts/git/validate-commit-message.mjs`, `scripts/github/account-evidence.mjs`, `.husky/pre-commit`                                                   |
| `scripts/ci/lanes/run-timed-command.mjs`                                                                                                                                                                                                                                                      | Repository policy | `web`, `api`, `backoffice`, `e2e`, `storybook`, `repoPolicy`, `agentWorkflow` | 분류됨          | `docs/architecture/platform/monorepo-ci.md`                                                                                   | `scripts/ci/lanes/run-timed-command.mjs`                                                                                                                                                         |
| `scripts/ci/lanes/project-graph-boundary.mjs`와 그것이 import하는 `scripts/ci/lanes/affected-projects.mjs`(Cross-app e2e job과 Infrastructure static gate가 project graph 방향과 tag 허용 표를 검사)                                                                                          | Repository policy | `e2e`, `infra`, `repoPolicy`, `agentWorkflow`                                 | 분류됨          | `docs/architecture/platform/monorepo-ci.md`                                                                                   | `scripts/ci/lanes/project-graph-boundary.mjs`, `scripts/ci/lanes/affected-projects.mjs`                                                                                                          |
| `scripts/infra/check/docker-workspace-packages.mjs`(Cross-app e2e job과 Infrastructure static gate가 Dockerfile workspace 줄을 project graph와 대조)                                                                                                                                          | Platform          | `e2e`, `infra`, `repoPolicy`, `agentWorkflow`                                 | 분류됨          | `infra/deploy/README.md`                                                                                                      | `scripts/infra/check/docker-workspace-packages.mjs`                                                                                                                                              |
| `scripts/ci/lanes/repo-policy-test-files.mjs`                                                                                                                                                                                                                                                 | Repository policy | `infra`, `repoPolicy`, `agentWorkflow`                                        | 분류됨          | `docs/architecture/platform/monorepo-ci.md`                                                                                   | `scripts/ci/lanes/repo-policy-test-files.mjs`                                                                                                                                                    |
| `scripts/ci/product/prepare-next-standalone.mjs`                                                                                                                                                                                                                                              | Repository policy | `web`, `repoPolicy`, `agentWorkflow`                                          | 분류됨          | `docs/architecture/platform/monorepo-ci.md`                                                                                   | `scripts/ci/product/prepare-next-standalone.mjs`                                                                                                                                                 |
| `scripts/artifacts/**`(위 lane script 제외)                                                                                                                                                                                                                                                   | Repository policy | `infra`, `repoPolicy`, `agentWorkflow`                                        | 분류됨          | `.artifacts/README.md`                                                                                                        | `scripts/artifacts/paths.test.mjs`                                                                                                                                                               |
| `scripts/dependencies/**`, `scripts/security/**`                                                                                                                                                                                                                                              | Repository policy | `repoPolicy`, `agentWorkflow`                                                 | 분류됨          | `docs/architecture/platform/dependency-automation.md`, `docs/development/github/dependency-updates.md`                        | `scripts/dependencies/dependency-health-contract.mjs`, `scripts/security/dependency-alert-inventory.mjs`                                                                                         |
| `scripts/README.md`                                                                                                                                                                                                                                                                           | Repository policy | `repoPolicy`, `agentWorkflow`                                                 | 분류됨          | `scripts/README.md`                                                                                                           | `scripts/README.md`                                                                                                                                                                              |
| `.prettierrc`, `.prettierignore`, `.editorconfig`                                                                                                                                                                                                                                             | Repository policy | `repoPolicy`, `agentWorkflow`                                                 | 분류됨          | `docs/architecture/platform/monorepo-ci.md`                                                                                   | `.prettierrc`, `.prettierignore`, `.editorconfig`                                                                                                                                                |
| `docs/**`(agent 문서와 아래 API test 입력 문서 제외), `README.md`, `CONTRIBUTING.md`, `SERVICE.md`, `.gitignore`                                                                                                                                                                              | Repository policy | `repoPolicy`, `agentWorkflow`                                                 | 분류됨          | `docs/README.md`, `README.md`                                                                                                 | `docs/product/intent.md`, `README.md`, `CONTRIBUTING.md`, `SERVICE.md`, `.gitignore`                                                                                                             |
| API test가 이름으로 읽거나 이름을 이어 붙이는 `docs/**` 문서(분류기 `API_TEST_REPOSITORY_INPUTS`, infra 계약도 읽는 문서는 `infra`도 켬)                                                                                                                                                      | Repository policy | `api`, `repoPolicy`, `agentWorkflow`                                          | 분류됨          | `docs/README.md`                                                                                                              | `docs/policies/matching-lifecycle.md`, `docs/policies/season-lifecycle.md`                                                                                                                       |
| infra 계약이 이름으로 읽거나 링크로 읽는 `docs/**` 문서(분류기 `INFRA_CONTRACT_REPOSITORY_INPUTS`, API test도 읽는 문서는 `api`도 켬)                                                                                                                                                         | Repository policy | `infra`, `repoPolicy`, `agentWorkflow`                                        | 분류됨          | `docs/README.md`                                                                                                              | `docs/deploy/README.md`, `docs/README.md`                                                                                                                                                        |
| API test와 infra 계약이 함께 읽는 `docs/**` 문서                                                                                                                                                                                                                                              | Repository policy | `api`, `infra`, `repoPolicy`, `agentWorkflow`                                 | 분류됨          | `docs/README.md`                                                                                                              | `docs/policies/production-runtime-safety.md`, `docs/runbooks/observability/api-stress-release-runbook.md`                                                                                        |
| `scripts/agents/**`, `AGENTS.md`, `CLAUDE.md`, agent 문서(`docs/development/agent-workflows/**`, `docs/development/agentic-*.md`, `docs/development/troubleshooting/tooling/`의 `agent-*`·`claude-*` 문서), agent test·fixture(`scripts/ci/agents/**`)                                        | Agent workflow    | `repoPolicy`, `agentWorkflow`                                                 | 분류됨          | `scripts/agents/README.md`, `AGENTS.md`, `docs/development/agent-workflows/README.md`                                         | `scripts/agents/README.md`, `AGENTS.md`, `CLAUDE.md`, `docs/development/agent-workflows/README.md`, `scripts/ci/agents/claude/claude-native-session.test.mjs`                                    |
| `.agents/**`, `.claude/**`, `.codex/**`                                                                                                                                                                                                                                                       | Agent workflow    | `repoPolicy`, `agentWorkflow`                                                 | 분류됨          | `docs/development/agent-workflows/adapters/claude-code.md`, `docs/development/agent-workflows/adapters/codex.md`, `AGENTS.md` | `.claude/agents/knu_explorer.md`, `.claude/agents/knu_explorer_xhigh.md`, `.claude/skills/knu-review/SKILL.md`, `.claude/settings.json`, `.codex/config.toml`, `.codex/agents/knu_reviewer.toml` |
| `.plans`·`.artifacts` 디렉터리의 tracked 파일                                                                                                                                                                                                                                                 | Local record      | `repoPolicy`, `agentWorkflow`                                                 | 분류됨          | `docs/development/agent-workflows/session-continuity.md`, `.artifacts/README.md`, `AGENTS.md`                                 | `.artifacts/README.md`                                                                                                                                                                           |

Local record 행의 대표 경로에는 `.plans` 디렉터리 파일을 적지 않습니다. Tracked 문서는 ignored 계획 경로를 근거로
쓰지 않는다는 경계(`scripts/ci/agents/common/agent-guidance-boundary.test.mjs`)를 따르기 때문입니다. 이 디렉터리의 tracked 안내 파일도
같은 규칙으로 `repoPolicy`와 `agentWorkflow`만 켭니다.

Lane job이 실행하거나 import하는 저장소 script는 그 lane도 켭니다. 예를 들어 `scripts/ci/lanes/run-timed-command.mjs`는 Web·API·
Storybook workflow step의 wrapper이고, `scripts/observability/sentry/check-build.mjs`는 Web job이 `pnpm web:sentry:verify-build`로,
`scripts/infra/compose/profile.mjs`는 API job이 `pnpm infra:compose`로 실행합니다. `scripts/artifacts/**`와
`scripts/ci/lanes/repo-policy-test-files.mjs`는 `pnpm infra:check`가 import합니다. Lane package의 파일이 저장소 script를 import하거나
경로로 읽는 경우도 같습니다. API stress harness는 `scripts/artifacts/paths.mjs`를 import합니다.

`classify-changes.test.mjs`는 lane마다 다음을 진입점으로 삼아 이 규칙이 빠지지 않았는지 검사합니다.

- workflow의 `node`·`pnpm` step(pnpm script를 root와 `--dir` package까지 재귀로 펼침)
- lane package의 script와 Web image build
- lane package 파일의 상대 import와 `scripts/...` 경로 문자열

실행·import되는 script는 import closure까지 따라가고, 경로로 읽는 script는 그 파일만 봅니다. 다음은 이 검사 범위 밖입니다.

- Product package가 infra 검사의 입력인 경우(예: `pnpm infra:env:check`가 읽는 API env manifest)
- Lane package 파일이 읽는 저장소 script 밖의 파일. API test가 읽는 파일은 위 `API_TEST_REPOSITORY_INPUTS` 검사가, Web env 고정 test가
  읽는 compose는 `infra/deploy/web/**` 행의 규칙이 다룹니다
- 계산된 import 경로, `spawn` 인자 배열로 넘긴 경로, `pnpm --filter` 형식의 호출
- 상대 경로 문자열(`'../../scripts/...'`)로 읽는 script, `node ./scripts/...`·`node --옵션 scripts/...` 형식, interpreter 없는
  직접 실행, `.js`·`.sh` 실행
- JS·TS가 아닌 lane package 파일(예: `*.stories.mdx`)이 참조하는 script
- JS·TS인 Storybook 설정·story 파일이 참조하는 script(Storybook이 아니라 Web lane으로만 검사)

이 검사는 repo-policy lane에서 실행됩니다. 그래서 product package 파일만 바꾼 PR이 그 파일이 속한 package의 lane(예: Web)을
켜지 않는 script를 새로 참조하면, 그 PR에서는 검사가 돌지 않고 다음에 repo-policy lane이 실행될 때 실패합니다.

현재 tracked 경로 중 의도하지 않은 fail-open은 없습니다. `classify-changes.test.mjs`가 두 가지를 함께 검사합니다.

- tracked 경로 전체를 하나씩 분류해, 전체 lane을 켜는 경로가 의도한 fan-out 목록(`isIntendedFanOut`)에만 있는지 확인합니다.
- 분류기 규칙의 경로 literal마다 tracked 대상이 있는지 확인합니다. 아직 파일이 없는 경로의 규칙은 두지 않고, 그 경로의
  첫 파일을 추가하는 PR에서 규칙을 정합니다.

## Formatting 검사 범위

Repository policy gate의 formatting 검사(`scripts/ci/lanes/check-formatting.mjs`)는 분류기의 `formatting_scope` 출력을 따릅니다.
Lane 선택과는 별개입니다. 이 출력은 repoPolicy가 켜진 PR과 `main` push에서 검사할 파일만 정합니다.

- `full`: `prettier . -c`로 tree 전체를 검사합니다. 다음 경우입니다.
  - 아래 설정 파일 중 하나가 바뀐 경우
  - 어떤 lane 규칙에도 맞지 않는 경로(모르는 경로의 fail-open)가 있는 경우. 새 Prettier plugin처럼 아직 규칙이 없는
    formatting 입력일 수 있기 때문입니다
  - 변경 경로가 없거나 500개를 넘는 경우
  - 분류에 실패했거나, 비교 기준을 PR base·push 범위로 구하지 못해 직전 commit이나 빈 tree와 비교한 경우
  - 출력이 없거나 비었거나 형식이 맞지 않는 경우(검사 script가 판정)
- `changed`: 변경 경로 중 checkout에 있는 일반 파일만 `prettier -c --ignore-unknown`으로 검사합니다. Prettier가 parser를
  모르는 파일은 건너뛰고, ignore 파일 대상은 전체 검사와 같이 제외합니다. 디렉터리와 symlink는 넘기지 않으며, 남는 파일이
  없으면(삭제만 한 PR) 검사를 건너뜁니다.

설정 파일은 깊이와 관계없이 파일 이름으로 판정합니다. Prettier와 EditorConfig는 파일마다 상위 디렉터리로 올라가며 설정을
찾기 때문입니다.

| 설정 파일                                           | 전체 검사 이유                                                   |
| --------------------------------------------------- | ---------------------------------------------------------------- |
| `.prettierrc`, `.prettierrc.*`, `prettier.config.*` | Prettier 설정                                                    |
| `.prettierignore`, `.gitignore`                     | Prettier가 기본으로 읽는 ignore 파일(검사 대상을 정함)           |
| `.gitattributes`                                    | checkout된 파일의 줄끝을 바꿈                                    |
| `.editorconfig`                                     | Prettier가 읽으며, `.prettierrc`가 들여쓰기·줄끝을 고정하지 않음 |
| `package.json`, `package.yaml`                      | `prettier` key를 담을 수 있음                                    |
| `pnpm-lock.yaml`, `pnpm-workspace.yaml`             | Prettier version(lockfile과 workspace catalog)                   |

Formatting 결과는 파일 내용과 설정·version으로만 정해집니다. 그래서 설정이 그대로면 바뀌지 않은 파일의 결과도 그대로입니다.
이 판단은 비교 기준의 tree가 현재 설정으로 이미 formatting되어 있다는 전제에 기댑니다. `dev`는 strict up-to-date를 켜 두어,
설정 PR이 merge된 뒤 다른 PR은 새 설정이 들어간 `dev`를 받아 CI를 다시 통과해야 merge됩니다. 설정 PR의 전체 검사를 통과한 tree
위에서 그 PR이 바꾼 파일만 새 설정으로 검사하므로 전제가 유지됩니다. Strict가 꺼진 branch에서는 설정 PR보다 먼저 CI를 통과한
다른 PR이 설정 PR 뒤에 merge되어 새 설정에 맞지 않는 파일이 남을 수 있습니다. 그 파일은 로컬 `pnpm check`에서 바로 실패하고,
CI에서는 그 파일을 바꾸는 PR이나 설정 변경을 포함하는 `dev`→`main` release PR의 전체 검사에서 드러납니다.

삭제된 경로와 rename의 원래 경로는 checkout에 없으므로 검사하지 않고, rename의 새 경로는 검사합니다. 분류기는 rename을
삭제와 추가로 나눠(`git diff --no-renames`) 원래 경로와 새 경로가 모두 lane을 고르게 합니다. 로컬 `pnpm check`는 계속
`prettier . -c`로 전체를 검사합니다.

## 의도한 fan-out과 이유

- `packages/eslint-config/**`, `packages/tsconfig/**`: 모든 workspace의 lint·typecheck 설정을 바꿉니다. Product lane은 Nx가 이
  package에 의존하는 project로 고르고(`packages/shared`·`packages/database`는 package 의존 없이 tsconfig를 extends하므로
  `implicitDependencies`로 `@repo/tsconfig`에 잇습니다), 경로 규칙은 그 밖의 lane을 켭니다.
- `.github/workflows/ci.yml`: 분류와 모든 lane의 실행 graph 자체를 바꿉니다.
- `.github/actions/**`: pnpm을 쓰는 lane job이 pnpm·Node 설정, pnpm store 복원, 설치를 이 composite action으로 합니다
  (설치가 필요 없는 Infrastructure container config gate는 설정만 합니다).
- `package.json`, `pnpm-workspace.yaml`, `.node-version`, `.lintstagedrc.mjs`: 모든 lane의 install과 toolchain 입력을 바꿉니다.
- `nx.json`: project graph와 affected 판정 자체를 바꿉니다.
- `pnpm-lock.yaml`(Nx 판정 fan-out): install 입력이라 product lane 밖의 lane을 모두 켭니다. Product lane은 Nx가
  `projectsAffectedByDependencyUpdates: "auto"`로 해석된 의존이 바뀐 project만 고릅니다. 그래서 한 app의 의존만 올린 Renovate
  PR은 그 app과 그것에 의존하는 project의 lane만 켭니다.

## 모르는 경로의 fail-open

어떤 규칙에도 맞지 않는 경로, 비교 기준 계산 실패, Nx affected 실행 실패와 lane·library 목록 밖 project는 correctness를
우선해 전체 lane으로 fail-open합니다. 이 원칙은
[Monorepo CI architecture](../../architecture/platform/monorepo-ci.md)의 "Alternatives와 consequences"와 "Job graph"가
정합니다. Fail-open은 안전한 기본값이지만 비용이 큽니다. 그래서 tracked 경로는 표면별 규칙으로 분류하고, 모르는
경로의 fail-open은 아직 tracked가 아닌 경로와 분류 실패에만 남깁니다. 규칙을 정하기 전의 대조 결과와 비용은 evidence
문서에 있습니다.

## 새 경로를 추가할 때

새 경로 family를 추가하거나 기존 family의 lane을 바꾸는 PR은 다음 세 가지를 같은 PR에서 바꿉니다.

1. `scripts/ci/lanes/classify-changes.mjs`의 규칙(새 project는 `scripts/ci/lanes/affected-projects.mjs`의 project lane)
2. `scripts/ci/lanes/fixtures/change-impact-cases.json` 또는 `classify-changes.test.mjs`의 기대 결과
3. 이 문서의 경로 family 표 행(대표 경로 포함)

대표 경로는 tracked 파일이어야 합니다. 경로가 옮겨지거나 지워지면 test가 실패하므로 같은 PR에서 행을 고칩니다. 규칙
없이 새 tracked 경로 family를 추가하면 그 경로가 전체 lane을 켜므로 tracked 전체 대조 test가 실패합니다. 의도한 fan-out을
늘리는 변경은 `isIntendedFanOut` 목록과 위 "의도한 fan-out과 이유"를 함께 고칩니다.
