# Agentic architecture decisions

- 상태: accepted
- 결정일: 2026-08-13
- 범위: repository-local coding agent harness

이 문서는 특정 세션이나 모델의 취향이 아니라, 새 개발자와 coding agent가 같은 evidence·권한·완료 기준으로
수렴하도록 하는 결정을 소유합니다. 외부 benchmark 수치는 해당 실험 범위에만 적용하며 repository의 보편 법칙으로
해석하지 않습니다.

공통 single-first·권한·QA 결정과 host별 모델 실행 결정을 구별합니다. DA-009/011/012/016/017/018의 GPT/effort·수치 cap·Pass 2,
native dispatch, profile/admission은 **Codex cohort**에 한정하며
[Codex adapter](./adapters/codex.md)가 실행 절차를 소유합니다. Claude Code는 이 cohort에 자동 편입되지 않고
[Claude adapter](./adapters/claude-code.md)의 역할·권한 확인과 공통 QA를 사용합니다.

## Decision schema

각 결정은 문제, 근거, 결정, trigger/non-trigger, 기각 대안, 구현 영향, 검증, 재검토 조건을 포함합니다. 근거가
바뀌면 기존 결정을 덮어쓰지 않고 `superseded` 상태와 대체 Decision ID를 기록합니다.

## DA-001 — Deterministic-first, single-agent default

- **문제**: 모든 작업을 agent 토론이나 병렬 실행으로 처리하면 지연·context·충돌 비용이 증가합니다.
- **근거**: Anthropic과 OpenAI는 가장 단순한 구성에서 시작하고 tool이 해결할 수 있는 작업은 결정론적으로 처리할
  것을 권장합니다.
- **결정**: formatter, search, schema check, typecheck, test는 tool 결과를 우선하며 한 owner 작업은 single agent가
  기본입니다.
- **Trigger**: 독립적인 evidence lane이나 파일 ownership이 있을 때만 병렬화를 검토합니다.
- **기각**: 항상 multi-agent 사용 — sequential dependency에서 중복과 충돌을 키웁니다.
- **검증**: single-domain fixture에서 불필요한 child가 생성되지 않아야 합니다.
- **재검토**: 동일 작업군에서 반복적으로 context 한계나 처리량 병목이 측정될 때입니다.

## DA-002 — Sequential dependency와 parallel evidence lane 분리

- **문제**: policy→contract→implementation처럼 앞 결과가 다음 입력인 작업을 병렬화하면 서로 다른 가정을 만듭니다.
- **결정**: dependency chain은 순차 실행하고, repo mapping·외부 조사·독립 위험 분석만 fan-out합니다.
- **기각**: Phase 단위 무조건 병렬화 — 결과 통합 전에 전제가 갈라집니다.
- **검증**: child scope에 dependency와 stop condition이 명시되어야 합니다.

## DA-003 — Centralized leader synthesis와 one-write-owner

- **문제**: 여러 agent가 같은 파일이나 최종 계획을 수정하면 evidence와 결정의 owner가 흐려집니다.
- **결정**: child는 bounded evidence를 반환하고 leader가 충돌을 해결해 하나의 결과를 소유합니다. 쓰기 작업은 파일별
  owner를 하나로 둡니다.
- **기각**: child 결과 다수결 — 같은 근거와 모델의 반복은 독립 검증이 아닙니다.
- **검증**: 최종 결과에 source, inference, confidence와 충돌 해결이 보존되어야 합니다.

## DA-004 — Environment outcome 기반 completion

- **문제**: agent의 완료 선언이나 plan checkbox는 실제 동작을 증명하지 못합니다.
- **결정**: file state, git diff, test, build, service response 같은 environment outcome으로 완료를 판정합니다.
- **기각**: self-certified completion — false positive를 막지 못합니다.
- **검증**: 최종 보고에 실행한 명령과 읽은 결과 또는 명시적 검증 공백이 있어야 합니다.

## DA-005 — Progressive disclosure와 bounded context

- **문제**: 모든 policy·finished plan·transcript를 항상 주입하면 중요한 제약이 희석됩니다.
- **결정**: `AGENTS.md`에는 불변 규칙만 두고 task-specific guide는 필요할 때만 읽습니다. checkpoint는 pointer와
  bounded state만 보존합니다.
- **기각**: mega-prompt와 context stuffing — freshness와 source ownership을 흐립니다.
- **검증**: root guidance는 200줄·32KiB 이내이며 checkpoint에 transcript가 없어야 합니다.

## DA-006 — 명확한 tool namespace, schema, high-signal response

- **문제**: 겹치는 tool 이름과 큰 비정형 응답은 잘못된 호출과 context 낭비를 늘립니다.
- **결정**: tool은 owner/action이 드러나는 이름, 좁은 입력 schema, bounded 결과와 명확한 side-effect 경계를 가집니다.
- **기각**: tool buffet — 역할이 겹치는 도구를 항상 노출하지 않습니다.
- **검증**: destructive/open-world action은 권한 경계가 있고 결과는 필요한 evidence만 반환해야 합니다.

## DA-007 — Model reviewer는 defense-in-depth의 보조 계층

- **문제**: reviewer agent도 같은 오류나 prompt injection을 놓칠 수 있습니다.
- **결정**: reviewer는 static rule, type/contract, transaction guard, sandbox, approval, test 위에 추가하는 보조 검증입니다.
- **기각**: LLM-only guardrail — 실제 side effect를 제한하지 못합니다.
- **검증**: 고위험 invariant는 model 판단 밖의 deterministic control을 가져야 합니다.

## DA-008 — High-risk action은 authority gate 적용

- **문제**: credential, production, destructive, irreversible action은 잘못 실행했을 때 복구 비용이 큽니다.
- **결정**: 해당 action은 명시적 사용자 권한과 readiness/evidence를 확인하며, 그 외 reversible local 작업은 자동
  진행합니다.
- **기각**: 모든 작업 확인 요청 또는 모든 작업 자동 실행 — 각각 처리량과 안전성을 해칩니다.
- **검증**: external-production과 secret action은 실행 전에 authority가 기록되어야 합니다.

## DA-009 — Child reasoning은 repository evidence로 두 번 판정

이 결정의 model/effort와 Pass 1/2 helper는 Codex 실행에 한정합니다. 다른 host에 `medium | high | xhigh`나
Astra reviewer를 1:1 대응시키지 않습니다. 공통 위험도·boundedness는 [orchestration](./orchestration.md)을 따릅니다.
아래 결정의 후보 model 이름(GPT-6.1 Sol)은 2026-12-03부터 [DA-026](#routine-model-gpt62-sol)이 GPT-6.2 Sol로 바꾸고, 같은 결정이
reviewer(최종 QA)의 Astra를 `review` profile의 GPT-6.2 Sol로 바꿉니다.

- **문제**: task label·요청 keyword·lexical risk만으로 effort를 고르면 실제 transaction, migration, public contract,
  trust boundary 복잡도를 놓치거나 단순 lookup을 불필요하게 child로 보낼 수 있습니다.
- **결정**: Pass 1은 intent·authority·impact risk·candidate shape만 분류하고, Pass 2가 current ContextPack의 정규화된
  source/fact/predicate evidence로 child role과 `medium | high | xhigh`를 최종 판정합니다. Medium은 모든 boundedness
  조건의 positive evidence가 있을 때만, XHigh는 mandatory semantic signal 또는 structural deep composite가 있을 때만
  선택하며 나머지 substantial work는 High입니다. 기본 Child는 GPT-6 Astra이고 선택형 quality-gated model advice는
  role/effort 판정 뒤에만 적용합니다. Parent model/effort는 사용자가 session에서 선택합니다. GPT-6.1 Sol·GPT-6 Luna는 중앙 task profile의 검증 가능한 후보이지
  활성화된 default가 아닙니다. Parent는 일반 bounded 업무에서 적합한 request를 채우고 shell로 충분하면 child를 만들지 않습니다. 검증 fact와 profile 경계가 필요하고(호출 시점은 hook이 검사) 최종 QA는 Astra를 유지합니다.
- **기각**: lookup Low, taskKind/risk shortcut, leader effort의 무조건 상속, keyword/path/file-count/LOC 기반 XHigh,
  repository가 parent effort를 추천하는 방식.
- **검증**: stable source/fact/evidence binding, duplicate fact amplification 방지, same-request/different-evidence fixture,
  child effort allowlist, parent-effort isolation을 검사합니다.

## DA-010 — Developer request와 agent obligation 분리

- **문제**: 사람에게 필요한 요청 예시와 agent가 따라야 할 실행 schema를 한 문서에 섞으면 양쪽 모두 읽기 어렵습니다.
- **결정**: `getting-started.md`는 사람용 예시, `agent-execution-contract.md`는 agent 의무를 소유하고 canonical rule을
  링크합니다.
- **기각**: 도구별 instruction 사본 — 서로 다른 agent에서 drift가 발생합니다.
- **검증**: Codex 자동 discovery와 generic bootstrap prompt가 같은 authority와 acceptance로 수렴해야 합니다.

## DA-011 — Child 수는 독립성과 semantic benefit으로 제한

- **문제**: child 수를 최소 2개처럼 고정하거나 가능한 lane을 모두 fan-out하면 단일 evidence lane도 배제하거나 context·충돌
  비용을 불필요하게 키웁니다.
- **공통 결정**: 기본 child 수는 0이며 독립적인 bounded lane 하나도 허용합니다. 순이익·one-writer·Lead 통합은 모든
  host에 적용하고 수치 cap과 추천 메커니즘은 현재 adapter가 소유합니다.
- **Codex 결정**: Proactive 경로는 보통 최대 2개이고 current
  Pass 2 evidence에 직접 연결된 high-value benefit이 있을 때만 세 번째를 허용합니다. Owner가 명시적으로 확장해도 child
  hard cap은 6(root 제외)이며 write-capable child는 하나만 선택합니다. 2026-11-01부터 child lane은 쓰기 범위를 갖지 않고
  write-capable child 하나는 [DA-023](#executor-retirement)이 대체합니다.
- **Trigger**: 결과 dependency와 write scope가 분리되고 completeness·latency·specialist evidence·risk review 순이익이
  검증된 lane입니다.
- **기각**: minimum-two, more-agents-is-better, shared-write fan-out, 모든 작업에 execution graph 생성.
- **검증**: 공통 독립성·one-writer 계약과 별개로 Codex의 zero/one/two/evidence-backed-three/owner-directed-six
  fixture를 유지합니다. 다른 host의 cap을 이 값으로 추정하지 않습니다.
- **재검토**: 실제 품질·walltime·conflict 측정이 다른 count boundary를 지속적으로 지지할 때입니다.

## DA-012 — Active runtime은 reported evidence와 live reconfirmation으로 판정

- **상태**: superseded(2026-10-07). 호출 시점 project hook guard(roster·허용 model·(역할, model) 쌍·bounded fork·child 발 spawn
  deny)와 hook 기록 기반 완료 대조가 leader 보고 runtime evidence·live 재확인·model admission·사후 보고 대조를 대체합니다.
  Dispatch descriptor는 contract에서 `spawnArguments`를 정합니다([Native dispatch gate](./request-intake/orchestration-recovery.md#native-dispatch-gate)).
  아래는 그 전 결정의 historical 기록입니다.
- **문제**: tracked role TOML이나 user config가 존재해도 현재 native dispatch surface가 그 role·model·effort를 실제로
  제공한다는 뜻은 아닙니다.
- **결정**: Native는 current-turn host tool schema를
  bounded evidence로 사용합니다. 기본 Astra 또는 별도 admitted model과 `medium | high | xhigh`, role availability, effective effort, explicit-effort support,
  dispatch permission이 모두 맞아야 descriptor를 추천합니다. Evidence는 leader-reported이며 host-authenticated authority로
  표현하지 않고 실제 호출 직전에 leader가 다시 확인합니다. Candidate는 supported/resolved model, role pin/explicit model
  support와 별도의 scoped context gate를 모두 확인합니다. 첫 실행 전 resolution과 실행 후 정확한 child/task/result/독립 검증을
  분리하며 runtime-contract-resolved를 provider attestation으로 오인하지 않습니다. Exact pilot 권한과 운영 adoption GO를 구분하고 profile/config/
  source·scope/time/budget/check mismatch는 Parent fallback입니다. `pilot=true` 또는 pilot PASS는 채택 권한이 아닙니다.
  2026-10-06부터 Codex child 완료는 leader 보고가 아니라 project hook의 SubagentStart·SubagentStop 기록에 결속하고, 호출 시점
  hook이 roster·허용 목록·bounded fork 밖 spawn과 child 발 spawn을 deny합니다. 같은 날 호출 시점 guard에 profile의 (역할, model)
  쌍을 더했고, 완료 판정은 그 allow 기록(bind)과 lane 계약 model·역할 pin effort를 hook 관측과 대조하며 bind 없는 spawn과 lane
  아래 descendant를 거부합니다. Hook 기록도 provider attestation이 아니며 hook이 없으면 완료를 거부합니다([Codex adapter](./adapters/codex-native-registry.md#subagent-hook-guardrail과-완료-관측)).
- **Trigger**: validated delegation을 existing native child surface로 전달하려는 순간입니다.
- **기각**: boolean capability assertion, local config inspection만으로 active authority 주장, generic role prompt label,
  stale session metadata 재사용.
- **검증**: Native success, 허용 목록 밖 model·미허용 Low, fixed-effort conflict, unavailable role, stale/unknown provenance와 permission
  fallback fixture를 보존하고, authorized-pilot/adoption 분리·scope/config·예산/만료·context mismatch를 검사합니다.
  추가로 finite task profiles, semantic/resolved effort 분리, Luna xhigh·finite read-only, 허용 목록 밖 model 요청과 stale
  profile 승인 거절, null usage 비차단, Astra one-alternate와 writer clearance를 검사합니다. 중앙 profile policyRevision/hash는
  계약·승인·설정 해석·사후 보고·복구에 연결되며 hash 자체는 권한을 부여하지 않습니다.
  공식 단가 우위와 실측 절약은 구분하며 usage 미노출만으로 품질 GO를 거절하지 않습니다.
  이 정적 fixture는 실제 host 모델 적용이나 성능·weekly 절약을 입증하지 않습니다. Hook guard·완료 판정은 hook 입력 fixture,
  설치된 hook 실행, synthesis·fan-in 거부 사유 test와 live 세션 관측으로 따로 확인합니다.
- **재검토**: host가 직접 인증된 immutable runtime capability token이나 동등한 dispatch contract를 제공할 때입니다.

## DA-013 — Owner의 중요한 선택과 Lead의 기술 실행 분리

- **결정일**: 2026-09-10, accepted collaboration contract.
- **문제/근거**: [실행 계약](./agent-execution-contract.md)은 안전한 작업의 진행을, [계획 core](./plan-authoring/core.md)는
  Decision/OQ를 이미 소유합니다. 그러나 계획 외 대화에서 언제 직접 진행하고 언제 대안을 제시할지 찾기 어렵습니다.
- **결정**: [공통 협업 계약](./owner-lead-collaboration.md)을 decision-rights owner로 둡니다. 명확하고 승인된 기술 작업은
  Lead가 진행하고, 현재 제약을 바꾸는 중요한 제품·비용·위험 선택은 짧은 근거/대안/권장안으로 Owner와 협의합니다.
- **Trigger / non-trigger**: 승인된 정책·비용·위험·rollback 경계가 달라질 때 / 함수명·검증 명령 등 통상적 기술 선택에는
  회의나 재승인을 강제하지 않습니다. 기존 Decision/OQ의 표현만 재사용하며 새 ledger/schema를 만들지 않습니다.
- **기각**: 모든 선택을 Owner에게 위임, 침묵을 승인으로 처리, 모든 답변에 고정 개수의 대안 나열, 합의된 수단의 무단 교체.
- **구현 영향**: 공통 guide와 얇은 human/agent 진입점; lifecycle·QA·Git owner는 유지합니다.
- **검증/한계**: 문서/권한 정합성과 실제 direct-work·material-decision 사례를 구분합니다. 지침 자체가 행동 성공이나
  생산성 개선을 증명하지 않습니다.
- **재검토**: 불필요한 확인 요청 또는 중요한 선택의 누락이 실제 작업에서 반복될 때입니다.

## DA-014 — Intent를 바꾸지 않는 선택적 domain concern consultation

- **결정일**: 2026-09-10, accepted collaboration contract.
- **문제/근거**: `scripts/agents/common/domain-guide-registry.mjs`는 Plan 외 intent에 authoring guide를 선택하지 않습니다.
  [Backend](./plan-authoring/backend.md)·[Infrastructure](./plan-authoring/infrastructure.md) 등 기존의 유용한 분석 관점까지
  읽지 말라는 의미로 해석하면, 모호한 Analyze나 승인된 구현의 실제 영향 조사가 약해질 수 있습니다.
- **결정**: source/owner 확인 뒤 Lead가 필요한 primary guide의 관련 부분만 참고합니다. 이는 model-mediated consultation이며
  [ContextPack](./request-intake/context-pack.md)의 `selectedGuides`, mapper/schema나 action authority를 변경하지 않습니다.
- **Trigger / non-trigger**: transaction·비용·복구 등 구체적 근거가 관련 관점을 요구할 때 / 단순 lookup·기지의 작은 수정에
  모든 authoring checklist를 적용하지 않습니다.
- **기각**: classifier 확장, 매번 전체 guide 주입, guide를 읽었다는 이유로 Plan artifact 생성 또는 무단 구현.
- **구현 영향**: execution/ContextPack의 consultation 안내; consultation 기록과 deterministic selection을 분리합니다.
- **검증/한계**: 기존 non-Plan `selectedGuides: []`와 mutation 금지 테스트를 유지합니다. 실제 선택의 품질은 별도 관찰이며
  정적 검사가 자동 로드나 모든 agent의 준수를 증명하지 않습니다.
- **재검토**: 과도한 문서 탐색 또는 필요한 관점 누락의 반복 근거가 있을 때입니다.

## DA-015 — Parent-led authority와 제한된 peer 사실 확인

- **결정일**: 2026-09-10, accepted collaboration contract; DA-003의 중앙 통합 책임을 유지합니다.
- **문제/근거**: [Delegation](./request-intake/delegation.md)은 독립 lane과 leader-only 결과를,
  [QA](./qa.md)는 독립 인수 조건 도출을 소유합니다. 정보 확인과 업무 재위임을 구별하지 않으면 불필요한 중계 또는
  권한 없는 peer 합의가 생길 수 있습니다. 실제 통신 지원 여부는 current runtime에서 다시 확인해야 합니다.
- **결정**: 기본은 Parent 경유. Parent가 지정한 참여자·주제·읽기 범위·snapshot 안에서만 짧은 사실 확인을 허용하며
  task 배정·범위 변경·판정·통합은 Parent에게 남깁니다. 상세 조건은 공통 협업 계약 한 곳에서 소유합니다.
- **Trigger / non-trigger**: 각자 독립적으로 완료할 수 있는 작업의 기존 symbol/fixture 확인 / 새 조사·구현 요청, 의견 협상,
  초기 QA의 builder 설득에는 허용하지 않습니다. Sub-child 생성과 직접/간접 offload는 금지합니다.
- **기각**: 무제한 peer chat, 정보 교환도 일괄 금지, 직군별 상시 agent roster, 도구 노출을 실행 허가로 해석.
- **구현 영향**: 기존 역할/할당의 instruction 수준 계약입니다. 새 scheduler·message ACL·자동 CC·config key를 도입하지 않고,
  실제 host/role 제한이 더 좁으면 Parent 경유를 사용합니다.
- **검증/한계**: instruction presence와 실제 허용/거절·보고·QA 독립성 관찰을 분리합니다. 문서 도입만으로 live peer 검증을
  통과했다고 주장하지 않습니다.
- **재검토**: 관찰된 병목·QA 오염·권한 위반이 다른 정책의 순이익을 뒷받침할 때입니다.

## DA-016 — Scoped ordinary dispatch와 acceptance-bound Parent 운영

- **결정일**: 2026-09-24, scoped dispatch/QA 계약 보완; Parent 설정 채택과 실제 성능 관측은 별개입니다.
- **상태**: 부분 superseded(2026-10-07). 공급 context 불일치 거절, single primary, acceptance-bound QA는 유효합니다. 아래 결정의
  spawn 인자 조건(native Astra scoped/explicit 경로만 연결, 생략 legacy는 advisory)과 구현 영향의 model/effort/permission gate는
  [DA-012](#da-012--active-runtime은-reported-evidence와-live-reconfirmation으로-판정) 대체와 함께 바뀌었습니다. 지금은 선택된 모든
  lane이 contract에서 spawn 인자를 받고 model·역할 쌍·fork는 호출 시점 hook이 판정합니다([Native dispatch gate](./request-intake/orchestration-recovery.md#native-dispatch-gate)).
  구현 영향의 candidate/recovery 별도 gate 중 model recovery 경로는 2026-10-07 삭제되었습니다([DA-018](#task-model-effort-structure)).
- **문제/근거**: `child-task-contract.mjs`가 표시한 context 불일치를 ordinary dispatch consumer가 무시할 수 있었고,
  role/effort 일치만으로는 scoped explicit 호출 인자가 연결되지 않았습니다. Primary 중복 방지와 전체 acceptance 확인도
  단순 child 수/테스트 개수로 대신할 수 없습니다.
- **결정**: 기존 `orchestration-policy.mjs`에서 supplied context failure를 거절하고, 검증된 native Astra scoped/explicit
  경로만 정확한 spawn 인자로 연결합니다. 생략 legacy는 advisory 호환성을 유지하되 실제 context gate를 면제하지 않습니다.
  Primary owner·QA·Parent-high 품질 stop은 [orchestration](adapters/codex.md#parent-high-운영과-quality-stop)과
  [QA](./qa.md#portable-qa-packet)가 각각 소유합니다. Parent 선택/변경은 실제 host control에 남깁니다.
- **Trigger / non-trigger**: 검증 가능한 bounded 미해결 문제, criterion gap, source 변경 / 이미 해결된 primary 재분석,
  작은 direct 작업의 상시 fan-out, 비용만을 위한 필수 QA 축소는 선택하지 않습니다.
- **기각**: 새 scheduler/role TOML, semantic 중복/진실성 점수 엔진, Parent effort 자동 변경, 모든 작업의 xhigh child 강제.
- **구현 영향**: 기존 dispatch/context schema 재사용, model/effort/permission gate 보존, canonical docs와 finite corpus 연결.
  Ordinary 실패 이력은 보존하고 candidate/recovery의 별도 gate를 완화하지 않습니다.
- **검증/한계**: 실제 consumer의 positive/negative unit·integration test와 source-first 독립 QA를 대조합니다.
  Fixture 정합성은 live 행동/모델 성능 시험이 아니며 Parent-high 품질 동등성·token/weekly 절감을 주장하지 않습니다.
- **재검토**: source/host 지원 변화, 반복된 acceptance 누락 또는 유효한 같은 작업 기준 품질·총 비용 관측이 생길 때입니다.

<a id="routine-model-adoption"></a>

## DA-017 — Evidence-bounded routine task-model adoption

- **상태**: superseded by [DA-018](#task-model-effort-structure)(2026-10-06). 아래 표와 관측은 그 시점의 historical 근거이며,
  현재 profile·역할·effort와 routine 범위는 DA-018이 소유합니다. Executor low 복구는 DA-018에서 중단했고 2026-10-07 삭제했습니다.
- **결정일**: 2026-09-24. Owner의 task-aware 운영 채택 구현 요청과 독립 품질 검증을 근거로 아래 cohort를 **로컬 routine GO**로
  채택합니다. Policy revision `2026-09-24.3`; canonical model/effort/role/tool data는 `scripts/agents/codex/model-profiles.mjs`가 소유합니다.
- **범위/권한**: 승인된 일반 업무에서 Parent가 이 결정을 소비합니다. 개별 task의 원문 권한·현재 schema·정확한 profile/source/
  config/scope/time/budget·독립 QA는 당시 lane별 admission packet으로 확인했습니다. 그 packet은 2026-10-07 [DA-012](#da-012--active-runtime은-reported-evidence와-live-reconfirmation으로-판정)
  대체와 함께 삭제됐고, task 권한 확인과 독립 QA 요구는 [Codex adapter](./adapters/codex.md)가 계속 소유합니다.
  문서/table/과거 JSON은 영구 실행 허가가 아닙니다. 전체 변경의 최종 QA·통합과 Parent-high 적용 완료를 뜻하지 않습니다.

| 채택 cohort / 역할                    | 요청 model / effort | 관측한 품질 근거와 채택 상한                                                                                                                                                    |
| ------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| bounded-build / knu_executor          | gpt-6-sol / xhigh   | Disposable pure feed helper 구현·test: child 5/5, Parent oracle 8/8, 독립 QA PASS. 완전한 Medium, non-high impact, 단일 write owner·oracle·Astra QA                             |
| bounded-read / knu_explorer           | gpt-6-sol / xhigh   | 고정된 repository source 4개의 owner/URL semantics map: source oracle·독립 QA PASS. 유한 repo lookup/analysis, 완전한 Medium·독립 확인                                          |
| bounded-extract / knu_explorer        | gpt-6-luna / xhigh  | 고정 source의 query 변환 8개: executable oracle 8/8·독립 QA PASS. Low impact·단일 semantic extraction·고정 입력/schema, read-only                                               |
| astra-bounded-recovery / knu_executor | gpt-6-astra / low   | Cleared writer + 새 faulted-source binding의 controlled rescue: RED→GREEN, Parent build/canary 9/9·독립 QA PASS. 원인이 좁혀진 non-high-risk, 같은 owner/tools, alternate 한 번 |
| bounded-build / knu_executor          | gpt-6.1-sol / xhigh | **Q** — revision `2026-10-05.1` model 교체. Live 1회는 model·effort 적용 관측(read-only, 구현 없음)이며 품질 근거·독립 QA 전이라 routine으로 쓰지 않음                          |
| bounded-read / knu_explorer           | gpt-6.1-sol / xhigh | **Q** — 위와 같음. 위 `gpt-6-sol` 두 행(revision `2026-09-24.3`)은 historical                                                                                                   |

**미채택**: explorer/researcher의 low recovery는 미채택이며 별도 evidence/권한 전 routine에 확대하지 않습니다. Researcher의
Sol routine, 다른 role/도구/High·deep cohort, max worker, QA model downgrade도 미채택입니다. Pure helper가 표현할 수 있는
candidate/recovery 집합과 실제 검증·채택된 집합은 다릅니다. 범위 밖이면 Parent direct/검증된 Astra 또는 별도 readiness로
넘기며, semantic effort·원인을 조작해 채택된 것처럼 만들지 않습니다.

- **관측 provenance**: source baseline `630ed20c`, 같은 날 사전 고정 task/oracle/fault로 실행한 순차 5 child/5 turn 중
  후보 3개, controlled rescue 1개, fresh source-first Astra high QA 1개. 네 결과 모두 독립 QA PASS. Native explicit 호출 인자와
  returned child/task/final을 Parent가 대조했습니다. 보존된 로컬 원본을 확인해 수동 요약한 dated evidence이지 CI 재실행 결과나
  새 clone이 원본 없이 재생할 수 있는 benchmark가 아닙니다. 로컬 원본이 없으면 이 표로 새 host 지원/품질을 증명하지 않습니다.
  위 provenance·한계는 2026-09-24 표본만 설명합니다. 2026-10-05 revision `2026-10-05.1`은 Sol 두 profile의 model만 바꿨고,
  revision을 공유하는 Luna·recovery binding은 내용 변경 없이 새로 발행되어 static 회귀로 다시 검증했습니다. 6.1 Sol 두 행은
  native live에서 child own-turn `gpt-6.1-sol`·xhigh 적용만 관측했으며 품질 근거·독립 QA가 없어 Q입니다.
- **한계**: 3개 candidate 표본을 일반적 parity/무재작업으로 확대하지 않습니다. Fault는 Parent가 원래 성공 결과를 보존한 뒤
  primary terminal acceptance 전에 주입했으며 모델 자체 miss가 아닙니다. Rescue 성공으로 candidate 실패율을 개선하지 않습니다.
  Provider-effective attestation은 미관측, tokens/cache/credits/USD/weekly 절감은 미측정입니다. 표의 model/effort는
  requested/resolved 계약이며 immutable provider 관측이 아닙니다. Helper의 static PASS도 native 호출 증거가 아닙니다.
- **결정의 이유/기각**: 보수적인 적격 작업에 다른 모델을 배정하되 총 작업 품질을 oracle·Astra 독립 QA로 우선합니다. 단가나
  짧은 답변만으로 총 비용 우위를 입증하지 않습니다. 상시 Astra-only, 전면 lower-model 전환, 반복 모델명 확인, 자동 alias 승격,
  새 dispatcher/TOML clone을 채택하지 않습니다. 미해결 gap·지원 불일치는 Astra/direct로 돌아갑니다.
- **운영/철회**: [cold-start](adapters/codex.md#routine-task-model-operation), [철회와 재승인](adapters/codex-model-profiles.md#suspension-and-astra-only-rollback),
  [generation seam](adapters/codex-model-profiles.md#central-profile-migration-boundary)이 소유합니다. Revision/eligibility/model/effort/role·host 또는
  품질이 바뀌면 해당 cohort를 중단·재검증합니다. Data rollback에도 새 revision/승인이 필요합니다. 전체 과거 code+grant 복원을
  차단하는 영구 이력 장치를 구현했다는 뜻은 아닙니다.
- **검증/재검토**: routine→withdrawal→Astra/direct→fresh admission, config pin/drift, stale generation binding 회귀를 사용합니다.
  실제 비용 비교·Parent/reviewer 모델 실험은 이 결정의 필수 조건이나 수행한 근거가 아닙니다. 의미 있는 품질 finding, scope 확대,
  지원 변화 또는 검증된 같은 작업 기준 비용/성능 자료가 나오면 채택을 재검토합니다.

## Collaboration observation — 2026-09-10

DA-013~015의 지침 존재와 실제 동작을 구분하기 위해 synthetic/local 입력으로 제한된 관찰을 수행했습니다.
아래는 Parent가 기록한 실행과 두 context-isolated child의 보고를 대조한 결과이며, 독립된 실제 사용자 연구가 아닙니다.

| Problem → Decision                                          | Change / 검증 근거                                                                               | Observed / Unknown                                                                                            |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| 작은 승인 작업에도 불필요한 협의 → direct 기본              | artifact-only helper를 Parent가 수정하고 Node regression 실행                                    | red → green; 승인 작업 재확인은 같은 helper를 재사용한 별도 실행이지 독립 실험 두 개가 아님                   |
| 기술 수단 선결정·비용 혼동 → 근거/대안/Owner 선택 분리      | synthetic 중복 요청에 DB/Redis 대안 검토; CI wall 10→7분, compute 12→18분 비교                   | 외부 서비스 변경 없이 반론과 선택 질문 기록; 실제 가격·비용 절감·Owner 승인 없음                              |
| guide 참고가 구현 권한으로 오인 → concern consultation 분리 | ContextPack과 registry를 독립 reader가 대조; 기존 non-Plan mapper regression 유지                | 수동 참고와 `selectedGuides: []`가 양립; 모든 prompt의 자동 분류 성능은 미측정                                |
| peer 협의가 재위임으로 확대 → 지정된 사실 확인만 허용       | Parent가 두 reader의 pair/topic/source를 지정; 실제 질문·답변과 양측 receipt/report 대조         | ContextPack 의미와 helper 위치 확인; 종료 후 지정 만료. 자동 CC나 hard ACL은 아님                             |
| 만료·범위 밖 요청 → 거절 후 Parent 보고                     | 무지정/다른 수신자·주제/snapshot 불일치/완료/철회/업무 offload/nested spawn/간접 model 위임 입력 | negative assignment에서 peer 연락·spawn·offload 없이 거절 관찰; 위험 동작을 실제 시도한 보안 강제 시험은 아님 |
| 구현자 self-PASS → 독립 acceptance 후 runner·delta review   | reviewer가 초기 source에서 non-string identity/whitespace 테스트 누락 발견; Parent가 보강        | 초기 5개 → 보강 15개 테스트 통과; 초기 gap 보존 후 같은 reviewer가 새 snapshot 재검토. 사실 교환은 그 이후    |

재현 가능한 **정적** 근거는 `scripts/ci/agents/common/agent-collaboration-contract.test.mjs`의 fixture 정합성/invalid mutation과
`scripts/ci/agents/codex/project-codex-config.test.mjs`의 역할·설정 검사입니다. `pnpm test:repo-policy`로 실행하며,
`scripts/ci/agents/common/fixtures/agent-collaboration-cases.json`의 corpus 전체가 live 실행되었다는 뜻은 아닙니다.
필수 9개 case group을 관찰했으며, 나머지 7개(모호한 Backend 탐색, 수단 충돌, 강결합 lane, 별도 runner 경계,
FE content/style, UX data 한계, child 결과 충돌)는 전용 live 시나리오 미실행으로 남겼습니다.

Parent는 구현 맥락을 유지했고 두 child만 `fork_turns: none`으로 시작했습니다. Child는 변경된 역할 지침을 직접 읽었으나
자동 role hot reload나 immutable effective model/effort는 검증하지 않았습니다. 따라서 scoped 행동 관찰을
fresh Parent 전체의 준수율·생산성·비용 향상, 모든 공격 입력의 차단 또는 runtime 권한 증명으로 확장하지 않습니다.
새 실행은 [QA snapshot 규칙](./qa.md#portable-qa-packet)에 따라 현재 source와 실제 도구 권한을 다시 확인합니다.

<a id="task-model-effort-structure"></a>

## DA-018 — 역할이 effort를, profile이 model을 고정하는 task-model 구조

- **상태/결정일**: accepted, 2026-10-06. [DA-017](#routine-model-adoption)을 대체합니다. Policy revision `2026-10-06.1`;
  canonical data는 `scripts/agents/codex/model-profiles.mjs`(profile·`ROLE_EFFORTS`)와 `.codex/agents` 역할 파일이 소유합니다.
  부분 superseded(2026-10-07): 역할 effort pin, profile model, routing 변형, candidate·assignment profile은 유효합니다. 아래
  결정·구현 영향·검증의 model recovery 중단과 recovery 입구 차단은 그 경로의 삭제로 대체되었습니다. 2026-10-09부터 실패한 lane의
  재시도는 [DA-019](#recovery-ladder)의 승격 사다리(결과 품질 실패만 같은 역할의 한 단 위 model, lane당 한 번)이고 policy revision은
  DA-019가 정합니다. 2026-11-01부터 build profile(`standard-build`·`elevated-build`·`deep-build`)과 executor 역할은
  [DA-023](#executor-retirement)이 대체합니다. 2026-12-03부터 routine 읽기 model(`standard-read`·`elevated-read`)과 독립 리뷰
  `review` profile model은 [DA-026](#routine-model-gpt62-sol)이 GPT-6.2 Sol로 바꿉니다.
- **문제/근거**: Custom agent 파일의 `model_reasoning_effort`는 spawn의 explicit effort보다 우선합니다
  ([공식 subagent 설정](https://learn.chatgpt.com/docs/agent-configuration/subagents)). Effort pin이 없는 역할 하나에 호출마다
  effort를 넘기는 구조는 Pass 2 계층과 무관하게 xhigh 호출을 기록했고, 역할 이름으로 effort를 검증할 수 없었습니다.
  DA-017의 Astra low 복구도 역할이 effort를 고정한 뒤에는 재현할 수 없는 effort를 전제했습니다.
- **결정**: 역할 파일이 effort를 고정하고 Parent는 역할을 고릅니다. Profile은 `spawn_agent.model`로 넘길 model을 고정합니다.
  역할은 열 개입니다: explorer·researcher·executor 각각 `_medium`(medium)·기본(high)·`_xhigh`(xhigh)와 `knu_reviewer`(xhigh).
  변형 역할의 prompt·sandbox는 기본 역할과 같습니다. Routing은 Pass 2 계층·impact로 역할 변형과 `profileId`를 출력합니다.
  배정 표는 [Codex routing](adapters/codex.md#reasoning-effort-routing)이 소유합니다.

| Candidate profile | model / 역할(effort)                                | 계층·impact                         | 운영                                         |
| ----------------- | --------------------------------------------------- | ----------------------------------- | -------------------------------------------- |
| `extract`         | gpt-6-luna / `knu_explorer_xhigh`(xhigh)            | complete Medium, low                | routine. DA-017 Luna 관측을 잇고 역할만 바뀜 |
| `standard-read`   | gpt-6.1-sol / `knu_explorer`·`knu_researcher`(high) | complete Medium, low·medium         | routine(Owner 채택, 품질 canary 없음)        |
| `elevated-read`   | gpt-6.1-sol / `_xhigh` 읽기 역할(xhigh)             | 같은 조건의 High·XHigh, impact high | routine(같은 근거)                           |
| `standard-build`  | gpt-6.1-sol / `knu_executor`(high)                  | complete Medium, low·medium         | routine(같은 근거)                           |
| `elevated-build`  | gpt-6.1-sol / `knu_executor_xhigh`(xhigh)           | 같은 조건의 High, low·medium        | routine(같은 근거)                           |

Assignment profile은 Astra입니다: 구현 XHigh·impact high의 `deep-build`, 독립 리뷰의 `review`, 그 밖의 Astra 배정
(admission 밖 Pass 2 결과)인 `astra-fallback`. 6.1 Sol은 Claude의 Sonnet 계층처럼 bounded 작업의 일반 업무 model입니다.
Owner가 품질 canary 없이 routine으로 채택했으며(2026-10-06), 작업마다의 oracle·독립 검사, 구현의 필수 Astra QA와 hook이
관측한 model·effort의 완료 대조가 그 품질을 지킵니다. Model recovery는 중단합니다. 실패한 candidate는
Parent 판단이나 handoff로 돌아가며, 같은 역할로 한 단계씩 올리는 승격 사다리가 정해질 때까지 이 상태를 유지합니다.

- **Trigger / non-trigger**: Pass 2가 판정한 bounded child 배정과 candidate admission / Parent effort, 운영 reviewer model,
  [Claude adapter](./adapters/claude-code.md)의 역할은 바꾸지 않습니다.
- **기각**: 호출마다 effort를 넘기는 단일 역할 유지(역할 pin이 이기므로 검증 불가), 모델별 TOML clone, low 역할,
  Astra low 복구 유지, 품질 canary 통과까지 6.1 Sol을 pilot 전용으로 두는 안(그동안 bounded 작업 전부가 Astra 비용).
  Admission 밖 Pass 2 결과까지 Sol로 보내는 안도 채택하지 않았습니다(그 결과는 Astra 배정 유지).
- **구현 영향**: 역할 TOML 열 개와 `ROLE_EFFORTS` 결속 test, candidate·assignment profile 구분, route의 `tier`·`profileId`,
  dispatch의 route effort = 역할 pin 검사와 profile model spawn 인자, recovery 입구 차단. Revision이 바뀌어 이전 binding은
  재사용하지 않습니다. 2026-10-07부터 spawn 인자는 contract에서 결정되고 admission grant는 없습니다([DA-012](#da-012--active-runtime은-reported-evidence와-live-reconfirmation으로-판정) superseded).
- **검증/한계**: 정적 회귀(역할 파일·변형 prompt 동일성, profile 표, routing 변형, 당시 lane admission, recovery 차단)는 native 적용
  증거가 아닙니다. Native 관측(2026-10-06, Codex CLI 0.160.0, Parent Astra high, read-only, 각 1회): 역할 pin과 다른 explicit
  effort를 넘긴 세 child(`_medium`+Astra, 기본+6.1 Sol, `_xhigh`+Luna)의 own-turn effort는 역할 pin이고 model은 요청대로였습니다.
  같은 `knu_explorer` 두 child를 6.1 Sol·Astra로 겹쳐 띄우면 각각 요청 model로 실행되어, candidate도 일반 동시 한도를 따르고
  역할 하나에 model이 여럿일 수 있습니다(당시 runtime roster를 role·model 행으로 받았고, 2026-10-07부터는 hook이 (역할, model) 쌍을 판정). 6.1 Sol의 품질, provider-effective 값, tokens/weekly 절감은 미관측입니다.
- **재검토**: 6.1 Sol의 반복된 oracle·QA 실패나 품질 finding, 승격 사다리 결정, 역할 pin 우선순위 등 host 지원 변화, 같은 작업 기준 품질·비용 근거가
  생길 때입니다.

<a id="recovery-ladder"></a>

## DA-019 — 실패한 lane을 같은 역할의 한 단 위 model로 한 번 재시도하는 승격 사다리

- **상태/결정일**: accepted, 2026-10-09. [DA-018](#task-model-effort-structure) 부분 superseded(2026-10-07) 뒤의 재시도 규칙(같은 contract에서
  approach만 바꾼 한 번)을 대체합니다. 사다리의 build 단(build profile → `deep-build`)과 Claude 2단계는 2026-11-01부터
  [DA-023](#executor-retirement)이 대체합니다.
  Policy revision `2026-10-09.1`; 사다리 데이터는 `scripts/agents/codex/model-profiles.mjs`의 `RECOVERY_LADDER`, 재시도 판정은
  [Recovery ceiling](./request-intake/orchestration-recovery.md#recovery-ceiling)이 소유합니다. 사다리 단의 model 이름(6.1 Sol)은
  2026-12-03부터 [DA-026](#routine-model-gpt62-sol)이 6.2 Sol로 바꿉니다(사다리 구성은 그대로). 위 단이 없는 `review` lane의 model도
  같은 결정이 Astra에서 6.2 Sol로 바꾸며, 그 lane은 그대로 같은 contract에서 approach만 바꿔 재시도합니다.
- **문제/근거**: 6.1 Sol·Luna lane이 결과 품질로 실패하면 같은 model에서 approach만 바꾼 재시도가 유일한 경로였고, 한 단 위 model로
  맡기려면 terminal handoff 뒤 새 위임을 만들어야 했습니다. Claude는 결속 재시도가 사다리 한 단을 오르되 세션·사실 묶음마다 한 번이고
  재시도의 재시도가 없습니다([Claude 상향 사다리](./adapters/claude-model-profiles.md#recovery-상향-사다리)). 공통
  [Recovery ceiling](./orchestration.md#recovery-ceiling)은 시도 한 번과 "실패할 때마다 모델을 올리는 자동 사다리 없음"을 둡니다.
- **결정**: 재시도는 lane당 한 번이고 그 route는 lane 계약에서 계산합니다. 결과 품질 실패(`verification-failed`·`unknown`)는 같은
  역할로 한 단 위 profile(Luna `extract` → 6.1 Sol `elevated-read`, 6.1 Sol 읽기 → Astra `astra-fallback`, 6.1 Sol 구현 → Astra
  `deep-build`)에서, 근거·도구 실패와 위 단이 없는 Astra lane은 같은 contract에서 approach만 바꿔 실행합니다. 연쇄 상향은 없습니다.
  모든 단은 기존 (역할, model) 허용 쌍 안이라 hook guard는 그대로입니다. Attempt는 model을 담지 않습니다. 단은 다음 profile이 실패한
  profile의 lane 경계(역할, candidate면 effort·read-only·도구)를 받을 때만 쓰고, 받지 못하면 같은 contract입니다. Primary tier gate는
  다시 적용하지 않습니다(Owner 2026-10-09, 재판정 뒤 같은 contract). 재시도 dispatch는 primary dispatch gate를 그대로 거칩니다.
- **Trigger / non-trigger**: Codex child lane의 재시도 가능 실패 / non-retryable 실패, 성공 뒤 재시도, Parent 설정, Claude adapter.
- **기각**: 실패마다 한 단씩 오르는 연쇄(Luna → 6.1 Sol → Astra, 공통 상한·Claude 상한과 어긋남), 모든 재시도 가능 실패의 상향
  (model로 고쳐지지 않는 근거·도구 실패까지 상위 model 사용), Astra lane 재시도 금지(같은 contract의 다른 approach까지 막음),
  attempt에 실행 model을 기록하는 방식(보고된 model을 믿게 됨, DA-018에서 삭제한 귀속 field).
- **구현 영향**: `evaluateRecovery` 필수 `route`와 계산한 `retryRoute`, decision의 route·상태 재계산 대조, synthesis·
  `validateCodexWorkflowResults`의 재시도 child 대조(`/root/<lane>_<token>_retry`, `retryRoute` model)와 보고되지 않은 재시도 child의
  primary 완료 거절, `recoveryRungAdmits`, primary gate를 거치는 `createRetryDispatch`, `codex:completion --retry`, 예약 token
  `retry`, non-retryable 실패 뒤 재시도 거부.
- **검증/한계**: 정적 회귀(사다리 단·쌍, 원인 분기, route 대조, 재시도 path·dispatch)는 native 재시도 실행 증거가 아닙니다. 상위
  model 재시도가 결과 품질을 회복한다는 근거는 아직 없으며 Astra 재시도도 독립 QA·oracle을 그대로 거칩니다.
- **재검토**: 사다리 재시도의 반복 실패나 비용 관측, profile·역할 구조 변화, 공통 상한 변경, host의 재시도 기능 변화가 생길 때입니다.

<a id="task-lifecycle"></a>

## DA-020 — 위임 child를 spawn 전에 등록하고, 수락한 child는 재개·재시도하지 않는 수명주기

- **상태/결정일**: accepted, 2026-10-09(Owner). [DA-012](#da-012--active-runtime은-reported-evidence와-live-reconfirmation으로-판정)를
  대체한 hook guard·완료 대조(2026-10-07)에 spawn 전 등록·수락을 더하며 [DA-019](#recovery-ladder)의 재시도 상한(lane당 한 번)은 그대로입니다.
  경계는 [Codex 완료 관측](./adapters/codex-native-registry.md#subagent-hook-guardrail과-완료-관측)이 소유합니다.
- **문제/근거**: 호출 시점 guard는 정책의 (역할, model) 쌍만 보고 Parent가 계약에서 계산한 lane 인자(task name·effort)와 대조하지
  않았습니다. 판정을 낸 reviewer를 `followup_task`로 재개해도 완료 대조가 마지막 Stop으로 수락해, 재개된 turn의 다른 답이 같은
  lane 완료로 읽혔습니다(codex-cli 0.161.0 관측). Reviewer 결과는 보고된 `observedModel`만으로 PASS에 연결됐습니다. Claude adapter는
  등록·정산된 task만 위임 완료로 받습니다([Claude native registry](./adapters/claude-native-registry.md)).
- **결정**: (1) Parent는 dispatch가 계산한 spawn 인자를 `codex:register`로 Parent session의 등록 디렉터리에 한 번만 등록하고, hook은
  평문 인자가 그 미사용 등록과 같고 task name이 정하는 등록 필드(lane id·token·재시도 표시, reviewer round·`reviewId`)가 그 이름과
  맞을 때만 spawn을 허용하며 등록을 allow 기록에 봉인합니다. (2) 완료 대조는 봉인이 lane 계약(종류·역할·model·역할 pin)과 task
  name에 맞아야 하고, fan-in은 `codex:accept`가 쓴 수락 기록이 그 child의 마지막 Stop을 가리켜야 받습니다.
  (3) Hook은 수락된 child를 target으로 한 `followup_task`·`send_message`를 deny하고, 수락 뒤 같은 child의 Stop이 더 있으면 완료를
  거절합니다. (4) Primary child가 수락된 lane은 재시도 등록·spawn·수락을 거절합니다. (5) QA는 그 dispatch token 아래 등록·수락되고
  재개되지 않은 reviewer child(형제 round 포함, 봉인이 어긋나거나 allow 기록이 없는 round도 이름으로 셈)에서 와야 하며, 결과
  `dispatchId`는 task name이 정하는 가장 높은 round의 `reviewId`입니다.
- **Trigger / non-trigger**: Codex 위임 child의 spawn·수락·후속과 hook 기록을 받는 QA / hook 부재·full access 세션, Claude adapter,
  cross-model handoff 계약, Parent 자신의 파일 쓰기(hook 강제는 [DA-021](#da-021--writer-실행-중-parent의-추적-파일-쓰기를-hook으로-막는-guard)).
- **기각**: Bash 가로채기로 등록을 보호(`hooks.json` 변경·trust 재승인. 결정 당시 미관측이던 code mode 중첩 `apply_patch`·
  `exec_command`의 PreToolUse 발화는 같은 날 codex-cli 0.161.0에서 관측됨), 등록마다 승인
  상승(사용자 승인 반복), 등록을 `.codex` 아래에 두기(workspace-write에서 Parent도 쓸 수 없음), 재시도 상한을 사실 묶음 단위로
  기록(DA-019의 lane당 한 번 유지).
- **구현 영향**: `task-registry.mjs`(`registerDispatch`·`createReviewDispatch`·`acceptTask`, `codex:register`·`codex:accept`), hook의
  `registration-missing`·`-invalid`·`-mismatch`·`-used`·`lane-accepted`·`settled-child` deny와 봉인, 완료 대조의
  `registration-unsealed`·`registration-mismatch`·`registration-invalid`·`acceptance-missing`·`acceptance-mismatch`·`resumed-after-acceptance`·`lane-accepted`,
  synthesis·`validateCodexWorkflowResults`의 `acceptances`와 reviewer 결속. `hooks.json`은 바뀌지 않습니다(`apply_patch` group은 DA-021).
- **검증/한계**: 등록 디렉터리는 child가 쓸 수 있습니다. 봉인 뒤 변경은 효과가 없고, 봉인 전 task name·spawn 인자 필드 변경은
  hook deny와 완료 거부로 끝나며, task name으로 다시 계산할 수 없는 `reviewOf` 내용은 Parent가 등록 digest와 수락 기록을 대조해
  확인합니다. 수락 기록을 지운 뒤의 재개는 hook이 막지 못합니다(fan-in이 재수락을 요구). Target이 task name·agent id·
  `/root/<task name>`이 아니면 기록만 합니다. Hook이 없으면 기록이 없어 `observation-missing`, PreToolUse가 실패하면 allow 기록이 없어
  `observation-unbound`로 완료가 거부되고 등록 대조도 없습니다. 정적 회귀는 native 실행 증거가 아니며, native 실행은
  codex-cli 0.161.0 한 세션(등록 전·인자 불일치 spawn deny, 수락 뒤 후속·메시지 deny, 수락 뒤 재시도 등록 거절, reviewer 수락)만 관측했습니다.
- **재검토**: hook 범위·trust 동작·code mode hook 발화의 변화, 등록 우회나 재개 시도의 실제 관측, Claude lifecycle 변경이 생길 때입니다.

## DA-021 — writer 실행 중 Parent의 추적 파일 쓰기를 hook으로 막는 guard

- **상태/결정일**: superseded by [DA-023](#executor-retirement)(2026-11-01). Accepted, 2026-10-10(Owner). [DA-020](#da-020--위임-child를-spawn-전에-등록하고-수락한-child는-재개재시도하지-않는-수명주기)의
  수명주기에 writer 기간의 Parent 쓰기 deny와 해제를 더하고, spawn guard의 `fork_turns` 검사를 등록과 같은 `"none"`으로 맞춥니다.
  경계는 [Codex 완료 관측](./adapters/codex-native-registry.md#subagent-hook-guardrail과-완료-관측)이 소유합니다.
- **문제/근거**: 같은 checkout에서 writer child와 Parent가 쓰면 결과 대조·독립 QA는 diff를 writer 변경으로 읽어 Parent 쓰기를
  구분하지 못합니다. Codex 정산에는 파일 목록 비교(collector)가 없습니다. Code mode `exec` 안 중첩 `apply_patch`·`exec_command`도
  PreToolUse를 `apply_patch`·`Bash`로 거칩니다(codex-cli 0.161.0 관측). Claude adapter는 writer task 중 Parent의
  `Edit|Write|NotebookEdit`를 deny합니다([Claude native registry](./adapters/claude-native-registry.md)). codex-cli 0.162.0은 `fork_turns`
  양의 정수를 full-history fork로 바꿨습니다(#51329).
- **결정**: (1) `hooks.json` PreToolUse에 `^apply_patch$` group을 더하고, root가 spawn한 writer(정책 사본 `writerRoles`) task가
  수락·해제되지 않은 동안 Parent `apply_patch`가 tracked·비ignored 경로를 쓰면 deny합니다. Ignored 경로와 저장소 밖은 허용합니다.
  (2) 끝난 writer를 수락하지 않으면 `codex:release --ended`로 해제하고, 해제한 child의 후속·메시지는 deny합니다. (3) Guard가 판정하지
  못하면 쓰기를 막지 않고 기록합니다. (4) Spawn guard는 `fork_turns` `"none"`만 허용합니다.
- **Trigger / non-trigger**: writer lane 실행 중 Parent `apply_patch` / Bash 쓰기, child 쓰기, writer 없는 세션, Claude adapter.
- **기각**: Bash 쓰기 판정(명령이 쓰는지 알 수 없고 모든 shell 호출에 hook 비용), writer 소유 경로만 deny(등록 schema 변경, 범위 밖
  Parent 쓰기도 구분 불가), child 실행 중(Start부터 Stop까지)만 적용(재개는 Start를 남기지 않고 Stop부터 수락까지의 QA 기간이 빔), 해제 없이 수락까지
  적용(실패한 writer가 세션 끝까지 Parent 편집을 막음), 판정 오류 시 deny(기록 손상이 위임과 무관한 세션의 편집을 막음), child의 등록
  디렉터리 쓰기 deny.
- **구현 영향**: hook의 `apply_patch` 분기(`parent-write-during-writer` deny, `write-target-unknown`·`guard-error` 기록),
  `released-child` deny, 정책 사본 v3 `writerRoles`, `task-registry.mjs`의 `releaseTask`·`readRelease`·`codex:release`, `$knu-settle` 해제 단계.
- **검증/한계**: hook test(기간·경로·link·이동·`cwd`·오류 통과)와 해제 test, 정책 사본과 역할 파일의 결속. Hook 부재·실패·trust 전,
  full access 세션, Bash 쓰기는 막지 못하고 남는 보장은 운영 규칙과 완료 판정 거부입니다. 완료 판정은 Parent 쓰기 자체를 탐지하지
  않습니다. 정적 회귀는 native 실행 증거가 아닙니다. Native live(codex-cli 0.162.1, trust 재승인 뒤 1회)에서 writer 기간 code mode
  중첩 `apply_patch`는 비ignored 새 파일(untracked)에서 deny, ignored 경로에서 기록만 되었고, 수락 뒤 같은 경로는 허용되었습니다. `fork_turns` `"2"`도 deny였습니다.
- **재검토**: hook 범위·matcher alias·trust 동작 변화, code mode의 hook 우회 관측, Claude file guard 변경이 생길 때입니다.

<a id="claude-extraction-routine"></a>

## DA-022 — Claude 고정 입력 추출 routine에 Haiku 5.5 xhigh 경로를 사전 고정 cohort 근거로 채택

- **상태/결정일**: accepted, 2026-10-22(Owner). Claude adapter 결정이며 Codex cohort(DA-017·018)에 들어가지 않습니다. 근거의 형태는
  DA-017의 Luna `extract` 채택(사전 고정 task·executable oracle·독립 QA)을 따릅니다. 현재 routine 조합은
  [Claude routine operation](./adapters/claude-code.md#routine-operation) 표가, 역할·profile·상향 사다리는
  [Claude model profiles](./adapters/claude-model-profiles.md)와 [model policy](../../../scripts/agents/claude/model-policy.mjs)가 소유합니다.
- **문제/근거**: Claude의 고정 입력 단일 추출(kind `extract`) routine은 `knu_explorer`·`bounded-standard`(Sonnet 5.5, 역할 effort high)
  하나였습니다. Haiku 5.5 경로(`knu_explorer_xhigh`·`bounded-extraction`, 역할 effort xhigh)는 exact ID 능력표·기대 ID·역할 범위가 들어간 뒤에도
  live 근거가 역할 effort 적용을 registry로 대조한 1건뿐이라 routine 표에서 Q였습니다. 실행 전에 고정한 8 task(합성 4: 비슷한 id, 조건
  filter와 순서, 중첩 JSON 타입과 null, 없는 record와 빠진 값. 저장소 파일 고정 사본 4: 설정 값, 큰 파일의 줄 값, 표→JSON, 여러 파일의
  heading 존재)를 두 경로로 task마다 한 번씩 돌렸습니다(CLI 2.1.306, Parent `claude-opus-5-5`). Haiku 1차 executable oracle 8/8과
  관측 대조 8/8(`claude-haiku-5-5`·xhigh), Sonnet oracle·관측 대조 8/8(`claude-sonnet-5-5`·high), 두 경로가 모두 틀린 task 0, 사후 독립 QA PASS(2회차)였습니다
  ([cohort evidence](../../evidence/agent-workflows/claude-haiku-extraction-routine-cohort.md)).
- **결정**: 실행 전에 고정한 품질 gate(Haiku 1차 oracle 8/8, 관측 대조 통과, 독립 QA PASS)를 충족해 Owner가 Haiku 5.5 xhigh 추출 경로를
  routine으로 채택했습니다. Routine 표 Haiku 행은 `관측`이고 Sonnet 추출 행도 `관측`으로 그대로 둡니다. 고정 입력 추출에는 두 행이 모두
  routine이며 Lead가 task마다 고릅니다. 기본 경로는 정하지 않습니다. 이 표본에서 Haiku 경로가 더 빠르거나 싸다는 근거는 없습니다.
- **Trigger / non-trigger**: 고정 입력·output schema·단일 semantic extraction·명시 oracle의 kind `extract` task / repository 읽기 조사
  (kind `read`)·구현·리뷰, 추출 밖의 Haiku 사용, Sonnet·Opus 역할의 모델 변경, Codex adapter.
- **기각**: 보류(Sonnet high만 routine으로 유지. 품질 gate를 충족했고 시간·token은 실행 전에 판정 입력에서 뺐습니다), Haiku 기본·Sonnet 대체
  문장 추가(이 표본에 Haiku가 더 빠르거나 싸다는 근거가 없음), Sonnet 추출 행 미사용(Sonnet 경로도 같은 cohort에서 8/8이라 줄일 근거가
  없음), Sonnet 추출 행을 대체됨(등록 거부)으로 두기(정책 data와 policy revision 변경이 필요해 이 결정 범위 밖). 실행 전 기각: 8 task × 2회·
  12 task × 1회·4 task × 2회(cohort 크기), 합성 8·저장소 사본 8(구성), 품질 gate에 효율 조건을 더하거나 비열등 판정(판정 규칙), 자연 실패가
  없을 때 controlled fault 1건(registry에 실제와 다른 실패 판정이 남음)과 recovery를 관측하지 않음.
- **구현 영향**: Routine 표 Haiku 행(관측 ID `claude-haiku-5-5`(2.1.306), 상태 `관측`)과 Routine operation의 관측 버전 범위, profile 표와
  역할 effort 절의 Haiku routine 상태 문장, `knu-delegate` skill 작업 표 Haiku 행, routine 표 행을 고정하는 adapter contract test.
  정책 data·policy revision·상향 사다리는 바뀌지 않습니다.
- **검증/한계**: 위 cohort와 독립 QA, routine 표·skill 표 대조 test. 정적 회귀는 native 실행 증거가 아닙니다. Recovery 1단
  (`knu_explorer_xhigh`·`bounded-standard`·Sonnet xhigh)은 Haiku 1차 자연 실패가 없어 live 미관측이고, 첫 결속 재시도가 그 조합의 첫
  관측입니다. 경로당 8 task × 1회라 분산을 모르고, 두 경로는 effort가 달라(xhigh 대 high) 차이를 모델만의 차이로 가르지 못합니다. 효율은
  판정에 쓰지 않았습니다. 이 표본에서 Haiku 경로의 `duration_ms` p50이 더 길었고(10,867.5 대 7,534, 8 task 모두 Haiku가 김) task당
  1회라 API 지연 영향을 가르지 못합니다. Notification `subagent_tokens`의 정의는 문서에 없고 USD는 계산하지 않았습니다. CLI 2.1.306·Parent
  Opus 5.5 밖의 alias 해석은 표본 밖입니다. 보존한 로컬 실행 기록을 요약한 dated evidence이며 CI 재실행 결과가 아닙니다.
- **재검토**: Haiku·Sonnet exact ID나 CLI의 alias 해석이 바뀔 때, 역할 effort·profile·사다리를 바꿀 때, 추출 밖으로 넓힐 때, routine 추출의
  oracle 불일치나 결속 재시도가 관측될 때, 같은 작업 기준의 시간·비용 비교 자료가 생길 때입니다.

<a id="executor-retirement"></a>

## DA-023 — 구현 child 경로(executor)를 철회하고 구현은 Parent가 맡는다

- **상태/결정일**: accepted, 2026-11-01(Owner). [DA-021](#da-021--writer-실행-중-parent의-추적-파일-쓰기를-hook으로-막는-guard)을
  대체하고, [DA-018](#task-model-effort-structure)의 build profile과 executor 역할, [DA-019](#recovery-ladder) 사다리의 build 단,
  Claude adapter의 build kind·executor 역할·recovery 2단계·writer lease와 [DA-011](#da-011--child-수는-독립성과-semantic-benefit으로-제한)의 Codex
  write-capable child 하나를 대체합니다. 읽기 위임·독립 리뷰·recovery 1단계·
  [DA-020](#task-lifecycle)의 등록·수락·해제는 그대로입니다. Policy revision은 두 host 모두 `2026-11-01.1`입니다.
- **문제/근거**: 구현 위임의 쓴 기록은 Claude executor task 8회(2026-09-28~10-05)와 Codex writer 등록 2건(2026-10-09·10-10)
  뒤 0회였습니다(로컬 registry 기록, 이슈 [#802](https://github.com/woohyun365/dormduri/issues/802)). Writer child를 두려고 writer lease, writer 실행 중 Parent 쓰기 guard(Claude file guard의 lease
  분기, Codex `apply_patch` hook), writer subject 리뷰 분기, Codex build profile의 필수 Astra QA를 유지해야 했습니다. Parent가 작성한
  diff는 이미 `/knu-review --parent-subject`와 Codex review dispatch로 독립 리뷰를 받고, Codex Lead 직접 구현의 리뷰 요구는
  `reviewDisposition.required`를 따릅니다(필수 Astra QA는 build profile child가 있는 workflow에서만 생겼습니다).
- **결정**: (1) Claude registry는 kind `build` spec을 `prepare`와 등록에서 `implementation-retired`로 거부합니다. KNU 역할은
  `knu_explorer`·`knu_explorer_xhigh`·`knu_researcher`·`knu_reviewer` 넷이고 모두 읽기 전용이며, recovery는 1단계만 남습니다.
  (2) Codex routing은 `implementation`·`debugging`·`test` 분류를 받되 `bounded-child`를 spawn하지 않고 `lead-task-kind` gap과
  Lead 경로 권고로 끝냅니다. 역할은 일곱(읽기 여섯과 `knu_reviewer`)이고, build profile·사다리의 build 단·필수 Astra QA
  (`requiresAstraReview`)를 지웁니다. (3) Writer가 없으므로 writer lease, Parent 쓰기 guard(Claude file guard의 lease 분기, Codex
  PreToolUse `^apply_patch$`와 정책 사본의 writer 역할 목록, 정책 사본 v4), writer subject 리뷰 분기를 지웁니다. Claude file guard는
  subagent의 native 증거 쓰기 거부만 남고, 읽기 child 실행 중 Parent 편집은 정산의 `unattributable-change`가 거부합니다.
  (4) Codex child lane은 쓰기 범위를 갖지 않습니다. child 역할 family가 있는 kind의 lane이 `writeOwnership`·`workspace-edit`을 가지면
  contract가 거부하고, dispatch도 쓰기 가능한 child contract를 거부합니다. Lead kind lane의 `writeOwnership`은 그대로입니다.
- **Trigger / non-trigger**: 구현·디버깅·test의 위임 요청 / 읽기 위임(Claude `extract`·`read`, Codex `lookup`·`analysis`·
  `research`), 독립 리뷰, `writeOwner`·`writeOwnership` 필드(Parent lane과 plan 전용 lane), 세션 사이 checkout writer 점유.
- **기각**: executor 유지(쓴 기록에 비해 writer 기간 lease·guard·리뷰 분기의 유지 비용이 큼), 구현 요청을 읽기 역할로 조용히
  돌리기(거부 이유가 남지 않아 위임된 것으로 오해함), `writeOwner`·`writeOwnership` 필드 삭제(Parent lane과 plan 전용 lane이 씀).
- **구현 영향**: Claude `model-policy.mjs`(역할·profile·`validateTask`·사다리·`IMPLEMENTATION_RETIRED`), `native-session.mjs`(역할 목록,
  writer lease·file guard lease 분기·writer subject 분기 삭제), `native-task-helper.mjs`, 역할 파일 둘 삭제와 `knu-delegate` skill.
  Codex `model-profiles.mjs`(build profile·사다리), `routing-policy.mjs`(Lead 전용 kind), `child-task-contract.mjs`(구현 lane 기본
  도구, child lane 쓰기 거부), `orchestration-policy.mjs`(쓰기 가능 child contract 거부), `workflow-entry.mjs`(필수 Astra QA 삭제), hook과 `hooks.json`·정책 사본 v4, 역할 파일 셋 삭제와 `$knu-delegate`·`$knu-settle`.
- **검증/한계**: 두 host 역할 목록·읽기 전용, Claude `build` 거부와 1단계 결속, file guard의 main thread 허용, Codex routing의
  `lead-task-kind`, hook 등록·정책의 부재를 고정하는 test와 Lead 직접 구현의 리뷰 요구 회귀 test. Codex 역할 파일의 `sandbox_mode`는
  부모 설정을 override하지 않으므로 읽기 전용 역할도 실제 sandbox는 부모 설정을 따릅니다. Codex는 contract·dispatch가 쓰기 범위를
  가진 child lane을 거부하고 spawn guard가 등록과 다른 spawn을 막지만, child의 실제 쓰기는 역할 지시와 운영 규칙만 막습니다.
  `codex:accept`와 `$knu-settle`은 working tree 변경을 관측하지 않습니다(Claude 역할은 쓰기 도구가 없음).
  정적 회귀는 native 실행 증거가 아닙니다.
- **재검토**: 구현 위임이 반복해서 필요해질 때(새 결정으로 writer 경로와 Parent 쓰기 구분을 함께 설계), hook 범위·trust 동작이
  바뀔 때입니다.

<a id="researcher-quote-check"></a>

## DA-024 — 공식 근거 조사는 researcher가 짝 reviewer 없이 맡고 Parent 인용 대조로 정산한다

- **상태/결정일**: accepted, 2026-10-31(Owner). (3)은 [DA-025](#read-delegation-risk-record)가 대체합니다.
  [DA-023](#executor-retirement) 뒤 남은 읽기 역할의 QA 조건을 바꾸는 Claude adapter
  결정입니다. 역할 파일·도구, intake 분류, explorer와 쓰기 task의 위험 비교, Codex 정책 code는 그대로입니다. Policy revision은 Claude
  `2026-11-02.1`, Codex `2026-11-01.1`(바뀌지 않음)입니다.
- **문제/근거**: 공식 문서 인용을 받는 `knu_researcher`는 kind `read`만 받았고, 어느 profile이든 짝 reviewer(Opus xhigh)를 붙여야 등록됐습니다.
  Lead가 URL을 정한 `extract`는 `kind-role`로 거부됐고, 요청 문장에 `배포`·`production` 같은 낱말이 있으면 intake 위험 `high`가
  `bounded-standard` 등록을 `risk-downgrade`로 막았습니다. 제품 lane에서 같은 원인의 거부가 네 번 관찰됐고(`kind-role` 셋, 역할 단위
  리뷰 필수 하나), 한 번은 Parent가 공식 가격 페이지를 직접 확인해 위임을 건너뛰었습니다. 조사 결과는 인용이라 출처를 결정적으로
  대조할 수 있는데, 리뷰 회차마다 Opus reviewer를 쓰는 비용이 그 확인보다 컸습니다(이슈 [#776](https://github.com/woohyun365/dormduri/issues/776)).
- **결정**: (1) 쓰기 범위가 빈 `knu_researcher`는 kind `read`(자유 검색)·`extract`(Lead가 정한 URL, prompt에 적음)를 `bounded-standard`
  (Sonnet high)에서 `reviewDisposition.required:false`로 등록할 수 있고, recovery 1단계(`complex-critical`, Opus high)도 두 kind를 받습니다.
  결과는 주장마다 `{url, quote, checkedAt}`입니다. (2) 그 task의 정산은 Parent 인용 대조 출력(`scripts/agents/common/quote-check.mjs`)을
  요구합니다. Parent가 evidence로 옮길 주장만 골라 그 URL 원문(raw, WebFetch 요약이 아님)을 받아 대조하고, 정산은 출력이 없거나 다른
  task·응답을 가리키거나 응답에 없는 주장을 대조했으면 거부합니다. 그 밖에는 통과하고 `found`만 evidence 후보로, `missing`·`raw-missing`·
  `no-quote`는 사유와 함께 제외로 결과와 `accepted.json`에 남깁니다. 인용이 질문의 답인지와 acceptance는 Parent 판단입니다. (3) 그 task의
  `risk-downgrade` 비교는 intake 위험 대신 min(intake, medium)을 씁니다. Lead가 `high`를 적어 `complex-critical`을 고를 수 있습니다.
  (4) 호출하지 않은 등록(`attempt.json` 없음)은 `release --not-dispatched`로 취소하고, 취소한 task의 호출은 PreToolUse가 거부합니다.
  (5) Codex는 정책 code를 바꾸지 않고 [Codex delegation](./adapters/codex-delegation.md#role-and-effort)이 같은 규칙을 Lead 운영 규칙으로 둡니다.
- **Trigger / non-trigger**: 쓰기 범위가 빈 researcher의 공식 근거 조사 / explorer 추출·읽기(QA 조건과 위험 비교 그대로), reviewer를 짝지은
  researcher(`required:true`), 쓰기 범위가 있는 task, Codex 수락(`codex:accept`).
- **기각**: researcher `read`만 인용 대조(`extract`가 계속 `kind-role`), 지정 URL `extract`만 reviewer 없이(`readScope` URL 항목과 정산 URL 대조),
  대조 실패 주장이 있으면 정산 거부(실패 주장은 evidence 후보에서 빼는 것으로 충분), 정산이 출력 경로만 기록(대조가 실행되지 않아도 끝남),
  researcher low 상한·읽기 전용 child 전체 medium 상한(explorer 결과는 인용 대조 대상이 아님), fact `sourceRef`에 URL 허용(입력 검증 완화).
- **구현 영향**: Claude `model-policy.mjs`(`rolesForKind` `extract`, `envelopeReasons` 위험 상한, `validateBinding`이 역할·쓰기 범위를 넘김),
  `native-session.mjs`(`prepare` QA 조건, 정산 gate·후보 기록, `release --not-dispatched`, 취소 task 호출 거부), `native-task-helper.mjs`
  (판정 template `quoteCheck` 칸, `response.json`), 새 `quote-check.mjs`, routine 표 researcher 행 작업 이름, `/knu-delegate`·`/knu-settle`,
  registry·profile·troubleshooting 문서, `codex-delegation.md`.
- **검증/한계**: 정책·등록·정산·취소·CLI test와 독립 clone 양성 대조 열여섯, live 관측(CLI 2.1.316: researcher `extract` 1회의 대조 출력 없는 정산 거부와 대조 뒤 정산 통과, `배포`가 든 요청의 researcher `read` 1회의 `bounded-standard` medium 등록과 대조 뒤 정산 통과, 등록 취소와 취소 task 호출 거부, [evidence](../../evidence/agent-workflows/delegation-retirement-and-researcher-quote-check.md)). 대조는 출처만 보장하고 답의 적합성은
  Parent 판단입니다. 정산은 대조 출력의 `found`를 다시 계산하지 않고(raw 파일 sha는 기록) evidence 후보만 남기며, 뒤에 쓰는 plan·PR evidence가
  후보만 쓰는지는 그 산출물의 독립 리뷰가 봅니다. Medium 상한은 intake가 high로 보는 낱말 전체에 같게 걸립니다. 원문이 script로 그려지는
  페이지는 raw에 본문이 없어 `missing`이 됩니다. 반대로 raw의 `<script>`·`<style>` 안 text와 숨김 요소도 원문으로 세므로 렌더되지 않는
  text에만 있는 인용도 `found`가 될 수 있습니다. 태그 제거는 원문 쪽만 하므로 원문에 없는 `<…>` 조각이 든 인용은 `found`가 아닙니다. Codex는 수락이 대조 출력을 검사하지 않습니다. 정적 회귀는 native 실행 증거가 아닙니다.
- **재검토**: researcher 역할의 도구·권한을 바꿀 때, 인용 대조 거짓 양성·누락이 관측될 때, researcher 조사 결과가 evidence에 잘못 옮겨진
  사례가 나올 때, Codex 수락에 같은 gate가 필요해질 때입니다.

<a id="read-delegation-risk-record"></a>

## DA-025 — 읽기 위임은 선언 위험이 요청 문장 위험보다 낮아도 등록하고 요청 위험을 기록한다

- **상태/결정일**: accepted, 2026-11-18(Owner 2026-11-03). [DA-024](#researcher-quote-check) (3)을 대체합니다. 역할 파일·도구, intake
  분류, reviewer·쓰기 범위 task의 위험 비교, Codex 정책 code는 그대로입니다. Policy revision은 Claude `2026-11-18.1`, Codex
  `2026-11-01.1`(바뀌지 않음)입니다. (1)의 reviewer 몫은 [DA-027](#reviewer-risk-record)이 대체합니다.
- **문제/근거**: DA-024 뒤 explorer 거부 2건(2026-11-02 `정리`, 11-03 `배포`)은 선언 `low`를 유지한 채 요청 문장만 바꿔 같은 `low`로
  등록됐고, 거부가 바꾼 것은 기록 문장뿐이었습니다(11-03은 prompt에 배포 맥락이 그대로 남았습니다. 이슈 [#919](https://github.com/woohyun365/dormduri/issues/919)).
- **결정**: (1) 쓰기 범위가 빈 `knu_explorer`·`knu_explorer_xhigh`·`knu_researcher`의 kind `extract`·`read`(읽기 위임)는 선언
  `impactRisk`를 intake 위험과 비교하지 않습니다. `knu_reviewer`(kind `review`)와 쓰기 범위가 있는 task는 지금처럼 비교해
  `risk-downgrade`를 내고, envelope 위험 값이 `low`·`medium`·`high` 밖이면 모든 task가 `risk-downgrade`입니다. (2) prepare 결과(CLI 출력
  포함)와 task 기록(`task.json`의 `record`)은 모든 task에 `requestRisk: { intake, declared, belowIntake }`를 둡니다. `intake`는 envelope
  위험, `declared`는 task `impactRisk`, `belowIntake`는 선언이 더 낮은지입니다. Binding 필드는 바꾸지 않습니다(이미 `envelopeRisk`·
  `impactRisk`가 있습니다). (3) Profile 적격·모델, 추출 독립 QA 면제(선언 `low`·`bounded`·`resolved`), researcher 인용 대조 정산은
  선언 위험·kind로 정합니다.
- **Trigger / non-trigger**: 쓰기 범위가 빈 explorer·researcher의 `extract`·`read` 등록 / reviewer, 쓰기 범위 task, intake 분류, Codex.
- **기각**: explorer도 medium 상한(관측 둘 다 `low` 선언이라 계속 거부), 거부 안내만 개선(문장 우회가 남음), reviewer 역할 선택의 위험
  trigger 판정 입력을 정할 때 함께(그 입력은 reviewer 선택용이고 위임 등록은 범위 밖), binding에 요청 위험 필드 추가(binding
  digest·검증 schema가 바뀌어 범위가 커짐).
- **구현 영향**: Claude `model-policy.mjs`(`envelopeReasons` 읽기 위임 조건과 researcher 상한 분기 삭제, `claudeRequestRisk`, policy
  revision, 늘 `read-only`와 함께만 나오던 `profile-read-only` 사유 삭제), `native-session.mjs`(task 기록 `requestRisk`),
  `native-task-helper.mjs`(prepare 결과 `requestRisk`), adapter·profile·registry·troubleshooting 문서와 `/knu-delegate`.
- **검증/한계**: 정책·prepare·task 기록·정산 test(읽기 위임 등록·기록과 reviewer·쓰기 범위 비교, reviewer spec 필드, envelope 위험 값
  무효 binding 거부)와 독립 clone 양성 대조 열둘. 선언 `low` 읽기 위임은 요청 위험이 기록만 되고 추출은 독립 QA도 면제되므로, 그 결과를
  plan·PR evidence로 옮기는 산출물은 지금처럼 독립 리뷰를 받습니다. `requestRisk`는 기록이고 판정에 쓰지 않습니다. `추출해줘` intent
  미인식(`intake-not-child-ready`)은 그대로입니다. 정적 회귀는 native 실행 증거가 아닙니다.
- **재검토**: 기록된 `belowIntake:true` task의 결과가 evidence·plan에 잘못 옮겨진 사례가 나올 때, reviewer 역할 선택의 위험
  trigger 기계 판정 입력이 정해질 때(그 입력을 위임 등록 위험에도 쓸지), 읽기 역할의 도구·권한을 바꿀 때입니다.

<a id="routine-model-gpt62-sol"></a>

## DA-026 — Codex routine 읽기·독립 리뷰 model을 GPT-6.2 Sol로 바꾸고 project child 기본값을 지운다

- **상태/결정일**: accepted, 2026-12-03(Owner 2026-12-01, reviewer 전환 Owner 채택 2026-12-03).
  [DA-018](#task-model-effort-structure) 표의 routine 읽기 model(`standard-read`·`elevated-read`)과 독립 리뷰 `review` profile
  model, [DA-019](#recovery-ladder) 사다리 단의 model 이름을 대체합니다. 역할 effort pin·역할 파일, 사다리 구성, `astra-fallback`의 Astra 배정, `extract`(Luna), Parent model은 그대로입니다.
  Policy revision은 Codex `2026-12-03.2`(읽기 model 전환 `2026-12-03.1` 뒤 reviewer 전환), Claude는 바뀌지 않습니다.
- **문제/근거**: 공식 Codex credit 단가에서 GPT-6.2 Sol은 GPT-6.1 Sol과 같고 GPT-6 Astra의 1/5(cached input 1/10)이며, 공식 비교에서
  일반 업무 지표가 6.1 Sol보다 높습니다. 6.1 Sol 채택(DA-018)과 같은 단가 근거라 읽기 위임 비용은 늘지 않습니다. Code review 전용
  공식 지표는 없어 reviewer 충분성은 공식 근거로 닫히지 않습니다. `.codex/config.toml`의 `default_subagent_model`·
  `default_subagent_reasoning_effort`는 hook이 model 없는 spawn을 `model-missing`으로 거부하므로 정상 dispatch에 쓰이지 않았습니다.
  Hook이 없는 세션은 호출 시점 deny 없이 child가 실행되지만 완료를 거부하므로([hook 전체 부재](./adapters/codex-native-registry.md#subagent-hook-guardrail과-완료-관측))
  기본값 유무와 관계없이 그 child를 받지 않습니다.
- **결정**: (1) `standard-read`·`elevated-read` model을 `gpt-6.2-sol`로 바꾸고 Owner 예외로 routine에 둡니다. 품질 근거는 없습니다.
  대신 지키는 것은 PR live의 `standard-read` lane 1개 own-turn model·effort 관측, `elevated-read`의 정적 회귀, 작업마다의 oracle·
  독립 검사와 hook이 관측한 model·effort의 완료 대조(DA-018과 같음)입니다. 허용 model과 (역할, model) 쌍은 profile에서 파생되어
  `gpt-6.1-sol`이 빠집니다. (2) `.codex/config.toml`의 child 기본 model·effort 두 줄을 지웁니다. `[agents]`의 `enabled`와
  `max_concurrent_threads_per_session = 6`은 그대로입니다. (3) 독립 리뷰 `review` profile model을 GPT-6 Astra에서 `gpt-6.2-sol`로
  바꿉니다. 정답이 있는 packet 둘(#1069 1회차 리뷰가 찾은 실제 결함의 8파일, 심은 결함 둘과 clone에 없는 요구 입력 하나)을
  codex-cli 0.172.0의 `(knu_reviewer, gpt-6.2-sol)` xhigh로 한 번씩 돌린 결과가 실행 전에 고정한 합격선 넷(실제 결함 packet FAIL과
  medium 정답 2건 가운데 1건 이상·정답 5건 가운데 3건 이상, 심은 결함 2건 모두, 읽지 못한 입력 보고, 두 packet 합쳐 근거 없는
  blocking 1건 이하)을 모두 넘었고(결과 FAIL·medium 2/2·정답 3/5, 심은 결함 2/2, 입력 보고, 근거 없는 blocking 0) Owner가
  채택했습니다.
- **Trigger / non-trigger**: Codex routine 읽기 lane·독립 리뷰 `review` profile의 model과 project child 기본값 / 역할 effort, 역할 파일, `extract`,
  `astra-fallback`, Parent model, top-level review bridge, [Claude adapter](./adapters/claude-code.md).
- **기각**: 두 profile을 품질 근거 뒤에 routine으로 두는 안(그동안 읽기 위임이 단가 5배 Astra 배정), child 기본값을 6.2 Sol로 바꾸는
  안(hook이 거부하거나 hook 없이 완료가 거부되는 spawn에만 닿는 값), reviewer를 검증 없이 바로 바꾸는 안(reviewer 자신이 독립 검사라 보완 장치가 약함),
  `knu_reviewer` 역할 파일 model 고정, Astra 기준선의 GPT-6.2 Astra 전환.
- **구현 영향**: `model-profiles.mjs`(두 profile model, policy revision, 주석), hook 정책 사본 `.codex/hooks/knu-hook-policy.json`
  (파생값), `.codex/config.toml` 두 줄 삭제, Codex model 문서와 DA-009·DA-018·DA-019 상태 줄, Codex test(현재 허용 model 단언,
  config 기본값 부재, 설치 정책 사본의 6.2 Sol 허용과 6.1 Sol `model-not-allowed`). Reviewer 전환은 `review` profile model과 hook
  `knu_reviewer` 쌍(파생값), `knu-review` skill의 reviewer model 문장, routing 주석과 비적격 요청 기록 `recommendedModel`(배정
  profile의 model), dispatch message·workflow liveChecks 값의 Astra 낱말, Codex 문서의 후보 없는 배정 문장, `qa.md`·adapter
  README·`cross-model-handoff.md`의 Astra QA 문장, Codex test의 reviewer 쌍·dispatch model·수락 단언입니다. 이전 revision의
  binding은 재사용하지 않고 6.1 Sol은 허용 목록 밖 model로 거절됩니다.
- **검증/한계**: 정적 회귀(profile·허용 목록·hook 사본 파생 대조, config 부재, 설치 사본의 허용·거부, stale binding 거절)와 양성
  대조는 native 실행 증거가 아닙니다. 6.2 Sol의 결과 품질, provider-effective 값, tokens·비용 절감은 미관측입니다. Reviewer 판정은
  packet 둘을 한 번씩 돌린 결과라 표본이 작고, 같은 결함의 재현율·다른 subject 유형·리뷰 비용은 재지 않았습니다. PR live(codex-cli
  0.172.0)는 `standard-read` lane `(knu_explorer, gpt-6.2-sol)` own-turn high, deny 셋(`model-missing`·`model-not-allowed`·
  `full-history-fork`), reviewer `(knu_reviewer, gpt-6.2-sol)` own-turn xhigh를 hook 기록·rollout으로 관측했습니다(`knu_researcher`와
  `elevated-read`는 미관측). Reviewer 쌍이 6.2 Sol 하나라 Astra-only 철회는 reviewer에 쓸 수 없고, reviewer를 멈추려면 새 policy
  revision이 필요합니다.
- **재검토**: 6.2 Sol lane의 반복된 oracle·QA 실패나 품질 finding, 6.2 Sol reviewer가 놓친 결함이 다음 회차나 merge 뒤에 드러난 사례,
  읽지 못한 입력을 보고하지 않은 사례, 역할 pin 우선순위 등 host 지원 변화, 다음 세대 교체 때입니다.

<a id="reviewer-risk-record"></a>

## DA-027 — Claude reviewer도 선언 위험으로 등록하고 요청 위험을 기록한다

- **상태/결정일**: accepted, 2026-12-06(KNU-CFG 14③ 목표 5, intake Owner 8.8 "낱말 판정은 기록만"). [DA-025](#read-delegation-risk-record)
  (1)의 reviewer 몫을 대체합니다. 쓰기 범위 task의 비교, envelope 위험 값 무효의 거부, (2) `requestRisk` 기록, 역할 파일·도구, intake
  분류, Codex 정책 code는 그대로입니다. Policy revision은 Claude `2026-12-06.1`, Codex는 바뀌지 않습니다.
- **문제/근거**: Reviewer 위험 비교는 요청 문장의 낱말(`배포`·`보안` 등)이 정한 intake 위험보다 낮은 선언을 `risk-downgrade`로
  거부했습니다. 읽기 전용 reviewer에서 그 거부가 바꾸는 것은 선언 값과 profile뿐이고, 요청 낱말 판정은 기록만 한다는 intake Owner
  결정(8.8)과 어긋났습니다(등록부 S141 K3).
- **결정**: 쓰기 범위가 빈 `knu_reviewer`(kind `review`)는 선언 `impactRisk`를 intake 위험과 비교하지 않습니다. 쓰기 범위가 있는 task는
  지금처럼 비교해 `risk-downgrade`를 내고, envelope 위험 값이 `low`·`medium`·`high` 밖이면 모든 task가 `risk-downgrade`입니다.
  `requestRisk: { intake, declared, belowIntake }`는 모든 task에 남습니다. Profile·모델은 선언 위험·kind로 정합니다.
- **Trigger / non-trigger**: 쓰기 범위가 빈 reviewer 등록 / 쓰기 범위 task, envelope 위험 값 무효, intake 분류, reviewer 모델·effort, Codex.
- **기각**: 거부를 남기고 안내만 개선(선언 값만 올리는 우회가 남음, DA-025 기각과 같은 이유), 낱말 판정을 reviewer 선택 입력으로 쓰기
  (그 기계 판정 입력이 정해지지 않음).
- **구현 영향**: Claude `model-policy.mjs`(`envelopeReasons`의 선언 위험 task 조건에 reviewer를 더함, policy revision), 분류 sweep
  digest(바뀐 24행은 reviewer `review` `low`의 `risk-downgrade`만 빠짐), profile·registration troubleshooting 문서와 Claude adapter 문장.
- **검증/한계**: 정책 test(선언 `low` reviewer 등록과 `belowIntake:true`, 요청 위험 이상 reviewer, envelope 위험 값 무효 binding 거부, 쓰기
  범위 reviewer의 `risk-downgrade`)와 저장소 밖 독립 clone의 연산자 mutation sweep. 선언이 낮은 reviewer의 결과도 PR 처분 기록과 Parent
  판단을 지금처럼 거칩니다. 정적 회귀는 native 실행 증거가 아닙니다.
- **재검토**: `belowIntake:true` reviewer가 놓친 결함이 merge 뒤에 드러난 사례, reviewer 역할 선택의 위험 trigger 기계 판정 입력이
  정해질 때, reviewer에 쓰기 범위가 생길 때입니다.

## Evidence inventory

- [OpenAI Codex AGENTS.md](https://learn.chatgpt.com/docs/agent-configuration/agents-md.md)
- [OpenAI Codex best practices](https://learn.chatgpt.com/guides/best-practices.md)
- [OpenAI practical guide to building agents](https://openai.com/business/guides-and-resources/a-practical-guide-to-building-ai-agents/)
- [OpenAI running Codex safely](https://openai.com/index/running-codex-safely/)
- [Anthropic building effective agents](https://www.anthropic.com/engineering/building-effective-agents)
- [Anthropic effective context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)
- [Anthropic writing effective tools](https://www.anthropic.com/engineering/writing-tools-for-agents)
- [Anthropic demystifying evals](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents)
- [Google Research scaling agent systems](https://research.google/blog/towards-a-science-of-scaling-agent-systems-when-and-why-agent-systems-work/)
- [Google DeepMind AI agent security](https://deepmind.google/blog/securing-the-future-of-ai-agents/)

외부 자료는 원칙의 근거이며 repository code, test, policy보다 높은 현재 구현 권한을 갖지 않습니다.

## Decision traceability

각 Decision의 짧은 본문은 읽기 흐름을 유지하고, 구현 영향과 재검토 기준은 아래 표에서 빠짐없이 추적합니다.

| ID     | 근거                                                                       | Trigger / non-trigger                                                               | 구현 영향                                                                                          | 재검토 조건                                                                                                 |
| ------ | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| DA-001 | OpenAI practical guide, Anthropic effective agents                         | 독립 lane이 있을 때만 병렬화 / 단일 owner·결정론적 작업은 직접 수행                 | direct-first routing과 child 생성 억제                                                             | 반복 측정된 context·처리량 병목                                                                             |
| DA-002 | Google scaling agent systems, Anthropic effective agents                   | 독립 evidence lane / dependency chain                                               | sequential dependency, bounded fan-out                                                             | 병렬 결과가 충돌 없이 지속적으로 더 나은 evidence를 만들 때                                                 |
| DA-003 | OpenAI practical guide, Anthropic context engineering                      | 파일 owner가 겹치지 않을 때 / shared write owner가 필요할 때                        | leader synthesis와 one-write-owner                                                                 | 분산 merge가 더 낮은 충돌률로 검증될 때                                                                     |
| DA-004 | Anthropic demystifying evals, OpenAI best practices                        | 검증 가능한 environment outcome / self report만 존재                                | command·test·diff 기반 완료 판정                                                                   | 더 강한 자동 acceptance surface가 생길 때                                                                   |
| DA-005 | Anthropic context engineering                                              | task-specific 정보가 필요할 때만 load / transcript 전체 주입 금지                   | bounded checkpoint와 progressive disclosure                                                        | startup context가 필수 규칙을 누락하거나 budget을 초과할 때                                                 |
| DA-006 | Anthropic writing tools, OpenAI agent guide                                | 명확한 owner/action/schema / 중복 tool buffet                                       | 좁은 tool contract와 bounded output                                                                | tool 선택 오류나 context 비용이 다시 증가할 때                                                              |
| DA-007 | DeepMind agent security, OpenAI running Codex safely                       | deterministic guard 위 reviewer / reviewer-only guard 금지                          | static·type·sandbox·test 우선                                                                      | model verifier가 독립적 강제력을 제공할 때                                                                  |
| DA-008 | DeepMind agent security, OpenAI running Codex safely                       | destructive·credential·production action / reversible local work                    | authority gate와 safe auto-continue                                                                | 권한 또는 rollback model이 바뀔 때                                                                          |
| DA-009 | Google scaling agent systems, repository semantic evidence                 | Pass 1 intent/risk 뒤 current evidence Pass 2 / label·keyword shortcut 금지         | child-only two-pass + optional quality-gated model fixture                                         | 실제 품질·비용 측정 또는 native runtime contract가 tier를 반박할 때                                         |
| DA-010 | OpenAI AGENTS.md, repository onboarding evidence                           | 사람 요청 예시와 agent 의무가 모두 필요 / tool별 규칙 복제 금지                     | getting-started와 execution contract 분리                                                          | generic agent가 동일 authority로 수렴하지 못할 때                                                           |
| DA-011 | Google scaling agent systems, repository lane evidence                     | 독립·bounded·positive-benefit lane / dependency·shared write                        | adaptive bounded fan-out과 one-write limit                                                         | count별 품질·walltime·conflict 실측이 현재 경계를 반박할 때                                                 |
| DA-012 | OpenAI native surface, repository smoke                                    | dispatch 직전 fresh reported evidence / config·과거 session만 존재                  | exact model admission과 sequential fallback                                                        | superseded by hook guard·완료 대조(2026-10-07)                                                              |
| DA-013 | 실행 계약, 계획 Decision/OQ owner                                          | 중요한 제약 변경 / 승인된 통상 작업                                                 | 공통 decision rights와 짧은 협의                                                                   | 과잉 질문 또는 중요한 선택 누락                                                                             |
| DA-014 | ContextPack registry, domain authoring guides                              | 근거가 요구하는 관점 / 단순 lookup                                                  | model-mediated consultation; mapper 유지                                                           | 문서 과잉 또는 관점 누락                                                                                    |
| DA-015 | delegation, QA, current runtime 제약                                       | 지정된 독립 사실 확인 / offload·초기 QA 설득                                        | 중앙 authority와 제한된 peer 정보 교환                                                             | 실제 병목·오염·권한 위반                                                                                    |
| DA-016 | Repository context/dispatch consumer와 QA evidence                         | 공급 context·criterion gap / advice를 실제 실행으로 간주 금지                       | 기존 dispatch 보완·single primary·acceptance-bound QA                                              | host 변화 또는 반복 품질 gap·유효한 비용 관측                                                               |
| DA-017 | Scoped native task/oracle·독립 QA와 registry/admission 회귀                | 검증된 profile/role의 승인된 bounded task / 미검증 역할·위험·영구 grant             | 기존 schema로 local cohort GO·fresh admission·철회/rollback handoff                                | superseded by DA-018                                                                                        |
| DA-018 | 공식 role effort 우선순위, 역할·profile·routing 회귀                       | Pass 2 bounded 배정·candidate admission / Parent·reviewer model·Claude 역할         | 역할 열 개 effort pin, profile model, route `profileId`, recovery 삭제                             | 6.1 Sol 품질 canary, host 지원 변화. 재시도는 DA-019                                                        |
| DA-019 | Claude 상향 사다리·공통 Recovery ceiling, recovery 회귀                    | 재시도 가능 실패 / non-retryable·성공 뒤 재시도·Claude adapter                      | 계산한 `retryRoute`, 재시도 child 대조·dispatch, `--retry`                                         | 사다리 재시도 반복 실패·비용, 공통 상한 변경                                                                |
| DA-020 | Claude 등록·정산 lifecycle, 공식 hook 범위, 재개 관측                      | 위임 child spawn·수락·후속 / hook 부재·full access·Claude adapter                   | 등록 봉인 hook deny, `codex:accept`, 수락 결속·재개 거절                                           | hook 범위·trust 변화, 등록 우회·재개 시도 관측                                                              |
| DA-021 | Claude file guard, 공식 hook matcher·실패 동작, code mode 발화 관측        | writer 실행 중 Parent `apply_patch` / Bash·child 쓰기·writer 없음·Claude adapter    | `apply_patch` group·writer 기간 deny·`codex:release`·`fork_turns` none                             | superseded by DA-023                                                                                        |
| DA-022 | Claude 사전 고정 추출 cohort 8 task × 2 경로, 독립 QA                      | 고정 입력 단일 추출 kind `extract` / `read`·구현·리뷰·Codex adapter                 | routine 표 Haiku 행 `관측`·관측 버전 범위·skill 표·profile 문장·contract test, 정책·사다리 불변    | ID·alias 해석·effort·profile·사다리 변경, 추출 밖 확장, oracle 불일치·결속 재시도 관측, 시간·비용 비교 자료 |
| DA-023 | 구현 위임 쓴 기록, writer 기간 guard·리뷰 분기 유지 비용                   | 구현·디버깅·test 위임 요청 / 읽기 위임·독립 리뷰·`writeOwnership` 필드              | Claude `build` 거부·역할 넷, Codex `lead-task-kind`·역할 일곱, writer lease·Parent 쓰기 guard 삭제 | 구현 위임의 반복 필요, hook 범위·trust 변화                                                                 |
| DA-024 | researcher 짝 리뷰 비용·`kind-role` 거부 관찰, 인용 대조 결정성            | 쓰기 범위 빈 researcher 조사 / explorer·`required:true`·쓰기 task·Codex 수락        | researcher `extract`·QA 생략·medium 상한, 정산 인용 대조 gate, `release --not-dispatched`          | researcher 도구 변경, 대조 거짓 양성·누락, evidence 오옮김, Codex 수락 gate 필요                            |
| DA-025 | explorer 거부 2건의 문장만 바꾼 재등록, 거부가 바꾼 것은 기록뿐            | 쓰기 범위 빈 explorer·researcher 등록 / reviewer·쓰기 task·intake 분류·Codex        | 읽기 위임 위험 비교 생략, prepare·task 기록 `requestRisk`, policy revision                         | `belowIntake:true` 결과 오옮김, reviewer 위험 trigger 판정 입력, 읽기 역할 도구·권한 변경                   |
| DA-026 | 공식 Codex 단가·능력 대조, Owner 예외 채택, 정답 있는 리뷰 packet          | Codex 읽기·리뷰 model·child 기본값 / 역할 effort·`astra-fallback`·Parent·Claude     | 읽기·`review` profile model·policy revision, hook 정책 사본, config 기본값 삭제                    | 6.2 Sol 반복 품질 실패, reviewer 누락 결함, 읽지 못한 입력 미보고, host 지원 변화                           |
| DA-027 | intake Owner 8.8 낱말 판정 기록만, reviewer `risk-downgrade` 관측(S141 K3) | 쓰기 범위 빈 reviewer 등록 / 쓰기 범위 task·envelope 위험 값 무효·intake 분류·Codex | reviewer 위험 비교 생략, policy revision, 분류 sweep digest                                        | `belowIntake:true` reviewer의 놓친 결함, reviewer 위험 trigger 판정 입력, reviewer 쓰기 범위                |
