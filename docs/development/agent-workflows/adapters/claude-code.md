# Claude Code project adapter

공통 책임은 [실행 계약](../agent-execution-contract.md), [orchestration](../orchestration.md),
[QA](../qa.md), [위임 계약](../request-intake/delegation.md)이 소유합니다. 이 문서는 Claude의 실행 접점만
연결하며 Codex의 모델·effort·상한·runtime 규칙을 복사하지 않습니다.

## Loading and scope

`CLAUDE.md` 진입, preflight snapshot과 workflow entry 진단의 세부는 [Workflow entry](./claude-workflow-entry.md)에 있습니다.

## 구조

Claude 실행 접점은 다섯 층입니다. 각 층은 다른 층의 보장을 대신하지 않습니다.

- `CLAUDE.md`: 항상 참인 저장소 규칙과 진입점입니다. `@AGENTS.md`를 import하고 이 문서로 연결합니다.
- Skills: 절차입니다. `/knu-delegate`·`/knu-review`·`/knu-settle`이 helper 호출 순서를 안내하며 권한을 부여하지 않습니다.
- Subagents: 역할과 도구입니다. `.claude/agents/knu_*.md`가 역할별 도구를 정합니다.
- Hooks: 관측·prompt 주입·file guard·편집 시점 센서입니다. Hook 부재·crash 시 실행 자체의 fail-closed를 보장하지 않습니다. KNU hook
  오류가 호출을 막는 경우는 이벤트마다 다르며([Native registry](./claude-native-registry.md)), 남는 보장은 완료 판정 거부입니다.
  센서(PostToolUse `Edit|Write`·Stop의 `--hook --sensor`)는 막지 않는 피드백이고 `KNU_EDIT_SENSORS=0`이 끕니다
  ([센서 동작](../review-criteria/README.md#센서-동작)).
- Permissions: settings의 permission `deny` 규칙에 맞는 호출은 확인 없이 막힙니다(hard deny). 규칙은 명령 텍스트 일치일
  뿐 보안 경계가 아닙니다. `ask` 규칙은 확인 단계이며 gate로 쓰지 않습니다. auto에서 `Agent(<role>)` ask 규칙이 prompt
  없이 child를 시작한 관측이 있습니다([Model profiles](./claude-model-profiles.md)). 추적되는 `.claude/settings.json`에는
  permission 규칙을 두지 않습니다.
- Auto mode classifier: 판정은 누락될 수 있어 보장이 아닙니다. 대응은
  [classifier 판정 없음](../../troubleshooting/tooling/claude-auto-classifier-no-verdict.md)을 따릅니다. autoMode의
  `hard_deny` 범주는 위 Permissions의 hard deny와 다릅니다.

## Reference 문서

Routine 순서는 이 문서에 있습니다. Preflight·workflow entry 진단 세부를 포함한 다음 세부는 필요할 때만 읽습니다.

- [Workflow entry](./claude-workflow-entry.md): `CLAUDE.md` 진입, `claude:preflight` snapshot과 `claude:workflow` 진단,
  native 진단 경계입니다. Preflight·workflow 출력을 해석할 때 읽습니다.
- [Native registry](./claude-native-registry.md): 일반 auto 세션의 등록·hook·관측 단계, 운영 보장과 제한, 프로젝트 역할과
  실제 권한입니다. 등록·정산 단계의 원문이나 hook 동작을 확인할 때 읽습니다.
- [Same-host review](./claude-same-host-review.md): 같은 host 독립 reviewer의 registry·packet·정산 규칙입니다.
  `/knu-review` 경로의 세부를 확인할 때 읽습니다.
- [Model profiles](./claude-model-profiles.md): task profile 표, 요청·차단·관측의 경계, 결과 observation 경계입니다.
  모델·profile을 고를 때 읽습니다.
- [Qualification](./claude-qualification.md): cross-host direct CLI reviewer의 정적 경계와 fresh-host qualification입니다.
  Bridge나 qualification을 다룰 때 읽습니다.

## Routine operation

새 세션의 일상 순서입니다. 작은 작업은 Lead가 직접 처리하고, 분리 가능한 bounded 작업만 KNU 역할에 위임합니다.

3~6단계는 프로젝트 skill `/knu-delegate`·`/knu-review`·`/knu-settle`(`.claude/skills/`)이 명령 형식과 순서를 안내합니다. Skill은
spec의 `sessionId`와 `review --session`에 현재 session ID(`${CLAUDE_SESSION_ID}`)를 넣고 기존 helper만 호출하며, 권한을 부여하지
않습니다(`allowed-tools` 없음). 규칙의 원본은 이 문서·reference 문서와 등록 거부 troubleshooting 문서입니다.

1. `node scripts/htyc.mjs claude:preflight -- --mode fresh`로 branch·HEAD·working tree와 계획 상태를 확인합니다.
2. `node scripts/htyc.mjs claude:workflow -- --mode fresh --request '<요청>'`으로 공통 intake 분류와 읽을 문서를 확인합니다.
3. 위임할 때만 Lead가 역할·profile·선택 근거·범위·acceptance를 정해 `node scripts/htyc.mjs claude:native prepare --spec <JSON file>`로 등록합니다.
4. 반환된 전체 `invocation`(`subagent_type`·`description`·`prompt`와, 들어 있으면 `model`) 그대로 Agent를 호출하는 것이 기본 경로입니다. 역할 정의에 모델을 적은 reviewer는 판을 따로 적어 등록할 때만 `model`이 있습니다(아래 모델 문단). 짧은 `agentInput`도 출력에 남지만 기본 경로가 아닙니다([registry 4단계](./claude-native-registry.md#일반-interactive-auto-세션)). 정산 전에는 [Parent도 tracked·비ignored 파일을 수정하지 않습니다](./claude-native-registry.md#일반-interactive-auto-세션). Reviewer는 `review` 생성부터 연결 builder 완료까지 리뷰 입력인 ignored 경로도 수정하지 않습니다.
5. Background child는 완료 알림(`task-notification completed`)을 받은 **다음** `settle --task <taskId>`로 관측을 정산합니다.
   Foreground 호출은 PostToolUse가 완료를 기록하므로 알림을 기다리지 않습니다. 알림 전 정산은
   거부되므로 알림을 받기 전에는 같은 turn에서 정산을 반복 시도하지 않습니다. 이어서 `settle --judgment`로 판정합니다.
   판정 입력은 첫 `settle`이 만든 `judgment-template.json`을 채워 씁니다(`settle --judgment <그 파일>`).
   Background child의 hand-back 메시지가 알림보다 먼저 와도 완료 관측이 아니므로 알림 뒤에 정산합니다. hand-back을 받은 turn은 text로
   끝내지 않고 finding 재현 같은 tool 작업으로 이어 가며, 알림이 그 turn에 오면 바로 정산합니다
   ([hand-back 뒤 알림](../../troubleshooting/tooling/claude-native-completion-observation-missing.md#hand-back-뒤-완료-알림이-오지-않음)). 알림 도착에 맞춰 발화하는 hook이 공식 문서에 없어 이 순서는 자동화하지 않습니다(추론).
6. 독립 QA가 필요하면 `node scripts/htyc.mjs claude:native review`로 packet을 만들고 reviewer를 같은 방식으로 등록·호출·정산합니다.
   Parent가 직접 작성한 변경은 `parent-adjudication`으로 판정합니다([Same-host independent review](./claude-same-host-review.md#same-host-independent-review)).

Auto mode 판정이 누락되면 [classifier no verdict 대응](../../troubleshooting/tooling/claude-auto-classifier-no-verdict.md)의
재시도·Owner 직접 실행 경로를 따릅니다.

채택·철회 원칙은 [Routine adoption](../orchestration.md#routine-adoption)을 따릅니다. 역할 파일이나 `.claude/settings.json`을 바꾸면
[Configuration changes](../agent-execution-contract.md#configuration-changes)에 따라 새 세션에서 바뀐 항목을 관측한 뒤 위임합니다.
역할·도구는 새 세션이 보고하는 agent 목록, hook은 새 세션의 hook 기록으로 위임 전에 확인합니다. 모델은 첫 위임의 정산 출력
`modelUse`(실제로 쓴 모델)로 확인합니다. 권한 규칙처럼 이 기록에 나타나지 않는 변경은 실제 허용·거절을 관측하기 전까지 적용됐다고
보지 않습니다.

Routine 위임 대상은 live 관측(CLI 판은 아래 표, owner Home·third-party plugin 로드)이 있는 역할×profile 조합뿐입니다. 관측은 해당 조합이
동작했다는 증거이지 가용성·품질 보장이 아닙니다. Q 행은 live 증거가 생길 때까지 routine으로 쓰지 않습니다.
Live 증거는 필요조건일 뿐이며, Q 행을 routine으로 바꾸는 것은 이 표를 갱신하는 별도 채택 결정입니다.
`Q(관측 <버전>, 채택 대기)`는 live 관측은 있지만 채택 결정 전인 Q 행입니다.

Alias는 Agent 호출의 요청값이고 실제 모델은 Claude Code가 호출 시점에 정합니다. 같은 family의 Parent면 Parent의 exact 모델로
해석되므로 Parent 모델과 CLI 버전에 따라 달라질 수 있습니다([Model 설정](https://code.claude.com/docs/en/model-config)).
안전 분류기에 걸린 child 요청은 다른 모델로 다시 돌 수 있습니다(같은 문서, 저장소 관측 없음).
`knu_reviewer`만 역할 정의에 전체 모델 ID를 적고 등록한 호출에 `model`을 넣지 않으므로, 본 세션 모델을 따라 내려가지 않고 그 ID로
돕니다.

모델이 요청과 달라도 시작과 정산을 막지 않고, 실제로 쓴 모델과 표시를 기록에 남깁니다
([결과와 observation 경계](./claude-model-profiles.md#결과와-observation-경계)). 판을 적는 `expectedResolvedModel`은 선택입니다. 그 판의
결과만 쓸 수 있는 측정(평가·재채점)은 `exactModel: true`를 더하고, 그때는 다른 모델이 하나라도 있으면 결과가 무효입니다. 하위 agent
모델을 강제한 환경(`CLAUDE_CODE_SUBAGENT_MODEL_FORCE`)도 같은 규칙이라, 정확한 판과 다를 때만 호출을 거부합니다.

아래 표의 역할·profile·모델 ID·CLI 판은 [model policy](../../../../scripts/agents/claude/model-policy.mjs)의 `CLAUDE_ROLE_MODELS`와 같아야
하고 test가 대조합니다. 정산은 쓴 모델이 표의 ID와 다르면 경고(`modelWarnings`)를 냅니다. 거부가 아니라 표를 고칠지 정하라는
알림입니다. 아래 관측 ID 밖의 exact 모델로 해석되는
조합은 관측 전까지 routine이 아닙니다.

| 역할                 | Profile              | Alias    | Effort    | 관측된 모델 ID               | 작업                                        | 상태              |
| -------------------- | -------------------- | -------- | --------- | ---------------------------- | ------------------------------------------- | ----------------- |
| `knu_explorer_xhigh` | `bounded-extraction` | `haiku`  | xhigh     | `claude-haiku-5-5`(2.1.354)  | 고정 입력 추출                              | 관측              |
| `knu_explorer`       | `bounded-extraction` | `haiku`  | —(미지원) | `claude-haiku-4-5-20251001`  | 고정 입력 추출                              | 대체됨(등록 거부) |
| `knu_explorer`       | `bounded-standard`   | `sonnet` | high      | `claude-sonnet-5-6`(2.1.354) | 고정 입력 추출                              | 관측              |
| `knu_researcher`     | `bounded-standard`   | `sonnet` | high      | `claude-sonnet-5-6`(2.1.354) | 공식 근거 조사(`read`·`extract`, 인용 대조) | 관측              |
| `knu_reviewer`       | `complex-critical`   | `opus`   | xhigh     | `claude-opus-5-6`(2.1.354)   | 독립 source review                          | 관측              |
| `knu_explorer`       | `bounded-standard`   | `sonnet` | high      | `claude-sonnet-5-6`(2.1.354) | repository 읽기 조사                        | 관측              |

Effort 열은 역할 파일의 설정값이고(모델 능력표가 effort 미지원으로 둔 ID는 적용하지 않음), 상태의 "관측"은 모델 ID 관측입니다. 실제 effort는 정산이 task마다 child transcript로
대조합니다([Model profiles](./claude-model-profiles.md#역할-effort와-effort-변형)).

공식 근거 조사는 쓰기 범위가 빈 `knu_researcher`가 kind `read`·`extract`로 맡고 짝 reviewer 없이(`reviewDisposition.required:false`)
등록할 수 있습니다. Lead가 정한 URL은 prompt에 적고, fact `sourceRef`는 그 선택을 정한 plan(`plan:<Plan ID>/<절>`)을 가리킵니다.
Child는 주장을 `{url, quote, checkedAt}` 목록으로 답합니다. Parent는 evidence로 옮길 주장만 골라 원문(raw, WebFetch 요약이 아님)을 직접 받은 뒤
`node scripts/htyc.mjs common:quote-check --task <taskId> --response <정산이 만든 response.json> --select <선택 JSON> --out <출력>`으로
대조하고, 그 출력 경로를 판정의 `quoteCheck`에 적습니다. 출력 파일은 저장소 안이면서 native task evidence(`.artifacts/state/claude-native/`) 밖인 ignored 경로(예: 그 계획 단위 `work/`([위치 모델](../workspace-layout.md#위치-모델)). `.artifacts` 바로 아래 새 디렉터리는 layout guard가 `artifacts-unknown-child`로 막습니다)에 둡니다. 저장소 밖(scratchpad 포함)이나 task evidence 안 파일은 정산이 `quote-check-output-unreadable`로 거부합니다. 정산은 출력이 이 task와 이 응답을 가리키고 대조한 주장이 모두 응답에
있을 때만 받으며, `found`만 evidence 후보로 남기고 나머지는 사유와 함께 제외로 기록합니다. 인용이 질문의 답인지와 acceptance는
Parent가 판단해 판정에 남깁니다. 쓰기 범위가 빈 researcher와 explorer의 `read`·`extract`(읽기 위임)는 선언 `impactRisk`가
요청 문장의 intake 위험보다 낮아도 등록되고, prepare 결과와 task 기록의 `requestRisk`(`intake`·`declared`·`belowIntake`)에 두 위험이
남습니다([DA-025](../agentic-architecture-decisions.md#read-delegation-risk-record)). Profile·모델과 독립 QA는 선언 위험·kind로 정합니다.
`high`를 적고 `complex-critical`을 고르는 것은 Lead의 선택입니다. 쓰기 범위가 빈 reviewer도 같고(DA-027), 쓰기 범위가 있는 task는 intake 위험 그대로이고,
reviewer를 짝지은 researcher(`required:true`)는 reviewer 연결 정산을 그대로 따릅니다.

## Recovery

공통 상한은 [Recovery ceiling](../orchestration.md#recovery-ceiling)이 소유하며, 이 절은 Claude의 재등록과 모델·effort 상향을 정합니다.

위임한 작업이 실패하거나 acceptance를 채우지 못하면 먼저 그 task를 정산합니다. `release`한 task에는 결속할 수 없으므로 `release`는 관측 없이 끝난 child를 닫거나(`--ended`) 호출하지 않은 등록을 취소할 때(`--not-dispatched`)만 씁니다. 재시도는
**한 번만** 허용하며 새 task로 다시 등록합니다. 재시도는 실패한 1차 task에 결속합니다. Spec의 `recovery`에
`{of: <1차 taskId>, cause}`를 두고 1차 task와 같은 사실로 등록합니다. 1차 task는 실행·관측되어 있어야 합니다.
조건을 맞추려고 task 사실을 바꾸지 않으며 맞지 않으면 Owner와 다음 행동을 정합니다
([Choosing a Claude model and effort level in Claude Code](https://claude.com/blog/claude-model-and-effort-level-in-claude-code)).

이 상향은 공통 원칙의 자동 사다리가 아닙니다. 재시도는 한 번, 한 단계뿐이며 Lead가 원인을 보고 등록합니다. 공통 원칙은
다른 접근의 구체를 host adapter에 맡기고, Claude의 구체는 [상향 사다리](./claude-model-profiles.md#recovery-상향-사다리)가
정합니다. 거부 이유와 기록 순서는 [Recovery 결속](./claude-native-registry.md#recovery-결속)이 소유합니다.

- `result-error`(결과가 틀림)와 `omission`(파일 누락·테스트 미실행·중도 정지)은 사다리의 다음 단계로 올립니다.
- `context-missing`은 같은 profile·역할로 다시 등록합니다. Prompt에만 context를 보탭니다.
- Acceptance나 scope를 바꿔야 하면 재시도가 아닙니다. Owner와 정합니다.
- 올린 역할×profile이 [Routine operation](#routine-operation) 표에 없거나 live 관측이 없는 Q 행이면 그 재시도가 해당 조합의
  첫 live 관측입니다. 모델 판은 적지 않아도 되고, 적는다면 `expectedResolvedModel`에 같은 alias가 현재 CLI 버전에서 관측된 ID를 둡니다.
  결과는 그 조합의 증거로 기록할 뿐 routine 채택으로 보지 않습니다.
- 실패한 Agent 호출(PostToolUseFailure)은 해석된 모델이 없어 결속할 수 없습니다(`effective-model-mismatch`). Lead와 Owner가
  원인을 보고 다음 행동을 정합니다.
- 등록된 재시도가 실행되지 못해도 재시도 기회는 쓴 것입니다. 1차 task는 이미 superseded라 완료할 수 없습니다. 다음 행동은
  Owner와 정합니다.
- Registry는 결속한 재시도의 상한만 강제합니다. 결속 없는 같은 사실 재등록의 상한은 Lead 운영 규칙입니다.
- Quota·permission·QA 문제는 모델·effort 변경으로 우회하지 않습니다.
- 재시도도 실패하면 무인 계속을 멈추고 원인·증거를 보존해 Owner와 다음 행동을 정합니다.

Coverage gap이 있는 단일 reviewer FAIL은 완료된 리뷰로 기록되지 않습니다. 재리뷰하거나 Parent가 교차 참조로 마감합니다. 1회차 그룹
구성원은 gap·`knownGaps` 항목마다 기각된 blocking finding id를 담을 때만 처분 기록으로 마감합니다
([builder 완료와 1회차 그룹](./claude-same-host-review.md#builder-완료와-1회차-그룹)).

## Parent 운영과 quality stop

공통 조건은 [Quality stop](../orchestration.md#quality-stop)을 따르며, 이 절은 Claude Parent 설정과 추가 stop 조건을 정합니다.

Framing·통합 추론 부족이 재발하면 xhigh를 권고합니다. Fable은 사용 근거가 생기기 전에는 쓰지 않습니다.
Parent 모델·effort는 Owner가 session control에서 바꾸며, 이 문서나 설정 파일 값만으로 현재 Parent 설정을
주장하지 않습니다. Host는 이 규칙을 강제하지 않습니다(advisory).

- 같은 subject의 연속 non-PASS 회차가 상한에 이르면 **quality stop**입니다([QA 리뷰 회차](../qa.md#리뷰-회차), 3회).
  Native FAIL을 새 builder task로 고쳐도 같은 변경이면 같은 subject로 세며, 회차는 reviewer 실행 수가 아니라 리뷰한 snapshot
  수입니다. 해당 작업의 무인 계속을 멈추고 원인을 먼저 구분합니다.

## Workflow 단계와 native owner

지침 우선순위와 third-party plugin 규칙은 [Third-party plugin 호환](./README.md#third-party-plugin-호환)이 소유합니다.

- 위임한 저장소 읽기와 필수 독립 QA는 **등록·정산된 KNU 역할**만 충족합니다. 정산은 `complete`(또는 `settle --judgment`)와
  Parent 작성 변경의 `settlement:"parent-adjudication"` 판정을 포함합니다. Lead 직접 구현은 그대로 허용됩니다.
- KNU hook은 KNU 역할·marker 호출에만 적용됩니다(hook 자체 오류의 남는 한계는 [운영 보장과 제한](./claude-native-registry.md#운영-보장과-제한)).
  이 규칙은 runtime 차단이 아니라 운영 규칙입니다.

| 단계                     | native owner                                                                                                                                                                                    |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 진입                     | [Routine operation](#routine-operation) 1·2단계(`claude:preflight`·`claude:workflow`)와 [Workflow entry](./claude-workflow-entry.md)                                                            |
| plan: 명확화             | [Discovery 질문](../plan-authoring/discovery.md#질문-형식)과 [사용자 질문 수단](#사용자-질문-수단)                                                                                              |
| plan: 계획               | [Plan authoring](../plan-authoring/core.md)                                                                                                                                                     |
| delegate: 분석·공식 근거 | Parent 또는 `knu_explorer`·`knu_researcher`([`/knu-delegate`](../../../../.claude/skills/knu-delegate/SKILL.md))                                                                                |
| delegate: 구현           | [Branch와 PR 전략](../../github/branch-and-pr-strategy.md)과 Parent(구현 위임 경로는 없음)                                                                                                      |
| review                   | [QA 리뷰 회차](../qa.md#리뷰-회차)와 `knu_reviewer`([`/knu-review`](../../../../.claude/skills/knu-review/SKILL.md), [Same-host review](./claude-same-host-review.md))                          |
| settle·merge·evidence    | [`/knu-settle`](../../../../.claude/skills/knu-settle/SKILL.md), [Branch와 PR 전략](../../github/branch-and-pr-strategy.md), [evidence instruction](../../../portfolio/evidence-instruction.md) |
| 재개·multi-goal          | [Session continuity](../session-continuity.md)와 [Plan continuity](#plan-continuity)                                                                                                            |
| E2E·회귀                 | [QA](../qa.md)와 해당 test owner                                                                                                                                                                |
| cleanup                  | [`AGENTS.md`](../../../../AGENTS.md) §6과 [refactor-analysis](../refactor-analysis.md)                                                                                                          |
| local memory             | [`AGENTS.md`](../../../../AGENTS.md) §1·§11(source of truth가 아님)                                                                                                                             |
| design                   | [Visual design workflow](../visual-design/README.md)                                                                                                                                            |

## 사용자 질문 수단

묻는 형식은 [Discovery 질문 형식](../plan-authoring/discovery.md#질문-형식)과
[decision packet](../owner-lead-collaboration.md#짧은-협의-decision-packet)이 정하고, 이 절은 Claude의 수단만 정합니다.

- 질문 도구 `AskUserQuestion`으로 묻고 권장안을 첫 선택지로 둡니다.
- `AskUserQuestion`의 선택지와 미리보기(`preview`)는 글만 보이고 이미지를 그리지 않습니다(관측: 제품 Legal 탐색 1회차).
  [시각 탐색 회차](../visual-design/design-task-orchestration.md#탐색-회차-루프)의 비교 이미지는 묻기 전에 Owner 화면에
  열고(macOS `open <경로>`) 선택지에 같은 이름표와 그 경로를 적습니다.

## Plan continuity

공통 [session continuity](../session-continuity.md#active-plan-lifecycle)가 lifecycle을 소유합니다.

- 새 계획은 `.plans/<plan-id>-plan.md`에 하나의 canonical Plan ID로 생성합니다. Native Plan Mode 파일은 초안이며
  현재 요청·source와 비교해 명시적으로 채택합니다. runtime draft를 자동 이동·덮어쓰거나 이중 계획으로 동기화하지 않습니다.
- Resume는 위 명령의 명시 plan 경로와 현재 branch/HEAD/변경 상태를 확인합니다. 진단용 경로만 전달해서 실행 권한이나
  checkpoint 일치를 얻지는 않습니다. `--continuation`에 `expectedPlanId`와 `checkpointSnapshot`(branch/head/diffHash)의
  JSON을 명시하면 현재 Git 진단과 대조합니다. 입력은 4096자로 제한하며 미제공 snapshot을 발명하지 않습니다.
  Missing/moved/terminal/reference/duplicate/불완전 identity는 공통 reader 판정을
  따릅니다. Full corpus 경고와 identity completeness도 구별합니다.
- Codex에 인계할 때 같은 `.plans` path/ID와 snapshot, changed files, verification, blocker, 다음 행동 및 기존 writer
  해제를 전달합니다. Codex runtime state를 Claude에 복사하거나 Codex 명령을 Claude preflight로 사용하지 않습니다.
- 완료 AC와 통합 근거가 충족되면 `.plans/finished/YYYY/MM/<domain>/`, 취소/대체는 `.plans/cancelled/YYYY/MM/<domain>/`에
  이동하고 링크를 갱신합니다. 독립 미완료 supporting plan을 함께 완료하지 않습니다.

### 저장소 root와 runtime state 위치

- Claude Code는 저장소 root에서 시작하고, Bash에서 하위 디렉터리로 작업 위치를 영구히 옮기지 않습니다. 하위 경로는
  절대 경로, `git -C <dir>`, 명령 인자, 또는 subshell `( cd <dir> && … )`로 다룹니다.
- Agent가 만든 screenshot·log·검증 출력은 계획 단위 `work/`나 [`.artifacts/tools/`](../../../../.artifacts/README.md#배치-규칙)에 둡니다.
- `pnpm check:fast`(pre-commit)는 `scripts/git/workspace-layout-check.mjs`로 이름을 바꾸기 전의 local 작업 공간 root를 탐지해 commit을 멈춥니다. 탐지이지 차단 장치가 아니므로 발견하면 내용을 옮깁니다.
  저장소 root의 모르는 항목은 [호환 지침](./README.md#third-party-plugin-호환) 3을 따릅니다.
