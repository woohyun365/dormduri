---
name: knu-delegate
description: 이 저장소에서 bounded 읽기 작업을 KNU 역할(knu_explorer·knu_explorer_xhigh·knu_researcher)에 위임할 때 native task를 등록하고 호출하는 절차입니다. 구현은 위임하지 않습니다.
---

# KNU native 위임

작은 작업은 Lead가 직접 처리하고, 분리 가능한 bounded 작업만 위임합니다. 세부 규칙의 원본은
[Claude Code adapter의 Routine operation](../../../docs/development/agent-workflows/adapters/claude-code.md#routine-operation)입니다.

## 1. Spec 작성

아래 template을 scratchpad의 JSON 파일로 복사해 요청·역할·범위·acceptance·근거를 고칩니다. `sessionId`는 이 skill이 치환한 현재
session ID입니다. 새 세션이나 `--resume` 뒤에는 이 skill을 다시 호출해 새 ID를 받습니다. 이전 ID로 등록한 task는 PreToolUse가
다른 세션 task로 거부합니다.

```json
{
  "sessionId": "${CLAUDE_SESSION_ID}",
  "request": "package.json의 packageManager 값을 조사해줘.",
  "role": "knu_explorer",
  "profileId": "bounded-standard",
  "selectionBasisRef": "plan:example/delegate",
  "kind": "extract",
  "impactRisk": "low",
  "complexity": "bounded",
  "uncertainty": "resolved",
  "childValue": "independent-extraction",
  "owner": "explorer",
  "readScope": ["package.json"],
  "writeScope": [],
  "acceptance": ["packageManager 값을 원문 그대로 보고"],
  "reviewDisposition": {
    "required": false,
    "reason": "bounded extraction checked by the Parent against package.json"
  },
  "facts": [
    { "key": "source-bound", "sourceRef": "plan:example/delegate", "confidence": "high" },
    { "key": "fixed-input", "sourceRef": "plan:example/delegate", "confidence": "high" },
    { "key": "single-step", "sourceRef": "plan:example/delegate", "confidence": "high" },
    { "key": "output-schema", "sourceRef": "plan:example/delegate", "confidence": "high" },
    { "key": "acceptance", "sourceRef": "plan:example/delegate", "confidence": "high" },
    { "key": "independent-check", "sourceRef": "plan:example/delegate", "confidence": "high" }
  ],
  "prompt": "Read package.json only. Report the exact packageManager value."
}
```

- 역할·profile·모델 조합은 adapter의 routine 표에서 `관측` 행만 고릅니다. Effort는 역할 파일이 정하므로 역할로 고릅니다.
  모델 판은 적지 않습니다. 특정 판을 요청할 때만 `expectedResolvedModel`에 ID를 적고, 그 판의 결과만 쓸 측정이면 `exactModel: true`를
  더합니다. 실제로 쓴 모델은 정산 출력 `modelUse`에 남습니다.

  | 작업                                        | 역할                 | Profile              | 모델·effort | 상태 | 분류 preset                                                                 |
  | ------------------------------------------- | -------------------- | -------------------- | ----------- | ---- | --------------------------------------------------------------------------- |
  | 고정 입력 추출                              | `knu_explorer`       | `bounded-standard`   | Sonnet high | 관측 | `extract`·`low`·`bounded`·`resolved`·`independent-extraction`               |
  | 고정 입력 추출                              | `knu_explorer_xhigh` | `bounded-extraction` | Haiku xhigh | 관측 | `extract`·`low`·`bounded`·`resolved`·`independent-extraction`               |
  | 공식 근거 조사(`read`·`extract`, 인용 대조) | `knu_researcher`     | `bounded-standard`   | Sonnet high | 관측 | `read`/`extract`·`low`/`medium`·`bounded`·`resolved`·`independent-research` |
  | repository 읽기                             | `knu_explorer`       | `bounded-standard`   | Sonnet high | 관측 | `read`·`low`/`medium`·`bounded`·`resolved`·`independent-read`               |

  상태는 adapter의 routine 표가 원본입니다. Adapter 표에서 Q인 조합은 routine 위임에 쓰지 않습니다. 분류 preset은 spec의
  `kind`·`impactRisk`·`complexity`·`uncertainty`·`childValue` 순서이고 `/`는 둘 중 하나입니다. repository 읽기는 독립 QA가
  필요합니다(`reviewDisposition.required:true`). Task 정의(범위·acceptance·oracle)가 정해지지 않았거나(`uncertain`) `high`·`complex`면
  preset을 쓰지 않고 `complex-critical`(Opus, `knu_explorer`·`knu_researcher`)로 등록합니다. 값의 뜻과 profile 조건은
  [분류 field 값 표](../../../docs/development/agent-workflows/adapters/claude-model-profiles.md#분류-field-값과-profile-입장-조건)이고, `uncertainty`는 결과 사실의
  불확실성이 아니라 task 정의가 정해졌는가입니다.

- 구현은 위임하지 않습니다. Kind `build` spec은 `prepare`가 `implementation-retired`로 거부합니다. Parent가 직접 구현하고
  그 diff를 `/knu-review`의 Parent 작성 diff 경로(`--parent-subject`)로 리뷰받습니다.

- `reviewDisposition.required:false`는 explorer 추출이면 impact `low`·complexity `bounded`·uncertainty `resolved`에서만, 쓰기 범위가 빈
  `knu_researcher`면 kind `read`·`extract` 모두 쓸 수 있습니다. Researcher는 아래 인용 대조로 정산합니다.
- kind별 필수 fact와 빈 `readScope` 금지는
  [등록 거부 원인](../../../docs/development/troubleshooting/tooling/claude-native-registration-and-review-rejections.md#원인)을
  따릅니다. 요청 문장은 intake가 인식하는 동사(`분석해줘`·`조사해줘`)로 씁니다. `나열해줘`·`추출해줘`는 intake가 의도를 읽지
  못해 `intake-not-child-ready`로 거부되니 추출 요청도 `분석해줘`·`조사해줘`로 씁니다. 읽기 위임은 선언 `impactRisk`가 요청 문장의
  intake 위험보다 낮아도 등록되고 prepare 결과의 `requestRisk`(`belowIntake:true`)에 두 위험이 남으니, 요청 문장을 바꿔 다시
  등록하지 않습니다.
- 세 읽기 역할(`knu_explorer`·`knu_explorer_xhigh`·`knu_researcher`)의 Grep·Glob은 역할 hook이 `readScope` 안 path로만 받습니다.
  path 없는 검색·저장소 root·그 상위·`readScope` 밖 검색은 거부되고 그 거부는 정산 의존 판정에 들지 않습니다. Glob `pattern`도
  `readScope` 안에만 닿아야 하고, `..`·절대 경로처럼 그 밖이나 저장소 전체에 닿는 `pattern`은 거부됩니다. Child는 거부
  문장 전에는 `readScope` 값을 보지 못하니 prompt에 `readScope` 경로를 그대로 적고 Grep·Glob을 그 안 path로 부르라고 적으며,
  저장소를 넓게 찾는 explorer 질문은 `readScope`에 찾을 top-level 디렉터리를 나열합니다. `readScope`가 넓을수록 실행 중 그 안의 Parent 편집이 정산을 막는 범위도 넓어집니다.
- 실행 중 Parent가 고칠 파일(Owner 답 기록, 다른 세션이 promote하는 `.plans` 원본 등)은 `readScope`로 주지 않거나, 위임 직전 그
  작업의 evidence 위치에 만든 고정 사본을 줍니다. `readScope` 안 파일이 실행 중 바뀌면 정산이 `unattributable-change`로 거부합니다.

### 공식 근거 조사(researcher)

쓰기 범위가 빈 `knu_researcher`는 짝 reviewer 없이 공식 근거를 조사합니다. 아래는 위 template에 덮어쓸 필드만 보인 예입니다.

```json
{
  "request": "AWS 공식 가격 페이지의 Lightsail 월 요금 근거를 조사해줘.",
  "role": "knu_researcher",
  "childValue": "independent-research",
  "owner": "researcher",
  "acceptance": ["월 요금 주장을 공식 페이지 원문 인용으로 보고"],
  "reviewDisposition": {
    "required": false,
    "reason": "cited claims settled by the Parent quote check"
  },
  "facts": [
    { "key": "source-bound", "sourceRef": "plan:example/research", "confidence": "high" },
    { "key": "fixed-input", "sourceRef": "plan:example/research", "confidence": "high" },
    { "key": "single-step", "sourceRef": "plan:example/research", "confidence": "high" },
    { "key": "output-schema", "sourceRef": "plan:example/research", "confidence": "high" },
    { "key": "acceptance", "sourceRef": "plan:example/research", "confidence": "high" },
    { "key": "independent-check", "sourceRef": "plan:example/research", "confidence": "high" }
  ],
  "prompt": "Read https://aws.amazon.com/lightsail/pricing/ only. Answer each claim as {url, quote, checkedAt} in one JSON block, copying each quote verbatim from the page."
}
```

- Lead가 정한 URL은 prompt에만 적습니다. `readScope`는 저장소 상대 경로만 받고, fact `sourceRef`는 그 URL을 정한 근거
  `plan:<Plan ID>/<절>` 같은 참조입니다(`//`가 든 URL은 `invalid-input`). 자유 검색은 kind `read`(필수 fact는
  [등록 거부 원인](../../../docs/development/troubleshooting/tooling/claude-native-registration-and-review-rejections.md#원인))로 씁니다.
- Child 결과는 주장마다 `{url, quote, checkedAt}`(원문 URL, 원문 그대로의 인용, 확인 날짜)입니다.
- `impactRisk`는 요청 문장의 intake 위험과 비교하지 않습니다. 요청에 `배포`가 있어도 `bounded-standard`에 선언 위험으로
  등록되고 `requestRisk`에 두 위험이 남습니다. `high`를 적고 `complex-critical`을 고를 수 있습니다. Explorer 읽기·추출도 같습니다.
- 정산 전에 Parent는 evidence로 옮길 주장만 골라 그 URL 원문(raw, `curl` 등. WebFetch 요약이 아님)을 직접 받고,
  `node scripts/htyc.mjs common:quote-check --task <taskId> --response <response.json> --select <선택 JSON> --out <출력 JSON>`으로
  대조합니다. 선택 JSON은 `[{ "url", "quote", "raw": <원문 파일> }]`이고 `response.json`은 첫 `settle` 결과의
  `quoteCheckResponsePath`입니다(`/knu-settle`). 출력 파일은 저장소 안이면서 native task evidence(`.artifacts/state/claude-native/`) 밖인 ignored 경로(예: 그 작업의 계획 단위 `work/`인 `.plans/<umbrella Plan ID>/<bounded Plan ID>/work/`, 이행 중 옛 모양 계획은 [Workspace layout 이행](../../../docs/development/agent-workflows/workspace-layout.md#이행)의 옛 자리. `.artifacts` 바로 아래 새 디렉터리는 layout guard가 `artifacts-unknown-child`로 막습니다)에 둡니다. 저장소 밖(scratchpad 포함)이나 task evidence 안 파일은 정산이 `quote-check-output-unreadable`로 거부합니다.
  `found`만 evidence 후보이고 나머지는 제외입니다. 인용이 질문의 답인지는 Parent가 판단해 판정에 남깁니다.

## 2. 등록과 호출

- `(cd "${CLAUDE_PROJECT_DIR}" && node scripts/htyc.mjs claude:native prepare --spec <absolute-spec-path>)`
- 출력의 전체 `invocation`(`subagent_type`·`description`·`prompt`와, 들어 있으면 `model`)을 **그대로** Agent 도구 입력으로 씁니다. 짧은
  `agentInput`(marker 한 줄, hook이 prompt를 주입)도 출력에 남지만 기본 경로가 아닙니다. 등록은 권한 승인이 아닙니다.
- `prepare`는 결과 JSON 하나를 stdout에 씁니다. 결과를 만들지 못한 오류(거부한 spec `invalid prepare spec: <사유>`, 읽을 수
  없는 spec, 등록 거부)는 거부 JSON 없이 stdout이 비고 stderr 한 줄과 exit 1입니다.
- 완료 알림을 받으면 `/knu-settle`로 정산합니다. 독립 QA가 필요하면 `/knu-review`를 먼저 따릅니다.
- 등록 재시도·분류 field 값·helper 사유 code는 사용자 보고에 쓰지 않고 결과·영향·다음 행동만 씁니다(사유 code는 evidence·노트에
  남깁니다). 정산이 invalid면 "그 결과를 쓰지 못함 + 영향 + 다음 행동"으로 보고합니다.

## 3. 실패 복구

[Recovery](../../../docs/development/agent-workflows/adapters/claude-code.md#recovery)를 따릅니다. Child가 시작한 task는 다시 호출할 수 없고
재시도는 한 번입니다. 거부되어 child 없이 끝난 호출은
[registry 4단계](../../../docs/development/agent-workflows/adapters/claude-native-registry.md#일반-interactive-auto-세션)대로 같은 task를 다시 부릅니다. 실행·관측된 task는 `release`하지 않고 정산합니다. `release`한 task는 결속 재시도의 1차가 될 수
없습니다(`recovery-not-ran`). 관측 없이 끝난 task는 child 종료를 확인한 뒤
`(cd "${CLAUDE_PROJECT_DIR}" && node scripts/htyc.mjs claude:native release --task <taskId> --ended)`로 닫고 새로 `prepare`합니다.
등록했지만 Agent를 호출하지 않은 task(`attempt.json` 없음)는
`(cd "${CLAUDE_PROJECT_DIR}" && node scripts/htyc.mjs claude:native release --task <taskId> --not-dispatched)`로 취소합니다. Hook 장애로 실행된
child도 `attempt.json`이 없으므로 child가 실행되지 않았음을 먼저 확인합니다. 취소한 task는 호출할 수 없습니다.

재시도는 실패한 1차 task에 결속합니다.

1. 실패한 1차 task를 먼저 `/knu-settle`로 정산합니다. 실행·관측되지 않은 1차 task에는 결속할 수 없습니다. 1차 완료부터
   재시도 등록까지 working tree를 바꾸지 않습니다(편집, commit). 바뀌면 `recovery-not-ran`입니다.
2. 1차 spec을 복사합니다. `request`·task 분류(`kind`·`impactRisk`·`complexity`·`uncertainty`·`childValue`)·`owner`·
   read/write 범위·`acceptance`·`reviewDisposition`·`facts`는 배열 순서까지 바꾸지 않습니다. Prompt에만 실패 근거를 보탭니다.
3. `recovery`에 1차 `taskId`와 원인을 채웁니다. 원인은 `result-error`·`omission`·`context-missing` 중 하나입니다.
4. Profile과 역할은 [상향 사다리](../../../docs/development/agent-workflows/adapters/claude-model-profiles.md#recovery-상향-사다리)로
   고릅니다. `result-error`·`omission`은 한 단계 올립니다. `context-missing`은 1차 task의 profile·역할을 그대로 씁니다.
5. `prepare`합니다. 재시도는 한 번뿐입니다. Registry는 이 밖의 재시도를 모두 거부합니다.

아래는 1단계 재시도(Sonnet high → Opus high)에서 위 template에 덮어쓸 필드만 보인 예입니다. 1단계 위의 단계는 없습니다.
`bounded-extraction`(`knu_explorer_xhigh`, Haiku xhigh)의
1단계는 `profileId`를 `bounded-standard`로 바꾸고 `role`은 그대로 둡니다(Sonnet xhigh).

```json
{
  "profileId": "complex-critical",
  "recovery": { "of": "<failed first taskId>", "cause": "result-error" }
}
```

- 거부 사유와 기록은 [Recovery 결속](../../../docs/development/agent-workflows/adapters/claude-native-registry.md#recovery-결속)을
  따릅니다.
- 등록한 재시도가 실행되지 못해도 재시도 기회는 쓴 것입니다. 다른 재시도를 등록하지 않고 Owner와 다음 행동을 정합니다.
- `recovery` 없이 같은 사실을 다시 등록하면 재시도가 아니라 일반 등록입니다. 이름만 바꾼 새 task로 상한을 초기화하지 않습니다.
