# Claude native model profiles

[Claude Code adapter](./claude-code.md)의 reference입니다. 진입 절차와 routine 운영은 그 문서를 먼저 읽습니다.

## Finite native-subagent model candidates

[Claude model policy](../../../../scripts/agents/claude/model-policy.mjs)는 공통 risk/complexity·task authority를 소비합니다.
Lead가 현재 facts를 근거로 선택하며 role 이름·토큰 잔량만으로 자동 결정하지 않습니다.

| Task profile         | 요청 family alias | 조건                                      |
| -------------------- | ----------------- | ----------------------------------------- |
| `bounded-extraction` | `haiku`           | 낮은 위험·고정 입력·단일 추출·명시 oracle |
| `bounded-standard`   | `sonnet`          | bounded extract/read·scope·검증·독립 QA   |
| `complex-critical`   | `opus`            | 복잡/고위험 또는 독립 review              |

이는 finite 후보이지 가용성·동등 품질·routine admission 보장이 아닙니다. `selectedBy/approvedBy` 문자열과 caller가
공급한 runtime report는 인증된 host grant가 아닙니다. 현재 static descriptor는 `dispatchAllowed:false`, `applied:false`,
`runtimeQualification:not-run`입니다. Source/config/scope/expiry·writer 충돌·missing/child-chosen/free-form 모델 요청·
unknown runtime은 거부합니다. 실제로 쓴 모델이 요청과 다른 것은 거부하지 않고 [남깁니다](#결과와-observation-경계). Source가 바뀌면 이전 binding을 재사용하지 않습니다.

### 분류 field 값과 profile 입장 조건

등록 spec의 task 분류 field 다섯의 허용 값과 뜻입니다. 허용 값의 원본은 [model policy](../../../../scripts/agents/claude/model-policy.mjs)의
`CLAUDE_TASK_CLASSIFICATION`이고 `validateTask`가 그 밖 값을 `invalid-input`으로 거부합니다. `prepare`와 등록은 허용 밖 값에
field 이름·준 값(앞 60자)·허용 값을, `childValue`에는 field 이름과 1~300자 규칙을 입력 사유(`invalid-value:<field>`)로 냅니다.

| Field         | 허용 값                   | 뜻                                                                                                     |
| ------------- | ------------------------- | ------------------------------------------------------------------------------------------------------ |
| `kind`        | `extract`·`read`·`review` | 일 종류. 고정 입력 추출, 저장소·공식 근거 읽기, 독립 review                                            |
| `impactRisk`  | `low`·`medium`·`high`     | 결과가 틀렸을 때의 영향                                                                                |
| `complexity`  | `bounded`·`complex`       | 범위가 정해진 일인가, 여러 단계 판단이 드는 일인가                                                     |
| `uncertainty` | `resolved`·`uncertain`    | 결과 사실의 불확실성이 아니라 task 정의(범위·acceptance·oracle)가 정해졌는가                           |
| `childValue`  | 1~300자 글                | child가 Parent에 더하는 값(`independent-read`·`independent-research` 등). `none`은 모든 profile이 거부 |

Profile별 입장 조건입니다. 열 값의 원본은 model policy의 profile 정의(`listClaudeSubagentProfiles`)와 판정이고, test가 이 표를 code
상수·profile 정의·판정 출력과 대조합니다.

| Profile              | `kind`                    | `impactRisk`          | `complexity`        | `uncertainty`          | 역할                                                 | 입장 신호                                                                                                                                                                 |
| -------------------- | ------------------------- | --------------------- | ------------------- | ---------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bounded-extraction` | `extract`                 | `low`                 | `bounded`           | `resolved`             | `knu_explorer_xhigh`                                 | 없음                                                                                                                                                                      |
| `bounded-standard`   | `extract`·`read`          | `low`·`medium`        | `bounded`           | `resolved`             | `knu_explorer`·`knu_explorer_xhigh`·`knu_researcher` | 없음                                                                                                                                                                      |
| `complex-critical`   | `extract`·`read`·`review` | `low`·`medium`·`high` | `bounded`·`complex` | `resolved`·`uncertain` | `knu_explorer`·`knu_researcher`·`knu_reviewer`       | `impactRisk` `high`·`complexity` `complex`·`uncertainty` `uncertain` 가운데 하나. 독립 review(`kind` `review`·`role` `knu_reviewer`)와 결속 1단계 재시도는 신호 없이 받음 |

- 열을 벗어나면 profile 사유는 `kind`·`impact-risk`·`complexity`·`uncertainty`·`role`이고, 입장 신호가 없으면 `critical-signal`입니다.
  `knu_explorer_xhigh`는 `bounded-standard`에서 `bounded-extraction`의 결속 1단계 재시도로만 받고(그 밖은 `effort-tier`), kind와 역할의
  짝(`extract`는 explorer 둘·researcher, `read`는 `knu_explorer`·`knu_researcher`, `review`는 `knu_reviewer`)이 어긋나면 `kind-role`,
  `childValue`가 `none`이면 `child-value`입니다.
- 등록이 이 사유로 거부되면 `kind-role` 밖의 사유마다 한 줄로 고른 profile이 받는 값과 그 값을 받는 다른 profile을 안내하고,
  `uncertainty` 안내는 위 뜻 한 줄을 함께 냅니다. `kind-role`과 분류 field 밖 사유(`invalid-input`·`unknown-profile`·`tools`·
  `required-facts`·`independence`·`known-gaps`·`read-only`와 envelope 사유)는 사유마다 원인 field, 받는 값, 다음 행동을 한 줄
  (`profile <사유>: field …; takes …; next: …`)로 안내합니다. 안내 문장은 model policy 판정과 그 조건표에서 계산하며 사유 code와 판정은 바꾸지 않습니다.
- Task 정의가 정해지지 않았거나(`uncertain`) `high`·`complex`면 `complex-critical`(Opus)이고, routine 위임의 값 preset은
  [knu-delegate skill](../../../../.claude/skills/knu-delegate/SKILL.md) routine 표가 둡니다.

### 역할 effort와 effort 변형

Effort는 역할 파일의 `effort`가 정하고 Parent 세션 effort를 상속하지 않습니다([subagent 설정](https://code.claude.com/docs/en/sub-agents)).
Agent 호출에는 effort 입력이 없으므로 같은 책임의 effort 변형은 별도 역할로 둡니다.

| 역할                 | Effort  | 쓰는 곳                                                                |
| -------------------- | ------- | ---------------------------------------------------------------------- |
| `knu_explorer`       | `high`  | 고정 입력 추출·repository 읽기(`bounded-standard` Sonnet)              |
| `knu_explorer_xhigh` | `xhigh` | 고정 입력 추출(`bounded-extraction` Haiku)과 그 1단계 재시도(Sonnet)만 |
| `knu_researcher`     | `high`  | 공식 근거 조사                                                         |
| `knu_reviewer`       | `xhigh` | 독립 review(`complex-critical` Opus)                                   |

모든 KNU 역할은 읽기 전용이고 구현 일 종류(kind `build`)는 받지 않습니다(`implementation-retired`). `bounded-extraction`은
`knu_explorer_xhigh`만 받고(`knu_explorer`는 `role`), 그 역할은
`bounded-extraction`과 거기서 결속한 1단계 재시도 밖에서 같은 `effort-tier`로, kind `extract` 밖에서 `kind-role`로 거부합니다. 등록은 역할 effort를 기대값으로 기록하고, `settle`·`complete`가 관측할 때마다 child
transcript의 assistant 행 `effort`와 대조합니다. SubagentStop의 `effort.level`은 child 값과 세션 값을 구별하지 못한
관측(CLI 2.1.286)이 있어 쓰지 않습니다. Routine 추출은 `bounded-extraction`(Haiku xhigh)과 `bounded-standard`(Sonnet high)
두 행이고, Haiku 행의 채택 근거는 사전 고정 cohort의 live 관측(CLI 2.1.306)입니다([DA-022](../agentic-architecture-decisions.md#claude-extraction-routine)).
"대체됨(등록 거부)" 행은 과거 조합(`knu_explorer`·Haiku 4.5)의 기록입니다.
Effort 대조는 child가 실제로 쓴 모델마다 합니다. [Model policy](../../../../scripts/agents/claude/model-policy.mjs)의 역할 표
`CLAUDE_ROLE_MODELS`에 있는 ID로 돈 행은, 다른 역할에 적힌 ID여도 역할 effort와 다르거나 기록이 없으면 정산을 거부합니다. 역할 표에
없는 ID로 돈 행은 거부하지 않고 그 모델과 관측한 effort를 `effortDiffers`로 남깁니다. 정확한 판으로 등록한 task(`exactModel: true`)는
모든 행을 거부로 대조합니다. 능력표 `CLAUDE_MODEL_CAPABILITIES`가 effort 미지원으로 둔 ID의 행은 대조하지 않습니다. Child 기록이
끝내 없거나 다른 child의 것이면 모델과 상관없이 거부합니다.

공개하는 한계:

- Intake가 보안·인증·migration·삭제·배포 같은 keyword로 요청 risk를 `high`로 정해도 쓰기 범위가 빈 explorer·researcher의
  `read`·`extract`는 Lead가 선언한 impact로 profile·모델·독립 QA가 정해지고, 요청 risk는 prepare 결과와 task 기록의 `requestRisk`에만
  남습니다([DA-025](../agentic-architecture-decisions.md#read-delegation-risk-record)). 선언 `low` 추출은 독립 QA도 면제되므로 그 결과를
  plan·PR evidence로 옮기는 산출물은 지금처럼 독립 리뷰를 받습니다. `high`를 적어 `complex-critical`(Opus)을 고르는 것은 Lead의
  선택이고 역할 effort는 그대로입니다([공식 근거 조사](./claude-code.md#routine-operation)). 쓰기 범위가 빈 `knu_reviewer`(kind `review`)도
  선언 impact로 등록되고 요청 risk는 `requestRisk`에 남습니다([DA-027](../agentic-architecture-decisions.md#reviewer-risk-record)). 쓰기 범위가
  있는 task는 impact를 요청 risk 아래로 둘 수 없습니다(`risk-downgrade`). Codex는 위험 비교 없이 lane `impactRisk`가 없을 때만 envelope
  위험을 씁니다. 이 차이는 Owner의 성능 우선 결정(2026-10-01)으로 받아들입니다.
- 공식 권장은 xhigh를 측정된 향상이 있을 때 쓰는 것입니다. Reviewer의 xhigh는 같은 결정으로 측정 전에 채택했고 high 대비
  향상은 측정하지 않았습니다. 추출 역할 `knu_explorer_xhigh`의 xhigh는 Codex 추출 역할과 같은 형태로
  둔 Owner 결정(2026-10-12)이고 역시 high 대비 향상은 측정하지 않았습니다.
- 세션 effort가 high인 세션에서 `knu_explorer_xhigh`의 Haiku 5.5 child는 xhigh로 관측돼(CLI 2.1.306, 고정 cohort 8 task)
  역할 effort 적용과 세션 상속이 구별됐습니다. 그 추출의 1단계 재시도(`bounded-standard`·Sonnet xhigh)는 live 관측이 없어 첫
  결속 재시도가 그 조합의 첫 관측입니다.
- Foreground 완료의 child transcript 위치(부모 transcript 옆 `<session>/subagents/`)는 background child에서만 관측했습니다.
  위치가 다르면 foreground task는 수명이 끝난 뒤 `effort-unobserved`로 거부되며, 통과로 남지 않습니다.
- 역할 effort를 덮어쓰는 설정(effort 환경변수·상한)이 있으면 관측이 `effort-mismatch`(역할 표에 없는 모델이면 표시 `effortDiffers`)로 드러납니다.

### Recovery 상향 사다리

[Recovery](./claude-code.md#recovery)의 결속 재시도가 오를 수 있는 단계입니다. 공통 원천은
[Recovery ceiling](../orchestration.md#recovery-ceiling) 하나입니다. 공통 원칙은 다른 접근의 구체를 host adapter에 맡기고,
이 표가 Claude의 구체입니다.

| 단계 | 1차 profile·역할·모델·effort                          | 재시도 profile·역할·모델·effort                      | Kind              |
| ---- | ----------------------------------------------------- | ---------------------------------------------------- | ----------------- |
| 0    | 1차 task와 같음                                       | 1차 task와 같음                                      | 1차 task의 kind   |
| 1    | `bounded-extraction`·`knu_explorer_xhigh`·Haiku xhigh | `bounded-standard`·`knu_explorer_xhigh`·Sonnet xhigh | `extract`         |
| 1    | `bounded-standard`·`knu_explorer`·Sonnet high         | `complex-critical`·`knu_explorer`·Opus high          | `extract`, `read` |
| 1    | `bounded-standard`·`knu_researcher`·Sonnet high       | `complex-critical`·`knu_researcher`·Opus high        | `extract`, `read` |

- `result-error`와 `omission`은 다음 단계 하나로 오릅니다. `context-missing`은 단계 0이며 prompt에만 context를 보탭니다.
- Kind는 1차 task와 같아야 합니다. 표 밖의 이동은 단계가 아니며 `recovery-step`으로 거부됩니다.
- 단계 1만 `complex-critical`의 critical signal 요구를 면제합니다. 1차 task의 사실을 그대로 두기 때문입니다.
- 단계 0은 1차 profile의 조건을 그대로 따릅니다. `knu_reviewer`는 단계 0만 받습니다. `bounded-standard`의 `knu_explorer_xhigh`는
  결속 재시도로만 생기므로 더 오르지 않습니다(재시도의 재시도 없음).

Claude에서만 쓰는 해석은 다음과 같습니다.

- `knu_explorer_xhigh`는 `knu_explorer`의 effort 변형이고 추출에만 씁니다. Agent 호출에 effort 입력이 없어 별도 역할로
  두었을 뿐입니다.
- `result-error`와 `omission`은 원인과 무관하게 다음 단계로 오릅니다. Sonnet high 역할에는 effort 변형이 없고(Sonnet xhigh는
  추출 재시도의 `knu_explorer_xhigh`뿐입니다) Opus에는 위 모델이 없기 때문입니다. 추출 재시도는 역할·effort를 그대로 두고
  model만 Haiku에서 Sonnet으로 올립니다. 이 선택은 Owner의 성능 우선 결정입니다.
- 공통 원천은 `orchestration.md`뿐입니다. `request-intake/orchestration-recovery.md`는 Codex reference이며 Claude 규칙의
  근거로 인용하지 않습니다.

### Frontmatter 필드 처분

KNU 역할 파일은 `name`·`description`·`tools`·`effort`를 쓰고, 읽기 역할 넷(`knu_reviewer`·`knu_researcher`·`knu_explorer`·
`knu_explorer_xhigh`)은 Grep·Glob read 경계 `hooks`를, `knu_reviewer`는 `model`을 더 씁니다. 공식 필드 목록(확인일은 아래 줄)의 처분은 다음과 같고,
`scripts/ci/agents/common/agent-native-adapter-contract.test.mjs`가 이 목록을 복사본으로 고정합니다. 공식 필드가 늘면 이 표를 갱신합니다.

- 마지막 확인일: 2026-10-01(Claude Code 공식 subagent 필드 목록).
- 다시 볼 때: Claude Code 버전을 올릴 때, 공식 subagent 필드 문서가 바뀔 때, 그리고
  [날짜 snapshot 재확인](../../../README.md#날짜-snapshot-재확인)의 월 1회 점검 때.

| 필드              | 처분 | 근거                                                       |
| ----------------- | ---- | ---------------------------------------------------------- |
| `name`            | 채택 | 필수                                                       |
| `description`     | 채택 | 필수                                                       |
| `tools`           | 채택 | 역할 도구 경계, 등록이 task 도구와 대조                    |
| `effort`          | 채택 | 세션 effort 상속 차단, 관측 대조의 기대값                  |
| `model`           | 채택 | `knu_reviewer`만 전체 ID. 다른 역할은 호출 alias로 고름    |
| `disallowedTools` | 기각 | `tools` allowlist로 충분                                   |
| `maxTurns`        | 기각 | 부분 결과를 완료로 혼동할 위험, 수명은 registry가 묶음     |
| `skills`          | 기각 | KNU skill은 Parent 절차                                    |
| `permissionMode`  | 기각 | 권한 설정을 바꾸지 않음                                    |
| `isolation`       | 기각 | 읽기 전용 역할이 현재 working tree를 읽음                  |
| `memory`          | 기각 | memory는 source of truth가 아님                            |
| `background`      | 기각 | 호출 방식은 Parent가 정함                                  |
| `hooks`           | 채택 | 읽기 역할 넷의 Grep·Glob read 경계 hook(PreToolUse)        |
| `mcpServers`      | 기각 | project 설정이 소유                                        |
| `omitClaudeMd`    | 기각 | child도 `AGENTS.md`를 따름                                 |
| `color`           | 기각 | 해당 없음                                                  |
| `initialPrompt`   | 기각 | 등록 prompt는 invocation으로 전달(짧은 입력이면 hook 주입) |
| `experimental`    | 기각 | 해당 없음                                                  |

### 요청·차단·관측의 세 경계

1. **요청 선택:** 명시 task profile/binding으로 어떤 모델을 요청했는지 결정합니다.
2. **호출 전 차단:** 실제 host가 등록과 다른 모델 요청(등록에 있는 모델의 누락 포함)을 막았는지 별도로 입증합니다.
3. **호출 후 관측:** 해석된 시작 모델·실행 중 변경·완료와 같은 run의 결과를 연결합니다.

모든 오류 시 실행 자체를 막는 native strict admission은 일반 auto에서 보장하지 않습니다. 정상 hook의 deny 성공만으로
startup failure/crash/malformed output/timeout 때도 차단된다고 주장하지 않습니다. Command hook 실패는 일반 permission
판정으로 진행될 수 있습니다. 이것이 모든 default-deny 조합의 허용을 의미하지는 않습니다. 다만 `ask:Agent`와 `dontAsk`에
PreToolUse allow를 더하는 조합은 matching ask가 남아 정상 허용 경로도 입증되지 않습니다. 제한 시간을 넘긴 hook은 다릅니다. Code
Mode에서 script가 부른 호출이면 hook 항목의 `onFailure`에 따라 그 호출이 거부됩니다([운영 보장과 제한](./claude-native-registry.md#운영-보장과-제한)).
역할 이름을 지정한 `Agent(<role>)` ask 규칙과 PermissionRequest hook으로 hook 장애를 사람 승인으로 넘기는 구성도 일반 auto의
gate로 사용하지 않습니다. 공식 문서는 explicit ask 규칙이 auto에서도 prompt를 띄운다고 설명하지만, CLI 2.1.283 새 auto 세션
(owner Home 설정과 third-party plugin 로드)에서 project `Agent(knu_explorer)` ask 규칙은 승인 prompt와 PermissionRequest 이벤트
없이 child를 시작했습니다. 이 관측은 문서화된 ask 동작과 다르므로 문서만으로 gate를 주장하지 않습니다. Bare `Agent` ask, 다른 mode,
Home·plugin이 없는 조합은 이 관측으로 판정하지 않습니다. 따라서 일반 auto에서 hook 장애 시 남는 보장은 완료 판정 거부입니다
([hook 장애 troubleshooting](../../troubleshooting/tooling/claude-native-hook-failure-and-completion-refusal.md)).
[Permission과 hooks](https://code.claude.com/docs/en/permissions#extend-permissions-with-hooks),
[hook 실패 처리](https://code.claude.com/docs/en/hooks)를 확인합니다.

공식 parameter rule의 `Agent(model:opus)`는 literal 입력 비교이며 model 누락은 그 값 규칙에 매치되지 않습니다.
이를 task별 정확한 하나의 모델·provider-effective identity 강제로 과장하지 않습니다. Native invocation → frontmatter →
env default → parent 우선순위 외에도 FORCE override·managed 허용 모델 대체가 있습니다. Managed exact allowlist 역시
허용 집합 제한과 개별 task 선택은 별개입니다. [Model 설정](https://code.claude.com/docs/en/model-config)과
[env 규칙](https://code.claude.com/docs/en/env-vars)을 현재 설치 버전에서 확인합니다.

### 결과와 observation 경계

기록 원칙은 [Execution evidence](../qa.md#execution-evidence)를 따릅니다. 요청한 모델과 실제로 쓴 모델이 다르면 그대로 남깁니다. 다르다는
이유만으로 결과를 거부하지 않고, 정확한 판으로 등록한 task만 거부합니다. 모델 값이 없거나 글자가 아니거나 host 표시(`<synthetic>`)뿐이면
모두 거부합니다.

모델 판을 적는 `expectedResolvedModel`은 선택입니다. 그 판의 결과만 쓸 수 있는 측정(평가·재채점)은 `exactModel: true`를 더하고, 그때는
다른 모델이 하나라도 있으면 결과가 무효입니다. 하위 agent 모델을 강제한 환경(`CLAUDE_CODE_SUBAGENT_MODEL_FORCE`)도 같은 규칙이라, 정확한
판과 다를 때만 호출을 거부합니다. 안전 분류기에 걸린 child 요청은 다른 모델로 다시 돌 수 있습니다
([Model 설정](https://code.claude.com/docs/en/model-config), 저장소 관측 없음).

`knu_reviewer`를 등록한 호출에는 `model`이 없어 역할 정의의 ID로 돌고, 적은 판이 그 ID와 다를 때만 그 계열의 별칭이 들어갑니다.

기록의 `modelUse`는 해석된 모델 `resolvedModel`, 쓴 모델 모두 `modelsUsed`(처음 나온 차례), 등록 때 판을 적었으면 `requestedModel`과,
해당할 때만 붙는 표시입니다.

| 표시                   | 뜻                                                                                    |
| ---------------------- | ------------------------------------------------------------------------------------- |
| `notUpgraded`          | Reviewer가 쓴 모델 가운데 Opus 계열이 아닌 것이 있음(상향 리뷰가 아님)                |
| `differsFromRequested` | 적은 판과 다른 모델을 씀                                                              |
| `unknownModel`         | 능력표에 없는 모델 ID. 정산이 능력표에 더하라는 경고를 냄                             |
| `effortDiffers`        | 역할 표에 없는 모델의 effort가 역할 effort와 다르거나 기록되지 않음(모델과 관측한 값) |

기록마다 그것을 쓰는 때에 아는 값을 적습니다. `launch.json`과 시작 안내는 시작 때 해석된 모델과 앞의 표시 셋, `completion.json`은 완료
때 아는 모델과 앞의 표시 셋입니다. 정산 출력과 마지막 기록(리뷰는 닫힘 기록, packet이 없는 task는 `accepted.json`)은 child 기록에서 읽은
모델 모두와 표시 넷입니다.

Reviewer가 결과에 스스로 적은 모델은 native subject reviewer의 완료에서만 관측과 대조합니다. 다르면 관측값을 쓰고 경고를 냅니다(정확한
판이면 거부). Parent reviewer의 결과 파일은 reviewer가 적은 그대로 두므로, 실제 모델은 정산 출력과 닫힘 기록의 `modelUse`에서 읽습니다.

Agent PostToolUse의 `resolvedModel`은 시작 또는 background 전환 시점 모델이고 `modelsUsed`는 변경 관측입니다.
Parent modelUsage나 응답 문장을 child model 입증으로 사용하지 않습니다.

같은 tool ID라도 다른 parent/session/run/source/config/binding의 record를 합치지 않습니다. Child session ID가 parent와
다를 수 있으므로 단순 ID 동일성도 올바른 관계 검사의 대체물이 아닙니다. 누락·중복·역순·취소·불명확 provenance는 gap으로
남깁니다. 임의 JSON receipt를 actual host observation으로 취급하지 않습니다.
[qualification matrix](../../../../scripts/ci/agents/claude/fixtures/claude-subagent-model-qualification-matrix.json)는 test scenario이지
현재 세션의 PASS 증거가 아닙니다.
