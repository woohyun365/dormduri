# Infra 결정 기록

**상태**: owner-confirmed
**확인일**: 2026-12-16
**확인 근거**: [#696](https://github.com/woohyun365/dormduri/issues/696)의 Web 단계 결정 기록 댓글(topology-runtime-config의 `infra.topo.runtime-platform`: Lightsail 4 GB host 하나, ci-cd의 `infra.ci.deploy-authority`: 승인 뒤 배포 전용 job), [#886의 결정 기록 댓글](https://github.com/woohyun365/dormduri/issues/886#issuecomment-6769539474)(`infra.topo.runtime-platform`의 managed PostgreSQL 위치, data-durability-recovery의 `infra.dr.backup-mode`), [#890의 결정 기록 댓글](https://github.com/woohyun365/dormduri/issues/890#issuecomment-6785250115)(ci-cd의 `infra.ci.deploy-authority` API 단계 재검토), [#974의 결정 기록 근거 댓글](https://github.com/woohyun365/dormduri/issues/974#issuecomment-7081174825)(topology-runtime-config의 `infra.topo.runtime-platform/backoffice`, ci-cd의 `infra.ci.deploy-authority` 백오피스 재검토, 2026-11-04·2026-11-22), [#1023의 결정 기록 댓글](https://github.com/woohyun365/dormduri/issues/1023#issuecomment-7216168685)(repository-structure의 `infra.arch.repository-shape`·`infra.arch.code-unit`·`infra.arch.test-placement`, 2026-11-26·2026-11-27), [#1084의 결정 기록 댓글](https://github.com/woohyun365/dormduri/issues/1084#issuecomment-7316650424)(repository-structure의 `infra.arch.code-unit` Legal library 표·경계 수단, 2026-12-01), [#1084의 재검토 판정 댓글](https://github.com/woohyun365/dormduri/issues/1084#issuecomment-7317774374)(`infra.arch.code-unit` 재검토 조건 판정, 2026-12-02), [#1084의 리뷰 처분 댓글](https://github.com/woohyun365/dormduri/issues/1084#issuecomment-7330527672)(`infra.arch.code-unit` 표에 없는 tag와 contract·util 이름·외부 의존 검사, 2026-12-02), [#1161의 재검토 판정 댓글](https://github.com/woohyun365/dormduri/issues/1161#issuecomment-7459407473)(`infra.arch.code-unit` 계정·프로필 library 재검토 판정, 2026-12-06), [#289의 Sentry 결정 기록 댓글](https://github.com/woohyun365/dormduri/issues/289#issuecomment-7615474932)(observability의 `infra.obs.stack`·`infra.obs.retention-access`: 관리형 Sentry EU·Developer와 오류·span 30일, 2026-12-09), [#1243의 결정 기록 근거 댓글](https://github.com/woohyun365/dormduri/issues/1243#issuecomment-7702797699)(repository-structure의 `infra.arch.code-unit` domain data-access library 행·tag 허용·검사, 2026-12-14), [#1375의 결정 기록 근거 댓글](https://github.com/woohyun365/dormduri/issues/1375#issuecomment-7914859574)(repository-structure의 `infra.arch.code-unit` app 안 context 폴더와 manifest 검사, 2026-12-16)
**근거**: [Production runtime topology](../platform/production-runtime-topology.md), [Web 단계 배포](../../../infra/release/runbooks/web-stage-deploy.md), [API 단계 배포](../../../infra/release/runbooks/api-stage-deploy.md), [백오피스 단계 배포](../../../infra/release/runbooks/backoffice-stage-deploy.md), [Production environment](../../../infra/README.md#production-environment), [Observability topology](../platform/observability-topology.md), [Domain/SWE/Web/infra pack](../../development/agent-workflows/domain/swe-web/infra.md)

`Domain/SWE/Web/infra` pack layer의 결정 기록입니다. 형식과 상태 어휘는 [Decision records](./README.md)입니다.

## repository-structure

저장소 모양과 code 단위의 목표 구조는 [Production runtime topology](../platform/production-runtime-topology.md#repository와-deploy-구조-목표)가,
test 배치 값은 [KNU domain binding](../../development/agent-workflows/domain/knu-binding.md#고른-값)의 `infra.arch.test-placement` 행이 소유합니다.

#### infra.arch.repository-shape

- 판정: Ask
- 상태: validated
- 고른 선택지: 한 저장소와 배포 단위 app. 배포 단위 app 넷(`apps/web`·`apps/api`·`apps/backoffice-web`·`apps/backoffice-api`)과
  host 묶음 둘(`infra/user-host`·`infra/backoffice-host`)을 한 저장소의 workspace에 두고, 공유 code는 `packages/`에 둔다.
  디렉터리 목표는 [Repository와 deploy 구조 목표](../platform/production-runtime-topology.md#repository와-deploy-구조-목표)다
- 근거: 팀 경계가 하나이고 여러 app에 걸친 변경(공유 계약, BFF와 API)을 한 PR로 검토한다. 배포 단위는 넷이고 service별 독립
  확장 요구가 없다. 저장소·build pipeline·권한·경계 계약을 모두 다시 나눠야 해서 되돌리기 어렵다(`one-way`)
- 기각한 대안: 저장소 여러 개(팀 경계가 하나이고 여러 app에 걸친 변경을 한 PR로 검토한다), service마다 독립 배포와 data(배포
  단위가 넷이고 독립 확장 요구가 없다)
- 재검토 조건: 팀 경계가 둘 이상이 되거나 service별 독립 배포·확장이 측정한 요구가 될 때
- 출처: #1023, Owner 확인 2026-11-26(code 구조와 도구 "Nx + domain library")·2026-11-27(한 저장소와 app 넷 확정)
- pack 결정: [infra.arch.repository-shape](../../development/agent-workflows/domain/swe-web/infra.md#infraarchrepository-shape)

#### infra.arch.code-unit

- 판정: Ask
- 상태: validated
- 고른 선택지: Web app은 배포 shell, API app은 업무 context 폴더, 함께 쓰는 code는 domain별 종류 library. Web app 둘은
  진입점·설정·route·조립만 두고, 기능은 `packages/<domain>/<type>` library(feature·ui·data-access·util. contract는 util의 schema 갈래)로 옮긴다. API app
  둘은 기능 code를 app 안 업무 context 폴더에 두고, 두 app 이상이 함께 쓰는 code(contract·util·data-access)만 library로 옮긴다. 두 API의 context
  층은 각 app의 `context-manifest.json`과 import graph test가 지킨다(BE 결정 `be.domain.owner-unit/user-account`·`be.domain.owner-unit/backoffice`). 두 domain 이상이 쓸 때만
  `packages/shared/<type>`에 두고, 지금 `packages/shared`의 domain별 contract는 그 domain을 옮길 때 `packages/<domain>/contract`로
  나눈다. 옮기기는 영역을 다시 만들 때 하고 Legal이 첫 영역이다. Legal은 공유 package의 contract와 순수 규칙만 옮겼고 app 안 Legal
  기능 code는 app에 있다. 계정(account)과 프로필(profile)이 둘째 영역이다. auth·user contract는 account contract로, profile contract와
  그 아래층(성별·캠퍼스 enum, 단과대, 생활 습관)은 profile contract로, 궁합 점수 규칙은 profile util로 옮겼다. season·match·기숙사 상태를
  합친 현재 사용자 응답 contract는 공유 package에 남는다(account·profile이 공유 package를 import하면 package 순환이 된다). API app 둘의
  code는 모두 context 폴더에 있고, Web app에는 옮기기가 끝날 때까지 domain 폴더와 기술 폴더가 섞여 있다. library 이름·type·tag와 만들지 않은 type의 만들
  조건은 아래 표가 원본이다. tag는 project `package.json`의 `nx.tags`이고, 모든 project(app·library·`e2e`·infra 계약 test)가 tag를 갖는다

  | type                               | 경로                                 | package                           | tag                                          | 의존                                                                               | 상태                                                                                                                                                                                                |
  | ---------------------------------- | ------------------------------------ | --------------------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | contract                           | `packages/legal/contract`            | `@repo/legal-contract`            | `scope:legal`·`type:contract`                | `zod`                                                                              | 있음                                                                                                                                                                                                |
  | util(순수 규칙)                    | `packages/legal/util`                | `@repo/legal-util`                | `scope:legal`·`type:util`                    | `@repo/legal-contract`                                                             | 있음                                                                                                                                                                                                |
  | contract                           | `packages/profile/contract`          | `@repo/profile-contract`          | `scope:profile`·`type:contract`              | `zod`                                                                              | 있음                                                                                                                                                                                                |
  | util(순수 규칙)                    | `packages/profile/util`              | `@repo/profile-util`              | `scope:profile`·`type:util`                  | `@repo/profile-contract`                                                           | 있음                                                                                                                                                                                                |
  | contract                           | `packages/account/contract`          | `@repo/account-contract`          | `scope:account`·`type:contract`              | `zod`·`@repo/profile-contract`·`@repo/legal-contract`                              | 있음                                                                                                                                                                                                |
  | contract                           | `packages/safety/contract`           | `@repo/safety-contract`           | `scope:safety`·`type:contract`               | `zod`                                                                              | 있음(회원 신고·조치 고지 contract)                                                                                                                                                                  |
  | util(순수 규칙)                    | `packages/safety/util`               | `@repo/safety-util`               | `scope:safety`·`type:util`                   | `@repo/safety-contract`                                                            | 있음(신고 상태·전이·회원 결과·제재 단계 규칙. 두 API가 씀)                                                                                                                                          |
  | util(순수 규칙)                    | `packages/moderation/util`           | `@repo/moderation-util`           | `scope:moderation`·`type:util`               | —                                                                                  | 있음(공개 글과 닉네임의 금칙어 판정 규칙. 두 API가 씀)                                                                                                                                              |
  | contract                           | `packages/notifications/contract`    | `@repo/notifications-contract`    | `scope:notifications`·`type:contract`        | `zod`                                                                              | 있음(회원 알림함 contract)                                                                                                                                                                          |
  | contract                           | `packages/product-metrics/contract`  | `@repo/product-metrics-contract`  | `scope:product-metrics`·`type:contract`      | `zod`·`@repo/profile-contract`                                                     | 있음(제품 분석의 지표·경로 목록, 신호·보고서·홍보 링크 contract)                                                                                                                                    |
  | feature-web·ui-web·data-access-web | `packages/legal/<type>`              | `@repo/legal-<type>`              | —                                            | —                                                                                  | 만들지 않음(만들 조건: Web Legal code가 import하는 app 내부 module(사용자 Web `screens/ui`·`config/env`·관측, 백오피스 Web `ui/*`·`client/*`)이 library가 될 때)                                    |
  | data-access-api                    | `packages/retention/data-access`     | `@repo/retention-data-access`     | `scope:retention`·`type:data-access-api`     | `zod`·`@repo/account-contract`·`@repo/database`                                    | 있음(RRPD 봉투·key 형식·식별 HMAC·hold·대상별 payload parser, 사용자 API가 봉인하고 백오피스 API가 엶)                                                                                              |
  | data-access-api                    | `packages/notifications/data-access` | `@repo/notifications-data-access` | `scope:notifications`·`type:data-access-api` | `@repo/notifications-contract`·`@repo/database`                                    | 있음(알림 writer: 알림·발행 대기열 행·깨우기 신호를 부른 쪽 transaction에 씀. 두 API가 씀)                                                                                                          |
  | data-access-api                    | `packages/support/data-access`       | `@repo/support-data-access`       | `scope:support`·`type:data-access-api`       | `@repo/database`                                                                   | 있음(문의 상태 규칙과 운영자 답변·해결·닫기. 사용자 API는 상태 규칙을, 백오피스 API는 둘 다 씀)                                                                                                     |
  | data-access-api                    | `packages/account/data-access`       | `@repo/account-data-access`       | `scope:account`·`type:data-access-api`       | `@repo/account-contract`·`@repo/database`                                          | 있음(회원 찾기·상세·닉네임·코드 메일·인증 사건 읽기와 회원 접속 끝내기·학업 변경 기회 열기, 제재에 맞춘 계정 상태 쓰기는 백오피스 API가, 메일 HMAC 함수·시즌 등록 판정·닉네임 바꾸기는 두 API가 씀) |
  | data-access-api                    | `packages/safety/data-access`        | `@repo/safety-data-access`        | `scope:safety`·`type:data-access-api`        | `@repo/safety-util`·`@repo/database`                                               | 있음(신고 검토·제재·참여 숨김·임시조치 쓰기와 신고된 글·제재 이력 읽기. 백오피스 API가 씀)                                                                                                          |
  | data-access-api                    | `packages/moderation/data-access`    | `@repo/moderation-data-access`    | `scope:moderation`·`type:data-access-api`    | `@repo/moderation-util`·`@repo/database`                                           | 있음(금칙어 사전과 닉네임 검토 목록. 사용자 API는 사전 읽기만, 백오피스 API는 사전 쓰기와 재검사도 씀)                                                                                              |
  | data-access-api                    | `packages/matching/data-access`      | `@repo/matching-data-access`      | `scope:matching`·`type:data-access-api`      | `@repo/database`                                                                   | 있음(시즌 프로필·매칭 이력에 남은 닉네임 사본 바꾸기. 백오피스 API만 씀)                                                                                                                            |
  | data-access-api                    | `packages/<domain>/data-access`      | `@repo/<domain>-data-access`      | `scope:<domain>`·`type:data-access-api`      | 자기 contract·util, `@repo/database`, 그 scope 행이 연 다른 domain contract, `zod` | 첫 library는 그것을 쓰는 기능 변경이 만듦(두 API가 함께 쓰는 server code, BE 결정 `be.domain.owner-unit/backoffice`)                                                                                |
  | feature-api                        | `packages/legal/<type>`              | `@repo/legal-<type>`              | —                                            | —                                                                                  | 만들지 않음(API 기능 code는 app 안 context 폴더에 둔다. 같은 조립 순서가 세 app 넘게 반복되면 BE 결정 `be.domain.owner-unit/backoffice`를 다시 본다)                                                |

  tag 허용 표는 project graph 검사(`scripts/ci/lanes/project-graph-boundary.mjs`)의 상수다. type은 contract → contract·config,
  util → util·contract·config, data-access-api → contract·util·config와 `scope:shared`+`type:data-access-api` 묶음, app-web → contract·util·config, app-api →
  contract·util·data-access-api·config, e2e → app·contract·util·config, test·config → config, tooling(`scripts/*` 도구
  project) → tooling·config를 의존할 수 있다. scope는 legal → legal·tooling, profile → profile·tooling, account → account·tooling과
  profile·Legal contract, retention → retention·tooling과 account contract, safety → safety·tooling과 account contract, notifications → notifications·tooling, support → support·tooling, moderation → moderation·tooling(이 domain scope 여덟은 `scope:shared`+`type:data-access-api` 묶음도 연다), product-metrics → product-metrics·tooling과 profile contract, shared → shared·tooling과 Legal·account·profile contract(전환 예외: 공유 package의 백오피스 Legal API
  contract가 Legal contract를, 현재 사용자·home·season·roommate search·campus·dormitory contract가 account·profile contract를 쓴다. 그 갈래가 자기 domain
  library로 옮겨지면 지운다), user·backoffice → 자기 scope·legal·account·profile·retention·safety·notifications·product-metrics·support·moderation·shared·tooling이다. tooling·e2e·infra scope는 scope 제약
  없이 type 제약만 받는다. project마다 scope·type tag가 하나씩이고 이 표가 이름 붙인 값이어야 해서, 표에 없는 tag나 오타는 실패한다.
  같은 검사가 `@repo/<domain>-contract`·`@repo/<domain>-util` 이름에 그 type tag를 요구하고, contract·util type의 외부 runtime 의존
  (`dependencies`·`peerDependencies`·`optionalDependencies`)을 `zod`로 제한한다(나머지는 workspace project). 사용자 Web 화면
  `model/`이 이 두 type을 이름으로 열기 때문이다(FE 결정 `fe.comp.renderer-neutral-import-allowlist`). 다른 외부 package가 필요하면
  이 기록을 개정한다. `scope:shared`+`type:data-access-api` 묶음은 `@repo/database`를 domain data-access library에만 여는 수단이다. type 행이 contract·util을
  막고 scope 행이 `@repo/shared` 같은 shared의 다른 project를 막으며, 묶음을 함께 단 project가 `@repo/database` 밖이면 검사가 실패한다.
  같은 검사가 `@repo/<domain>-data-access` 이름에 `type:data-access-api`를 요구하고 그 외부 runtime 의존을 `zod`로 제한한다(Nest 같은
  framework 없이 `@repo/database/client`의 transaction client를 받음). 다른 domain contract가 필요한 library를 그 scope에 처음 만드는 변경이 그 scope 행에 그 contract 묶음을 더하고, 새 domain scope 행은 같은 모양으로 더한다. scope 행은 그 scope의 contract·util에도 걸려 그 묶음이 같은 scope의 contract·util도 그 contract에 닿게 하므로, 그 contract가 이미 이 scope를 의존해 package 순환이 되는 묶음은 더하지 않고 type과 scope를 함께 거는 행을 먼저 다시 본다

- 근거: domain 경계를 project graph의 tag 허용 표 검사가 CI에서 막고(graph의 모든 의존, tag가 없거나 표에 없는 project는 실패), image의
  workspace COPY·build 줄을 같은 graph에서 만들고 검사한다. 바뀐 library만 검사해 lane이 주는 것은 그 library에 app 일부만 기댈 때다
  (Legal library 둘과 account·profile contract는 app 넷이 모두 기대어 그것만 바꿔도 product lane이 그대로이고, app 둘(사용자 API·Web)만 기대는 profile util만
  바꾼 변경은 CI 행이 10 → 7이다. 2026-12-02·2026-12-06 측정). library마다 설정 파일이 늘어나므로 Legal
  시범 뒤 나머지 영역의 type 표를 정한다. Web의 Legal 기능 code는 모두 app 내부 module을 import해 그 module이 library가 되기 전에는
  옮기지 않는다. code·import 경로·build 입력을 다시 써야 해서 되돌리는 비용이 크다(`costly`)
- 이전 선택: 2026-11-26 domain 경계 수단은 tag 규칙 lint(ESLint). 바꾼 이유: Nx ESLint 규칙과 Conformance 규칙 모두 새
  devDependency가 필요해, 새 dependency 없이 기존 project graph 경계 검사를 넓혀 graph의 모든 의존에 tag 허용 표를 적용한다. 출처
  #1084, Owner 확인 2026-12-01
- 이전 선택: 2026-11-26 app 안 기능 폴더를 기각(바뀐 부분만 검사하는 단위가 app이라 CI가 줄지 않고 경계는 손으로 쓴 lint뿐). 바꾼 이유:
  사용자 API의 경계를 손 규칙이 아니라 manifest와 import graph test가 판정하게 되어 library 없이도 한 방향 층을 지킨다. CI 선택 단위가 app인 것은
  그대로다. 출처 #1375, Owner 확인 2026-12-16
- 기각한 대안: 사용자 API context마다 Nx library를 지금(한 app의 feature code를 package로 옮기면 Nest module·test·build 설정이 context마다
  늘고 배포 단위는 그대로다. context 하나를 따로 배포하거나 그 test·build 시간이 app 검사 비용의 대부분이 되면 다시 본다), domain마다
  app(`apps/<domain>/{web,api}`. 배포 단위가 domain 수만큼 늘어 route·인증 공유와 CD 비용이 크다)
- 재검토 조건: 다음 domain library도 app 넷이 모두 기대어 바뀐 library만 검사하는 lane이 줄지 않을 때, 저장소 모양을 다시 정할 때
  - 판정(2026-12-02, #1084, Owner 확인 2026-12-02): 이전 조건 "Legal library 시범에서 library 설정·build 비용이 바뀐 부분만 검사하는
    이득보다 클 때"에 닿았다. 비용은 설정 파일 12(library 둘 × `package.json`·tsconfig 둘·vitest·ESLint·README), Shared contract gate
    명령열 중앙값 6.8초 → 9.7초, image마다 Legal tsc 두 단계 약 4초다. 이득은 lane·project 수로 없다. Legal 순수 규칙만 바꾼 변경과
    Legal 밖 공유 contract만 바꾼 변경은 Nx affected project 6·CI lane 5가 전후 같고, Legal contract만 바꾼 변경은 project 6 → 8, CI
    lane 6 → 5다(product lane 다섯은 그대로, 빠진 agent workflow lane은 agent test 표본 경로를 공유 package에 남는 contract로 옮긴
    몫이다). app 넷이 두 library에 모두 기대기 때문이다. 결론은
    유지다. tag 경계 검사와 graph로 만드는 image workspace 줄이 이득이고, 위 근거의 lane 문장과 이 재검토 조건을 측정대로 고쳤다
  - 판정(2026-12-06, #1161, Owner 확인 2026-12-06): 계정·프로필 library 셋으로 조건에 일부 닿았다. 파일 하나를 바꿨을 때 고르는 CI
    행은 옮기기 전 공유 package의 auth contract·profile field·궁합 점수 규칙 파일이 모두 10이고, 옮긴 뒤 account·profile contract만 바꾼
    변경은 10(app 넷이 모두 기댐), profile util만 바꾼 변경은 7이다(백오피스 두 행과 infra 검사 행이 빠짐). 비용은 설정 파일
    18(library 셋 × `package.json`·tsconfig 둘·vitest·ESLint·README), `pnpm shared:build` 중앙값 1.13초 → 1.63초, image마다 tsc 단계
    2~3이다. 결론은 유지다. tag 경계 검사와 graph로 만드는 image workspace 줄이 이득이고 lane이 주는 몫은 app 일부만 기대는 util에서
    난다. 위 근거의 lane 문장에 이 측정을 더했고 재검토 조건은 그대로다
- 출처: #1023, Owner 확인 2026-11-26(code 구조와 도구 "Nx + domain library"). Legal library 표·경계 수단은 #1084, Owner 확인
  2026-12-01(library 둘 `contract`·`util`, 표 원본은 이 기록, project graph 검사). 재검토 판정과 근거·재검토 조건 고침, 표에 없는
  tag 실패와 contract·util 이름·외부 의존 검사는 #1084, Owner 확인 2026-12-02. 계정·프로필 library 표와 account·profile scope는
  #1161, Owner 확인 2026-12-06(library 셋, 성별·캠퍼스·단과대·생활 습관은 profile contract로 옮기고 현재 사용자 응답은 공유 package에
  남김). 그 재검토 판정과 근거 고침은 #1161, Owner 확인 2026-12-06. domain data-access library 행, `scope:shared`+`type:data-access-api`
  묶음 허용과 그 고정(`@repo/database` 하나), data-access 이름·외부 의존 검사는 #1243, Owner 확인 2026-12-14. 보존 data-access
  library 행과 retention scope 행(account contract를 엶)은 #950·#1312, Owner 확인 2026-12-16. safety contract library 행과 safety
  scope 행(account contract를 엶)은 #1322. 알림 contract library 행과 notifications scope 행은 #1362, Owner 확인 2026-12-21. 사용자 API
  안 업무 경계는 #1375, Owner 확인 2026-12-16("app 안 context 폴더", "manifest + #context import")
- pack 결정: [infra.arch.code-unit](../../development/agent-workflows/domain/swe-web/infra.md#infraarchcode-unit)

#### infra.arch.test-placement

- 판정: Ask
- 상태: validated
- 고른 선택지: [Repo binding의 고른 값](../../development/agent-workflows/domain/knu-binding.md#고른-값) `infra.arch.test-placement` 행
- 근거: 바뀐 code와 그 test가 함께 보이고, 기능을 library로 옮기면 그 test도 같은 project로 옮겨져 바뀐 부분만 검사한다. 여러
  app·DB를 잇는 흐름은 app 하나에 속하지 않아 최상위 workspace에 둔다. test 파일을 옮기고 수집 범위를 고치면 되므로 되돌리기
  쉽다(`easy`)
- 기각한 대안: app마다 source와 같은 모양의 별도 test tree(파일을 옮길 때 두 tree를 함께 옮겨야 하고 test가 빠져도 잘 보이지
  않는다), 저장소 최상위 test 디렉터리 하나(어느 app·library의 test인지 경로로 알 수 없어 바뀐 부분만 검사하기 어렵다),
  service·저장소마다 자기 test와 경계 계약 test(저장소 모양이 한 저장소다)
- 재검토 조건: 저장소 모양이 저장소 여러 개나 service마다 독립 배포로 바뀔 때
- 출처: #1023, Owner 확인 2026-11-26(unit·component test 위치 "소스 옆, 영역별로 옮김", 교차 e2e "최상위 e2e/ workspace")
- pack 결정: [infra.arch.test-placement](../../development/agent-workflows/domain/swe-web/infra.md#infraarchtest-placement)

## topology-runtime-config

배치와 이후 목표는 [Production runtime topology](../platform/production-runtime-topology.md)가, 지금 resource는
[Production environment](../../../infra/README.md#production-environment)가 소유합니다.

#### infra.topo.runtime-platform

- 판정: Inspect
- 상태: validated
- 고른 선택지: 단일 host의 container compose(topology의 기존 결정). Web 단계에서 Owner가 provider와 크기를 서울 Lightsail
  Linux 4 GB host 하나로 정했고, 그 host에서 ingress(nginx)와 Web을 compose(`infra/user-host/compose.yml`)로 띄운다. API
  단계는 같은 host에 API 조각(`infra/user-host/api/compose.yml`)을 더한다. Managed PostgreSQL은 host 밖의 RDS for
  PostgreSQL 18이고, 같은 Region default VPC에 public access 없이 두고 Lightsail VPC peering으로 붙인다(security group은 5432를 user host와 백오피스 host 주소 둘(/32)에서만 받음)
- 근거: 출시 전이라 이용자가 적어 host 한 대로 충분하고 월 비용이 작다(실제 금액은 [서버 비용](../../../infra/README.md#server-costs)).
  Host가 멈추면 서비스 전체가 멈추지만 Web 단계는 공개 출시 전이라 점검 mode와 외부 가용성 경보로 받아들인다. 배포·network·
  secret·관측 경로를 모두 다시 구성해야 해서 되돌리기 어렵다(`one-way`)
- 기각한 대안: 관리형 container 서비스와 orchestration cluster(topology의 기존 결정), Lightsail 2 GB로 시작한 뒤 확장(snapshot으로
  새 instance를 만들고 host를 다시 검증해야 한다), EC2 `t4g.medium`(월 비용이 더 크고 ARM64 image 증거가 필요하며 저장소의
  Lightsail 기준을 바꾼다), DB로 Lightsail 관리형 DB(PostgreSQL 16 이하라 저장소 기준 18을 내려야 하고, 운영 도구를 EC2로
  옮길 때 peering이 안 된다), DB를 위해 host를 EC2로 이전(host·CD 재작성과 비용 증가)
- 재검토 조건: 측정한 CPU·memory·latency 포화가 [Capacity 근거와 변경 trigger](../platform/production-runtime-topology.md#capacity-근거와-변경-trigger)를
  넘을 때, Lightsail VPC peering이나 RDS 연결 방식이 host 선택과 충돌할 때, Lightsail bundle·가격이 바뀔 때
- 출처: #696, #886, Owner 확인 2026-10-27(host)·2026-11-04(RDS + Lightsail VPC peering)
- pack 결정: [infra.topo.runtime-platform](../../development/agent-workflows/domain/swe-web/infra.md#infratoporuntime-platform)

#### infra.topo.runtime-platform/backoffice

- 판정: Ask
- 상태: validated
- 고른 선택지: 백오피스는 user host와 따로 둔 Lightsail Linux 2 GB host 하나의 container compose(`infra/backoffice-host/compose.yml`:
  admin ingress·Web·API·Alloy)다. 공개 port·도메인을 두지 않고 운영자는 SSM 포트 포워딩으로 `http://localhost:4300`에만 닿는다. Host
  publish는 admin ingress의 `127.0.0.1:4300` 한 줄이고(compose 계약 test), Lightsail 방화벽 규칙은 없고 sshd는 mask했다. 같은 계정
  사설 IP traffic을 방화벽이 거르지 않으므로 loopback publish를 다른 host의 직접 route에서 막는 Docker Engine 28 이상을 배포 document가
  매번 확인한다. 같은 RDS에 백오피스 LOGIN user 셋으로 붙고 RDS security group은 두 host의 `/32`만 받는다. 관측은 백오피스 Alloy가 user
  host API 묶음의 수신 gateway로 밀어 넣는 한 방향이고, gateway는 백오피스 host 주소와 token만 받으며 Prometheus 대신 API 지표를 긁어
  API container가 Prometheus에 닿지 않게 한다
- 근거: 관리자 기능에 공개 주소가 없어 들어오는 길이 SSM 인증(Identity Center 단기 credential·MFA) 하나로 준다. user host의 장애·
  memory 압박·침해가 운영자 기능과 갈린다. 백오피스 host에 들어오는 port가 없으므로 user host가 긁지 않고 백오피스가 보낸다. 받는
  쪽은 API 묶음 service라 `api-cd`가 배포하고 직전 묶음으로 되돌린다
- 기각한 대안: 공개 서브도메인과 인증서·IP 허용(공개 주소가 드러나고 운영자 IP 변경에 약함), Cloudflare Access(DNS zone 이전 또는 별도
  도메인), user host에 container로 함께 실행(host 장애·권한 침해가 격리되지 않음), host의 모든 interface에 publish(같은 계정 resource가
  닿음), user host Prometheus가 백오피스 host를 scrape(백오피스 host에 port를 열어야 함), 수신 경로를 user 공개 ingress listener에
  둠(공개 ingress 묶음이 관측 수신을 갖고 되돌림 단위가 갈림), Prometheus가 remote write를 받으면서 API network에 남음(API container가
  백오피스 지표를 위조하거나 버리게 할 수 있음)
- 재검토 조건: 운영자가 둘 이상이 되거나 browser 직접 접속이 필요할 때(Cloudflare Access·VPN), Docker가 loopback publish 보호를 바꾸거나
  nftables backend로 옮길 때, 백오피스 container 실측 memory가 [시작값](../../../infra/release/runbooks/components/infrastructure-target/readiness.md#backoffice-2gib-resource-시작값)을
  넘을 때
- 출처: #974, Owner 확인 2026-11-04(공개 ingress 없이 SSM 포트 포워딩)·2026-11-22(수신 gateway를 API 묶음에 두고 API 지표를 대신 긁음)
- pack 결정: [infra.topo.runtime-platform](../../development/agent-workflows/domain/swe-web/infra.md#infratoporuntime-platform)

## data-durability-recovery

RPO·RTO 목표는 [DB 결정 기록](./db.md#dbintegrityrecovery-target)이, 설정 값과 restore drill 절차는
[RDS setup checklist](../../../infra/aws/rds-setup-checklist.md)와
[Backup and restore drill runbook](../../../infra/database/runbooks/backup-restore.md)이 소유합니다.

#### infra.dr.backup-mode

- 판정: Ask
- 상태: validated
- 고른 선택지: 관리형 자동 backup + 시점 복구. RDS Single-AZ, 자동 백업 14일·PITR·삭제 방지·storage autoscaling 상한,
  restore drill은 첫 production 전 한 번과 분기마다
- 근거: 출시 전이라 이용자가 적고 사용자 release 전에는 가용성 목표가 없어 Single-AZ로 비용을 줄인다. PITR로 잃는 데이터의
  범위가 짧고 운영 부담이 작다. 늘린 storage는 줄일 수 없고 major upgrade는 되돌릴 수 없다(`costly`)
- 기각한 대안: 주기 dump를 다른 저장소에(마지막 dump 뒤 데이터를 잃고 보관·restore를 직접 운영), Multi-AZ·read replica·RDS
  Proxy·AWS Backup·cross-region을 처음부터(지금 요구가 없고 비용이 든다)
- 재검토 조건: 사용자 release 뒤 가용성 목표가 생길 때(Multi-AZ), 읽기 부하가 instance 한계에 닿을 때(read replica), connection
  예산이 넘칠 때(RDS Proxy), Region 장애 대비가 요구될 때(AWS Backup·cross-region), resource가 늘어 console 기록으로 재현이
  어려울 때(IaC). 부하 시험 동안만 있는 일회용 환경은 빠뜨린 resource가 요금으로 남지 않게 CloudFormation template 하나로 만들고
  지우며([`infra/load-test/`](../../../infra/load-test/README.md)), 운영 resource는 그대로 console로 만든다
- 출처: #886, Owner 확인 2026-11-04. 일회용 환경의 template은 #1365, Owner 확인 2026-12-21
- pack 결정: [infra.dr.backup-mode](../../development/agent-workflows/domain/swe-web/infra.md#infradrbackup-mode)

## ci-cd

CI와 CD의 책임 경계는 [Monorepo CI](../platform/monorepo-ci.md#책임)가, 실행 절차는
[Web 단계 배포](../../../infra/release/runbooks/web-stage-deploy.md)와 [API 단계 배포](../../../infra/release/runbooks/api-stage-deploy.md)가
소유합니다. 백오피스 CD 절차는 [백오피스 단계 배포](../../../infra/release/runbooks/backoffice-stage-deploy.md)가 소유합니다. CD는 서비스마다 workflow·경로 filter·environment·role·dispatch rollback을 따로 둡니다.

#### infra.ci.deploy-authority

- 판정: Ask
- 상태: validated
- 고른 선택지: 사람 승인 뒤 배포 전용 job. 규칙은 [Production runtime safety](../../policies/production-runtime-safety.md)
  `PRS-R47`(CI는 production deploy 권한이 없다)·`PRS-R48`(단계 범위 CD)이다. 서비스마다 같은 job 구조다. Web 단계는
  `web-cd.yml`의 deploy job이 environment `production`의, API 단계는 `api-cd.yml`의 deploy job이 environment
  `production-api`의 승인(required reviewer Owner, `main`만) 뒤에만 그 서비스의 OIDC deploy role을 받는다. build·tag job은 그
  서비스의 publish role만, record job은 `contents: write`만 갖는다. API 단계의 migrate·reference data·grant·role smoke는 승인 뒤 host의 SSM
  document가 rollout 전에 one-off container로 돌리고, secret은 host role이 꺼내므로 workflow는 secret과 DB에 닿지 않는다. 백오피스
  단계는 `backoffice-cd.yml`의 deploy job이 environment `production-backoffice`의 승인 뒤에만 백오피스 deploy role을 받는다. 백오피스
  API는 migration을 돌리지 않는다. `main` push는 상위 배포 workflow `deploy.yml`이 받아 배포 입력이 바뀐 서비스의 CD를 api(migrate
  → rollout) → backoffice → web 순서로 부른다. 부르는 job은 environment를 갖지 않고 그 CD의 repository secret(publish role,
  `web-cd`는 Web Analytics token도)과 deploy role secret만 이름으로 넘기며(deploy role secret은 environment secret이라 값은 부른
  CD에서 그 environment를 가진 deploy job만 받고, 넘기지 않으면 빈 값이다. GitHub 문서
  [reusable workflow의 input과 secret](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows#using-inputs-and-secrets-in-a-reusable-workflow). CD의 `workflow_call` secret `required: true`는 넘김만 보고 값이 비었는지는 보지 않는다.
  [`on.workflow_call.secrets.<secret_id>.required`](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#onworkflow_callsecretssecret_idrequired). 2026-12-03 재승격 run에서 둘 다 관측했다.
  [#1094 관측 댓글](https://github.com/woohyun365/dormduri/issues/1094#issuecomment-7371023840)), 부른 CD는 build 뒤 runtime이 지금 serving 기록과
  같으면 승인 요청 없이 배포를 건너뛴다(가장 최근 기록이 `maintenance`면 배포). CD 자체 dispatch(기록된 묶음의 `deploy`·`rollback`·`maintenance`)는 그대로다. 같은 DB schema를 쓰므로 승인
  전에 schema gate job(`contents: read`)이 이 commit의 `packages/database/prisma`가 마지막 build 경로 API 배포 기록(상위 workflow가 부른 `api-cd`의 deploy Release)의 source commit과
  같은지 보고 다르면 멈춘다(rollback·dispatch 기록은 schema를 바꾸지 않아 세지 않는다). Web·API CD에는 Sentry source map upload
  job이 있다. 승인자 없이 `main`만 허용한 업로드 전용 environment `sentry-upload`의 secret(token·조직·project)만 읽고
  `contents: read` 말고 권한과 AWS role이 없으며, build의 배포 판정이 배포이고 build job이 꺼낸 source map이 있을 때만 돈다.
  deploy·tag·record는 그 job을 기다리지 않는다. 부르는 job은 그 업로드 secret도 이름으로 넘긴다(`web-cd`는 Web DSN repository
  secret도). Build job은 그 environment를 참조하지 않아 publish role의 OIDC trust가 그대로다. Web·API CD deploy job의 외부 smoke는
  `deploy`일 때 Auth 단계를 합성 계정으로 돌리고(실패하면 같은 job이 되돌림), 그 계정의 메일·비밀번호는 그 서비스 deploy
  environment(`production`·`production-api`)의 secret이다. 부르는 job은 그 secret도 이름으로 넘기고 값은 승인 뒤 deploy job만
  받는다
- 근거: 검증 권한과 배포 권한이 갈리고, 되돌릴 수 없는 적용 전에 Owner가 build log의 mask와 실행을 본다. 승인 지점 하나가 image
  rollout과 migration을 함께 지킨다. Migration은 앞으로만 가므로(forward-fix) 되돌리는 대신 승인 전에 변경을 본다. 승인은 직무
  분리가 아니라 의도적으로 멈추는 지점이라 self-approval을 허용한다. Long-lived access key 없이 OIDC 단기 credential만 쓴다
- 기각한 대안: 검증 job이 바로 배포(검증 단계가 운영 쓰기 권한을 갖는다), `main` push 자동 배포(승인 없이 적용된다), 모든
  `main` merge마다 build(배포 입력이 바뀌지 않은 merge도 image를 만든다), release tag push trigger, 장기 key나 SSH로 배포,
  migrate만 따로 승인하는 job·environment(승인과 host 명령이 둘로 나뉜다), 서비스 사이 environment·role 공유(서비스별 승인과
  최소 권한이 없다. Web·API upload job이 함께 쓰는 `sentry-upload`는 승인·deploy role 없이 업로드 secret만 담아 이 대안이 아니다),
  Sentry 업로드 token을 repository secret이나 production environment에 둠(모든 workflow가 읽거나 승인 gate가 build 앞으로
  옮겨진다), build job이 업로드 environment를 참조하고 publish role trust를 넓힘
- 재검토 조건: 배포하는 사람이 Owner 밖으로 늘어 직무 분리가 필요할 때, 다른 서비스 CD가 같은 DB schema를 쓰게 될 때(migrate
  완료 확인과 순서), 사용자 release 선언 뒤 expand-contract가 한 배포를 여러 단계로 나눌 때
- 출처: #696, #890(재검토 조건 "API 단계가 DB migration을 CD에 넣을 때"가 걸려 다시 보고 같은 선택지를 유지), #974(재검토 조건
  "다른 서비스 CD가 같은 DB schema를 쓰게 될 때"가 걸려 다시 보고 같은 선택지를 유지하고 schema gate를 더함), Owner 확인
  2026-10-27·2026-11-04(서비스별 workflow, schema가 바뀐 push는 `api-cd` migrate 뒤 백오피스 rollout)·2026-11-11·2026-12-01(#1094:
  `main` push는 상위 배포 workflow 하나가 받아 서비스별 CD를 부름, 서비스별 environment·role은 그대로, schema gate 원천은 build 경로
  API 배포 기록)·2026-12-03(#1094: 첫 상위 배포 run에서 넘기지 않은 deploy role secret이 빈 값이라 deploy job이 role assume 전에
  멈춰 그 secret을 이름으로 넘김)·2026-12-09(Sentry source map 업로드 전용 environment와 upload job, token·조직·project는 그
  environment secret), #1271(auth e2e verification D-AEV3: 배포 뒤 Auth smoke 합성 계정의 메일·비밀번호는 그 서비스 deploy
  environment secret)
- pack 결정: [infra.ci.deploy-authority](../../development/agent-workflows/domain/swe-web/infra.md#infracideploy-authority)

## observability

관측 도구와 신호별 owner는 [Observability topology](../platform/observability-topology.md)가, 수집·가림·보존 규칙은
[운영 관측 정책](../../policies/operational-observability.md)이 소유합니다.

#### infra.obs.stack

- 판정: Escalate
- 상태: validated
- 고른 선택지: 혼합. metric·log·dashboard는 user host에서 직접 운영하는 Prometheus·Loki·Grafana에 두고, 사용자 Web(browser·Next.js
  server)과 사용자 API의 오류, 표본 trace, release·source map과 email 경보는 관리형 Sentry SaaS(EU 지역 Frankfurt, Developer 요금제)에
  모은다. 백오피스는 Sentry에 넣지 않는다. Sentry는 위탁·국외 이전과 재수탁자를 적은 처리방침 둘째 개정이 시행된 뒤 운영에서 켠다.
  Auth 여정 집계는 Sentry span이 아니라 Prometheus counter다([operational-observability.md OO-R2](../../policies/operational-observability.md)).
  Sentry로 보내는 항목은 [operational-observability.md OO-R3·OO-R4](../../policies/operational-observability.md)가 정한다
- 근거: user host(4 GB)의 container 한도 합이 3 GiB를 넘어 trace 저장소와 오류 수집 서버를 더할 여유가 1 GiB 아래이고(2026-12-09)
  배포 전환도 같은 여유를 쓴다. 자체 trace 저장소는 object storage 결정과 운영 부담이 먼저다. 운영자가 한 명이라 오류 묶음·source
  map·경보는 관리형에 맡긴다. metric·log는 이미 국내 user host에 있고 처리방침 위탁 표의 AWS 행이 덮어 옮기지 않는다. Sentry 저장
  지역은 조직을 만들 때 고르고 바꿀 수 없으며, 다른 곳으로 옮기면 SDK 설정·경보를 다시 만들고 처리방침의 위탁·국외 이전 고지를 다시
  고친다(`costly`). EU는 개인정보보호위원회가 2025-09 보호 수준 동등성을 인정한 지역이지만 Sentry 본사(미국)가 data에 접근하므로
  처리방침은 미국 이전도 적는다
- 기각한 대안: 자체 host 관측(OpenTelemetry·trace 저장소·browser 수집 SDK. 국외 이전은 없지만 host 여유·object storage·운영 부담),
  Sentry US 지역(event 저장도 미국이 되어 EU 동등성 인정을 쓸 수 없다), 백오피스까지 Sentry(백오피스 관측은 이번 범위가 아니다), 서버만
  Sentry(browser 오류를 볼 수 없다), 셋째 개정으로 따로(회원이 생긴 뒤 중대 변경 고지·승인을 한 번 더 한다), 보류
- 재검토 조건: Developer 한도(오류 월 5,000건·span 5M) 초과가 이어질 때, Sentry 하위 처리자 변경에 이의 사유가 생길 때, user host
  여유가 늘거나 object storage를 쓰게 될 때(자체 trace 저장소), 백오피스 관측이 필요할 때
- 출처: #289, Owner 확인 2026-12-09
- pack 결정: [infra.obs.stack](../../development/agent-workflows/domain/swe-web/infra.md#infraobsstack)

#### infra.obs.retention-access

- 판정: Ask
- 상태: validated
- 고른 선택지: [data-retention.md DR-R9](../../policies/data-retention.md)(Sentry 오류 event·표본 span은 받은 뒤 30일, 접속 IP 저장 끔),
  [data-retention.md DR-R3](../../policies/data-retention.md)(운영 관측 저장소 log 30일),
  [operational-observability.md OO-R2](../../policies/operational-observability.md)(여정 counter Prometheus 15일). Sentry는 Developer
  요금제라 사용자가 운영자 한 명이고, Grafana는 운영자 인증과 private ingress로만 연다(운영 관측 정책의 Metric과 접근 정책)
- 근거: 30일은 운영 관측 저장소의 log 보존과 같아 같은 장애를 두 곳에서 같은 기간 본다. Developer는 비용이 없고 한도를 넘으면 수집만
  멈춰 화면에 영향이 없다. 보존 기간은 처리방침 보유 기준에 적히므로 바꾸면 처리방침도 함께 고친다. 요금제·보존 설정은 다시 고를 수
  있다(`easy`)
- 기각한 대안: Team 요금제(월 29달러, 오류 90일 보존. 운영자가 한 명이고 30일이 운영 관측 저장소와 같다)
- 재검토 조건: Developer 한도 초과가 이어질 때, 30일로 오류 원인 분석이 모자랄 때, 운영자가 둘 이상이 되거나 email 밖의 경보가 필요할 때
- 출처: #289, Owner 확인 2026-12-09
- pack 결정: [infra.obs.retention-access](../../development/agent-workflows/domain/swe-web/infra.md#infraobsretention-access)
