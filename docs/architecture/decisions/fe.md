# FE 결정 기록

**상태**: owner-confirmed
**확인일**: 2027-01-03
**확인 근거**: [#659](https://github.com/woohyun365/dormduri/issues/659) 본문의 결정 요약(component-architecture의 renderer 중립 셋), [#671](https://github.com/woohyun365/dormduri/issues/671) 본문의 결정 요약(`fe.comp.route-entry-import-guard`, design-system)과 [#913](https://github.com/woohyun365/dormduri/issues/913)의 그 결정 재검토(두 번째 route), [#706](https://github.com/woohyun365/dormduri/issues/706)(`fe.ds.copy-style` 서비스 이름이 바뀔 때의 면책 문장), [#293](https://github.com/woohyun365/dormduri/issues/293)의 채택 판정 댓글(rendering-boundary의 `fe.render.react-compiler`), [#898](https://github.com/woohyun365/dormduri/issues/898)(`fe.ds.copy-authority` 처리방침 링크 명칭 예외), [#988의 결정 기록 근거 댓글](https://github.com/woohyun365/dormduri/issues/988#issuecomment-7122876656)(design-system의 `fe.ds.token-layer/backoffice`, 2026-11-24), [#1012](https://github.com/woohyun365/dormduri/issues/1012)(Legal 화면을 새 계층으로 만들 때의 재검토·예외: `fe.comp.renderer-neutral-import-allowlist`·`fe.comp.route-entry-import-guard`·`fe.ds.copy-authority`·`fe.ds.copy-style`·`fe.ds.motion-usage`·`fe.ds.anti-slop-review`, 2026-11-26), [#1084의 결정 기록 댓글](https://github.com/woohyun365/dormduri/issues/1084#issuecomment-7316650424)(component-architecture renderer 중립 셋의 domain library 범위, 2026-12-01), [#1084의 리뷰 처분 댓글](https://github.com/woohyun365/dormduri/issues/1084#issuecomment-7330527672)(renderer 중립 domain library의 이름·외부 의존 검사, 2026-12-02), [#1161의 FE 결정 개정 댓글](https://github.com/woohyun365/dormduri/issues/1161#issuecomment-7460142972)(component-architecture의 renderer 중립 셋에 account·profile library를 더함, 2026-12-06), [#1198](https://github.com/woohyun365/dormduri/issues/1198)(Auth 로그인·도착 화면을 새 계층으로 만들 때의 재검토: `fe.ds.token-layer`·`fe.comp.route-entry-import-guard`·`fe.ds.motion-usage`·`fe.ds.copy-authority`·`fe.ds.anti-slop-review`, 2026-12-12), [#1203](https://github.com/woohyun365/dormduri/issues/1203)(가입·비밀번호 찾기 화면을 새 계층으로 만들 때의 재검토: `fe.comp.route-entry-import-guard`, 2026-12-12), [#1217](https://github.com/woohyun365/dormduri/issues/1217)(재동의·계정 화면을 새 계층으로 만들 때의 재검토: `fe.comp.route-entry-import-guard`, 2026-12-13), [#1346](https://github.com/woohyun365/dormduri/issues/1346)(설정·내 정보 화면을 새 계층으로 만들 때의 재검토: `fe.comp.route-entry-import-guard`, 2026-12-21), [#1368](https://github.com/woohyun365/dormduri/issues/1368)(고객센터 화면을 새 계층으로 만들 때의 재검토: `fe.comp.route-entry-import-guard`·`fe.ds.token-layer`, 2026-12-21), [#1413](https://github.com/woohyun365/dormduri/issues/1413)(공지 화면을 새 계층으로 만들 때의 재검토: `fe.comp.route-entry-import-guard`·`fe.ds.token-layer`, 2026-12-22), [#1467](https://github.com/woohyun365/dormduri/issues/1467)(이메일 찾기·복구 이메일 화면을 더할 때의 재검토: `fe.comp.route-entry-import-guard`, 2026-12-23), [#1507](https://github.com/woohyun365/dormduri/issues/1507)(`fe.ds.copy-style`의 말투 기준·넣지 않을 글·적용 범위, 2026-12-25), [#1563](https://github.com/woohyun365/dormduri/issues/1563)(`fe.ds.member-bar`, 2026-12-26, `fe.state.last-value-first`, 2026-12-27), [#1603](https://github.com/woohyun365/dormduri/issues/1603)(`fe.ds.loading-skeleton`의 비어 있을 수 있는 목록, `fe.ds.picture-with-words`, 2026-12-28), [#1606](https://github.com/woohyun365/dormduri/issues/1606)(`fe.state.talk-opens-last`, 2026-12-30), [#1624](https://github.com/woohyun365/dormduri/issues/1624)(`fe.ds.windows-and-notices`, 2026-12-29), [#1636](https://github.com/woohyun365/dormduri/issues/1636)(`fe.ds.copy-authority`의 값이 든 글, `fe.ds.windows-and-notices`의 알리는 자리, 2026-12-31), [#1639](https://github.com/woohyun365/dormduri/issues/1639)(`fe.metrics.backoffice-charts`, 2027-01-01), [#1712](https://github.com/woohyun365/dormduri/issues/1712)(`fe.ds.member-shell`, `fe.ds.panels`), [#1692](https://github.com/woohyun365/dormduri/issues/1692)(`fe.ds.list-beside-detail`, `fe.state.talk-opens-last`의 고정한 틀과 열어 둔 사이 온 글, `fe.ds.windows-and-notices`·`fe.ds.member-bar`의 나란한 화면, 2027-01-01)
**근거**: [새 화면 계층](../../../apps/web/src/screens/README.md), [시각 값 token](../../../apps/web/src/styles/tokens/README.md), [Landing 화면](../../../apps/web/src/screens/landing/README.md), [Legal 화면](../../../apps/web/src/screens/legal/README.md), [백오피스 디자인 지침](../../../apps/backoffice-web/src/ui/README.md), [Domain/SWE/Web/FE pack](../../development/agent-workflows/domain/swe-web/fe.md)

`Domain/SWE/Web/FE` pack layer의 결정 기록입니다. 형식과 상태 어휘는 [Decision records](./README.md)입니다.

## component-architecture

이 절의 결정은 `fe.comp.renderer-neutral-model`(Inspect, `known`: 새 화면 계층의 `model/`이 renderer 중립 model 자리,
[새 화면 계층](../../../apps/web/src/screens/README.md) 구조 절)을 lint로 강제하는 범위·도구·import 판정입니다. 규칙 요약과 한계는
[model 경계](../../../apps/web/src/screens/README.md#model-경계)에 있습니다.

#### fe.comp.renderer-neutral-guard-scope

- 판정: Ask
- 상태: validated
- 고른 선택지: `packages/shared/src/**/*.ts`, renderer 중립 type domain library의 `packages/*/contract/src/**/*.ts`·
  `packages/*/util/src/**/*.ts`(지금 `packages/legal/contract`·`packages/legal/util`·`packages/account/contract`·`packages/profile/contract`·
  `packages/profile/util`·`packages/safety/contract`·`packages/safety/util`·`packages/moderation/util`·`packages/notifications/contract`·
  `packages/product-metrics/contract`), `apps/web/src/screens/*/model/**`를 검사하고
  `**/__tests__/**`·`*.{test,spec}.{ts,tsx}`는 뺀다. 새 model 파일은 목록 수정 없이 glob으로 들어오고, 새 contract·util domain
  library는 그 package의 ESLint config에 같은 블록을 둔다(이름의 type tag와 외부 runtime 의존은 project graph 검사가 막는다,
  `infra.arch.code-unit`). 경로 소속은 `portable-now` = 세 범위, `web-only` = `src/screens`의 `model/`
  밖 파일과 그 밖 `apps/web/src/**`(BFF·navigation·storage·route 포함), `second-consumer-candidate` = 지금 없음,
  `not-worth-sharing` = 기존 화면 계층 model(`apps/web/src/main/model/**`)이다. 설정은 `apps/web/eslint.config.mjs`와
  renderer 중립 package마다의 `eslint.config.mjs`(`packages/shared`·`packages/legal/contract`·`packages/legal/util`·
  `packages/account/contract`·`packages/profile/contract`·`packages/profile/util`·`packages/safety/contract`·`packages/safety/util`·`packages/moderation/util`·`packages/notifications/contract`·
  `packages/product-metrics/contract`) renderer 중립 블록이다
- 근거: 영향은 lint·test 범위이고 제품 동작·contract·data는 바뀌지 않는다. 기존 `apps/web/src/main/model/**`은 새 화면 계층으로 바뀌면
  지울 화면이라 검사를 보강하지 않고, 그 안의 `mainRoutes.ts`가 `next`의 `Route` type을 import해 범위에 넣으면 기존 화면 수정이나 예외가
  필요하다. 비가역이 아니고 설정 revert로 되돌린다
- 기각한 대안: 기존 `main/model`의 순수 파일을 명시 목록으로 함께 검사(지울 화면에 검사를 보강하고 지울 때 목록도 지워야 한다), screens
  model 파일 명시 목록(목록에 넣지 않은 새 model 파일이 검사 밖에 남는다)
- 이전 선택: 2026-10-20 검사 범위는 `packages/shared/src/**/*.ts`와 `apps/web/src/screens/*/model/**` 둘. 바꾼 이유: Legal contract와
  순수 규칙을 공유 package에서 domain library 둘로 옮겨 화면 model이 그 library를 import하므로, renderer 중립 type(contract·util)
  library의 src도 같은 검사를 받는다(model 허용 목록 개정과 같은 경계). 출처 #1084, Owner 확인 2026-12-01
- 재검토 조건: `model/` 밖에 순수 module을 두는 구조가 생길 때, 두 번째 renderer를 승인할 때(`second-consumer-candidate` 판정),
  기존 화면 계층 model을 지운 뒤(`not-worth-sharing` 줄 정리)
- 출처: #659, Owner 확인 2026-10-20. domain library 범위는 #1084, Owner 확인 2026-12-01. account·profile library 목록은 #1161,
  Owner 확인 2026-12-06
- pack 결정: 없음

#### fe.comp.renderer-neutral-guard-tool

- 판정: Ask
- 상태: validated
- 고른 선택지: Web과 renderer 중립 package마다(`packages/shared`·`packages/legal/contract`·`packages/legal/util`·`packages/account/contract`·
  `packages/profile/contract`·`packages/profile/util`·`packages/safety/contract`·`packages/safety/util`·`packages/moderation/util`·`packages/notifications/contract`·
  `packages/product-metrics/contract`) ESLint config에 블록을
  하나씩 두고 ESLint core 규칙만 쓴다. `no-restricted-imports`(import 허용 목록),
  `no-restricted-globals`(`window`·`document`·`navigator`·`location`·`history`·`localStorage`·`sessionStorage`·`indexedDB`·
  `globalThis`·`self`·`process`), `no-restricted-syntax`(동적 `import()`, `import('…')` type 표현, `require()`, Web은 JSX도). Web model
  블록은 앞 screens 블록의 Sentry path·기능 entry pattern·raw 값 pattern을 함께 다시 담고, model 깊이별 블록이 `model/` 밖으로 나가는
  상대 경로를 막는다. 규칙 test는 ESLint Node API로 금지·허용·범위 밖 fixture와 effective config를 단언한다
  (`apps/web/test/architecture/presentation-lint.spec.ts`, renderer 중립 package마다 `test/architecture/renderer-neutral-boundary.spec.ts`:
  `packages/shared`·`packages/legal/contract`·`packages/legal/util`·`packages/account/contract`·`packages/profile/contract`·
  `packages/profile/util`·`packages/safety/contract`·`packages/safety/util`·`packages/moderation/util`·`packages/notifications/contract`·
  `packages/product-metrics/contract`)
- 근거: 새 화면 계층 lint와 같은 방식이라 editor와 기존 lint·test 명령이 돌고 새 dependency가 없다. Web model은 `pnpm lint`·
  `pnpm check`·CI Web lint가 막고, renderer 중립 package의 src 전체는 package마다 spec의 실제 src lint가 `pnpm shared:test`·CI Shared
  contract gate에서 막는다(`pnpm shared:lint`도 열한 package의 src·test 전체를 lint한다). 전역 판정이 scope를 봐서 같은 이름의 지역
  변수(Legal contract `contract.ts`의 `document` 매개변수)를 통과시킨다. flat config는 같은 규칙을 다시 정한 뒤 블록의 option으로
  앞 option을 바꾸므로 model 블록이 앞 규칙을 다시 담고 test가 effective config로 확인한다. 새 JSX transform은 `react/jsx-runtime`
  import를 source에 쓰지 않아 import 규칙만으로는 JSX를 못 잡으므로 JSX 문법을 막는다. `process`는 `process.env`를 포함해 전역 전체를
  막는다(React Native에 Node `process` 계약이 없다). 불확실성은 이름 목록 밖 전역, type 위치의 DOM 참조(`HTMLElement`·`MouseEvent`
  같은 type 이름, `typeof window`), 문자열로 만든 경로, 상대 경로 중간의 `..`, model 깊이별 마지막 블록보다 깊은 파일의 `model/` 밖
  상대 경로, `import.meta`, `/// <reference …>` 지시문, `require` 별칭 호출과 `require.resolve`, shared에서 package 밖 `.d.ts`를
  가리키는 `import type`(package 밖 `.ts`는 `tsc` `rootDir`가 TS6059로 막는다)이고 리뷰가 맡는다. 결정적 PASS는 선언 범위 안의 판정이고 React Native 호환 PASS가 아니다. 비가역이 아니고 설정 revert로
  되돌린다
- 기각한 대안: TypeScript compiler API test(전역을 scope로 가리려면 type checker가 필요하고 editor 피드백이 없으며 판정 code가 두
  package에 중복된다), 파일 문자열 scan test(`document` 매개변수 오탐, 여러 줄 import 같은 문법 한계), 새 공통 ESLint preset(각
  package config에 블록만 더한다)
- 이전 선택: 2026-10-20 블록 자리는 Web과 `packages/shared` 두 package의 ESLint config, 규칙 test는 그 둘의 spec. 바꾼 이유: 검사 범위가
  renderer 중립 type domain library로 넓어져(`fe.comp.renderer-neutral-guard-scope`) 그 package마다 같은 블록과 spec을 둔다. 출처
  #1084, Owner 확인 2026-12-01
- 재검토 조건: 이름 목록 밖 전역이 리뷰에서 실제로 나올 때(목록 개정), ESLint major 상향으로 core 규칙 동작이 바뀔 때(fixture 재실행)
- 출처: #659, Owner 확인 2026-10-20. domain library 블록은 #1084, Owner 확인 2026-12-01. account·profile library 블록은 #1161,
  Owner 확인 2026-12-06
- pack 결정: 없음

#### fe.comp.renderer-neutral-import-allowlist

- 판정: Ask
- 상태: validated
- 고른 선택지: 허용 목록만 통과하고 나머지는 실패한다(fail-closed). screens model은 같은 `model/` 안 상대 경로·새 화면 계층 공용 순수
  module `src/screens/ui/model/`로 가는 상대 경로(`../../ui/model/…`, `ui/model/` 뒤 `..` 없음)·`@repo/shared/**`·renderer 중립 type의
  domain library(`@repo/<domain>-contract`·`@repo/<domain>-util`, 하위 경로 없음)·`zod`다. shared는 package 안 상대 경로·`zod`·공유
  package가 쓰는 domain contract(`@repo/legal-contract`·`@repo/account-contract`·`@repo/profile-contract`), Legal·Profile·Safety·
  Notifications contract는 package 안 상대 경로와 `zod`, Legal util은 package 안 상대 경로·`@repo/legal-contract`·`zod`, 제품 분석 contract는 package 안 상대 경로·`@repo/profile-contract`·`zod`, Account contract는 package 안
  상대 경로·`@repo/legal-contract`·`@repo/profile-contract`·`zod`, Profile util은 package 안 상대 경로·`@repo/profile-contract`·`zod`다. domain library의 다른 type(`feature-*`·`ui-*`·`data-access-*`)은 실패한다. `ui/model/`도 같은 model 규칙을 받고 `@/screens/ui/model` alias는 다른 `@/`처럼 실패한다. Next.js·React·React DOM·React Native·Expo·Node builtin·`@/` Web alias·목록 밖 package는
  값·`import type`·inline `type`·`export … from`·`export *`·`import x = require()` 모두 실패하고, 진단 메시지는 금지 family와 허용
  목록, 새 화면 계층 README 경로를 담는다
- 근거: 목록에 없는 renderer 의존과 alias를 거친 간접 의존(model이 `@/screens/<기능>` 공개 entry를 import하면 React 화면이 따라온다)을
  이름 목록 없이 막는다. 지금 shared는 상대 경로 밖으로 `zod`와 그 domain contract만 import해 위반이 0이다. Landing과 Legal model이 같은 순수 규칙(판
  주소·적용일 표기, 공용 고지 문구)을 함께 써서 그 자리를 `ui/model/` 하나로 열었다. 공개 열람 계약 밖의 화면 규칙이라 `@repo/shared`가
  아니고, `@/` alias를 열면 Web 전체가 model로 들어오므로 상대 경로만 연다. domain library는 이름이 아니라 type으로 연다. contract·util
  type은 renderer 중립 검사를 받는 package이고(`fe.comp.renderer-neutral-guard-scope`) project graph의 tag 허용 표에서 `type:contract`·
  `type:util`이 contract·util·config type만 의존한다. 같은 검사가 `@repo/<domain>-contract`·`-util` 이름에 그 type tag를 요구하고
  두 type의 외부 runtime 의존을 `zod`로 제한하므로(`infra.arch.code-unit`), 다음 domain library도 결정 개정 없이 들어오고 React
  화면을 끌고 오지 않는다.
  model이 다른 type의 package나 다른 기능 model을 쓰려면 이 결정을 개정해야 한다. 비가역이 아니고 설정 revert로 되돌린다
- 기각한 대안: 금지 family 목록(목록 밖 renderer 의존과 막지 않은 alias가 통과한다), 공용 규칙을 `@repo/shared`에 두기(API와 함께 쓰는
  계약이 아닌 화면 표기다), `@/screens/ui/model` alias 허용(alias 하나를 열면 다른 `@/` 경로와 구분하는 규칙이 더 든다)
- 이전 선택: 2026-10-20(2026-11-17 `ui/model/` 개정 포함) screens model 허용 목록은 같은 `model/` 안 상대 경로·`ui/model/` 상대
  경로·`@repo/shared/**`·`zod`, shared는 package 안 상대 경로와 `zod`. 바꾼 이유: Legal contract와 순수 규칙이 공유 package에서 domain
  library 둘로 옮겨져 Legal·Landing·`ui/model` model 다섯 파일이 그것을 import하고(재검토 조건 "model에 새 순수 package가 필요할 때"),
  공유 package의 가입 요청·백오피스 Legal API contract도 Legal contract를 import한다. 이름 둘만 여는 안은 고르지 않았다(다음 domain
  library마다 개정). 출처 #1084, Owner 확인 2026-12-01
- 이전 선택: 2026-12-01 shared는 package 안 상대 경로·`zod`·Legal contract, domain library는 Legal contract·util 둘. 바꾼 이유:
  account·profile contract와 profile 점수 규칙이 공유 package에서 domain library 셋으로 옮겨져, 공유 package의 남은 갈래(현재 사용자·
  home·season·roommate search·campus·dormitory)가 account·profile contract를, account contract가 profile·Legal contract를, profile
  util이 profile contract를 import한다. 출처 #1161, Owner 확인 2026-12-06
- 재검토 조건: `ui/model/` 밖의 다른 기능 model을 써야 할 때, 공용 규칙이 API와 함께 쓰는 계약이 될 때(`@repo/shared`나 그 domain의
  contract library로 옮김), model에 contract·util 밖 type의 package나 새 순수 package가 필요할 때
- 출처: #659, Owner 확인 2026-10-20. `ui/model/` 상대 경로는 #1012, Owner 확인 2026-11-17. renderer 중립 type domain library는 #1084,
  Owner 확인 2026-12-01. 그 이름·외부 의존 검사는 #1084, Owner 확인 2026-12-02. account·profile library 허용 목록은 #1161, Owner
  확인 2026-12-06
- pack 결정: 없음

#### fe.comp.route-entry-import-guard

- 판정: Ask
- 상태: validated
- 고른 선택지: 기능 내부 import를 막는 lint 블록은 `src/screens/**`에만 둔다. `src/app` route 파일은 공개 entry만 import하고, 이를
  route test(`apps/web/src/app/page.test.ts`: `/`는 `@/screens/landing`의 `LandingScreen`만 렌더링,
  `apps/web/src/app/not-found.test.ts`: 없는 주소는 `@/screens/not-found`의 `NotFoundScreen`만 렌더링,
  `apps/web/src/app/legal-routes.test.tsx`: `/privacy`·`/terms`와 그 `not-found.tsx`는 `@/screens/legal`만 import,
  `apps/web/src/app/legal-version-list-routes.test.tsx`: `/privacy/versions`·`/terms/versions`도 같음,
  `apps/web/src/app/auth-routes.test.ts`: `/login`·`/find-email`·`/signup`·`/password-reset`·`/reconsent`·`/account`·`/account/{password,devices,delete}`는
  `src/auth` controller에 page를 넘기고 그 route 파일과 auth controller는 공개 entry(`@/screens/auth`와 흐름마다 하나인
  `@/screens/auth/{login,find-email,signup,password-reset,reconsent}`, `@/screens/account`와 화면마다 하나인
  `@/screens/account/{password,devices,delete}`)와 `@/screens/ui/**`만 import하고 한 흐름·화면은 다른 흐름·화면의 entry를 import하지 않음,
  `apps/web/src/app/settings-routes.test.ts`: `/settings`·`/settings/recovery-email`·`/settings/about`·`/me`·`/me/nickname`·
  `/me/profile`·`/me/profile/{campus,gender,college,birth-year}`는 `src/settings` controller로 로그인을 확인하고 그 route 파일과 controller는
  공개 entry(`@/screens/settings`)와 `@/screens/ui/**`만 import함(계정·인증 화면의 공개 entry는 이동 경로와 거절 판단),
  `apps/web/src/app/support-routes.test.ts`: `/support`·`/support/faq`·`/support/faq/[id]`·`/support/inquiries`·`/support/inquiries/new`·
  `/support/inquiries/[id]`는 `src/support` controller를 그리고 그 route 파일과 controller는 공개 entry(`@/screens/support`)와
  `@/screens/ui/**`만 import함(계정·인증 화면의 공개 entry는 위와 같음). 로그인은 문의 화면 셋의 controller만 확인함,
  `apps/web/src/app/notifications-routes.test.ts`: `/notifications`는 `src/notifications` controller로 로그인을 확인하고 그 route 파일과
  controller는 공개 entry(`@/screens/notifications`)와 `@/screens/ui/**`만 import함(계정·인증 화면의 공개 entry는 위와 같음). root layout은
  실시간 연결 code를 동적 import로만 받음,
  `apps/web/src/app/notices-routes.test.ts`: `/notices`·`/notices/[noticeId]`는 `src/notices` controller를 그리고 그 route 파일과
  controller는 공개 entry(`@/screens/notices`)와 `@/screens/ui/**`만 import함(계정 화면의 공개 entry는 거절 판단). 로그인은 확인하지 않음,
  `apps/web/src/app/safety-routes.test.ts`: `/account/records`·`/account/records/reports/[id]`·`/account/records/measures/[id]`·`/account/blocks`·`/restricted`·`/restricted/withdrawal`은
  `src/safety` controller를 그리고 그 route 파일과 controller는 공개 entry(`@/screens/safety`, 문의의 `@/screens/support`)와 `@/screens/ui/**`만
  import함(계정·인증 화면의 공개 entry는 위와 같음),
  `apps/web/src/app/error-routes.test.ts`: `error.tsx`·`global-error.tsx`는 화면 계층에서 `@/screens/error`만 import하고 그
  `ErrorScreen`을 렌더링)와 리뷰가 확인한다([새 화면 계층 import 규칙](../../../apps/web/src/screens/README.md#import-규칙))
- 근거: 새 화면 계층을 쓰는 route는 `/`, 없는 주소(`app/not-found.tsx`), `/privacy`, `/terms`, 그 판 목록 둘(`/privacy/versions`, `/terms/versions`), `/login`, `/find-email`, `/signup`, `/password-reset`,
  `/reconsent`, `/account`, `/account/password`, `/account/devices`, `/account/delete`, 설정·내 정보 열(`/settings`, `/settings/recovery-email`, `/settings/about`,
  `/me`, `/me/nickname`, `/me/profile`, `/me/profile/campus`, `/me/profile/gender`, `/me/profile/college`, `/me/profile/birth-year`), 고객센터 여섯(`/support`,
  `/support/faq`, `/support/faq/[id]`, `/support/inquiries`, `/support/inquiries/new`, `/support/inquiries/[id]`), 알림함(`/notifications`), 공지
  둘(`/notices`, `/notices/[noticeId]`), 신고·제재 기록과 차단 관리 넷(`/account/records`, `/account/records/reports/[id]`,
  `/account/records/measures/[id]`, `/account/blocks`), 정지된 회원의 화면 둘(`/restricted`, `/restricted/withdrawal`)과 오류 화면(`app/error.tsx`·`app/global-error.tsx`) 마흔둘이다.
  모두 공개 entry의 화면을 고르는 짧은 파일이고 Legal 문서 두 route와 판 목록 두 route는 각각 test 파일 하나가 source 글과 렌더로 본다. Auth·계정·설정·고객센터·알림함·공지·신고 기록·차단 관리 route는
  화면 계층 밖 controller(`src/auth`, `src/settings`, `src/support`, `src/notifications`, `src/notices`, `src/safety`)가 session·입력 상태를 정해 화면을 그리고, 그 controller도 lint 블록 밖이라 같은 test가 source
  글로 본다. 인증 화면의 공개 entry는 흐름마다 나눈다: entry 하나이면 세 화면이 모든 인증 화면의 code를 함께 받아 `/login` 첫 script가
  317.0KB였고, 나누면 293.3KB다(gzip, production build, 2026-12-12. 로그인 form은 script가 붙어야 입력을 받는다). 계정 화면의 공개
  entry도 같은 이유로 화면마다 나누고, 도착 화면과 함께 쓰는 값만 `@/screens/account`에 둔다.
  `src/app/**`에 lint 블록을 더하면 앱 전체 블록의 `no-restricted-imports` option을 그
  블록에 다시 담아야 한다(flat config는 같은 규칙의 뒤 option이 앞 option을 바꾼다, `fe.comp.renderer-neutral-guard-tool` 근거).
  비가역이 아니고 test·설정 revert로 되돌린다
- 기각한 대안: `src/app/**` route 파일의 screens 기능 내부 import를 lint error로 막기(2026-10-22 고른 것. 짧은 route 파일 둘인 지금은 앱
  전체 제한을 다시 담는 설정 비용이 막는 범위보다 크다), 인증 화면의 공개 entry 하나 유지(뒤에 더하는 인증 화면마다 `/login`이 무거워진다)
- 재검토 조건: Main을 새 계층으로 만들 때, route 파일이나 auth controller가 기능 내부 경로를 import한 사례가 리뷰에서 나올 때
- 출처: #671, Owner 확인 2026-10-26. 두 번째 route(없는 주소)에서 결정 유지는 #913, Owner 확인 2026-11-17. Legal route(넷)에서 결정
  유지는 #1012, Owner 확인 2026-11-17. Auth route(`/login`·`/account`)에서 결정 유지는 #1198, Owner 확인 2026-12-12. 오류 화면
  route(`error.tsx`·`global-error.tsx`)에서 결정 유지는 #1198, Owner 확인 2026-12-12. 가입·비밀번호 찾기 route와 흐름마다 나눈 공개
  entry는 #1203, Owner 확인 2026-12-12. 재동의·계정 화면 route와 화면마다 나눈 계정 공개 entry는 #1217, Owner 확인 2026-12-13. 설정·내 정보 route(스물둘)에서
  결정 유지는 #1346, Owner 확인 2026-12-21. 고객센터 route(스물여덟)에서 결정 유지는 #1368, Owner 확인 2026-12-21.
  공지 route(서른하나)에서 결정 유지는 #1413, Owner 확인 2026-12-22. 이메일 찾기·복구 이메일 route(서른일곱)에서 결정 유지는 #1467,
  Owner 확인 2026-12-23
- pack 결정: 없음

## rendering-boundary

이 절의 설정 원본은 `apps/web/react-compiler.config.ts`이고 적용 범위·확인 방법은
[Web infra CI/test/config 기준](../frontend/web-infra-ci-test-config.md#nextjs-production-baseline)이 소유합니다. 측정은
[React Compiler evidence](../../evidence/frontend/react-compiler-evidence.md)입니다.

#### fe.render.react-compiler

- 판정: Ask
- 상태: validated
- 고른 선택지: Web(`apps/web`) 전체에 React Compiler를 `infer` mode로 켠다(`panicThreshold: 'none'`, 기존 memoization 보장 유지
  `enablePreserveExistingMemoizationGuarantees: true`). option 원본은 `apps/web/react-compiler.config.ts` 하나이고 Next build·Vitest·
  Storybook이 같은 값을 쓴다. Vitest·Storybook은 Next browser build가 compile하는 파일을 모두 compile하고, Next가 compile하지 않는
  App Router server module과 test·story·fixture 코드는 뺀다(경로 근사라 `src/app` 밖 server 전용 component는 더 compile한다). 기존 `useMemo`·`useCallback`은 지우지
  않는다. compile된 뒤 깨지는 component는 코드를 Rules of React에 맞게 고치고, 그럴 수 없을 때만 `"use no memo"`와 이유·보호 test를 둔다
- 근거: Next 16에서 top-level stable 설정이고, compiler lint 위반이 0건이었다. 채팅방처럼 입력 상태와 긴 목록이 한 component에 있는
  화면은 글자마다 목록 전체를 다시 그렸고, compile 뒤 입력 중 JS 실행이 크게 줄었다. 비용은 cold build 시간과 client JS 증가이고 측정
  중단 조건 안이었다(evidence). test runner도 같은 compiler를 거쳐 production과 같은 코드를 검사한다. 비가역이 아니고 설정 revert나
  `reactCompiler` 줄과 test runner의 compiler plugin을 빼는 commit으로 되돌린다
- 기각한 대안: annotation mode pilot 뒤 확대(#293 원문 순서. lint 위반 0건이라 단계가 필요 없었다), production build만 켜기(test가
  compile된 코드를 검사하지 못한다), test runner마다 option을 따로 쓰기(값이 어긋날 수 있다), Rust compiler(`oxc-transform-react`)와
  Next `experimental.turbopackRustReactCompiler`(experimental), compile을 건너뛴 파일 전체를 이 변경에서 고치기(화면 코드가 넓게
  바뀐다. 측정 대상인 채팅방만 고쳤다)
- 재검토 조건: build 시간이나 client JS 증가가 evidence의 중단 조건을 넘을 때, 배포 환경 Web Vitals(LCP·INP)가 나빠질 때,
  `"use no memo"` 파일이 셋을 넘을 때, `@vitejs/plugin-react`가 Rust compiler를 stable로 낼 때, compile을 건너뛴 화면을 다시 만들 때
- 출처: #293, Owner 확인 2026-10-31
- pack 결정: 없음

## state-data-cache

#### fe.state.last-value-first

- 판정: Ask
- 상태: validated
- 고른 선택지: 같은 탭에서 한 번 읽은 회원 화면을 다시 열면 앞에 읽은 값을 첫 그림부터 보이고, 접속 확인과 읽기는 처음 열 때와 똑같이 뒤에서 해 다르면 움직임 없이
  바꾼다. 새로 읽지 못하면 앞 값을 두고 그 위에 실패 안내를 보인다. 값은 탭의 메모리에만 두고 새 library를 쓰지 않는다. 회원의 값을 언제까지 쓰고 언제 지우는지는
  [인증 정책](../../policies/authentication.md) `AU-R76`이, 화면에서 고르는 방법은
  [새 화면 계층](../../../apps/web/src/screens/README.md#다시-연-화면)이 갖는다
- 예외: 이용 제한 화면, 조치 상세, 이의 결정은 기억하지 않는다. 접속 기기와 복구 이메일은 기억하되 새로 읽지 못하면 앞 값을 지우고 실패만 보인다
- 근거: 화면은 접속 확인 뒤에 자료를 읽고 옮길 때마다 새로 만들어져, 운영에서 빠른 망으로도 0.06~0.12초(가운데 값) 비었다. 막대를 늦게 보이는 것으로는 빈 순간이
  남는다. 앞 값을 첫 그림에 쓰면 빈 순간이 없고, 확인과 읽기의 차례가 그대로라 누가 무엇을 볼 수 있는지는 지금처럼 서버가 정한다. 다른 기기에서 바꾼 값은 새로
  읽는 동안 옛 값이 보일 수 있고, 회원의 값은 대부분 자기만 바꾸므로 이를 받아들인다. 비가역이 아니고 `usePageRead`와 기억의 revert로 되돌린다
- 기각한 대안: `sessionStorage`·IndexedDB·service worker(회원의 값이 기기에 남아 함께 쓰는 컴퓨터에 맞지 않는다), HTTP cache header(답이 첫 그림 뒤에 와 한두
  장면이 빈다), router의 저장과 미리 읽기(화면 틀만 저장한다), 서버에서 값까지 그리기(누른 뒤 화면이 뜨기까지 길어지고 접속 확인의 구조를 바꿔야 한다), 저장
  library(필요한 것은 꺼내기와 지우기 둘이다), 낙관적 업데이트(저장 단추의 답을 기다리지 않는 방법이라 화면 이동과 다른 문제다)
- 재검토 조건: 화면을 서버에서 자료와 함께 그리게 될 때, 여러 화면이 같은 값을 서로 맞춰야 하는 일이 늘 때(library를 다시 본다)
- 출처: #1563, Owner 확인 2026-12-27
- pack 결정: 없음

#### fe.state.quiet-retry

- 판정: Ask
- 상태: validated
- 고른 선택지: 서비스가 답하지 않은 접속 확인과 읽기는 실패로 보이지 않고 보던 화면 뒤에서 답을 받을 때까지 다시 한다. 다시 하는 간격은 늘리고 회원마다 흩뜨리며, 다시
  연결되거나 회원이 탭으로 돌아오면 바로 한다. 기다림이 길어질 때만 화면 아래의 작은 안내 하나가 알리고, 더 길어지면 '다시 시도' 단추를 준다. 한 탭의 접속 확인은 하나로
  모은다. 회원에게 보장하는 것은 [인증 정책](../../policies/authentication.md) `AU-R54`가, 화면에서 쓰는 방법은
  [새 화면 계층](../../../apps/web/src/screens/README.md#연결이-느리거나-끊길-때)이 갖는다
- 예외: 저장·보내기·탈퇴처럼 바꾸는 요청은 저절로 다시 보내지 않고 누른 자리에서 실패를 알린다. 서비스가 거부한 답은 다시 묻지 않고 화면의 실패 안내가 보인다.
  `/main`의 확인 실패 화면은 그대로 둔다
- 근거: 잠깐의 끊김에 화면 전체를 실패 화면으로 바꾸면 회원이 보던 것과 하던 일을 잃고, 대부분은 몇 초 뒤 저절로 풀린다. 안내가 layout 한 곳에 있어 새 화면도 따로 만들지 않고
  같은 말을 한다. 비가역이 아니고 revert로 되돌린다
- 기각한 대안: 화면마다 실패 화면과 '다시 확인'(짧은 끊김에도 화면이 바뀐다), 읽기 library의 재시도(접속 확인과 읽기의 기다림을 한 안내로 모으지 못하고 dependency가
  는다), 처음부터 보이는 안내(짧은 끊김마다 깜빡인다), 화면 위의 띠(화면을 민다)
- 재검토 조건: 앱으로 옮겨 연결 상태를 기기가 알려 줄 때, 바꾸는 요청을 모아 두었다 보내는 기능이 필요할 때
- 출처: #1605, Owner 확인 2026-12-28
- pack 결정: 없음

#### fe.state.talk-opens-last

- 판정: Ask
- 상태: validated
- 고른 선택지: 글이 차례로 쌓이는 대화 화면은 마지막 글에서 연다. 제목과 쓰는 칸은 제자리에 두고 대화 칸만 움직인다. 낮은 창과 큰 글자에서는 화면 전체가
  움직인다. 처음 놓일 때 마지막 글로 옮긴다. 열어 둔 사이 온 글은, 끝을 보고 있으면 따라 보이고 위를 읽고 있으면 옮기지 않고 단추로 알린다. 마지막 글이 맨 위에서도
  보이면 맨 위에 그대로 둔다. 초점은 옮기지 않아 화면 읽기 프로그램과 키보드는 제목부터 시작한다. 지금은 문의 상세가 쓰고, 나중의 채팅도 같은 부품을 쓴다. 화면에서
  쓰는 방법은 [새 화면 계층](../../../apps/web/src/screens/README.md#대화를-여는-자리)이 갖는다
- 예외: 맨 위에 먼저 읽을 것이 있으면 맨 위에서 연다(이의 결과, 방금 보낸 뒤의 안내)
- 근거: 대화를 다시 여는 회원은 대개 새로 온 글을 보러 온다. 채팅에서 익숙한 자리와 같다. 화면 전체가 움직이면 긴 대화에서 제목과 쓰는 칸이 함께 밀려난다.
  비가역이 아니고 revert로 되돌린다
- 기각한 대안: 처음 글부터 열기(대화가 길수록 새 글이 멀다), 주소의 `#`으로 마지막 글을 가리키기(목록·알림·메일의 모든 link가 마지막 글을 알아야 하고 초점까지 옮긴다),
  글을 거꾸로 쌓기(화면 읽기 프로그램이 읽는 차례가 보이는 차례와 어긋난다), 온 글을 늘 따라가기(위를 읽던 회원이 자리를 잃는다), 온 글을 따라가지 않기(앞의 것. 끝을 보던
  회원도 새 글을 보려면 내려야 한다)
- 재검토 조건: 글을 나누어 읽는 긴 채팅을 만들 때, 읽지 않은 첫 글에서 여는 기능을 만들 때
- 출처: #1606, Owner 확인 2026-12-30. 고정한 틀과 열어 둔 사이 온 글은 #1692, Owner 확인 2027-01-01
- pack 결정: 없음

## design-system

이 절의 값은 [시각 값 token](../../../apps/web/src/styles/tokens/README.md)·[Landing 화면](../../../apps/web/src/screens/landing/README.md)·
[Legal 화면](../../../apps/web/src/screens/legal/README.md) README가, 백오피스 항목(`/backoffice`)의 값은 [백오피스 디자인 지침](../../../apps/backoffice-web/src/ui/README.md)이 소유하고, 여기에는
판정과 근거만 둔다.

#### fe.ds.token-layer

- 판정: Ask
- 상태: validated
- 고른 선택지: semantic token 파일. DTCG JSON(`apps/web/src/styles/tokens/*.tokens.json`과 resolver `knu.resolver.json`)이 원본이고
  생성기가 Tailwind `@theme`·`:root` CSS(`tokens.generated.css`)를 만든다. 색 기본 문맥은 라이트이고 `palette: dark`는 nestable
  선택자 `[data-palette='dark']`와 `prefers-color-scheme: dark` 안 `[data-palette='auto']`(인증·계정·설정·내 정보·고객센터·공지 화면 root가 OS
  색 설정을 따름) 문맥 하나, `motion: reduced`는 `prefers-reduced-motion` 문맥이다. 글꼴 역할은 `font-body`와 인증·계정·설정·내 정보·고객센터·공지·법적 문서
  화면의 `font-auth`(Pretendard Variable self-host, 그 화면들의 route layout만 load)다. 새 화면 계층만 쓰고 기존 화면
  theme(`globals.css`·`knu.css`)은 바꾸지 않는다. 지금 화면이 쓰는 역할만 둔다
- 근거: 영향은 새 화면 계층 style 전체이고 되돌림은 `costly`(모든 style 참조)다. 값이 한 곳에 있고 원본과 생성 CSS의 차이는 drift
  test가 `pnpm check`에서 잡는다. 문맥이 nestable이라 어두운 페이지 안의 밝은 창, 밝은 페이지 안의 밤 그림처럼 겹쳐도 바깥 값이
  남지 않는다. 화면의 raw 색·임의 값은 lint error다. Auth가 처음 쓴 상태 역할(danger·caution·positive)·auto 문맥·글꼴 역할도 같은
  원본·생성기·대비 test에 든다. auto는 CSS media 조건이라 script 없이 첫 그림부터 OS 설정을 따른다. 비가역이 아니고 token JSON·생성
  CSS revert로 되돌린다
- 기각한 대안: framework theme 설정에 값을 직접 두기(style 도구를 바꾸면 값을 함께 옮겨야 한다. 지금은 생성기가 theme을 만든다),
  다크 값을 화면 CSS에 따로 두기(값 원본이 둘이 된다), 화면별 값(`web-fe-design-system.md F1` 결함)
- 재검토 조건: Auth·Legal·Main을 새 계층으로 만들어 역할을 더할 때(token README의 "token 추가와 이름"), 두 번째 renderer를 승인할 때
  (token 출력 형식), 기존 화면 theme을 지울 때
- 출처: #671, Owner 확인 2026-10-26. Auth 상태 역할·`palette: auto` media 문맥·글꼴 역할은 #1198, Owner 확인 2026-12-12. 고객센터
  화면이 그 문맥과 글꼴을 씀은 #1368, Owner 확인 2026-12-21. 공지 화면은 #1413, Owner 확인 2026-12-22
- pack 결정: [fe.ds.token-layer](../../development/agent-workflows/domain/swe-web/fe.md#fedstoken-layer)

#### fe.ds.token-layer/backoffice

- 판정: Ask
- 상태: validated
- 고른 선택지: semantic token 파일. 백오피스 Web의 `apps/backoffice-web/src/app/globals.css` 한 파일이 원본이고 생성기가 없다.
  확정한 시각 방향의 raw 값을 `@theme`에 두고, 다른 theme 변수를 참조하는 값(고정폭 글꼴, 좁은 카드 폭)만 `@theme inline`이다.
  색(셸·층·글자·선·브랜드·로고·상태 다섯 의미·면 채움·scrim)·글자 단계·radius·그림자(drawer·확인 창 하나) 역할 이름과, 폭에 따라
  바뀌는 밀도 값(page·카드 여백, 카드 사이, 표 칸·입력·menu 줄 여백, 위 막대 높이, 사이드바·목록·drawer 폭)의 spacing 역할 이름을
  둔다. 폭별 값은 같은 이름을 `:root` media query(1024 미만, 1024~1279)로 바꾼다. 작은 간격은 Tailwind 기본 배수다. 라이트 하나이고
  지금 화면이 쓰는 역할만 둔다. 화면 code(`src/**`, test 밖)와 `.storybook/**`의 Tailwind 기본 팔레트·글자 크기·radius·shadow·임의
  값은 lint error다. 사용자 Web token은 쓰지 않는다
- 근거: 영향은 백오피스 화면 style 전체이고 되돌림은 `costly`(모든 style 참조)다. 내부 운영 도구라 화면이 적고 색 문맥(어두운
  판·motion)이 없어 생성기·drift test 비용이 이득보다 크다. 값이 한 파일에 있어 시각 방향을 바꿀 때 이름은 두고 값만 바꾼다. 폭별
  값을 같은 이름의 media query로 바꿔 화면 code는 폭마다 class를 나누지 않는다. 사용자 Web과 같은 lint 방식이라 리뷰 기준
  (`web-fe-design-system.md F1`)이 같다. 비가역이 아니고 CSS·class revert로 되돌린다
- 이전 선택: 2026-11-24 값은 Tailwind 기본 theme 변수 참조(`@theme inline`, 지침이 생기기 전 화면 모양의 alias), 간격은 Tailwind 기본
  배수만. 바꾼 이유: Owner가 시각 방향을 확정해 이름은 두고 값을 확정 값으로 바꾸고(앞 기록이 정한 방식) 폭별 밀도 값을 더함. 출처
  #994, Owner 확인 2026-11-24
- 기각한 대안: DTCG JSON과 생성기(사용자 Web 방식, 이 규모에 무겁다), 사용자 Web token 공유(미감을 자동으로 물려받고 한쪽 변경이
  다른 쪽을 바꾼다. 다른 앱 import도 막혀 있다), 화면별 값(`web-fe-design-system.md F1` 결함)
- 재검토 조건: 어두운 판을 고를 때(같은 이름에 문맥 값을 더함), 같은 lint 규칙을 세 번째 앱이 쓸 때(`@repo/eslint-config`로 올림),
  백오피스가 사용자 Web과 같은 시각 체계를 쓰기로 할 때
- 출처: #988, #994, Owner 확인 2026-11-24
- pack 결정: [fe.ds.token-layer](../../development/agent-workflows/domain/swe-web/fe.md#fedstoken-layer)

#### fe.ds.copy-authority

- 판정: Inspect
- 상태: known
- 고른 선택지: 정책 고지는 정책 원본, 나머지는 화면의 content 상수. 고지 일곱 개는 `model/landingPolicyCopy.ts`가 문장과 원본 정책
  경로를 함께 소유하고, 고지 시점은 [서비스 책임 범위 정책의 면책 고지 시점](../../policies/service-boundary.md#면책-고지-시점)을
  따른다. 그 밖 화면 문구는 `model/landingCopy.ts`에 둔다. 여러 기능이 함께 보이는 독립 서비스 고지와 문의 이름·주소의 글자는
  `src/screens/ui/model/serviceNotices.ts` 하나가 원본이고 Landing·Legal model과 Auth 바닥 고지가 import한다(고지 항목의 원본 정책
  경로와 보일 영역은 그대로 `landingPolicyCopy.ts`)
- 값이 든 글을 만드는 자리: API는 code와 값(시각, 수, 이름)만 보내고 문장은 화면이 만든다. 새 응답과 고치는 응답은 다음을 따른다. 조치 고지의
  범위와 근거(`scope`·`policyBasis`)가 이렇게 하고, 아직 문장을 보내는 응답은 그 응답을 고칠 때 옮긴다
  - code 목록은 그 domain의 contract library 한 곳에 둔다. 화면은 code마다의 글을 model의 `Record<Code, string>` 하나에 두어, code가 늘거나 줄면
    typecheck가 빠진 글을 알린다
  - 정책이 정한 수는 contract의 상수 하나를 API의 판정과 화면의 글이 함께 쓴다. 회원마다 다른 수는 응답에 값으로 싣는다
  - 오류는 code로 나누고 오류의 message는 화면에 보이지 않는다. 모르는 오류 code에는 기본 글을 보인다. 성공한 응답의 모르는 code에는 기본 글이
    없다. 사용자 Web은 그런 응답을 받지 않으므로, code를 더하거나 뺄 때의 배포 차례는
    [safety contract](../../../packages/safety/contract/README.md#공개-surface)의 규칙을 따른다
  - 예외: 메일은 API가 문장을 완성한다. 회원과 운영자가 쓴 글, DB에 있는 이름, 법적 문서는 받은 그대로 보인다
- 근거: 화면이 정책과 다른 말을 하지 않게 하고, 고지와 법이 정한 처리방침 명칭([legal-basis.md LB-R1](../../policies/legal-basis.md):
  Landing·Legal의 처리방침 링크 이름과 `/privacy` 문서 제목) 밖 문구는 test가 글자로 고정하지 않아 다시 다듬을 수 있다. 같은 고지를
  두 화면이 사본으로 두면 한쪽만 바뀌므로 원본을 하나로 둔다. 원본 정책 경로는
  `scripts/ci/contracts/policy-source-links.test.mjs`가 확인한다. 세 번째 화면인 Auth도 같은 원본을 import해 원본 위치를 바꾸지
  않았다. 새 정책 문서는 더하지 않는다. API가 문장을 완성하면 글자 하나를 고칠 때도 API를 고쳐 배포해야 하고, 화면이 code 없이 문장만 정하면
  정책이 늘거나 줄 때 어긋난다. code 목록을 함께 쓰면 둘 다 막는다. 되돌림은 `easy`
- 기각한 대안: design 초안 문구를 그대로 쓰기, component 안에 문구를 직접 쓰기(둘 다 `web-fe-design-system.md F3` 결함), API가
  완성한 문장을 보내기(글자를 고칠 때마다 API 배포가 필요하다)
- 재검토 조건: 고지 시점·뜻을 바꾸는 정책 개정, 고지 글자가 화면마다 달라져야 할 때(원본 위치)
- 출처: #671, Owner 확인 2026-10-26. 처리방침 링크 명칭 예외는 #898, Owner 확인 2026-11-12. 문서 제목으로 넓힌 명칭 예외와 공용 고지
  원본은 #1012, Owner 확인 2026-11-17. 세 번째 화면(Auth)에서 원본 하나 유지는 #1198, Owner 확인 2026-12-12. 값이 든 글을
  만드는 자리는 #1636, Owner 확인 2026-12-31
- pack 결정: [fe.ds.copy-authority](../../development/agent-workflows/domain/swe-web/fe.md#fedscopy-authority)

#### fe.ds.copy-style

- 판정: Ask
- 상태: validated
- 고른 선택지: 회원 화면과 회원에게 보내는 메일은 뜻에 따라 말투를 나눈다. 이용 제한과 조치, 이의 결정, 탈퇴, 동의, 계정 보안 메일처럼 회원의
  권리나 자료가 바뀌는 것을 알리는 글은 합니다체이고, 단추·입력 안내·오류·알림 목록·일반 문의·설정과 그 밖의 글은 해요체다. 백오피스 화면은 모두
  합니다체다. 화면이 이미 보여 주는 것, 바뀌지 않는 것, 정책이나 구현의 배경은 글로 쓰지 않는다. 맥락을 알려 주기만 하는 글은 화면에서 빼고,
  화면을 볼 수 없는 사람에게 필요할 때만 화면 읽기 프로그램용으로 남긴다. 되돌릴 수 없는 일의 결과, 다시 할 수 있는 때, 다음에 할 일, 동의와 법이
  정한 고지, 개인정보 주의는 보이는 글로 둔다. 면책 고지 네 문장은 지금 문장(합니다체) 그대로 두고, 같은 알아두세요 목록에서 다듬은 고지 두 문장(개인정보
  공개 주의, 신고·문의 위치)도 그 목록에 맞춰 합니다체로 둔다. 같은 행동은 화면 어디서나 한 이름이고(가입: "학교 이메일로
  시작하기"), 320·360px 폭 때문에 헤더만 "시작하기"를 쓴다. 생활패턴 비교 결과는 판정 단계 이름 대신 "생활패턴 적합도"로 부른다.
  과장 형용사와 영문 대문자 label을 쓰지 않고 수치는 한국어 표기 관례를 따른다. 예외로 법적 문서 화면(`/privacy`·`/terms`)의 화면 문구와
  route metadata 설명은 문서 본문과 같은 합니다체다(값은 [Legal 화면 README](../../../apps/web/src/screens/legal/README.md#문구-규칙))
- 근거: 첫 방문 학생에게 짧고 정직하게 말한다. 권리나 자료가 바뀌는 알림은 가볍게 읽히지 않아야 한다. 화면은 모양만으로 기능을 알 수 있어야 하므로
  배경 설명은 읽을 것만 늘린다. 면책 문장은 법적 책임 문구라 표현을 바꾸지 않는다(서비스 이름이 바뀌면 주어 이름만
  바꾸고 Owner가 전후 대조를 확인한다). 판정 단계 이름은 랜딩에 판정 화면이 없어 뜻 없이 굳는다. 법적 문서 화면은 한 화면이 한
  문서이고 판의 효력을 알리는 안내가 법적 고지라 본문과 같은 말투로 둔다. 비가역이 아니고 문구 revert로 되돌린다
- 기각한 대안: 합니다체 전체(2026-10-22 Owner가 해요체를 골랐다), 모든 글의 말투를 lint로 검사(한 화면에 두 말투가 뜻에 따라 섞여 잘못 잡는 것이
  많다. 합니다체로 정한 글 상수만 그 화면의 test가 본다), 면책 문장을 해요체로 맞추기(법적 문구 변경), 헤더도 긴 이름(320·360px
  폭 헤더에 로고·로그인과 함께 들어가지 않는다)
- 이전 선택: 2026-10-22 면책 고지와 법적 문서 화면 밖은 모두 해요체. 바꾼 이유: 제재·이의·탈퇴·동의를 알리는 글이 생겼고, 그 글은 법적 문서처럼
  분명하고 정중해야 한다. 출처 #1507, Owner 확인 2026-12-25
- 재검토 조건: 면책 문장을 전문가 검토로 바꿀 때, 판정 화면을 랜딩에 보일 때
- 출처: #671·#706, Owner 확인 2026-10-22·2026-10-26·2026-10-28. 법적 문서 화면 예외는 #1012, Owner 확인 2026-11-17. 말투를 나누는 기준,
  넣지 않을 글, 메일과 백오피스까지의 적용은 #1507, Owner 확인 2026-12-25
- pack 결정: 없음

#### fe.ds.motion-usage

- 판정: Ask
- 상태: validated
- 고른 선택지: 등장 효과는 내용만 떠오르게 한다. 섹션 글자는 스크롤로 들어올 때 투명한 흐림에서 또렷해지고, 첫 화면 제목 줄과 그 밖
  효과는 글자를 불투명하게 둔 채 transform·장식만 움직인다. 처음 그린 화면과 대비 검사는 늘 최종 상태를 본다. 시간은 token
  duration·easing으로 쓰고, token 밖 시간(떠다님 길이, 질문 상자 타이핑 timer, 방의 답을 넘기는 간격)은 이유와 함께 Foundations/Motion에 적는다.
  motion 줄이기 설정에서는 모든 duration이 0ms가 되어 바로 끝나고 스크롤 등장도 걸리지 않는다. 스스로 반복하는 움직임(첫 화면 질문
  넘김, 랜딩의 그림과 방의 답)에는 멈춤 버튼을 둔다(WCAG 2.2.2). 할 일을 하러 온 인증 화면의 그림은 버튼 대신 5초 안에 저절로 멎고, 회원이 무엇을 했을 때만 다시 움직인다(Owner 2026-12-29). 스크롤을 따라 움직이는 랜딩의 그림은 `fe.ds.living-picture`가 정한다. 예외는 일이 끝날 때까지만 도는 진행 표시(오류 화면의 새로고침 아이콘, 읽는 동안의
  스켈레톤)이고, 이유는 Foundations/Motion에 적는다
- 근거: 섹션이 바뀌는 것을 보이되 읽을 때는 글자가 최종 상태로 있다. 동작 원본이 token 문맥 하나라 설정 하나로 모든 움직임이
  멈춘다. 두 번째 화면인 Legal은 등장 효과도 상태 전환도 없어 같은 결정 안에 든다. 세 번째인 Auth는 질문이 바뀔 때 새 질문이
  그 방향에서 들어오는 움직임 하나이고, 글자는 불투명하게 둔 채 자리만 움직인다. 예외 화면(404·오류)도 등장 효과가 없고 움직임은 새로고침 아이콘의 회전 하나다. 비가역이 아니고 utility revert로 되돌린다
- 기각한 대안: 상태 변화에만 짧게(120ms·200ms), 등장·scroll motion 없음(2026-10-22 고른 것. 탐색에서 Owner가 등장 효과를 골랐다),
  섹션 띠가 펼쳐지는 등장(Owner가 고르지 않음)
- 재검토 조건: 등장 효과가 LCP·CLS 측정을 나쁘게 할 때, 다른 화면이 새 계층으로 올 때
- 출처: #671, Owner 확인 2026-10-23·2026-10-26·2026-10-27(글자가 흐림에서 들어오는 지금 화면을 기록에 맞춤). Legal 사례는 #1012, Owner
  확인 2026-11-17(목차 rail과 그 색 전환은 #1614, Owner 확인 2026-12-28에 없앰). Auth·예외 화면 사례는 #1198, Owner 확인 2026-12-12
- pack 결정: 없음

#### fe.ds.living-picture

- 판정: Ask
- 상태: validated
- 고른 선택지: 랜딩의 그림은 저장소의 밤·새벽 그림을 WebGL shader 하나로 움직이고, 스크롤 위치가 장면을 정해 밤에서 아침으로 이어진다. 글이 서로 자리를 바꾸는 곳(세 단계, 겹치는 카드)은 스크롤이 바뀌는 때만 정하고, 바뀌는 움직임은 제 시간에 끝난다. 어디에서 멈춰도 글이 겹친 채 남지 않는다(Owner 2026-12-31). 서버가 그린
  `<img>`가 먼저 나오고, 그리는 code는 문서를 다 읽은 뒤 따로 받아 그 그림 위에 겹친다. WebGL이 없거나 소프트웨어로만 그리거나 기기가 따라오지 못하면
  그림으로 남는다. 멈춤 버튼 하나가 저절로 움직이는 것을 모두 멈추고, motion 줄이기에서는 처음부터 멈춰 있다. 화면을 고정하는 구간은 낮은 화면에서
  보통 흐름으로 선다. 구조와 새 섹션이 따를 규칙은 [Landing 화면](../../../apps/web/src/screens/landing/README.md#하룻밤)이 소유한다.
  인증 화면의 그림도 같은 code로 움직인다. 화면이 열릴 때와 단계가 바뀔 때 등불·김·눈이 5초 안쪽으로 움직이다 저절로 멎고, 비밀번호를 적는 동안 곰이 눈을 감고, 마지막 화면에서는 아침 빛이 든다.
  할 일을 하러 온 화면이라 motion 줄이기와 데이터 절약에서는 그리는 code도 받지 않는다. 다른 화면이 따를 규칙은
  [살아 있는 그림](../../../apps/web/src/screens/README.md#살아-있는-그림)이 소유한다
- 근거: 첫 방문 학생이 두 사람의 습관이 어떻게 다른지 글보다 먼저 본다. 첫 그림이 보이는 때는 전과 같고(CPU를 4배 느리게 해도 차이 20ms 안), 처음 받는
  script는 13KB 늘며, 스크롤하는 동안 초당 59장 이상, CPU를 4배 느리게 한 PC에서는 55~59장을 그린다(2026-12-29 측정). 그림이 없어도 모든 섹션이
  자기 배경으로 읽힌다. 비가역이 아니고 화면 code revert로 되돌린다
- 기각한 대안: three.js(그림 한 장을 움직이는 데 새 dependency와 큰 script), 영상 파일(스크롤로 장면을 정하지 못하고 받는 크기가 크다), 멈춘 그림 그대로
  두기(Owner가 시안에서 고르지 않음)
- 재검토 조건: 첫 그림이 보이는 때나 스크롤 장면 수가 나빠질 때, 그림을 바꿀 때(장면 좌표를 다시 잼), 랜딩과 인증 밖의 화면이 살아 있는 그림을 쓰려 할 때
- 출처: #1613, Owner 확인 2026-12-28(시안)·2026-12-29(화면). 인증 화면은 #1614, Owner 확인 2026-12-29. 글이 자리를 바꾸는 규칙은 #1651, Owner 확인 2026-12-31(그전에는 바뀌는 움직임도
  스크롤을 따랐다)
- pack 결정: 없음

#### fe.ds.loading-skeleton

- 판정: Ask
- 상태: validated
- 고른 선택지: 화면이 자료를 읽는 동안은 스켈레톤을 쓰고, 상자(카드, 목록 묶음) 단위로 비운다. 상자 안에 읽어 와야 할 값이
  하나라도 있으면 그 상자의 글·아이콘·화살표를 줄 이름과 단추 글까지 모두 비우고, 읽을 값이 없는 상자는 처음부터 그대로 그린다. 제목,
  경로, 뒤로 가기, 탭, 종류 고르기, 상자 밖의 칸 이름은 처음부터 보이고, 제목 자체를 읽어 와야 하면 막대로 둔다. 비운 상자도 테두리와 줄
  나눔은 처음부터 보인다. 막대는 0.5초를 넘긴 읽기에만 보이고, 한 번 보이면 적어도 0.3초 머문다. 다 읽었을 때 막대가 보인 적이
  있으면(막 나타나는 중이어도) 막대가 옅어지며 같은 자리에 글이 0.2초 동안 나타나고, 보인 적이 없으면 움직임 없이 바로 놓인다. '빠르다'는
  이 0.5초이고, 빈 자리가 그려진 때부터 답이 온 때까지 센다. 읽는 동안 모든 막대가 2초마다 함께
  은은하게 밝아졌다(밝은 화면에서는 진해졌다) 돌아오고, 한쪽으로 흐르지는 않으며, motion 줄이기에서는 가만히 있다. 읽지 못하면 아는 줄 이름과 메뉴를 보이고 그 위에 실패
  안내를 두며, 다시 불러올 때 이미 보인 것은 사라지지 않는다. 비어 있을 수 있는 목록(알림함, 내 문의, 공지, 신고·조치 기록, 차단 목록)은 막대와
  상자를 그리지 않고 비워 두며, 0.5초를 넘기면 빈 안내의 그림이 설 자리에 작은 원 하나가 돈다. 시간과 알림은 막대와 같다. 있을지 답이 와야 아는
  것(알림함의 탭)은 목록과 함께 놓는다. 늘 내용이 있는 목록(자주 묻는 질문)과 줄 수를 아는 목록, 칸이 정해진 화면은 막대를 쓴다. 같은 자리의 다른 자료를 읽을 때(공지 종류)는 앞 목록을 두고 바꾼다. 화면
  읽기 프로그램에는 0.5초를 넘긴 읽기의 시작과 끝, 5초를 넘겨 오래 걸린다는 것을 글로 알린다. 화면마다 오래 걸린다는 글을 그리지는 않고, 답이 없어 다시 하는 동안은 모든 화면이 함께 쓰는 안내 하나(`fe.state.quiet-retry`)가 알린다. 만드는 방법은
  [새 화면 계층](../../../apps/web/src/screens/README.md#불러오는-동안)이 갖는다
- 예외: 메뉴 줄이나 아이콘 옆에 따로 늦게 더해지는 수(막대 종의 안 읽은 알림. 처음부터 누를 수 있어야 한다), 단추를 누른 뒤의 처리 중
  표시(그 단추가 말한다), session 확인만 기다리고 그릴 값이 없는 순간, 오류 화면. 실패는 스켈레톤이 아니라 글과 다시 시도로 알린다
- 근거: 앞 화면은 읽기가 시작하자마자 '불러오고 있어요' 카드를 그려, 0.1초도 안 걸리는 읽기마다 카드가 깜빡이고 내용이 오면 화면이
  밀렸다. 읽기가 빠를 때는 표시도 움직임도 없는 편이 낫고(화면을 옮길 때마다 움직이면 거슬린다), 느릴 때는 올 내용의 자리를 미리 잡아야 화면이 밀리지 않는다. 한 상자 안에서 아는 글과
  빈 값이 섞이면 빠른 읽기마다 값만 끼어들고, 느린 읽기에서는 글과 막대가 뒤섞여 보인다. 읽기가 끝난 상자가 한꺼번에 채워지면 그
  섞임이 없고, 테두리와 칸 이름이 남아 본문이 텅 비지 않는다. 5초 뒤에 화면마다 글을 더하면 본문을 가리거나 밀 자리가 필요하다. 막대가 움직이면 그 글 없이도 멈춘 화면이 아님을 안다.
  0.5초는 다음에서 골랐다. 사람은 0.1초까지 바로, 1초까지 흐름이 이어진다고 느끼고 그 사이에는 따로 알릴 것이
  없다([NN/g](https://www.nngroup.com/articles/response-times-3-important-limits/)). 표시를 늦추는 시간으로는
  [Vercel](https://vercel.com/design/guidelines)이 0.15~0.3초를, [spin-delay](https://github.com/smeijer/spin-delay)가 0.5초를 쓰고,
  [Primer](https://primer.style/product/ui-patterns/loading/)는 1초 안에는 표시하지 않는다. 운영에서 화면을 옮길 때 빈 시간은 화면마다
  가운데 값이 0.06~0.12초, 가장 긴 값이 0.19초였다(2026-12-26, 로그인한 한 사람이 21번 옮김). 로그인한 화면은 session 확인 뒤에 자료를
  읽어 왕복이 두 번이라, 왕복에 0.17초쯤 걸리는 4G(개발자 도구의 제한)에서도 0.4초쯤으로 0.5초 안에 든다고 본다(어림). 0.3초로 두면 그런 읽기가 막대를 잠깐 보이고 0.6초까지 늦춰진다. 비어 있을 수 있는 목록에서는 막대가 올 줄을 약속하는데, 답이 없음이면 줄 여럿이 빈 안내 하나로 바뀌어 다른 화면이 끼어든 것처럼 보인다. 빠른 읽기에서도 흰
  상자의 테두리가 먼저 보였다가 빈 안내가 된다. 무엇이 올지 모르는 자리라 자리를 잡아 둘 수 없고, 목록이 화면의 마지막 묶음이라 비워 두어도 아래로 밀릴 것이 없다. 비가역이 아니고 부품과 utility revert로 되돌린다
- 기각한 대안: 막대가 보인 적이 없어도 0.2초 바뀜(처음 넣은 것. 빠른 망에서 화면을 옮길 때마다 움직였다), 막대를 0.3초(처음 값)나 1초
  뒤에 보이기(0.3초는 위의 이유, 1초는 느린 망에서 빈 상자만 오래 보인다), 값만 비우고 줄 이름은 처음부터 보이기(처음 고른 안. 한
  상자에 글과 막대가 섞인다), 제목 아래를 모두 비우기(읽을 값이 없는
  상자와 칸 이름까지 사라진다), 카드를 늦게만 보이기(느린 읽기에서 내용이 올 때 화면이 여전히 밀린다), 칸이 정해진 화면에 가운데 돌아가는 표시(무엇이 올지
  알리지 못하고 화면이 밀린다. 비어 있을 수 있는 목록은 무엇이 올지 막대도 알릴 수 없고 밀릴 것이 없어 이 까닭이 맞지 않는다), 그 목록에서 빈 상자
  하나만 먼저 그리기(빈 안내와 줄 목록 가운데 어느 쪽도 아닌 상자가 한 번 더 바뀐다), 빛이 한쪽으로 흐르는 스켈레톤과 움직이지 않는 스켈레톤(흐르면
  눈길을 끌고, 가만히 있으면 오래 걸릴 때 멈춘 화면처럼 보인다), 5초를 넘기면 화면에 글을 더하기(막대 위 상자, 머리 아래 띠와 선, 아래쪽
  알림. 겹치지 않는 자리가 화면마다 다르다)
- 이전 선택: 2026-12-26에는 모든 목록에 줄 모양 막대를 썼다. 2026-12-28에 비어 있을 수 있는 목록만 비워 두기와 원 표시로 바꿨다(위의 근거, #1603).
  같은 날 답이 없어 다시 하는 동안에만 화면 아래 안내를 두기로 했다. 설 자리는 안내가 화면을 재서 고른다(#1605)
- 재검토 조건: 화면을 서버에서 자료와 함께 그리게 될 때, 읽기 대부분이 0.5초를 넘을 때
- 출처: #1528, Owner 확인 2026-12-26. #1603·#1605, Owner 확인 2026-12-28
- pack 결정: 없음

#### fe.ds.picture-with-words

- 판정: Ask
- 상태: validated
- 고른 선택지: 처음 보이는 자리의 그림은 글자와 같은 장면에 그린다. 큰 그림(첫 화면·탈퇴를 마친 화면·예외 화면의 그림, 로그인 그림 면)은
  `decoding="sync"`로 그리고 바로 받는다(`fetchPriority="high"`). 인증 화면의 그림은 1024px 미만에서 로그인과 가입·비밀번호 찾기의 마침 화면만 띠로 그리고
  받는다. 그 밖의 인증 화면은 1024px 이상을 조건으로 한 `<source>`에만 주소를 두어 좁은 화면에서 받지 않는다(Owner 2026-12-29). 로고의 곰은 40px의 3배인 120px webp로 줄여 전역 style 안에 넣는다. 어두운 면의 흰 곰은 파일로 둔다. 만드는 방법은
  [새 화면 계층](../../../apps/web/src/screens/README.md#그림)이 갖는다
- 예외: 스크롤해야 보이는 그림은 `next/image`의 기본(늦게 받고 따로 푼다)을 쓴다. 랜딩 첫 그림은 재 보니 비는 장면이 없어 그대로 둔다. nginx가 그리는 정적
  안내 화면은 이 결정의 대상이 아니다
- 근거: 그림이 저장돼 있어도 `decoding="async"`(`next/image`의 기본)이면 browser가 글자를 먼저 그리고 그림을 다음 장면에 그려 첫 방문과 새로고침마다
  깜빡였다. 로고는 파일이라 첫 방문에는 글자가 먼저 보였다. 화면 배율 2의 Chrome에서 15번씩 재면(2026-12-28, 로컬 build) 로고는
  첫 방문마다, 첫 화면과 찾을 수 없음의 그림과 로그인 그림은 첫 방문과 새로고침마다 비었다. 가운데 값은 로고가 화면에 따라 17~50ms(가장 긴 값 67ms), 첫 화면과 찾을 수
  없음의 그림이 17ms, 로그인 그림이 새로고침 17ms(33ms)와 첫 방문 50ms(83ms)다. 바꾼 뒤에는 로그인 그림의 첫 방문에서만 15번에 2번, 17ms 비었다(그림이 글자보다 늦게 도착한 때). 로고를 style에
  넣으면 모든 page가 처음 한 번 7KB(압축한 크기)를 더 받고, 그 뒤로는 저장된 style을 쓴다. HTML이나 script에 넣으면 page를 열 때마다, 또는 오류 화면의 code마다
  같은 양이 붙는다. 비가역이 아니고 부품 revert로 되돌린다
- 기각한 대안: 저장 기간 늘리기(이미 바뀌지 않는 파일로 1년 저장한다. 저장된 그림도 한 장면 늦었다), service worker(첫 방문을 돕지 못하고 배포한 화면이 옛것으로
  남을 수 있다), 로고를 HTML이나 script 안에 넣기(위의 이유), 로고를 미리 받기만 하기(style보다 늦게 오면 여전히 빈다), 그림이 올 때까지 화면을 늦추기(글자까지
  늦어진다), 흐린 그림을 먼저 보이기(한 번 더 바뀌어 깜빡임이 남는다), 흰 곰도 style에 넣기(운영 화면이 쓰지 않는데 모든 page가 5KB쯤 더 받는다)
- 재검토 조건: 로고 그림이 바뀔 때, 흰 곰을 운영 화면이 쓸 때, 첫 방문의 LCP가 나빠질 때, `next/image`가 그림을 푸는 때의 기본을 바꿀 때
- 출처: #1603, Owner 확인 2026-12-28
- pack 결정: 없음

#### fe.ds.windows-and-notices

- 판정: Ask
- 상태: validated
- 고른 선택지: 회원 화면의 확인 창, 고르는 창, 상자, 빈 화면, 못 불러온 화면, 끝났다는 안내는 부품 하나씩으로 그린다. 창은 모든 폭에서 화면 가운데에
  서고(모서리 24px, 테두리 없음) 두 단추를 나란히 둔다. 끝났다는 말은 화면 위에 5초 떴다 사라지는 알약이 하고, 놓치면 안 되는 말은 화면에 남긴다. 상자와 주 행동
  곁의 단추는 테두리 없이 옅은 면만 쓴다. 알리는 자리가 모양을 정한다. 본문을 대신하면 가운데 그림, 누른 일이 실패했거나 막혔으면 그 단추 바로 위의 바탕 없는 글, 본문 곁에서 계속 알리면 상자다.
  빈 화면과 본문에 보일 것이 하나도 없는 실패는 가운데 그림으로, 본문에 무엇이든 남아 있는 실패는 그 위 상자로 알린다. PC의
  왼쪽 메뉴는 세지 않는다. 가운데는 목록이 서는 오른쪽 칸이 아니라 page 본문의 가운데이고, 왼쪽에 메뉴나 분류가 서 있으면 그 옆 칸의 가운데다.
  목록과 내용이 나란한 화면에서 고른 것이 없을 때의 그림은 내용 상자의 가운데다.
  목록에서 여럿을 지우는 일은 지우기, 고르기, 확인 창 한 줄, 알약의 한 방법만 쓴다. 만드는 방법은 [새 화면 계층](../../../apps/web/src/screens/README.md#창과-안내)이 갖는다
- 예외: 글을 읽는 창은 휴대폰에서 화면을 채운다. 글을 읽는 창은 768px부터 모서리 16px과 옅은 테두리를 그대로 쓴다. 768px부터 고르는 목록은 칸 아래에 펼친다. PC 상세 옆의 목록과 이의 신청 화면의 신청 대상은 읽지 못하면
  회색 한 줄로 알린다. 글 위에 떠 있는 '새 답변 보기'는 흰 면과 그림자를 쓴다. 로그인 뒤 핵심 화면(`/main`)은 아직 자기 창과 안내를 쓴다.
  누른 곳이 목록의 줄이면 그 줄 아래에, 휴대폰 화면 아래에 선 단추면 그 단추 위에 함께 둔다
- 근거: 화면마다 창의 자리, 단추의 높이와 차례, 상자의 테두리가 달랐고, 끝났다는 초록 상자는 내용을 밀고 다음 일을 할 때까지 남았다. Owner가 실제 화면에
  입힌 시안을 보고 골랐다(2026-12-29). 5초는 가장 긴 말(기기 이름이 든 한 문장)을 천천히 읽을 수 있는 시간이다. 알약은 연결 안내와 같은 방식(늘 있는
  `role="status"` 한 줄과 보이는 상자)으로 그려 초점 자리를 만들지 않는다. 비가역이 아니고 부품 revert로 되돌린다.
  긴 화면에서 위의 상자는 누른 단추에서 멀어 보이지 않는다. Owner가 시안을 보고 셋으로 나눴다(2026-12-31)
- 기각한 대안: 휴대폰에서 아래에서 올라오는 창(Owner가 쓰지 않기로 함), 끝났다는 말을 상자로 남기기(내용을 밀고 다음 일과 섞인다), 놓치면 안 되는 말까지 알약에
  넣기(사라지면 다시 볼 수 없다), 이미 있는 `sonner`를 쓰기(이름 없는 초점 자리를 만들고 읽는 방법이 연결 안내와 달라진다), 읽지 못한 때마다 가운데 그림을 쓰기(남아
  있는 값과 줄 이름을 가린다)
- 재검토 조건: `/main`의 창과 안내를 새 계층으로 옮길 때, 알약을 놓쳤다는 문의가 이어질 때, 알약에 되돌리기 같은 누를 것이 필요할 때
- 출처: #1624, Owner 확인 2026-12-29, 셋으로 나눔 #1636, Owner 확인 2026-12-31, 나머지 회원 화면 #1641, Owner 확인 2026-12-31, 나란한 화면과 골라 지우기 #1692, Owner 확인 2027-01-01
- pack 결정: 없음

#### fe.ds.member-bar

- 판정: Ask
- 상태: validated
- 고른 선택지: 서비스 화면의 상단 막대는 본문 폭과 상관없이 한 폭이다(1024px 이상에서 984px, 그보다 좁으면 창을 따르고 640px까지). 로고는 그
  왼쪽 끝, 회원의 알림·고객센터·내 정보·설정은 오른쪽 끝에 둔다. 접속 기기, 비밀번호 변경, 탈퇴에도 같은 아이콘을 둔다. 막대 위의 개정 예고 띠와
  아래의 공지 띠도 막대의 폭을 따른다. 폭은 막대 부품이 갖고 화면은 고르지 않는다. 막대는 화면을 내려도 맨 위에 붙어 있고, 위아래의 띠는 함께
  올라간다. 높이 480px보다 낮은 창에서는 막대도 함께 올라간다. 대화나 두 칸을 고정한 화면은 화면째 움직이지 않아 띠도 남는다. 쓰는 방법은
  [새 화면 계층](../../../apps/web/src/screens/README.md#회원-머리)이 갖는다
- 예외: 정지된 회원의 막대에는 로그아웃만, 로그인하지 않은 사람의 막대에는 로그인만 둔다. 탈퇴를 마친 화면에는 로고만 있다. 재동의를 기다리는 회원의
  탈퇴 화면에는 아이콘을 두되 안 읽은 수는 없다. 로고의 자리는 모두 같다. 옆 목록까지 넓어지는 상세 화면(1536px 이상)에서도 막대는 넓어지지 않는다. 랜딩, 법적 문서, 재동의를 뺀 인증 화면은 저마다의 머리를 쓴다
- 근거: 막대가 본문 폭을 따르던 때는 1280px 창에서 로고가 화면에 따라 148, 288, 420px에 서서 화면을 옮길 때마다 최대 272px 뛰었고, 계정
  화면에서는 아이콘이 사라졌다. 화면은 옮길 때마다 새로 만들어지지만, 같은 자리에 같은 막대를 그리면 눈에는 머물러 있는 것으로 보인다. 비가역이
  아니고 막대 부품의 revert로 되돌린다. 긴 대화를 내린 뒤 알림이나 설정으로 가려면 맨 위까지 올라가야 했다. 막대 57px은 높이 844px 화면의 7%이고
  480px에서 12%다. 가로로 든 휴대전화(높이 360~440px)에서는 13~16%라 붙이지 않는다
- 기각한 대안: 막대를 layout으로 올려 화면 사이에 남겨 두기(같은 자리에 그리면 눈에 보이는 차이가 없고, 화면마다 다른 지금 화면 표시와 정지 때의
  막대를 layout이 알아야 한다), 막대가 본문 폭을 따르기(앞의 것. 위의 이유), 본문 폭을 하나로 맞추기(글과 form은 좁아야 읽기 쉽다), 막대가 함께
  올라가기(앞의 것. 읽는 자리는 가장 넓지만 다른 곳으로 가려면 맨 위까지 올라가야 한다), 문의 제목만 붙이기(그 화면에만 있는 모양이 된다)
- 재검토 조건: 옛 `/main` 화면이 새 화면 계층으로 올 때, 막대에 둘 것이 넷보다 늘 때
- 출처: #1563, Owner 확인 2026-12-26. 1024px보다 좁은 화면의 640px은 #1615, Owner 확인 2026-12-29. 맨 위에 붙이는 것은 #1629, Owner 확인 2026-12-30. 고정한
  화면의 띠는 #1692, Owner 확인 2027-01-01
- pack 결정: 없음

#### fe.ds.member-shell

- 판정: Ask
- 상태: validated
- 고른 선택지: 로그인한 뒤의 새 화면은 탭 다섯(홈, 찾기, 대화, 매칭, 프로필)으로 나누고 틀 하나를 함께 쓴다. 탭은 1024px보다 좁으면 화면 아래에, 그 이상이면 막대
  가운데에 떠 있다. 글자를 크게 키워 막대에 들어가지 않으면 넓은 창에서도 아래에 선다. 매칭 탭은 받은 요청과 보낸 요청, 정해진 룸메이트, 지난 기록을 갖는다. 탭의 면은 어느 자리에서나 연한 파란 유리처럼 뒤가 비치고, 고른 탭은 밝은 바탕 위에 선다. 바탕은 화면 아래에서는 크기가 고정된 타원이고 막대 가운데에서는 탭의 폭을 채운다. 고른 이름은 파랗고 더 굵다. 휴대전화와 태블릿의 떠 있는 탭은 탭의 첫 화면에만 둔다. 막대에는 로고, 고객센터(헤드셋), 알림(선으로 그린 종과 안 읽은 수)만 두고 아래에 선을 긋지
  않는다. 내 정보와 설정으로 가던 길은 프로필 탭이 갖는다. 프로필 탭의 그림은 회원이 고른 곰두리다. 화면의 바탕색은 token 하나(`layer-shell`)이고, 어두운 화면에서는 떠 있는 것의 그림자가 보이는 짙은 남색이다. 만드는 방법은
  [새 화면 계층](../../../apps/web/src/screens/README.md#탭-화면의-틀)이 갖는다
- 예외: 지금 있는 서비스 화면(알림, 고객센터, 내 정보, 설정과 그 아래)은 [fe.ds.member-bar](#fedsmember-bar)의 막대를 그대로 쓴다. 로고의 왼쪽 자리는 두 막대가 같다. 높이
  480px보다 낮은 창에서는 막대와 탭이 화면과 함께 움직인다
- 근거: Owner가 실제 화면에 입힌 시안을 보고 골랐다(2027-01-01, 탭 다섯은 2027-01-02, 연한 파란 유리와 타원, 헤드셋, 어두운 바탕과 그림자는 2027-01-03). 앱으로 옮겨도 엄지가 닿는 자리이고, 누르는 자리는 44px 이상이며, iPhone의 아래 막대를
  비킨다. 안쪽 화면에는 아래에 붙는 단추가 있어 탭과 겹친다. 어느 route도 아직 쓰지 않는다. 비가역이 아니고 revert로 되돌린다
- 기각한 대안: 화면 아래에 붙은 탭, 셋과 둥근 찾기 단추, 막대에 내 정보와 설정을 남기기(들어가는 길이 둘이 된다), 막대 아래의 연한 선, 채운 종(누르는 것으로 보이지 않는다),
  고객센터를 탭으로 두기, 게시판(이야기) 탭(지금은 게시판을 만들지 않는다), 매칭 탭이 없는 넷(요청과 지난 기록이 홈과 프로필로 나뉜다), 뒤가 거의 비치지 않는 탭(글이 탭 둘레로 또렷하게 지나가 어색하다), 흰 유리(흰 판 위에서 불투명해 보인다), 어두운 화면의 거의 까만 바탕(그림자가 묻혀 떠 보이지 않는다), 탭 둘레로 번지는 빛(본문보다 탭이 먼저 보인다), 탭의 폭을 따라 길어지는 바탕, 고객센터의 물음표, 고른 탭에 바탕이 없는 유리(파란 단추나 까만 그림 위에서 고른 탭의 이름이
  읽히지 않는다), 화면 아래로 갈수록 내용을 옅게 하는 유리(비치는 것이 약해진다)
- 재검토 조건: 첫 화면을 회원에게 열 때(지금 서비스 화면의 막대를 이 틀로 옮길지), 앱으로 옮길 때
- 출처: #1712, Owner 확인 2027-01-01, 2027-01-02, 2027-01-03
- pack 결정: 없음

#### fe.ds.panels

- 판정: Ask
- 상태: validated
- 고른 선택지: 탭 화면의 내용은 옅은 바탕에 선 흰 판에 둔다. 판의 면, 모서리(24px), 그림자는 utility 하나(`panel-surface`)다. 어두운 화면에서는 판의 면이 바탕보다 밝고 위에서 아래로 어두워지며
  위쪽 가장자리가 빛난다. 만드는 방법은 [새 화면 계층](../../../apps/web/src/screens/README.md#탭-화면의-틀)이 갖는다
- 예외: 판 안에 판을 두지 않는다. 화면 가운데에 서는 창은 `layer-floating`을 그대로 쓴다
- 근거: Owner가 화면에 입힌 그림을 견주어 골랐다(2027-01-02, 어두운 화면은 2027-01-03). 어두운 화면에서 판이 바탕에 붙어 보였다. 판 위의 글자 색은 상태를 말하는 것까지 4.5:1을 넘는다
- 기각한 대안: 어두운 화면에서 면은 그대로 두고 빛나는 선만 더하기(입체감이 약하다), 판마다 면과 그림자를 따로 쓰기(어두운 화면의 면이 빠진다)
- 재검토 조건: 바탕색이나 어두운 화면의 palette를 바꿀 때
- 출처: #1712, Owner 확인 2027-01-02, 2027-01-03
- pack 결정: 없음

#### fe.ds.list-beside-detail

- 판정: Ask
- 상태: validated
- 고른 선택지: 내 문의와 신고·제재 기록은 1024px부터 목록과 고른 것을 나란히 둔다. 큰 제목과 고객센터 메뉴는 두 칸 위에 그대로 있고, 왼쪽은 목록, 오른쪽은 테두리 상자다.
  화면은 창 높이에 맞춰 멈추고 칸마다 안에서 움직인다. 줄을 누르면 주소가 바뀌고 오른쪽만 바뀐다. 목록은 다시 읽지 않고 보던 자리를 지킨다. 고른 것이 없으면 오른쪽에
  그림과 한 줄을 둔다. 1024px보다 좁으면 목록과 상세가 화면 하나씩이다. 만드는 방법은 [새 화면 계층](../../../apps/web/src/screens/README.md#목록과-상세)이 갖는다
- 예외: 이용이 제한된 회원은 어느 폭에서나 목록 없이 한 열이다. 목록이 비었거나 읽지 못했으면 오른쪽 칸을 두지 않는다. 창 높이가 544px보다 낮거나 글자를 그만큼 키우면 화면
  전체가 움직이고, 두 칸이 들어갈 폭이 없을 만큼 글자가 크면 칸 하나만 보인다. 공지 상세는 1536px부터 옆에 목록을 두는 앞의 배치를 쓴다
- 근거: PC에서 문의나 기록을 여럿 볼 때 목록과 상세를 오가야 했고, 상세로 가면 제목과 메뉴의 자리가 바뀌었다. Owner가 실제 화면에 입힌 시안을 보고 골랐다(2027-01-01).
  비가역이 아니고 revert로 되돌린다
- 기각한 대안: 상세 옆 목록을 1536px부터만 두기(앞의 것. 대부분의 PC 창에서 보이지 않는다), 첫 줄을 저절로 열기(Owner가 비워 두는 쪽을 골랐다. 회원이 고르지 않은
  문의의 알림도 읽음이 된다)
- 재검토 조건: 공지를 같은 배치로 옮길 때, 채팅 목록을 만들 때
- 출처: #1692, Owner 확인 2027-01-01
- pack 결정: 없음

#### fe.ds.anti-slop-review

- 판정: Ask
- 상태: validated
- 고른 선택지: 시각 품질(첫인상, 구성, AI-slop 같지 않음)은 Owner가 Human Feedback으로 판정한다. 독립 비평은 Owner가 지적마다 처분하는
  보조 의견이고, 검증 폭(token README)의 제목 줄 수·13px 미만 글자·가로 넘침 측정은 gate가 아닌 evidence로 기록한다
- 근거: 제목 줄 수 공식(높이 ÷ 줄 높이)은 grid가 늘린 heading을 실제보다 많이 센다(한 줄 제목을 7줄로). 휴대폰 폭(320·390px)의
  3~4줄 제목은 Owner가 화면을 보고 확정한 배치다. 미감은 규칙으로 판정할 수 없고 기술 검사 PASS는 승인이 아니다. 두 번째 화면인
  Legal도 같은 절차(Human Feedback 1차는 탐색 확정, 2차는 merge 전)로 판정했고, 세 번째 Auth도 같다(1차는 탐색 확정 기록, 2차는
  로그인·도착 화면 merge 전). 비가역이 아니고 검사 설정 revert로 되돌린다
- 기각한 대안: 맥락 질문과 Storybook 측정 3개 test를 gate로 두기(2026-10-22 고른 것. 오판하는 측정이 gate가 되면 Owner가 고른 화면을
  막는다)
- 재검토 조건: 측정 공식을 고쳐 오판이 없어질 때, 판정 절차를 화면마다 다르게 해야 할 때
- 출처: #671, Owner 확인 2026-10-26. Legal 사례는 #1012, Owner 확인 2026-11-17. Auth 사례는 #1198, Owner 확인 2026-12-12
- pack 결정: 없음

#### fe.metrics.backoffice-charts

- 판정: Ask
- 상태: validated
- 고른 선택지: 백오피스의 제품 분석은 물음마다 그래프 하나로 답한다. 계속 쓰는지는 주간 꺾은선, 어디서 그만두는지는 단계별 가로 막대, 어느 경로가 좋은지는 경로별 가로 막대
  둘, 가입한 뒤 남는지는 파랑 다섯 단계의 색 표, 나빠지는 것은 작은 세로 막대 셋이다. 이미 쓰는 `recharts`와 CSS로 그리고 새 그래프 library를 더하지 않는다.
  그래프마다 같은 값을 글자나 표로 함께 둔다. 비율은 `@repo/product-metrics-contract`의 `productMetricRate` 하나로만 만든다. 홍보 링크의 QR은 `uqr`로 그리고
  백오피스 Web에만 둔다. 부품과 색 역할은 [백오피스 디자인 지침](../../../apps/backoffice-web/src/ui/README.md)이 갖는다
- 근거: 크기가 다른 두 수를 한 그래프의 두 축에 그리면 견줌이 틀리게 보여 방문과 가입은 각각의 자로 그린다. 견주는 값은 회색이라 색을 구별하지 못해도 밝기와 이름으로
  나뉜다(색각 이상 검사 통과). 가장 옅은 단계 `chart-level-1`은 흰 카드와 1.20:1이라 권하는 2:1보다 낮다. 낮은 비율이 옅게 보이는 것이 뜻과 맞고 칸마다 비율과
  사람 수가 글자로 있어 Owner가 시안의 색을 그대로 두기로 했다(2027-01-01). 잔존 표의 범례는 규칙에 있는 원으로 그린다. `uqr`는 의존이 없고 QR의 칸만 돌려줘 inline
  style을 막는 CSP 안에서 SVG 속성만으로 그린다. 비가역이 아니고 화면 revert로 되돌린다
- 기각한 대안: 외부 분석 도구의 화면 끼워 넣기(회원 행동이 밖으로 나감), 두 축을 가진 그래프(견줌이 틀림), 비율만 보이기(적은 수를 큰 변화로 읽음), 잔존을 정해진 날수로
  재기(매칭 시즌과 맞지 않음), QR 그림을 외부 service로 만들기(링크가 밖으로 나감)
- 재검토 조건: 매칭이나 채팅처럼 다른 물음의 보고서를 더할 때, 어두운 판을 고를 때, `recharts`의 major 판을 올릴 때
- 출처: #1639, Owner 확인 2027-01-01
- pack 결정: 없음
