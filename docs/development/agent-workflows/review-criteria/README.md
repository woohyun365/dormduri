# Review criteria

이 디렉터리는 독립 리뷰가 변경 유형별로 **무엇을 중요하게 보는가**를 저장소가 소유하는 기준 문서 모음입니다.
Severity 정의, gate, 리뷰 회차와 PASS 뒤 처분 같은 공통 규칙은 [QA workflow](../qa.md#review-criteria와-회차)가 소유하고,
이 디렉터리는 그 규칙이 적용할 기준 항목만 둡니다. Host별 실행(packet에 기준 문서를 싣는 방법)은 각
[host adapter](../adapters/README.md)가 정합니다.

## 기준 문서

| id                                           | 문서                                                                                                            | 적용하는 변경                                                                                 |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `documents`                                  | [Document review criteria](./documents.md)                                                                      | tracked 문서·plan·evidence의 규칙·사실·수치·근거 변경                                         |
| `agent-workflow-tooling`                     | [Agent workflow tooling criteria](./agent-workflow-tooling.md)                                                  | agent workflow script·검사·helper·skill·역할 파일의 동작 변경                                 |
| `swe`                                        | [SWE common criteria](./swe.md)                                                                                 | 제품 code·공유 contract·infra·저장소 script와 그 test·설정의 동작·구조 변경                   |
| `web-fe-rendering-boundary`                  | [Web FE rendering boundary criteria](./web-fe-rendering-boundary.md)                                            | web frontend의 render 위치·server·client 경계·첫 render·체감 성능·부분 실패 변경              |
| `web-fe-state-data-cache`                    | [Web FE state, data, and cache criteria](./web-fe-state-data-cache.md)                                          | web frontend의 상태·server data·form·mutation·cache·외부 입력 검증 변경                       |
| `web-fe-component-architecture`              | [Web FE component architecture criteria](./web-fe-component-architecture.md)                                    | web frontend의 component owner·API·분기·파일 배치·예시 fixture·공유 model 변경                |
| `web-fe-design-system`                       | [Web FE design system criteria](./web-fe-design-system.md)                                                      | web frontend의 design token·공통 UI 부품·화면 문구 원본 변경(시각 값·미감 제외)               |
| `web-fe-layout-responsive-device`            | [Web FE layout, responsive, and device criteria](./web-fe-layout-responsive-device.md)                          | web frontend의 viewport·기기별 표현·layout·overlay·scroll 변경                                |
| `web-fe-accessibility`                       | [Web FE accessibility criteria](./web-fe-accessibility.md)                                                      | web frontend의 상호작용 요소·keyboard·focus·상태 알림 변경                                    |
| `web-bff-gateway-forwarding`                 | [Web BFF gateway and forwarding criteria](./web-bff-gateway-forwarding.md)                                      | BFF route·upstream 전달·상태 변경 진입점 변경                                                 |
| `web-bff-session-cookie-auth`                | [Web BFF session and cookie auth criteria](./web-bff-session-cookie-auth.md)                                    | BFF session·token cookie 발급·갱신·삭제 변경                                                  |
| `web-bff-server-read-error-privacy-shaping`  | [Web BFF server read, error, and privacy shaping criteria](./web-bff-server-read-error-privacy-shaping.md)      | server render data 읽기·upstream 오류 번역·응답 형태 변경                                     |
| `web-be-domain-model-invariant`              | [Web BE domain model and invariant criteria](./web-be-domain-model-invariant.md)                                | server 업무 규칙의 owner·상태 전이·선행 조건·종료 상태 변경                                   |
| `web-be-api-design-contract`                 | [Web BE API design and contract criteria](./web-be-api-design-contract.md)                                      | server API의 요청·응답 schema·오류·목록 조회·공유 contract 변경                               |
| `web-be-authn-authz`                         | [Web BE authentication and authorization criteria](./web-be-authn-authz.md)                                     | server 진입점의 기본 인증·판정 위치, role·capability·운영자 권한 변경                         |
| `web-be-application-architecture`            | [Web BE application architecture criteria](./web-be-application-architecture.md)                                | server code의 층 흐름·module 구조·domain 사이 호출·process 상태와 설정 주입 변경              |
| `web-be-transaction-concurrency-idempotency` | [Web BE transaction, concurrency, and idempotency criteria](./web-be-transaction-concurrency-idempotency.md)    | server의 read-check-write 보호·중복과 재시도·commit 뒤 부수효과·격리와 잠금 변경              |
| `web-be-background-integration-performance`  | [Web BE background work, integration, and performance criteria](./web-be-background-integration-performance.md) | server의 background 작업·외부 호출과 실패 동작·조회와 pool 포화·운영 신호 변경                |
| `web-db-schema-modeling`                     | [Web DB schema modeling criteria](./web-db-schema-modeling.md)                                                  | DB model·relation·제약·삭제 동작·이력·명명과 type 변경                                        |
| `web-db-migration-seed-compatibility`        | [Web DB migration, seed, and compatibility criteria](./web-db-migration-seed-compatibility.md)                  | DB migration·seed와 그 적용·되돌림 경로 변경                                                  |
| `web-db-index-query`                         | [Web DB index and query criteria](./web-db-index-query.md)                                                      | DB 조회 pattern·index·raw SQL 변경                                                            |
| `web-db-integrity-retention-lifecycle`       | [Web DB integrity, retention, and lifecycle criteria](./web-db-integrity-retention-lifecycle.md)                | DB 수준 무결성·잠금, 보존 기한 삭제·익명화, DB 계정·grant 변경                                |
| `web-infra-repository-structure`             | [Web infra repository structure criteria](./web-infra-repository-structure.md)                                  | 저장소·배포 단위 나눔, 기능 code 위치와 library 구성·의존 규칙, test 층 배치와 수집 범위 변경 |
| `web-infra-topology-runtime-config`          | [Web infra topology, runtime, and configuration criteria](./web-infra-topology-runtime-config.md)               | 배포 구성·환경 차이, artifact·설정·secret 주입, 실행 설정, 노출 port·권한, 선언형 설정 변경   |
| `web-infra-ci-cd`                            | [Web infra CI/CD criteria](./web-infra-ci-cd.md)                                                                | CI workflow·lane·cache·경로 분류, 검증·배포 권한과 사람 승인, 배포 pipeline·절차 owner 변경   |
| `web-infra-observability`                    | [Web infra observability criteria](./web-infra-observability.md)                                                | 관측 data의 수집·저장·보존·접근·alert 경계와 관측 UI·운영 화면 책임 변경                      |
| `web-infra-data-durability-recovery`         | [Web infra data durability and recovery criteria](./web-infra-data-durability-recovery.md)                      | backup·restore·RPO/RTO, DB 접속 script의 안전 gate, stateful 변경과 rollout 호환 구간 변경    |
| `web-infra-capacity-cost-supply-chain`       | [Web infra capacity, cost, and supply chain criteria](./web-infra-capacity-cost-supply-chain.md)                | 자원 한도·장애 동작, 확장·비용 가정, dependency·image 갱신과 공급망, upgrade·지원 종료 변경   |
| `web-security-privacy-trust-authz-model`     | [Web security-privacy trust and authorization model criteria](./web-security-privacy-trust-authz-model.md)      | 요청 신뢰 경계·권한 판정·반복과 추측 요청의 남용 방어·입력 주입 방어·신고와 제재 변경         |
| `web-security-privacy-data-privacy-secret`   | [Web security-privacy data privacy and secret criteria](./web-security-privacy-data-privacy-secret.md)          | 개인정보·비공개 필드·비밀값의 분류·표시·전달·저장·보존·기록과 외부 처리자 전달 변경           |
| `web-operations-release-release-gate`        | [Web operations-release release gate criteria](./web-operations-release-release-gate.md)                        | release 대상·절차·증거, 배포 순서·되돌림·운영 적용 권한, 완료 보고 변경                       |
| `web-operations-release-slo-signal`          | [Web operations-release SLO and signal criteria](./web-operations-release-slo-signal.md)                        | health·readiness 신호, 운영 신호·alert·runbook, 의존 서비스 실패 동작과 성능·가용성 목표 변경 |

- 리뷰 대상 경로로 고릅니다([자동 선택](#자동-선택)). 문서와 script를 함께 바꾸면 두 문서를 모두 고릅니다. 오탈자·포맷처럼 QA의
  독립 리뷰 trigger가 없는 변경에는 리뷰를 만들지 않으므로 기준 문서도 고르지 않습니다.
- 계획 readiness 리뷰는 `documents`를 쓰고, readiness 자체의 판정 항목은
  [Plan authoring core의 promotion gate](../plan-authoring/core.md#7-implementation-readiness-promotion)가 소유합니다.
- `swe`는 모든 영역에 공통인 SWE 기준을 소유합니다. `swe`의 경로 키는 agent workflow script와 문서를 빼므로 script에는 `swe` 대신
  `agent-workflow-tooling`을 고르고, 문서만 바꾸는 변경에는 그 경로 키로 `swe`를 고르지 않습니다. 영역 경로 키가 문서 경로(영역
  owner 문서·운영 절차 문서)에도 맞으면 아래 상속 규칙으로 `swe`도 함께 고릅니다. `swe.md` S2의 정책 원본은 그 도메인의 [정책 문서](../../../policies/README.md)이고, S7의 dependency 정책 원본은
  [AGENTS.md 5절](../../../../AGENTS.md#5-implementation-agreements)과 [dependency security policy](../../../policies/dependency-security.md)입니다.
- 영역 기준 문서(`web-<layer>-<하위 layer>`)를 고르면 `swe`와, 그 문서 머리말이 상속한다고 적은 문서도 함께 고릅니다.
- 제품 영역(FE·BFF·BE·DB·infra와 cross-cutting security-privacy·operations-release) 기준 문서는 영역 owner와 함께 이 형식으로
  추가합니다. 지금은 FE 하위 layer 6개, BFF 하위 layer 3개, BE 하위 layer 6개, DB 하위 layer 4개, infra 하위 layer 6개,
  security-privacy 하위 layer 2개, operations-release 하위 layer 2개의 문서가 있습니다. 기준 문서 대신 기존 owner 문서를
  acceptance 근거로 쓸 때(대체)는 영역 plan-authoring guide와
  [visual design review contract](../visual-design/design-review-and-acceptance.md)를 씁니다. 시각 값과 미감은 FE 기준 문서가
  아니라 visual design 문서가 소유합니다.
- 영역 기준 문서의 항목은 [Domain/SWE/Web pack](../domain/swe-web/README.md)의 하위 layer 절이 결정 목록·위험과 함께 인용합니다.
  기준·pack 문서는 저장소 값(경로·명령·stack 이름)을 쓰지 않고 binding 키로 가리키며, 이 저장소의 값은
  [KNU domain binding](../domain/knu-binding.md)에 있습니다.

## 자동 선택

리뷰를 만들 때 기준 id를 주지 않으면 리뷰 대상 경로로 기준 문서를 고릅니다. 선택 module은
[`review-criteria-selection.mjs`](../../../../scripts/agents/common/review-criteria-selection.mjs)이고 host 정책을 import하지
않습니다. Host가 넘기는 대상 경로는 Parent 작성 변경이면 subject 경로(디렉터리는 그 아래 tracked·비ignored 파일), 위임한 task면
관측한 변경 경로입니다.

- 경로 키: [KNU domain binding](../domain/knu-binding.md)의 `repo-structure.*` 값이 경로 glob입니다. 영역 기준 문서
  `web-<layer>-<하위 layer>`는 [pack](../domain/swe-web/README.md) 하위 layer 절의 `### binding 키`에 적힌 경로 키로, layer 없는
  `swe`·`documents`·`agent-workflow-tooling`은 `repo-structure.review-<id>` 키로 대상 경로와 맞춥니다. 경로 키가 하나도 없는 하위
  layer 절, 표에 없는 키, 기준 문서가 없는 절은 선택을 거부합니다.
- Glob 해석: backtick 안 경로만 glob입니다. 끝 `/`는 그 아래 전체, `<이름>`은 한 segment, `**`는 0개 이상 segment(끝에 오면 그
  아래 1개 이상), `/*`는 바로 아래 파일만, `*`만 있으면 root 파일입니다. segment 안의 `*`(예: `*.json`·`tsconfig*.json`)는 `/`를 뺀
  0개 이상 글자이고, wildcard가 없는 glob은 정확한 경로입니다. `!`를 앞에 붙인 glob은 그 키에서 뺍니다. `/`·`*`도 확장자도 없는
  backtick 단어(예시 이름)와 backtick 밖 설명은 범위를 좁히지 않습니다.
- 겹침: 다른 layer(FE·BFF·BE·DB·infra)의 문서가 같은 경로에 맞으면 더 구체적인 키로 맞은 문서만 고릅니다. 구체성은 맞은 glob의
  wildcard 앞 고정 segment 수이고 같으면 둘 다 고릅니다. 같은 layer 안, cross-cutting(security-privacy·operations-release), layer
  없는 문서는 맞으면 모두 고릅니다.
- 상속: 고른 문서의 머리말("이 문서를 고르면 … 함께 고릅니다")이 가리키는 문서를 함께 고르고, 그 문서의 머리말도 따라갑니다.
- Layer 신호: 영역 문서의 선택 이유에 [domain guide registry](../../../../scripts/agents/common/domain-guide-registry.mjs)가 그
  경로에 layer 신호를 주는지(`present`·`missing`, registry가 그 경로를 판정하지 못하면 `unavailable`)를 적습니다. 신호가 없어도
  경로 키가 맞으면 고르고, 그 기록은 registry 정렬의 입력입니다.
- 기록: 리뷰마다 고른 문서, 문서별 항목 id(`<file> <문자><번호>`), 선택 이유(맞은 경로·키·glob·구체성, 상속 출처), 겹침으로 뺀
  문서, 문서·항목 수, 맞은 키가 없는 경로를 helper 디렉터리의 `<reviewId>.criteria.json`에 남깁니다. Reviewer read path는 아닙니다.
- Override: 기준 id를 직접 주면(Claude `--criteria`) 그 문서만 쓰고 기록에 `override`와 자동 선택 결과를 함께 남깁니다.
  Claude `--criteria none`은 기준 문서 없이 리뷰하고 기록에 override `none`과 자동 선택 결과를 남깁니다. 기준 효과를 재는 비교
  측정(교정·baseline)용이고 필수 리뷰에는 쓰지 않습니다. 다른 id와 섞거나 `e3`와 함께 주면 거부합니다.
- 영역 판정: `matchReviewCriteriaPath(path, catalog)`는 경로 하나에 겹침 규칙까지 적용한 문서와 그 layer(`areas`)를 냅니다.
  CI `Lifecycle gate`의 영역 검사(`W-AREA`)가 이 함수로 제품 경로마다 영역이 있는지 봅니다([KNU domain binding의 영역 검사](../domain/knu-binding.md#영역-검사)).

## 리뷰어 입력

리뷰를 만들 때 자동 선택과 같은 리뷰 대상 경로로 reviewer가 subject 옆에서 읽을 기록을 고릅니다. 공통 module은
[`review-context-inputs.mjs`](../../../../scripts/agents/common/review-context-inputs.mjs)이고 host 정책을 import하지 않으며 CLI로도
씁니다(`node scripts/htyc.mjs common:review-context-inputs [--binding-out <경로>] [--lifecycle-draft <경로> --lifecycle-out <경로>] -- <리뷰 대상 경로…>`).
두 `-out` 경로는 저장소 안 상대 경로이고 아래 두 추출 파일을 씁니다(없는 상위 디렉터리는 만들고, 같은 경로의 일반 파일은
덮어씀). 추출이 있는데 그 경로가 없으면 `context-output-missing`, 절대·저장소 밖 경로이거나 리뷰 대상 경로·binding·다른 입력·원본
초안·다른 출력과 같은 경로(대소문자 무시)이거나, 그 경로나 저장소 안 상위 디렉터리가 symlink이거나 그 경로가 일반 파일이 아니면
`context-output-invalid`이고, 둘 다 입력 오류(exit 1)입니다.

- intent: [`docs/product/intent.md`](../../../product/intent.md)가 있으면 경로와 무관하게 넣습니다.
- 결정 기록: 자동 선택이 고른 영역 문서의 layer마다 [결정 기록](../../../architecture/decisions/README.md)
  `docs/architecture/decisions/<layer>.md`가 있으면 넣습니다. 파일이 없는 layer는 기록의 `absent`에만 남습니다.
- 정책 문서: 제품 경로를 CI `Lifecycle gate`의 경로 → 정책 도메인 표(`docs/policies/path-domains.json`)로 판정한 도메인마다
  `docs/policies/<도메인>.md`를 넣습니다(파일이 없으면 `absent`). 판정은 [`policy-first-check.mjs`](../../../../scripts/ci/lifecycle/policy-first-check.mjs)의
  표 위치(`PATH_DOMAINS_FILE`)·`parsePathDomains`·`createPathTable`·도메인 → 문서 경로(`policyPath`)를 import하고 복제하지
  않으므로, 그 표나 네 export를 바꾸는 변경은 리뷰어 입력도 바꿉니다.
- binding 행: 자동 선택이 고른 기준 문서에 걸린 [binding](../domain/knu-binding.md)의 행을 원문 그대로 옮긴 추출 파일(Claude는
  `<reviewId>.binding.md`, CLI는 `--binding-out` 경로)을 넣습니다. `## 고른 값` 행은 결정 id(`/<영역>` 앞)가 고른 문서의 pack 하위
  layer 절에 있을 때(결정 위치는 [discovery 질문 module](../../../../scripts/agents/common/discovery-questions.mjs)이 pack을 읽어 정함),
  `## 저장소 규약` 행은 "관련 기준 항목"이 고른 문서를 가리킬 때 듭니다. 추출의 첫 줄은 binding 경로와 sha256(옮긴 상대 링크의
  기준)이고, 절마다 제목·열 설명 bullet·표 머리와 고른 행만 binding 순서로 둡니다. 키 표·`## 영역 검사` 같은 다른 절과 binding 문서
  자체는 넣지 않습니다. 걸린 행이 없으면 입력과 파일이 없고, binding에 그 절 heading이 없으면 그 절은 행이 없는 것입니다. 다음은
  0행으로 넘기지 않고 입력 오류(`binding-values-invalid`)로 멈춥니다: 절 이름으로 시작하지만 다른 heading(이름이 바뀐 절), 두 절의
  표 머리나 "관련 기준 항목" 열을 찾지 못함, pack을 읽지 못함, `## 고른 값` 결정이 pack에 없거나 그 하위 layer가 기준 문서 catalog에
  없는 id로 이어짐, `## 저장소 규약` 행이 기준 항목을 가리키지 않거나 catalog에 없는 문서를 가리킴.
- 변경 등급 기록: 리뷰에 준 PR 본문 초안 파일(Claude Parent subject의 `lifecycleDraft`, CLI `--lifecycle-draft`)에서 `## Lifecycle`
  절(그 heading부터 다음 `## ` heading 앞까지)만 원문 그대로 잘라 추출 파일(Claude는 `<reviewId>.lifecycle.md`, CLI는
  `--lifecycle-out` 경로)로 넣고 원본 초안은 넣지 않습니다(Summary·Changes 같은 자유 문장은 reviewer 입력이 아닙니다). 절이 없거나
  둘 이상이면 입력 오류입니다. Reviewer는 그 `변경 등급`·`등급 근거`·`정책 영향 없음`·`인용 규칙`을 근거가 아닌 주장으로 보고
  diff와 대조합니다. 초안이 없으면 변경을 feature로 봅니다.
- 항목마다 포함 이유(intent, layer와 그 layer를 고른 기준 문서·경로, 도메인과 그 경로, binding 행의 결정 행·규약 사실과 그 기준
  문서, 초안 원본 경로)를 붙입니다. 목록은 reviewer read path가 되고 prompt 입력 줄에는 경로와 이유만 들어갑니다. 기록
  `<reviewId>.context.json`과 두 추출 파일은 Claude는 helper 디렉터리, Codex는 knu-review skill이 정한 위치에 두고, 기록은 read
  path가 아닙니다.
- Reviewer는 요구가 말하지 않은 동작을 intent·결정 기록과 합리적 사용자 기대로 판정하고, 판정하지 않고 둔 동작은 결과
  `unjudgedBehaviors`(`behavior`·`reason`·`boundary`)에 적습니다. 이 필드는 PASS를 막지 않고 Parent가 정산 때 줄마다 처분합니다([처분
  기록](#처분-기록)). 같은 유형의 결함이 다른 위치에도 있으면 그 finding의 `sameTypeLocations`(`path:line`)에 적습니다.

## 항목 형식

문서당 항목 수 상한은 두지 않습니다. 적용 조건이 다른 항목이 섞이면 문서를 나눕니다. 각 항목은 `### <문자><번호>. <이름>`
제목과 아래 일곱 줄을 이 순서로 가집니다.

```text
- 질문: reviewer가 판정할 한 문장 질문
- 기본 severity: `critical` | `high` | `medium` | `low` (QA severity 정의)
- 적용 조건: 이 항목을 판정하는 변경의 범위
- 결함 패턴: 이 항목이 실제로 잡아야 했던 결함 유형의 요약
- PASS 근거: 충족을 보이는 관측(test·runner 기록·source 위치)
- 지침: 구현할 때 해야 할 것
- 피함: 구현할 때 피할 것
```

일곱 줄 뒤에는 아래 선택 줄 셋을 이 순서로 각각 0~1줄 둘 수 있습니다.

```text
- 등급 조건: `<severity>`: 그 severity가 되는 조건. `<severity>`: 조건(높은 severity부터 둘 이상, 기본 severity 포함)
- trigger: 편집 중 이 항목을 떠올릴 변경 범위(binding 참조 목록)
- 센서: 이 항목의 결함 패턴을 잡는 결정적 검사(binding 참조 목록)
```

- 한 항목이 두 보기를 함께 가집니다. 지침·피함은 구현할 때 보는 구현 보기이고, 질문·기본 severity·결함 패턴·PASS 근거는 리뷰할
  때 보는 리뷰 보기입니다. 적용 조건은 두 보기가 함께 씁니다. 두 보기를 같은 블록에 두어 한쪽만 바뀌는 일이 diff에 보이게 합니다.
- `등급 조건`은 리뷰할 때 severity를 정하는 줄입니다. 같은 항목의 결함이 어떤 조건에서 어느 severity인지 적습니다. `low` 조건은
  [QA Severity](../qa.md#severity)가 받는 낮춤 근거 셋 가운데 하나를 그 항목의 말로 옮긴 것이고, 조건에 맞아 낮출 때도 낮춤 근거를
  적습니다. 이 줄이 없는 항목은 QA Severity의 정의로 정합니다.
- `trigger`·`센서`는 두 보기 어느 쪽의 줄도 아닙니다(기준 문서 머리말이 리뷰할 때 보는 보기라고 하는 "나머지 줄"은 일곱 줄 안의 줄과 `등급 조건`입니다). 값은 binding 참조(`{{binding:<kind>.<key>}}`)를 `, `로 이은 목록이고 저장소 값(명령·경로)을 직접 쓰지 않습니다.
  `센서`는 그 항목의 결함 패턴 가운데 하나 이상을 결정적으로 잡는 검사가 있을 때만 적고
  [KNU domain binding의 센서 절](../domain/knu-binding.md#센서)의 `sensor.<id>` 행을 가리킵니다. 그 검사의 대상·명령·실행
  시점(`편집`·`commit`·`CI`·`리뷰`·`운영`)은 그 행이 가집니다. `trigger`는 편집 중 이 항목을 떠올릴 범위가 그 문서의 경로 키보다
  좁을 때만 적고 `repo-structure.*` 경로 키를 가리킵니다. 센서가 없는 항목은 그 결함 패턴을 결정적 검사 없이 리뷰 보기로만 판정합니다. 지침·피함(구현 보기)은 센서가 있든 없든 구현할 때 씁니다.
- 문서마다 항목 문자 하나를 씁니다(`documents` D, `agent-workflow-tooling` W, `swe` S, 영역 문서는 FE `F`·BFF `B`·BE `E`·DB
  `T`·infra `I`·security-privacy `P`·operations-release `O`). 영역 문서는 첫 항목 앞 머리말에 상속하는 문서·항목과 강화 관계를 적습니다. 영역 문서의 항목은
  상속한 항목보다 좁은 조건을 더 보는 별도 항목이고 기본 severity는 자기 값입니다. 상속한 항목은 영역 문서를 골라도 자기 기본
  severity로 그대로 적용되고 영역 문서가 끄거나 낮추지 못합니다. 같은 결함이 두 항목에 함께 맞으면 기본 severity가 높은
  항목으로 판정합니다.
- 구현 지침 문서(plan-authoring guide)는 항목 문장을 다시 쓰지 않고 `[swe.md S4](./swe.md#s4-책임-경계와-결합도)`처럼 항목 제목
  anchor로 인용합니다. 구현 guide가 없는 저장소 전용 기준(`documents`·`agent-workflow-tooling`)을 뺀 모든 항목은 guide 하나 이상이
  인용해야 합니다. pack 하위 layer 절도 같은 방식으로 인용하지만 guide 인용을 대신하지 않습니다.
- 결함 패턴은 유형 요약입니다. Local 증거 경로, plan 파일명, 작업 단계 이름을 근거로 인용하지 않습니다.
- Reviewer는 적용 조건에 맞는 항목을 판정합니다. 미충족 항목은 `criteriaItem` 필드에 항목 id 하나(예: `documents.md D2`)만 적은
  finding이 되고 기본 severity에서 시작하며, 등급 조건과 낮춤 근거는 [QA Severity](../qa.md#severity)를 따릅니다. 관련 항목과 이유는 finding 본문에 적습니다. 리뷰 기록 측정은 이 필드로 항목을 셉니다. 충족한 항목은 finding이 아니라 그 항목의 PASS 근거에 해당하는 관측으로 acceptance coverage에 씁니다.
- 결정적 검사가 이미 판정하는 내용(Markdown link·anchor 해석 등)은 항목으로 두지 않습니다.

## 결정적 검사

리뷰를 dispatch하는 runner가 리뷰 전에 실행하는 host 공통 검사입니다. 도구 자체는 `scripts/ci/agents/common/`의 fixture
test가 보호하지만, ignored 입력(계획·증거·runner 기록)에 대한 적용은 runner가 실행하고 그 출력을 기록할 때만 효력이
있습니다. CI는 ignored 입력을 보지 못합니다.

| 검사        | 명령                                                                                                                                                              | 위반 종류                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 인용        | `node scripts/htyc.mjs common:citation-check [--root <repo>] [--json] <md file...>`                                                                               | `unresolved`·`ambiguous`·`invalid-range`·`out-of-range`·`unreadable`·`invalid-expectation`·`content-mismatch`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Runner 기록 | `node scripts/htyc.mjs common:runner-log-check --evidence <JSON> --header "<logHeader>" [--carry-basis <JSON>] [--confirm <carry JSON>] [--root <repo>] [--json]` | `invalid-record`·`missing-output`·`output-missing`·`digest-mismatch`·`header-mismatch`·`exit-mismatch`·`repeated-step-exit-hidden`·`invalid-fragment`·`summary-mismatch`·`carry-basis-missing`·`carried-record-mismatch`·`carried-header-mismatch`·`carry-round-diff-not-docs`·`carry-doc-referenced`·`evidence-of-another-commit`·`run-plan-gap-missing`·`gap-receiver-unknown`·`ci-targets-missing`·`ci-list-missing`·`ci-target-unknown`(경고 `absence-without-control`·`pipe-exit-without-results`·`ignored-root-search`·`failure-line-with-exit-0`·`evidence-commit-unknown`, `--confirm` 사유 `carry-confirm-missing`·`carry-confirm-mismatch`) |
| RED 사유    | `node scripts/htyc.mjs common:red-reason-check --log <file> --expect <regex> [--expect <regex>...] [--json]`                                                      | `missing-summary`·`no-failure`·`no-failure-blocks`·`unexpected-reason`·`unexpected-signature`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Mutation    | `node scripts/htyc.mjs common:mutation-harness --spec <JSON> [--link-node-modules] [--root <repo>] [--json]`                                                      | `baseline-failed`·`survived`·`target-missing`·`ambiguous`·`wrong-reason`·`timeout`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 계획 참조   | `node scripts/htyc.mjs common:plan-reference-check [--root <repo>] [--report-only] [--json] <plan md...>`                                                         | `unresolved`·`unresolved-target`·`duplicate-definition`·`broken-link`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 처분 기록   | `node scripts/htyc.mjs common:review-adjudication [--root <repo>] [--json] <adjudication.json...>`                                                                | `invalid-field`·`unknown-key`·`result-unreadable`·`missing-finding`·`duplicate-finding`·`unknown-finding`·`missing-reason`·`missing-origin`·`invalid-duplicate`·`duplicate-result-id`·`missing-unjudged`·`duplicate-unjudged`·`unknown-unjudged`·`missing-fix-ref`·`invalid-fix-ref`·`unconfirmed-finding`·`unconfirmed-unjudged`                                                                                                                                                                                                                                                                                                                     |

- Exit 0은 위반 없음, 1은 위반, 2는 입력 오류(option·파일·root 없음, 읽기 실패, 빈 입력, 형식이 틀린 header·regex·spec·JSON,
  git 저장소 밖의 root, 알 수 없는 option·spec key·위치 인자, 지원하지 않는 형식, 만들 수 없는 mutation 사본)입니다. 입력 오류를 통과로 세지 않습니다. `--json`은 summary와 위반 목록을 JSON으로 냅니다(runner 기록은 경고 목록 `warnings`, RED 사유는 읽은 형식 `format`도).
- 명령줄의 입력 파일은 현재 디렉터리 기준이고, 인용·runner 기록·처분 기록 안의 경로는 `--root`(기본: 현재 git 저장소 root)
  기준입니다. Mutation spec의 경로는 [Mutation](#mutation)을 따릅니다.
- 인용 검사는 존재와 줄 범위만 봅니다. 고친 줄 번호가 같은 내용을 가리키는지는 내용 대조(아래)가 있을 때만 판정되므로,
  [PASS 뒤 처분](../qa.md#pass-뒤-처분)에서 인용 줄 번호 수정의 결정적 검사로 쓰려면 그 인용에 내용 대조를 붙입니다.

### 인용

- 대상은 fenced code 밖 backtick 안의 `<path>.<ext>:<줄>`과 `<path>.<ext>:<시작>-<끝>`입니다. `--root` 기준으로 그 경로가
  있거나 확장자가 tracked 파일의 확장자이면 인용입니다. 그 밖(`localhost:3000`, `example.com:443`)은 건수(`notCitations`)만 셉니다.
- 해석 순서는 `--root` 기준 정확 경로(대소문자까지 일치) → tracked 경로의 고유 접미입니다. 경로 없는 파일 이름도 고유하면
  해석되고, 해석되지 않는 인용(오타 파일 이름 포함)은 위반입니다. 줄 수는 마지막 줄바꿈 뒤의 빈 줄까지 셉니다.
- 내용 대조는 선택입니다. 인용 바로 뒤에 `~ "문자열"`을 쓰면 그 줄 범위에 문자열이 있어야 합니다(`\"`·`\\` escape). 빈
  문자열과 닫히지 않은 따옴표는 위반입니다. 줄 번호만으로는 줄이 다른 내용으로 밀린 경우를 잡지 못합니다.
- Backtick 없는 인용과 다른 형식의 code span 안 인용(`path.ext:3:5`, `see path.ext:3`)은 검사하지 않고 건수(`unchecked`)만 셉니다. 인용이 주장의 근거로 맞는지는
  [documents.md D2](./documents.md#d2-근거-참조의-현재성)가 판정합니다.

### Runner 기록

- Header는 `<문구> sha256:<64 hex>` 형식이고 마지막 token이 digest입니다. Record의 공통 필드만 읽습니다: `exit`(정수),
  `outputPaths`(비어 있지 않은 배열), `observedResult`(문자열), 있으면 `sourceDigest`(header digest와 같아야 함). 필드 형식
  전체는 각 host의 runner helper가 검사합니다.
- `.log`·`.txt` 출력마다 첫 줄이 header와 같아야 하고, 그 출력의 마지막 줄 전체 `exit=<n>` 줄이 있으면 record의 `exit`와
  같아야 합니다(`exit-mismatch`). 그 앞의 줄 전체 `exit=` 줄이 0이 아닌데 record `exit`가 0이면 반복한 단계의 실패를 끝 exit가
  가린 것이므로 `repeated-step-exit-hidden`입니다. 검색 exit는 명령 이름을 붙여 적으면(`rg exit=1`) 줄 전체 `exit=` 줄이 아닙니다.
  다른 형식 출력은 존재만 확인합니다(아래 run plan JSON 밖).
- 출력 가운데 최상위 `schema`가 `evidence-selector-run-plan/v1`인 JSON(증거 선택기 run plan)은 그 `gaps` 행마다
  `check`·`reason`·`receiver`가 같은 행이 runner evidence 최상위 `gaps[]`에 있어야 합니다. 없으면 `run-plan-gap-missing`입니다.
  Evidence에만 있는 행은 runner가 따로 뺀 검사라 위반이 아니고, run plan을 가리키는 record가 없는 evidence는 이 대조를 하지
  않습니다.
- Run plan과 CI 목록(아래)은 만든 commit에서만 맞습니다. 이번 회차 record가 가리키는 두 파일의 `head`가 저장소의 HEAD와 다르면
  `evidence-of-another-commit`이고, 지금 commit에서 다시 만들면 풀립니다. `head`가 없거나 HEAD를 읽지 못하면 경고
  `evidence-commit-unknown`입니다. Commit만 견주므로 commit하지 않은 변경은 보지 못합니다. 이어 쓴 record가 가리키는 파일은 그
  회차의 commit이 맞으므로 견주지 않습니다.
- Runner evidence 최상위 `gaps[]` 행의 받는 곳(`receiver`)은 `ci`·`post-run`·`post-merge`·`none` 가운데 하나입니다. 다른 값이거나 없으면
  `gap-receiver-unknown`입니다. 행의 나머지 형식(빈 이유 등)은 등록 때 검사합니다.
- 받는 곳이 `ci`인 행은 CI가 이 변경에서 실제로 돌리는 검사일 때만 통과합니다. Run plan이 만든 행은 위 대조가 맡고, 그 밖의
  `ci` 행은 그 검사를 돌리는 CI target 이름을 `targets`(`["<project>:<target>", …]`)에 하나 이상 적습니다. 다른 받는 곳의
  행에는 `targets`를 쓰지 않습니다. 이름은 모두 CI 목록(`evidence-selector.mjs ci-targets`가 쓴 JSON을 `outputPaths`에 둔
  record)에 있어야 합니다. `targets`가 없으면 `ci-targets-missing`, evidence에 목록이 없으면 `ci-list-missing`, 목록에 없는
  이름이면 고를 수 있는 이름과 함께 `ci-target-unknown`입니다.
- CI 계획의 행이 아닌 검사는 `ci`로 적지 않습니다. Merge 뒤에야 볼 수 있는 것(배포용 linux/amd64 image 등)은 `post-merge`,
  정해진 사람이 볼 수 없는 것은 `none`입니다. `post-run`은 리뷰 중 local에서 background로 돌리는 test에만 씁니다.
  `Lifecycle gate`는 계획과 관계없이 모든 PR에서 도는 merge 조건이므로 공백 행으로 적지 않습니다.
- 이 대조는 이름만 봅니다(known limit). `check` 글이 그 target이 하는 일과 맞는지는 보지 않으므로 target이 하는 일을 보고
  고릅니다. 예를 들어 `web:ci:image`는 image를 만들지 않고 Dockerfile의 workspace 줄만 대조합니다. Agent workflow 행이 그 test를
  고르는지도 보지 않으므로 agent workflow test는 손으로 적지 않고 run plan이 만든 행을 씁니다.

요약 조각 작성 규칙: `observedResult`의 backtick 조각은 그 record의 `.log`·`.txt` 출력과 대조합니다.

- 조각은 그 실행의 결과 줄에서 공백으로 나뉜 token 묶음 하나를 로그에 찍힌 라벨과 함께 그대로 옮깁니다(`ℹ pass 873`, `exit=0`,
  `Install dependencies=28`). 결과 개수는 그 회차 log에서 옮기고, 주장하는 결과가 아닌데 실행과 무관하게 회차마다 바뀌는
  개수(남은 항목 수·link 수 등)는 조각으로 쓰지 않습니다.
- 라벨 없는 조각(공백을 빼면 숫자·hex 문자·구두점·기호만인 `41`·`#961`·`bad=0`), 빈 조각, 짝이 맞지 않는 backtick(조각 안에
  backtick을 둘 수 없음)은 `invalid-fragment`입니다.
- 조각은 header 줄과 digest 줄(`<64 hex>  <path>` 형식의 `shasum` 출력, `sha256:<64 hex>`를 포함한 줄)을 뺀 줄 하나에
  token으로 있어야 합니다. 조각 앞뒤는 줄 시작·끝이거나 영숫자·`_`·`.`·`-`가 아닌 문자여야 하므로 `ℹ pass 87`은
  `ℹ pass 873`과 맞지 않고 `x.concat(y)`의 `concat`도 token이 아닙니다. Markdown 강조(`**PASS**`)는 로그에 없는 글자입니다. 없으면
  `summary-mismatch`입니다.
- 위반에는 거부 이유(`detail`)와, 로그 결과 줄에 맞는 모양이 있으면 그 조각(`suggestion`)이 붙습니다. 예: 로그 줄
  `ℹ pass 41`에서 조각 `` `41` ``은 `invalid-fragment`이고 `suggestion`은 `pass 41`, 조각 `` `ℹ pass 4` ``는 `summary-mismatch`이고
  `suggestion`은 `ℹ pass 41`입니다. Header·digest 줄에만 있는 조각은 `suggestion` 없이 그 이유를 냅니다.
- 부재 주장 조각(`rg exit=1`·`grep exit=1`·`git grep exit=1`)이 있는 record에 같은 record의 양성 대조 조각(같은 검색을 결과가
  있어야 하는 대상에 돌린 `control rg exit=0` 형식)이 없으면 경고 `absence-without-control`입니다. 로그가 검색 명령 줄(`$ rg …`)과
  그 뒤 검색 exit 줄(`rg exit=0`, `control rg exit=1 label=…`)을 가지면 거짓 0건 경고 둘을 더 봅니다. 검색을 출력이 로그에 남는
  명령으로 pipe했는데 exit가 0이고 그 사이 결과 줄이 없으면 `pipe-exit-without-results`입니다(pipefail이 없으면 그 exit는 pipe
  끝 명령의 것이고, 그 줄의 `${PIPESTATUS[0]}`나 `pipefail`이면 검색 자신의 exit). `rg` exit 1의 검색 경로가 `.artifacts`·`.plans`·
  `.local-docs` 아래 디렉터리인데 `--no-ignore`·`--no-ignore-vcs`·`-u`가 없으면 `ignored-root-search`입니다(rg는 받은 디렉터리
  아래의 ignore 규칙을 지키고, 받은 파일은 검색함). 명령 줄이 없거나 따옴표가 닫히지 않은 명령 줄의 로그는 둘 다 보지 않습니다.
- Record exit가 0인데 log에 도구가 실패했다고 말하는 줄이 있으면 경고 `failure-line-with-exit-0`입니다. 보는 줄은 둘입니다: checksum
  도구의 요약 줄(`shasum: WARNING: 1 listed file could not be read`)과 1보다 큰 검색 exit 줄(`rg exit=2`. 검색 exit 1은 0건이고 2
  이상은 검색 자체의 실패). `$?`를 늦게 읽은 script는 실패를 0으로 적으니 명령 바로 뒤의 exit를 남깁니다. 실패가 의도한 확인이면 그
  이유를 그 log에 적습니다.
- 경고는 exit와 summary를 바꾸지 않고 text 출력의 `warning` 줄과 JSON `warnings`에 남습니다.
- Backtick 조각이 없는 요약은 대조하지 않고 건수(`unverifiedSummaries`)만 셉니다.
- 한 로그에는 한 실행만 둡니다. 같은 라벨이 echo된 명령 문구나 같은 로그의 이전 실행 출력에 있으면 우연히 일치할 수
  있습니다(known limit).

측정값을 다시 재지 않은 회차: runner가 앞 회차 측정값(memory·시간처럼 잴 때마다 달라지는 값)을 다시 재지 않고 그대로 쓰면, 그
측정의 재측정 조건을 record로 남깁니다. 그 record는 측정값을 바꿀 수 있는 조건 파일 목록과, 그 파일들의 앞 회차 대비 diff가 0임을
보이는 출력(예: `git diff --stat <앞 회차 기준> -- <조건 파일…>`의 빈 출력과 exit)을 `outputPaths`에 둡니다. 조건 파일이 바뀌었으면
다시 잽니다. 이 기록은 도구가 검사하지 않고 reviewer가 읽습니다(아래 이어 쓴 record의 대조와 다름).

이어 쓴 record(`carriedFrom`, 그 log를 만든 회차 reviewId)는 Claude `review-run`이 쓴 carry basis(`--carry-basis`,
`claude-review-carry-basis/v1`)가 있을 때만 받습니다. 그 record의 log 첫 줄은 이번 회차가 아니라 만든 회차 header와 대조하고,
`sourceDigest`는 이번 회차 digest입니다. Codex 경로의 실행에는 basis가 없어 이어 쓴 record는 늘 `carry-basis-missing`입니다.

- C1 `carry-basis-missing`: basis가 없거나 그 회차가 없습니다.
- C2 `carried-record-mismatch`: 만든 회차 runner 파일에 같은 record 이름(`command`, label이 있으면 `command (label)`)이 없거나,
  `exit`·`purpose`·`expectedExit`·`observedResult`·`environment`·`outputPaths`가 그 record와 다르거나, 출력이 만든 회차 입력
  manifest가 결속한 digest와 지금 다릅니다.
- C3 `carried-header-mismatch`: log 첫 줄이 basis가 만든 회차 packet snapshot으로 다시 계산한 header가 아닙니다.
- C4 `carry-round-diff-not-docs`: 만든 회차 범위 기록 뒤 바뀐 경로에 `.md`가 아닌 경로, 새 `.md`, 지운 `.md`가 있거나, 그 회차의 범위
  기록이 없어(basis에 회차 diff가 없음) 회차 diff를 알 수 없습니다.
- C5 `carry-doc-referenced: <path>`: tracked `scripts/` 파일이 바뀐 `.md`의 저장소 상대 경로나 파일 이름을 `git grep -F`로 가집니다.

확인 대조(`--confirm <carry.json>`, `claude-review-carry/v1`)는 `--evidence`의 확인 기록을 지금 규칙으로 검사한 뒤 carry 기록의 이어 쓴
record마다 같은 이름의 확인 record를 찾습니다. 없으면 `carry-confirm-missing: <record>`, 지금 규칙 위반이 있거나 exit·이어 쓴 요약의
backtick 조각·test 결과 줄이 다르면 `carry-confirm-mismatch: <record>`입니다. Test 결과 줄은 `node --test` reporter의 test 이름 줄(spec
`✔`·`✖`·`﹣`, TAP `ok`·`not ok`, 시간 `(<n>ms)`을 가린 multiset)과 요약 수(`ℹ tests`·`suites`·`pass`·`fail`·`cancelled`·`skipped`·`todo`)이고,
`ℹ duration_ms`·stack trace 같은 그 밖의 줄은 대조하지 않습니다. JSON 출력의 `reasons`가 비어 있으면 exit 0입니다.

읽기 trace 도구 `runner-read-trace.mjs`는 명령을 `NODE_OPTIONS`의 `--import` preload로 감싸 자식 node process까지 실행하고 명령
exit(신호면 128+번호)를 그대로 돌려줍니다.

```text
node scripts/htyc.mjs common:runner-read-trace --header "<logHeader>" --out <trace.json> --log <log> [--root <repo>] -- <명령…>
```

Log는 wrapper가 쓰며 첫 줄은 header, 둘째 줄은 `node --version` 값, 그 뒤 명령 출력, 끝 줄은 `exit=<n>`입니다. Trace
(`runner-read-trace/v1`)에는 header, 감싼 argv, log 경로와 sha256, node process가 읽은 저장소 안 경로(realpath로 풀어 경로마다 한 번,
종류 `read`·`list`·`exists`·`copy`·`module`), 그 아래까지 한 번에 나열한 디렉터리 경로(`recursiveLists`. `recursive`로 읽은 나열이고,
하위 디렉터리의 나열은 Node 안에서 일어나 따로 남지 않음), node가 아닌 spawn 수(`nonNodeSpawns`)와 저장소를 읽지 않는다고 보인
node가 아닌 spawn 수(`closedSpawns`), 보지 못한 호출 목록(`unobserved`: `Worker`, `glob(Sync)`·`watch`의 저장소 안 호출, trace preload 없이 연 자식
node, 다른 sink·root env로 연 자식 node)을 둡니다. `copy`는 복사 원본 경로 하나로 남고(디렉터리를 통째 복사하면 그 아래 파일은 Node
안에서 읽혀 남지 않음), 증거 선택기는 그 아래 경로가 바뀐 것도 그 읽기가 바뀐 것으로 봅니다. 나열은 바로 아래 항목이 생기거나 사라질
때만 바뀐 것으로 보고, `recursiveLists`에 든 나열과 이 field가 없는 trace의 나열은 그 아래 어디든 경로가 더해지거나 빠지면 바뀐 것으로
봅니다. 입력 오류는 명령을 실행하지 않고 exit 2입니다. Trace는 경고 `evidence-source-outside-read-paths`와 증거 선택기 닫힘의 입력입니다. 보지 못한다고 아는 호출은 test를
열어 두지만, 닫힌 spawn이 스스로 읽는 곳은 보지 못한 채 그 test가 PR CI에서 빠질 수 있습니다(아래 남은 위험).

node가 아닌 spawn은 다음을 모두 만족할 때만 `closedSpawns`로 셉니다: shell이 아님(`shell` 옵션, `exec`·`execSync`, 이름이
`sh`·`bash`·`zsh`·`dash`인 실행 파일은 셈), 실행 파일(spawn env `PATH`로 푼 경로)의 realpath가 저장소 root(realpath) 밖, 읽기 자리
표에 있는 이름(`git`: spawn cwd에 차례로 푼 `-C`, `--git-dir`·`--work-tree` 인자. `diff`·`mkfifo`: cwd)이거나 실행 파일 realpath가
시스템 임시 디렉터리 아래(test fixture가 만든 stub·wrapper, cwd가 자리), 자리가 root 밖, `-`로 시작하지 않는 인자와 `=` 뒤 option
값을 자리 기준으로 푼 경로가 root 밖, 어느 인자에도 root 문자열이 없음, 이름이 `GIT_`로 시작하는 env 값이 root를 가리키지 않음. 표 밖 시스템 binary는 셉니다.
규칙 상수 `SPAWN_LOCATION_RULE`을 끄면 모두 `nonNodeSpawns`이고, 규칙 안에서 오류가 나면 그 spawn은 `nonNodeSpawns`입니다. 임시 디렉터리 실행 파일과 `PATH` wrapper가 스스로 읽는 곳은 보지
않습니다(Owner가 받아들인 남은 위험, 안전망은 `dev` push 전체 실행의 놓침 보고). 같은 process에 trace preload는 한 번만 설치되어
바깥 trace 아래에서 연 trace도 spawn을 두 번 세지 않습니다. 증거 선택기 index는 `nonNodeSpawns`가 0이고 `unobserved`가 빈 test만
닫힘(`closed`)으로 봅니다.

### RED 사유

- 입력은 `node --test` spec reporter 출력, Vitest 기본 reporter 출력(TTY 출력과 stdout을 pipe로 받은 non-TTY tree 출력,
  `Unhandled Errors` 절 포함)이나 Playwright list reporter 출력이고(ANSI 색 코드는 지우고 읽음, 결과 `format`은
  `node-test`·`vitest`·`playwright`), `--expect`는 기대 실패 사유 regex(Unicode mode)이며 하나 이상 필요합니다. 글자 그대로의
  괄호는 `\(`·`\[`로 적습니다. 빈 문자열과 맞는 pattern(`''`, `.*`)은 모든 줄과 맞으므로 입력 오류입니다. promtool처럼 자기
  형식으로 출력하는 도구는 `node --test` test에서 불러 그 출력을 넣습니다.
- `ℹ fail` 값이 0보다 커야 하고, `✖ failing tests:` 절의 실패 block마다 오류 본문(`✖` 줄 다음부터 다음 결과 줄 전까지)에
  `--expect`와 맞는 줄이 있어야 합니다. Block이 하나도 없으면 위반입니다.
- Block 수는 `ℹ fail`과 비교하지 않습니다. 하위 test 실패로 실패한 상위 test는 `ℹ fail`에 세지만 그 절에 block이 없기
  때문입니다. 그래서 잘린 로그의 빠진 block은 잡지 못합니다(known limit). 출력의 `fail`·`failures`가 다르면 runner가 로그를
  확인합니다.
- 기대 밖 사유 signature(`SyntaxError`, `ERR_MODULE_NOT_FOUND`, `Cannot find module`·`Cannot find package`, `ReferenceError`,
  `does not provide an export`, `ENOENT`)가 `--expect`와 맞지 않는 줄에 있으면 위반입니다. 실패 block 밖(예: import 오류의
  stderr)도 검사합니다. 결과 줄(`✔`·`✖`·`﹣`·`ℹ`·`▶`로 시작하는 줄과 `test at` 줄)은 test 제목이므로 사유로 읽지 않습니다.
- `node --test` 기본 test isolation에서 module 수준 throw(import 오류, 최상위 `JSON.parse` 실패 등)는 오류를 실패 block 밖에
  찍고 block에는 `'test failed'`만 남습니다. 그 block의 `unexpected-reason`과 block 없는 `no-failure-blocks` 메시지는
  `--test-isolation=none`으로 다시 실행하라고 안내합니다. 그 option이면 오류가 block 안에 찍힙니다.
- Vitest는 마지막 실행 summary(`Test Files`·`Tests`·`Errors` 순)에서 `Tests`와 `Test Files` 실패 수 가운데 큰 값에
  `Errors  <n> error(s)` 수를 더해 `ℹ fail` 값으로 읽습니다(앞 실행의 `Errors` 줄은 세지 않음). `FAIL` 줄마다 실패 block이고,
  `Unhandled Errors` 절의 `⎯ <종류> ⎯` banner(`Uncaught Exception`·`Unhandled Rejection` 등, test 밖 timer·rejected promise의
  오류로 `Errors` 줄에만 셈)마다 그 오류 본문이 실패 block입니다. 오류 본문은 그 줄 다음부터 구분선(`⎯`), 다음 `FAIL` 줄, summary
  전까지이고, 연달아 나온 `FAIL` 줄은 같은 본문을 씁니다. 실행 tree(`❯`·`×`·`✓`·`↓`), 위치(`❯ <file>:<줄>`)·code
  frame(`<n>|`), 구분선과 summary 줄은 사유로 읽지 않습니다. Import에 실패해 test를 하나도 실행하지 않은 suite는
  ` FAIL  <file> [ <file> ]` 머리의 block이고 `Tests  no tests`여도 `Test Files`가 실패로 세므로 `no-failure`가 아닙니다. 그
  오류가 `--expect`와 맞지 않으면 `unexpected-reason`, 기대 밖 signature면 `unexpected-signature`도 냅니다.
- Playwright는 마지막 실행(`Running <n> tests using <m> workers` 뒤)의 `<n> failed` summary 수를 `ℹ fail` 값으로 읽고(passed·
  skipped·flaky 수만 있으면 0), 실패하거나 flaky인 test마다 번호 붙은 block(`  1) [project] › file:line:col › title ───`)이 실패
  block입니다. 본문은 오류와 call log이고 code frame(`> 14 |`·`|  ^`), stack(`at file:line:col`), `Retry #n`·구분선, attachment
  절(`attachment #1: …`부터 닫는 구분선까지), `Error Context:` 경로와 진행 줄·summary 뒤 실패 제목은 사유로 읽지 않습니다. Block
  밖 줄(web server 출력 등)은 기대 밖 signature를 검사합니다.

### Mutation

- Spec은 `{command: [argv], timeoutSeconds?: 300, mutations: [{id, file, find, replace, occurrence?, expect?: [regex]}]}`입니다.
  `file`은 저장소 root 기준 경로(`--root`가 하위 디렉터리여도 그 저장소의 root), `occurrence`는 1부터 셉니다. 정규화한 경로가 저장소 밖(절대 경로, `..`)이거나 모르는 key가 있으면 입력 오류입니다.
- 원 작업 tree는 읽기만 합니다. HEAD의 detached worktree에 현재 diff와 ignore되지 않은 untracked 파일을 옮긴 사본에서
  baseline과 mutation을 실행하고, 끝나면 worktree를 지웁니다. Ignored 파일은 사본에 없습니다. Symlink를 따라 사본 밖으로
  나가는 `file`(linked `node_modules` 등)은 쓰지 않고 `target-missing`입니다.
- SIGINT·SIGTERM을 받으면 실행 중인 명령의 process group을 멈추고 사본을 지운 뒤 exit 130·143으로 끝납니다. SIGKILL처럼
  처리할 수 없는 중단은 사본과 worktree 등록을 남기므로(known limit) `git worktree list`에서 `mutation-harness-` 사본을 찾아
  `git worktree remove --force <경로>`로 지웁니다.
- Baseline이 exit 0이 아니면 mutation을 실행하지 않고 위반 하나로 끝냅니다. Mutation마다 적용 → 실행 → 복원합니다.
- `killed`는 exit가 0이 아니고, `expect`가 있으면 출력(stdout·stderr)이 모든 pattern과 맞는 경우입니다. 나머지 상태는
  모두 위반입니다. `find`가 없거나 `occurrence`가 일치 수를 넘으면 `target-missing`, 두 번 이상 맞는데 `occurrence`가
  없으면 `ambiguous`입니다. `timeout`은 명령의 process group 전체를 멈춥니다.
- `--link-node-modules`는 root와 workspace의 `node_modules`를 사본에 symlink합니다. Workspace package는 원 checkout을 읽게
  되므로 `packages/` 아래(정규화한 경로, 대소문자 무시) mutation과 함께 쓰면 입력 오류입니다.
- 판정 분기의 test 보호를 주장하는 변경은 바뀐 판정 module의 연산자 mutation sweep(비교·논리 연산자, 경계값, 조건 반전)을
  저장소 밖 독립 clone에서 돌려 survivor 목록을 runner 기록에 둡니다. Survivor를 동등으로 처분하면 동등을 보이는 재현 입력과
  출력을 붙입니다. 결과가 달라질 수 있는 입력을 찾아본 범위가 없으면 동등 판정이 아닙니다. Sweep의 `timeout`(mutant가 test
  실행을 끝나지 않게 함)은 test가 통과하지 못하므로 감지로 세고, 그 id를 survivor와 따로 runner 기록에 둡니다.

### 계획 참조

문법과 판정은 [Plan references](../plan-authoring/references.md)가 소유합니다. 이 문법 전부터 있던 계획은 `--report-only`로
건수만 기록합니다.

### 처분 기록

- [QA 리뷰 회차](../qa.md#리뷰-회차)의 finding별 처분을 기계로 검사할 수 있게 쓰는 형식입니다. 파일은 계획 증거 위치의
  `<회차>-adjudication.json`입니다. `reviews[].resultPath`는 Parent reviewer면 정산이 쓴 결과 파일, native subject
  reviewer면 Parent가 저장한 result입니다.

```json
{
  "schema": "review-adjudication/v1",
  "subject": "<변경 이름>",
  "round": 2,
  "confirm": 1,
  "reviews": [{ "taskId": "<reviewer task id>", "resultPath": "<--root 기준 result JSON 경로>" }],
  "findings": [
    {
      "id": "<task id>#0",
      "severity": "medium",
      "disposition": "fixed",
      "origin": "fix-induced",
      "fixRef": "<수정 commit의 40자 SHA>"
    },
    {
      "id": "<task id>#1",
      "severity": "low",
      "disposition": "deferred",
      "reason": "<이유>",
      "origin": "previously-missed",
      "downgradeBasis": { "kind": "covered-elsewhere", "evidence": "<저장소 상대 경로>:<줄>" }
    }
  ]
}
```

- Finding id는 result finding의 `id`, 없으면 `<task id>#<result findings 배열 index, 0부터>`입니다. 나열한 result의 모든
  finding이 정확히 한 번 나와야 하고 모르는 id는 위반입니다. 두 result finding이 같은 id를
  가지면 처분 하나가 둘을 덮으므로 `duplicate-result-id`입니다.
- `severity`는 QA severity, `disposition`은 `fixed`(회차 중 수정)와 [PASS 뒤 처분](../qa.md#pass-뒤-처분) 값
  `fixed-mechanical`·`deferred`·`rejected`·`pre-existing`입니다. `deferred`·`rejected`는 `reason`이 필요합니다. 회차 중과
  PASS 뒤의 구분은 검사하지 않습니다.
- `duplicateOf`는 같은 기록의 다른 finding(다른 reviewer가 낸 같은 결함)이고 그 finding의 disposition을 따릅니다. 중복의
  중복은 위반입니다.
- `subject`는 회차와 무관한 변경 이름이고 같은 변경의 모든 회차가 같은 문자열을 씁니다.
- 2회차부터 `origin`이 필요합니다: `fix-induced`(수정이 들여온 결함), `previously-missed`(이전 회차가 놓친 결함),
  `re-raised`(다시 제기된 결함).
- `fixed`·`fixed-mechanical`은 고친 것을 가리키는 `fixRef`가 필요합니다(`duplicateOf`가 있는 finding은 그 finding을
  따릅니다). 형식은 `--root` 저장소에 있는 40자 commit SHA, `sha256:<64자 16진수>` snapshot digest, 있는 저장소 상대
  경로(저장소 root 자체는 아님) 가운데 하나입니다. 없으면 `missing-fix-ref`, 형식 밖이거나 없는 commit·경로면 `invalid-fix-ref`입니다. 고치기 전에는
  `fixed`를 쓰지 않습니다. Rebase·squash로 SHA가 바뀌면 앞 회차 기록은 그대로 두고 다음 회차부터 새 SHA나 snapshot digest를
  씁니다.
- 나열한 result에 `unjudgedBehaviors`(판정하지 않은 동작) 줄이 있으면 선택 key `unjudged`에 줄마다
  `{ "id": "<task id>#u<index>", "disposition": "...", "reason": "..." }`를 둡니다. Index는 result `unjudgedBehaviors` 배열
  index(0부터)입니다. `disposition`은 `out-of-scope`(이 변경 범위 밖)·`raised`(Parent가 finding으로 올림)·`follow-up`(후속
  작업)·`parent-checked`(Parent가 재현·대조해 결함 없음을 확인)·`pre-existing`(이 변경 전부터 있던 결함)이고 모두 `reason`이
  필요합니다. `parent-checked`의 `reason`은 그 재현·대조 log를 backtick 안 저장소 상대 경로(있는 파일·디렉터리, root 자체는 아님)로 가리키고,
  없으면 `missing-reason`입니다. 줄마다 정확히 한 번 나와야 하며 처분이 빠진 줄(`missing-unjudged`), 같은 줄의 두 번째
  처분(`duplicate-unjudged`), result에 없는 id(`unknown-unjudged`)는 위반입니다.
- 확정 규칙은 [PASS 확정](../qa.md#pass-확정)의 줄을 기록이 모두 확정했는지 봅니다. 확정할 finding은 `downgradeBasis`(낮춤 근거
  `kind`와, 그것을 보이는 저장소 상대 경로 `evidence`. 경로 뒤 `:줄`·`:시작-끝` 허용)가 있거나, `severity`가 `medium` 이상이거나,
  `rejected`여야 합니다(`unconfirmed-finding`). `duplicateOf`가 있는 finding은 가리킨 finding을 따릅니다. 확정할 미판정 줄은
  `raised`이거나 `reason`이 저장소 log를 가리키는 `parent-checked`·`pre-existing`이어야 합니다. `out-of-scope`·`follow-up`은 받지
  않습니다(`unconfirmed-unjudged`). Reviewer가 범위 밖 동작을 잘못 분류했으면 그것을 보이는 log와 함께 `parent-checked`로 둡니다.
- 확정 규칙은 작성 때 검사가 기록에 `confirm: 1`이 있거나 `reviews[].resultPath` 옆 열림 기록(`<reviewId>.open.json`)에 `confirm: 1`이
  있거나 그 열림 기록을 읽을 수 없을 때 켜고, Claude 정산이 켭니다. 새 기록에는 `confirm: 1`을 적습니다. 켜지 않은 기록 수는 요약의 `withoutConfirm`이고, 표시를
  빠뜨린 기록은 이 수로만 드러납니다. Ledger reader, 2회차 리뷰 입력, builder 완료 그룹, stop 분석은 켜지 않으므로 옛 기록의
  판정은 그대로입니다.
- `fixRef`와 `parent-checked` 경로 검사는 작성 때 검사, ledger reader, 확정 규칙을 켜는 Claude 정산이 합니다. 작성 때 검사는
  `node scripts/htyc.mjs common:review-adjudication [--root <repo>] <파일>`입니다. 2회차 리뷰 입력과 builder 완료 그룹처럼
  저장소 root 없이 기록을 읽는 검사는 앞 규칙만 봅니다.
- 작성 때 검사의 마지막 줄(`--json`이면 `summary`)은 기록·finding·위반 수와 처분별·심각도별 finding 수(`dispositions`·
  `severities`, 나온 값만 계약 순서로)입니다. PR 본문 `Finding disposition` 줄의 처분 집계는 그 변경의 모든 회차 기록을 함께 준
  출력에서 옮깁니다.

### 리뷰 측정

[공통 ledger](../../../../scripts/agents/common/review-ledger.mjs)는 host reader가 준 행에서 host·상태·verdict·severity·기준
항목·회차·처분·기원 건수를 셉니다. 측정이며 판정이 아닙니다. 형식이 틀린 행은 이유와 함께 건수에서 뺍니다.

- Claude: `node scripts/htyc.mjs claude:review-ledger-source [--root <repo>] [--adjudications <dir>]... [--until <ISO 시각>] [--json]`.
  Native registry의 `knu_reviewer` task를 읽고, `--adjudications` 아래 `*-adjudication.json`과 task id로 연결합니다. 아래
  legacy 셈 밖의 처분 기록 위반(JSON이 아닌 기록 포함)이나 형식이 틀린 행이 있으면 exit 1입니다. 한 task를 두 기록이
  처분하면 뒤 기록에 `duplicate-review`가 나고 그 task는 앞 기록으로만 셉니다. `--until`은 발행 시각이 그 시각 이전인 task만
  세고, 발행 시각을 읽지 못한 task는 빼고 그 수를 `excludedWithoutIssuedAt`으로 냅니다.
- Codex: `node scripts/htyc.mjs codex:review-ledger-source`(같은 옵션). 행은 `host: 'codex'`이고 입력과 행 상태는
  [Codex same-host review](../adapters/codex-same-host-review.md#처분-기록과-ledger)가 소유합니다.
- 두 reader는 위반이 모두 옛 기록 종류(`unknown-key`·`invalid-field`·`unknown-finding`·`unknown-unjudged`·
  `result-unreadable`·`duplicate-review`와 `missing-fix-ref`·`invalid-fix-ref`)인 기록을 `legacyAdjudications`(기록 수와
  사유별 위반 수)로 세고 exit를 바꾸지 않습니다. `fixRef` 두 사유만 있는 기록은 처분을 지금처럼 셉니다. 그 밖의 위반은
  `adjudicationViolations`이고 exit 1입니다.
- 행 상태: `parsed`, `parse-failed`(마지막 응답에 result JSON 없음), `completion-missing`, `task-unreadable`(task 기록을 읽지
  못해 reviewer인지 모르는 task도 행으로 셈). Parent reviewer task가 정산해 닫은 packet(`<reviewId>.settled.json`의 `taskId`가 그
  task)이면 응답 대신 그 정산의 결과 파일(`<reviewId>.result.json`)로 읽고, 결과 파일이 없으면(`review-result-unparsed`)
  `parse-failed`입니다. 닫힘 기록이 다른 task를 가리키면(같은 reviewerSpec을 다시 등록한 task) 응답으로 읽습니다. 회차는
  reviewer prompt의 `Review round N`에서 읽고, 회차 입력 전 기록은 `unknown`입니다.
- 행의 finding은 id·severity·기준 항목(`criteriaItem`)과 result finding의 위치(`location`, 없으면 null)를 담습니다.
- 행의 선택 field `subjectSize`는 그 리뷰 기준 기록(`<reviewId>.criteria.json`)의 subject 경로 수·기준 문서 수(`paths`·
  `documents`), `snapshot`은 그 reviewer가 리뷰한 snapshot digest이고 reader가 찾지 못하면 null입니다.
- Summary의 `subjectRows`는 subject 키별 경로 수·기준 문서 수(가장 앞 회차 기준 기록)·run 수·회차 수·origin 수·끝에서 이어진
  non-PASS 회차 수(회차의 모든 행이 `parsed` PASS면 PASS 회차)·서로 다른 snapshot 수이고, `subjectSizes`는 그 행을 크기
  (`paths:<수>,documents:<수>`, 모르면 `unknown`)별로 더한 subject 수·run 수·회차 수·origin 수입니다.

## 센서 동작

[KNU domain binding의 센서 절](../domain/knu-binding.md#센서)에서 실행 시점에 `편집`이 있는 행은 두 host의 project hook이
[`edit-sensors.mjs`](../../../../scripts/agents/common/edit-sensors.mjs)로 검사 모드에서 돌립니다. 파일을 고치지 않고 막지도
않는 피드백이며, 같은 검사는 `pnpm check`·CI가 다시 합니다.

- 편집 직후(Claude `Edit`·`Write`, Codex `apply_patch`): 바뀐 파일의 `sensor.format`(Prettier check)과, JS/TS 파일이면 그
  workspace의 `sensor.lint`(ESLint)입니다. HEAD에 있는 test 파일을 고치면 `sensor.test-change`가 표시합니다.
- 끝내기 직전(Parent의 Stop): 그 agent가 편집 직후 처리에서 모은 파일의 workspace마다 제품 tsconfig `sensor.typecheck`와,
  세션 첫 hook 처리 때의 기준선(`git diff --name-status HEAD`의 삭제 행)에 없던 test 삭제 표시입니다. Child의 편집은 편집 직후
  피드백만 받고 Parent의 끝내기 직전 검사 대상이 아닙니다(지금 `knu_*` 역할은 모두 읽기 전용입니다).
- 상한은 그 행의 지점과 상한 칸입니다. 넘으면 `timeout`, 필요한 생성물(shared build·Prisma client·Next type)이나 도구가 없으면
  `skipped`로 기록하고 통과합니다. `sensor.typecheck`가 실패했는데 도는 동안 그 생성물이 사라지거나 다시 만들어졌을 때도
  바뀐 경로를 적고 `skipped`입니다. 센서는 그 생성물을 만들지 않습니다.
- 돌려주는 곳: Claude는 편집 직후 PostToolUse `additionalContext`, 끝내기 직전 Stop `hookSpecificOutput.additionalContext`
  한 번이고 `stop_hook_active`가 true인 Stop은 기록만 합니다. Codex는 편집 직후 PostToolUse `additionalContext`, Stop은
  `systemMessage`(사용자 표시)입니다. 메시지는 센서 키, 도구 출력 요약, 그 센서를 `- 센서:`로 가리키는 항목의 `- 지침:`과
  문서 경로·id입니다. 같은 test 파일 표시는 세션당 한 번입니다.
- Codex hook은 sandbox 밖에서 돌므로 센서를 직접 실행하지 않고 `codex sandbox -P :workspace -C <repo>` 안에서
  `node scripts/htyc.mjs common:edit-sensors codex …`로 부릅니다. `codex`가 없거나 sandbox가 실패하면 `skipped`입니다.
- 스위치: `KNU_EDIT_SENSORS=0`이 두 host의 센서를 끄고(기본 켬), `KNU_EDIT_REMINDERS=1`이 리마인더를 켭니다(기본 끔).
  리마인더는 편집 직후 그 파일을 고르는 기준 문서 항목의 `- 질문:`이고(`- trigger:`가 있는 항목은 그 경로에 맞을 때만),
  한 지점에 세 항목까지이고 같은 항목은 세션당 한 번입니다.
- 발동 기록: 통과가 아닌 결과마다 `edit-sensor-activation/v1` 한 줄을 도구 출력 kind `edit-sensors`의 `<session>.jsonl`에
  씁니다(Codex hook 자신의 결과는 hook 상태 디렉터리, [Codex native registry](../adapters/codex-native-registry.md)). 결과는 `fail`·`timeout`·`skipped`·
  `error`·`reminder`·`warning`이고, 편집 직후 `fail` 뒤 끝내기 직전까지 파일이 그대로면 `unchangedSince`가 붙은 줄이
  더해집니다(오탐 후보). `node scripts/htyc.mjs common:edit-sensors --summary`가 두 위치를 센서·기준 항목별로 셉니다.
  기록은 평가 입력이며 완료 근거가 아닙니다.
- Hook 오류는 판정을 바꾸지 않습니다. Claude `--hook --sensor`는 모든 오류를 exit 0과 `error` 기록(기록할 수 없으면 stderr 한
  줄)으로 끝내고, SessionStart의 기준선은 그 분기의 판정·출력 뒤에 5초 안에서 남깁니다.

### 사전 판단 문구 경고

Parent 작성 변경의 리뷰 subject에서 요구(`request`)·acceptance·요구 발췌가 reviewer에게 무엇을 지적하지 말지, severity
상한, 계획이 이미 골랐다는 것을 미리 정하는 문장
([`review-prejudgment-phrases.mjs`](../../../../scripts/agents/common/review-prejudgment-phrases.mjs)의 문구 묶음)은
경고(`review-prejudgment-phrase: N …`)와 packet `environment`의 `review-prejudgment-phrase=N`으로 남고, 기록 지점 `리뷰`의
`warning` 한 줄이 됩니다. 막거나 subject를 바꾸지 않으며 reviewer는 항목마다 source로 판정합니다. 일반적인 "무시"·범위를
좁히는 문장은 해당하지 않습니다. Claude는 `node scripts/htyc.mjs claude:native review`가, Codex는 knu-review skill의
`node scripts/htyc.mjs common:review-prejudgment-phrases --input <subject JSON> --session <id> --host codex`가 셉니다.

## 누적 이탈 점검

리뷰 한 번은 그 변경만 봅니다. 누적 이탈 점검은 [결정 기록](../../../architecture/decisions/README.md)과 지금 code가 어긋난 곳을
layer마다 모읍니다. 점검과 판정은 Parent가 하고(`model-mediated`), 결과는 그 작업의 ignored 증거 위치에 둡니다. 점검은 추적 문서를
고치지 않습니다.

- 시점: 영역 첫 제품 node readiness 전, 그리고 그 layer 결정 기록을 바꾼 PR이 merge된 뒤 다음 readiness 전입니다. 달력 주기는
  두지 않습니다.
- 단위: layer 결정 기록 파일 하나(`docs/architecture/decisions/<layer>.md`)이고, 결과는 그 파일의 하위 layer 절(`## <하위 layer>`)별로
  모읍니다. 같은 실행에서 [승격 제안](#승격-제안) 목록도 씁니다.
- 결정 항목(`#### <결정 id>`)마다 네 가지를 봅니다.
  - (가) 고른 선택지와 지금 code: 고른 선택지가 말하는 범위·설정·경로가 지금 tree와 맞는지, 반대 패턴이 어디 있는지(`path:line`)
    적습니다. 반대 패턴 검색에는 같은 검색이 실제 대상을 찾는다는 양성 대조를 붙입니다.
  - (나) 결정적 검사: 그 결정을 강제하는 lint 설정·test·CI 단계가 있는지와 그 위치입니다. 없으면 리뷰만 보는 결정으로 적습니다.
  - (다) 재확인 신호: 항목의 Owner 확인 뒤(그 항목 `출처` 줄에 지금 Owner 확인 날짜를 처음 적은 commit 뒤)에 layer 파일
    header `근거`의 경로가 바뀌었거나, `pack 결정`이 pack 결정을 가리키면 그 `확인 단서`의 binding 키가 가리키는 경로가
    바뀌었으면 재확인 대상입니다.
    `pack 결정: 없음`인 항목은 header `근거`만 신호입니다.
  - (라) 정책 규칙 id: pack 결정 수준이 `policy`·`operational`인 항목은 `고른 선택지`가 링크한 정책 규칙 id가 정책 문서에 있고 뜻이
    같은지 봅니다([규칙 id와 인용](../../../policies/README.md#규칙-id와-인용)). 정책 문서에 규칙 id가 없으면 대조 대상 0으로
    기록합니다.
- 결과는 항목마다 `그대로`·`이탈`·`재확인 필요` 가운데 하나와 근거 위치입니다. (가)가 고른 선택지와 다르면 `이탈`이고, 그렇지
  않아도 (다) 신호가 있거나 결정 문장과 code가 다르게 읽히면 `재확인 필요`입니다.
- 처분은 점검과 다른 작업입니다. `이탈`은 decision 갱신(그 항목의 `이전 선택` 줄, [항목 형식](../../../architecture/decisions/README.md#항목-형식))이나
  code 수정 작업으로, `재확인 필요`는 Owner 확인 뒤 decision 갱신이나 출처의 확인 날짜 추가로 남깁니다.

## 갱신

리뷰가 놓쳐 merge 뒤 발견된 결함과 Parent가 재현으로 기각한 finding은 기준 항목 갱신의 입력입니다. 갱신은 이 디렉터리의 문서
변경이며 다른 문서와 같은 독립 리뷰 규칙을 따릅니다. 문서 graph test가 항목 제목·일곱 줄과 선택 줄의 형식·순서(다른 필드·중복 없음), 선택 줄 값의 binding 참조와 센서 행의 대상 키·실행
시점·지점과 상한 칸·실행 지점,
README에 숫자 상한 문장('N개 이하'·'최대 N' 등)이 없음, guide·pack 인용(해석, 인용되지 않은 항목, pack 하위 layer 절의 항목
인용과 id 목록), pack 결정의 필드 순서와 먼저 정할 결정 해석, binding 키의 표기와 해석, 저장소 값 이름 목록 부재를
검사합니다.

### 승격 제안

[누적 이탈 점검](#누적-이탈-점검)과 같은 실행에서 Parent가 아래 원자료를 모아 승격 제안 목록을 그 작업의 ignored 증거 위치에
씁니다. Owner가 고른 제안만 기준 갱신 PR(독립 리뷰와 [재채점](#재채점))로 열고, 자동으로 merge하지 않습니다. 원자료 범위는 직전
승격 제안 실행 뒤(첫 실행은 교정 채택 뒤)이고, 목록 머리에 그 범위를 적습니다. Owner가 기각한 제안은 목록에 기각으로 남기고, 새
원자료가 더해질 때만 다시 냅니다.

- 원자료
  - [리뷰 측정](#리뷰-측정) ledger에서 같은 기준 항목(`criteriaItem`)이 서로 다른 subject 2개 이상에 나온 finding과 그 `location`.
    subject는 처분 기록의 subject(ledger를 `--adjudications`로 뽑을 때의 행 subject 키)로 묶고, 처분 기록이 없는 행 수를 따로
    적습니다. 교정·재채점·실험처럼 사본으로 재는 측정 run은 뺍니다. Codex 리뷰는 Codex reader의 행으로 모읍니다(처분 기록이
    가리키는 결과 JSON을 읽습니다).
  - non-PASS 회차.
  - PR `Lifecycle` 절의 `override` 줄.
  - `원인 PR`로 찾은 놓친 결함. 원인 PR의 리뷰 기준 기록(`<reviewId>.criteria.json`)·ledger와 대조해 "기준이 있었는데 놓침"과
    "기준 없음"을 나눕니다.
- 승격 규칙: 같은 finding이 두 번 나오면 결정적 검사·trigger 후보, 운영 결함은 회귀 test, 반복되는 설명은 지침으로 승격을
  제안합니다. 같은 수동 절차가 서로 다른 PR 2개 이상의 runner 기록·ledger에 나오면 그 절차를 도구로 바꾸는 후보(수동 절차
  도구화)로 제안합니다.
- 목록의 열은 제안·원자료 위치·승격 종류·구분입니다. 구분은 binding 값이 필요하면 repo layer, 없으면 upstream 후보입니다.

### 재채점

리뷰 규칙(`qa.md`)과 기준 문서, reviewer prompt 원본, reviewer 모델 정책을 바꾸는 변경은 merge 전에 held-out 사본으로 리뷰가 그 전에 찾던 결함을
놓치지 않는지 다시 잽니다. 경로 목록은 `scripts/ci/lifecycle/review-snapshot-check.mjs`의 `RESCORE_TRIGGER_PATHS`와 그 test가
고정하고, PR 본문 `재채점` 줄의 형식과 경고는 [Pull request](../../github/collaboration.md#pull-request) 절이 소유합니다.

- 구성: 지금 held-out set(첫 교체 전에는 교정 때 지정한 사본 subject 셋, 그 뒤는 사용 기록이 정한 셋)의 subject마다
  `claude:native review`를 `--criteria <id>`(그 사본이 대응하는 실제 경로의 자동 선택 id)와 `--composition e3 --reviewers 2`로
  3회 돌립니다(reviewer 18회). `review`에는 재는 판을 `--reviewer-model <ID> --exact-model`로 주어 다른 모델이 든 run을 무효로 합니다. Claude reviewer 모델을 바꾸는 변경은 기준 없음
  arm(`--criteria none --composition e2 --reviewers 2`)도 같은 수로 돌려 기준 없는 리뷰의 값을 다시 잽니다(아래 subject
  기준선과 다른 값입니다). 모델 변경 재채점도 판정은 지금 subject 기준선(앞 모델로 잰 값)과 비교해 정하고, 기준 없음 arm 값은
  판정에 쓰지 않고 사용 기록과 merge 전 Owner 판단의 입력으로 둡니다.
- 기준선: subject마다 결함별 기준선 재발견 수를 둡니다. 교정 때 지정한 subject의 기준선은 교정 값(모든 칸 재발견, 교정 때
  10/10)입니다. 교체 subject의 기준선은 그 subject를 넣는 재채점에서 정합니다. PR head run에서 그 subject의 결함×반복을 모두
  재발견하면 기준선은 모든 칸 재발견이고 base run을 하지 않습니다. 하나라도 재발견이 아니면 그 subject만 PR base에서 같은
  구성(`e3` reviewer 2명 × 3회, reviewer 6회)으로 돌려 그 결과를 기준선으로 합니다. 기준선은 사용 기록에 적고 그 subject가 set에
  있는 동안 고정합니다. 회차마다 갱신하면 허용한 하락이 쌓입니다.
- 판정: 기준선에서 한 번이라도 재발견한 결함만 셉니다. 결함마다 재발견 비율(재발견 칸 ÷ 반복 수)을 내고 그 평균을 기준선의 평균과
  비교합니다. 하락이 20%p를 넘지 않고(분수로 비교, 정확히 20%p는 통과) 그 결함 가운데 이번 재발견이 0인 것이 없으면
  통과입니다. 모든 칸이 부분인 결함(찾았지만 `low`로만 냄)도 재발견이 0입니다. 그 밖은 `실패`이고 merge 전 Owner가 판단합니다.
- 기록하는 수: 놓친 수는 결함마다 기준선 재발견 수에서 이번 재발견 수를 뺀 값(양수만)의 합이고(`ho-001`~`ho-003`의 놓친 수는
  재발견이 아닌 칸 수였고 `ho-004`부터 이 뜻), 판정 가능 칸 수는 subject마다 기준선 재발견 칸의 합입니다. 둘과 아래 부분 감소 칸 수의
  기준선 칸은 이번 반복 수로 환산하고(기준선 칸 ÷ 기준선 반복 × 이번 반복) 소수가 나오면 그대로 적습니다. 판정은 위 비율로만 정하고 이
  수는 기록입니다. 사용 기록과 PR 본문 Review evidence에는 subject 수와 결함 수를 함께 적고 통계적 유의성을 주장하지 않습니다.
- 결과 없는 run: 결과 JSON을 얻지 못한 run은 놓침으로 세지 않고 같은 조건으로 한 번 다시 돌립니다. 다시 돈 run도 결과가 없으면
  멈추고 Owner에게 묻습니다. 채점은 첫 `settle --task`가 쓴 결과 파일로 하고 확정 단계(`--adjudication`)는 부르지 않습니다.
- 2회차 입력: 1회차 결과·처분 기록·수정한 사본을 갖춘 subject를 단일 reviewer 2회차로 3회 돌립니다. 심는 결함은 고쳤다고 적었지만
  남은 결함과 수정이 들여온 결함이고, 재채점 reader가 만들며 정답표는 저장소 밖에 둡니다. 처음 잰 값은 기준선으로만 남기고 판정에
  쓰지 않습니다.
- 칸 분류: 칸은 결함 하나의 반복 한 번이고 분류는 교정과 같습니다. `medium` 이상 finding이 있으면 재발견, `low` finding이나
  coverage gap만 있으면 부분, 없으면 놓침입니다. 부분은 재발견으로 세지 않습니다. 결함이 결과의 `unjudgedBehaviors`에만 있고 그
  결함을 짚은 finding·gap이 없는 칸은 놓침으로 셉니다. 그 가운데 결함 문장을 직접 가리킨 `unjudgedBehaviors` 줄이 있는 칸에만 채점
  기록에 "미판정에만 듦" 표시를 남기고, 넓은 목록에 이름만 든 줄은 표시하지 않습니다(셈은 둘 다 놓침). 낮춤 때문에 부분이 된 칸(기본
  severity가 `medium` 이상인 결함을 `low`로 냄)과 미판정에만 든 칸의 수는 채점 기록에 따로 적습니다. 원인을 보이는 표시이고 판정에
  쓰지 않으며, 사용 기록 줄과 PR 본문에는 넣지 않습니다.
- 부분 감소: 기준선에서 부분이던 칸이 head에서 놓침으로 내려간 수(부분 감소 칸 수)는 실패로 세지 않고, 사용 기록 줄과 PR 본문
  Review evidence 한 줄에 적으며 merge 전 Owner가 확인합니다. 결함마다 기준선의 재발견·부분 칸 수 합에서 head의 그 합을 뺀 값이
  양수이면, 거기서 그 결함의 놓친 수(위 "기록하는 수"의 결함별 값)를 뺀 나머지(양수일 때)를 셉니다. PR이 바꾼 파일이 그 subject run의 reviewer 입력(prompt
  원본, 그 subject가 고르는 기준 문서, subject 사본)에 없으면 그 subject의 부분 감소 칸은 "입력 불변"으로 적고 Owner 확인을 요구하지
  않습니다. 입력이 바뀐 subject의 부분 감소 칸은 merge 전 Owner가 확인합니다. 사용 기록의 부분 감소 칸과 Review evidence 줄은
  `<수>(입력 불변 <칸 수>)` 모양으로 적습니다.
- 실행과 채점: 기준을 고친 writer가 아니고 쓰기 작업을 맡지 않은 reader 세션이 writer branch HEAD에서 실행·채점하고, 그동안
  writer branch를 merge하지 않습니다. writer와 PR에는 통과/실패와 놓친 수, 부분 감소 칸 수, 판정 가능 칸 수, subject 수와 결함 수만 주고, 결함별 채점은 ignored 증거 위치에만 둡니다. 결함별 결과는 기준 문구·prompt·모델 수정의 근거로 쓰지 않습니다.
  writer는 사용 기록 파일의 머리 줄만 읽고 set·놓친 수·부분 감소 값은 읽지 않으며, 사용 기록 줄은 재채점 reader가 씁니다.
- base run: 교체 subject의 base 기준선 run은 PR base commit의 저장소 밖 독립 clone을 작업 디렉터리로 연 별도 Claude 세션이
  등록·호출·정산합니다. hook과 task 등록부가 저장소 root별이고 head code는 base 형식 prompt 등록을 거부하므로 PR head checkout의
  세션은 base 형식 prompt를 등록할 수 없습니다. clone은 Claude 임시 디렉터리 밖에 두고(CLI 2.1.328에서 그 아래를 작업 디렉터리로
  열면 project 지침이 실리지 않았습니다. CLI 버전이 달라도 이 위치 규칙과 아래 감사는 그대로 둡니다) local branch를 만들며, 그
  subject와 실행 script만 복사하고 정답표·채점·head run 기록은 넣지 않습니다. 새 디렉터리의 trust 승인은 Owner가 합니다. 읽기
  감사에서 base reviewer가 project 지침 파일을 받았는지 확인하고, 받지 않은 run은 기준선으로 쓰지 않습니다.
- 사용 기록: 재채점마다 held-out 지정 기록 옆 사용 기록 파일에 한 줄(id·날짜·PR·trigger·set·통과/실패·놓친 수·부분 감소 칸
  수·`MEMORY.md` sha256·판정 가능 칸 수)을 더하고, 그 사용의 기록에 run의 리뷰어 입력(`docs/product/intent.md` sha256 포함)을
  남깁니다. 끝의 세 칸(`partial_decrease`·`memory_index_sha256`·`judgeable_cells`)은 줄 끝에 더한 칸이고 머리 줄에 칸 이름을 두며,
  앞 줄의 값은 고치지 않습니다(그 칸이 없던 줄은 비어 있음). set 칸에는 subject 수와 결함 수, subject별 기준선과 그 출처(교정, 그
  재채점의 head run·base run, 앞 재채점)를 적습니다. `MEMORY.md` sha256은 그 재채점 run 때 auto-memory 색인의 값이고, run 사이에
  달라졌으면 값마다 적으며 run별 값은 그 사용의 기록에 리뷰어 입력과 함께 둡니다. PR 본문 `재채점` 줄은 그 id를 씁니다.
- 다시 돌리면 `실패` 줄을 지우지 않고 새 사용 기록 id로 줄을 더합니다. `실패` 줄 경고는 남고, Owner 판단은 PR 본문 Review
  evidence에 한 줄로 적습니다.
- 측정 범위: Claude 진입점만 잽니다(교정과 같은 범위). 사본은 ignored 증거 경로라 결정 기록·정책 문서 입력이 붙지 않고 등급
  기록(`lifecycleDraft`)도 주지 않습니다. 사본 run에 늘 나오는 prompt 줄은 intent 입력 줄(`docs/product/intent.md`가 없으면 입력
  "없음" 줄)과 "등급 기록 없음" 줄입니다. `docs/product/intent.md` 내용 변경은 trigger가 아닙니다. 메인 checkout의 reviewer
  문맥에는 auto-memory 색인(`MEMORY.md`)이 자동으로 실리고 base clone 세션의 reviewer에게는 없습니다. 이 차이는 측정 범위의
  한계입니다.
- 재채점이 그 변경을 재지 않으면 `재채점: 해당 없음 — <이유>`로 닫습니다.
  - Codex 진입점 파일만 바꾼 변경: `해당 없음 — Codex 진입점은 측정 범위 밖(교정 한계)`. Codex 기준선은 Codex 교정이 생길 때까지
    열린 한계이고, Codex reviewer 모델을 바꾸는 변경은 재채점이 품질 근거가 아니므로 merge 전 Owner가 판단합니다.
  - `review-context-inputs.mjs`의 경로별 입력 선택(layer → 결정 기록, 정책 도메인 → 정책 문서)만 바꾼 변경:
    `해당 없음 — 입력 선택 분기는 사본 경로에 걸리지 않음`.
  - 등급 기록이 있을 때만 들어가는 초안 표시 문장만 바꾼 변경: `해당 없음 — 재채점 사본에 등급 기록이 없음`.
  - 그 밖에 사본 run이 지나지 않는 trigger 파일 변경(절차 문장, reviewer 입력에 들어가지 않는 helper 분기 등)은 그 이유를 적어
    닫습니다.
- subject 교체: 사용 3회마다 또는 놓친 결함 사례(`원인 PR`로 찾은 결함) 2건이 쌓이면, subject 하나를 그 사례로 만든 놓친 결함
  subject(고친 commit 부모 판의 사본)로 바꾸고 subject 셋을 유지합니다. 기준선 재발견이 0인 subject(결함×반복 어느 칸도 재발견이
  아님)가 있으면 가장 오래 쓴 subject보다 먼저 바꾸고, 여럿이면 그 가운데 오래 쓴 순입니다. 그런 subject가 없으면 가장 오래 쓴
  subject를 바꿉니다. 동률이면(기준선 재발견이 0인 subject 사이도) seeded subject를 놓친 결함 subject보다 먼저, seeded끼리와 놓친
  결함 subject끼리는 사본 id(`r03`처럼 사본 디렉터리 이름) 순으로 고릅니다. 사례가 없으면 seeded 방식(그 뒤 merge된 실제 제품 변경의 사본에 결함 둘을 심고,
  정답표는 run이 끝날 때까지 저장소와 세션 작업 디렉터리 밖에 둠)으로 새 subject를 만듭니다. 교체 subject는 그 재채점을 맡은
  세션이 만들고, 바꾼 subject와 이유는 다음 사용 기록 줄의 set 칸에 적습니다.
- 오염: run마다 reviewer의 읽기(Read·Grep·Glob 입력)를 감사합니다. 저장소 밖 경로, 사본이 대응하는 실제 저장소 경로, 놓친 결함을
  고친 commit이 바꾼 경로와 그 commit·PR·issue를 인용하는 추적 파일, 계획 디렉터리, run 입력 밖 ignored 증거(교정·재채점 원자료와
  정답표 포함), [교정 evidence](../../../evidence/agent-workflows/review-criteria-calibration.md), auto-memory 디렉터리의 파일을 읽거나 그
  범위를 덮게 검색한 run은 오염이고 같은 조건으로 한 번 다시 돌립니다. 다시 돈 run도 오염이면 멈추고 Owner에게 묻습니다. Reviewer
  task 기록 `review-read-denials.jsonl`에 있고 child transcript의 그 호출 결과가 hook 거부인 호출은 실행되지 않았으므로 감사에서 세지
  않습니다. 기록만 있고 결과가 성공이거나 없는 호출은 실행된 것으로 셉니다. 재채점
  세션은 정답표·결함 내용을 memory에 쓰지 않습니다.
- test 사본 경로: `scripts/ci/agents/common/review-context-inputs.test.mjs`의 held-out 사본 경로는 저장소 binding이 사본 run
  prompt에 추출 줄을 더하지 않는지 지금 set의 경로(subject 기록의 `paths`)로 봅니다. 그 경로는 다음에 재채점을 도는 PR의 착수가 그때
  set으로 옮깁니다.
- 재채점 set은 공개 주장의 근거로 쓰지 않습니다.
