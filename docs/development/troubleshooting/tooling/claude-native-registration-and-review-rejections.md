# 트러블슈팅: Claude native 등록·독립 리뷰 결과가 거부됨

**상태**: Current
**마지막 검증 환경**: Claude Code CLI 2.1.289, `node scripts/htyc.mjs claude:native prepare/register/review/settle/complete`
**현재 owner**: [Claude Code adapter](../../agent-workflows/adapters/claude-code.md)

## 증상

- `node scripts/htyc.mjs claude:native register --input <JSON file>`가 거부됩니다. 일반 사유 뒤에 model policy 사유(`profile:`)와
  입력 필드(`input:`)가 붙습니다.

  ```text
  workflow not ready: strict-native-dispatch-not-qualified; profile: invalid-input; input: binding-lifetime-exceeds-30m
  workflow not ready: strict-native-dispatch-not-qualified; profile: invalid-input; input: unsafe-reference:nativeRequest.task.facts[0].sourceRef
  workflow not ready: strict-native-dispatch-not-qualified; profile: risk-downgrade
  workflow not ready: strict-native-dispatch-not-qualified; profile: invalid-input; input: invalid-value:nativeRequest.task.uncertainty "open" (allowed resolved|uncertain. uncertainty는 결과 사실의 불확실성이 아니라 task 정의(범위·acceptance·oracle)가 정해졌는가입니다(값과 profile 조건: …))
  ```

- Profile이 거부하면 첫 줄 뒤에 사유마다 안내 줄이 붙습니다. 분류 field 사유는 고른 profile이 받는 값과 그 값을 받는 다른
  profile을, `kind-role`과 그 밖의 사유는 원인 field·받는 값·다음 행동을 적습니다. 첫 줄은 그대로입니다.

  ```text
  workflow not ready: strict-native-dispatch-not-qualified; profile: uncertainty
  profile uncertainty: bounded-standard admits uncertainty resolved; uncertainty uncertain is admitted by complex-critical
  uncertainty는 결과 사실의 불확실성이 아니라 task 정의(범위·acceptance·oracle)가 정해졌는가입니다(값과 profile 조건: …)
  workflow not ready: strict-native-dispatch-not-qualified; profile: required-facts
  profile required-facts: field facts misses source-bound; takes facts source-bound, fixed-input, single-step, output-schema, acceptance, independent-check for kind extract under bounded-extraction; next: add each missing fact with the source that shows it and prepare again
  ```

- `node scripts/htyc.mjs claude:native prepare --spec <JSON file>`는 같은 입력 필드 사유를 register 전에 `invalid prepare spec:`으로 보여 줍니다.
  Policy 판정 사유(`risk-downgrade` 등)는 register와 같은 형식으로 나옵니다.

  ```text
  invalid prepare spec: selection-basis-required
  invalid prepare spec: binding-lifetime-exceeds-30m
  invalid prepare spec: fact-confidence-not-high:source-bound
  invalid prepare spec: invalid-value:nativeRequest.task.childValue (a text of 1 to 300 characters naming what the child adds)
  invalid prepare spec: review-snapshot-stale: rebuild the review for the current source
  invalid prepare spec: review-input-stale: .artifacts/state/claude-review-packets/<reviewId>.inputs/.plans/<plan>.md
  invalid prepare spec: review-input-manifest-missing
  ```

- Reviewer 등록(`prepare`·`register --input`)이 prompt 기록 대조로 거부됩니다.

  ```text
  review-prompt-changed: the prompt differs from the one review built; register the reviewerSpec prompt unchanged
  review-prompt-unbound: no prompt record for review <reviewId>; build the reviewer with review
  ```

- 역할·effort·QA 조건으로 등록이 거부됩니다.

  ```text
  workflow not ready: strict-native-dispatch-not-qualified; profile: effort-tier
  invalid-role-effort: knu_explorer must declare effort medium|high|xhigh
  independent QA required for this profile
  ```

- 모델 판을 적은 등록이 거부됩니다.

  ```text
  exact expected model required
  exact-model-version-required: exactModel needs the model version (expectedResolvedModel, --reviewer-model)
  exact-model-alias-missing: no Agent model alias (sonnet, opus, haiku, fable) names <모델 ID>, and the <역할> role file does not name it
  ```

- `settle --task <taskId>`가 exit 1이고 `observationErrors`에 `effort-transcript-pending`, `effort-transcript-foreign`,
  `effort-transcript-too-large`, `effort-unobserved`, `effort-mismatch` 중 하나가 있습니다. `completion.json`의 `valid`는 `true`일 수 있습니다.
- 공통 workflow가 요청을 `intent: unknown`으로 분류해 등록이 진행되지 않습니다.
- 독립 reviewer가 PASS를 반환했는데 완료 판정이 거부됩니다.

  ```text
  PASS requires a complete result with no blocking finding or evidence gap.
  read-only reviewer cannot be the packet runner
  review commandsActuallyRun differs from the bound runner records
  ```

- `review`가 회차·직전 결과·기준 문서·1회차 그룹 입력, `--basis`나 ignored 리뷰 입력을 거부합니다.

  ```text
  invalid review request: review-round-required: a positive integer
  invalid review request: previous-result-required-after-round-1
  invalid review request: previous-result-only-after-round-1
  invalid review request: previous-result-unreadable: <path>
  invalid review request: previous-result-invalid: a review result JSON with verdict and findings
  invalid review request: previous-result-invalid: <result path> is not a review result JSON with verdict and findings
  invalid review request: previous-result-invalid: adjudication record <kind> <id>
  invalid review request: previous-result-round-mismatch: --previous-result is the adjudication record of round <r>, so this is round <r+1>, not <N>
  invalid review request: stop-analysis-required: round <N> follows 3 non-PASS rounds the adjudication record chain shows; …
  invalid review request: stop-analysis-required: the adjudication record chain from --previous-result breaks before it decides …
  invalid review request: stop-analysis-invalid: round <k> holds records other than the chain record <path> <digest>
  invalid review request: stop-analysis-stale: record <path> changed since the table was built
  invalid review request: stop-analysis-cells-missing: root, guarantee
  invalid review request: criteria-invalid: no docs/development/agent-workflows/review-criteria/<id>.md
  invalid review request: criteria-invalid: none cannot be combined with criteria ids
  invalid review request: review-input-too-large: 2400 files > 2000; give narrower read paths
  invalid review request: review-input-path-case: .Plans differs from the stored name; use its exact case
  invalid review request: composition-round-1-only
  invalid review request: reviewers-invalid: 2 or 3
  invalid review request: composition-e3-criteria-required: give --criteria
  invalid review request: unsafe-reference:selectionBasisRef
  invalid review request: unsafe-path:nativeRequest.task.readScope:<path>
  invalid review request: review-input-not-a-file: <path> cannot be copied
  invalid review request: delta-scope-required: a later round of a Parent subject is built by review-run, which makes the delta scope or records why the full scope is read again
  invalid review request: reviewer-prompt-exceeds-12000-chars (13456; instructions 3400, runner records 8800, acceptance and criteria 600, context 120, round 160, files 376): …
  invalid review request: requirement-source-in-paths: <path> is a subject read path
  invalid review request: requirement-source-invalid: <path> is not a repository file
  invalid review request: reference-path-changed: <path> changed since --basis <ref>
  invalid runner evidence: records[1].command repeats records[0]; give each a distinct label ("label": "<what differs between the runs>")
  invalid runner evidence: runner identifier required: an ASCII letter or digit, then letters, digits, _ or - (64 at most)
  ```

- `review-run`이 exit 1이고 stdout 한 줄이 `review-run failed`로 시작합니다. `checks=` 뒤는 실패한 결정적 검사, `refused=` 뒤는
  `review`·`prepare`가 거부한 사유, `error=` 뒤는 예상하지 못한 오류(Git·파일 쓰기 실패)입니다.

  ```text
  review-run failed checks=runner-log-check registered=0 out=<out-dir>/review-run.json
  review-run failed checks=plan-reference-check registered=0 out=<out-dir>/review-run.json
  review-run failed refused="invalid review request: previous-result-required-after-round-1" registered=0 out=<out-dir>/review-run.json
  ```

- `runner-log-check.mjs`(직접 실행이나 `review-run`의 `checks/runner-log-check.json`)가 `exit-mismatch`나
  `repeated-step-exit-hidden`을 냅니다.
- 이어 쓴 record(`carriedFrom`)가 `carry-path-unsupported`·`carry-confirm-exists`로 거부되거나, `runner-log-check`가 `carry-basis-missing`·
  `carried-record-mismatch`·`carried-header-mismatch`·`carry-round-diff-not-docs`·`carry-doc-referenced`를 냅니다.
- Parent reviewer 정산이 `cannot settle yet (carry-confirm-pending): …`로 멈추거나 `observationErrors`에 `carry-confirm-missing`·
  `carry-confirm-mismatch`가 있습니다.

- `review`나 Codex `review-run`이 `binding-values-invalid: …`로 멈추거나, `review-context-inputs.mjs` CLI가
  `context-output-missing`·`context-output-invalid`로 exit 1입니다.
- `review --parent-subject`가 subject의 경로·`requirementSections`·`requirementSources`·`referencePaths`를 거부하거나, 출력
  `warnings`에 `request-implementation-marker`·`reference-paths-unchecked`가 나옵니다.

  ```text
  invalid parentSubject: local-state-path:.codex/state/session.md
  invalid parentSubject: path-not-repository-relative:~/notes.md
  invalid parentSubject: requirement-heading-missing: .plans/<plan>.md § <heading>
  invalid parentSubject: requirement-heading-duplicate: .plans/<plan>.md § <heading>
  invalid parentSubject: requirement-path-unreadable: .plans/<plan>.md
  invalid parentSubject: requirement-path-in-paths: .plans/<plan>.md
  invalid parentSubject: requirementSections-invalid: [{"path": "<plan path>", "headings": ["<heading text>", ...]}]
  invalid parentSubject: requirement-sources-invalid: a list of distinct repository file paths
  invalid parentSubject: requirement-source-invalid: <path> is not a repository file
  invalid parentSubject: requirement-source-in-paths: <path> is a subject read path
  invalid parentSubject: reference-paths-invalid: a list of distinct repository paths
  invalid parentSubject: reference-path-invalid: <path> is not a repository file or directory
  invalid parentSubject: reference-path-in-paths: <path> overlaps a subject path
  invalid parentSubject: reference-path-changed: <path> differs from HEAD (dirty or untracked)
  reference-paths-unchecked: --basis <ref> names no commit, so referencePaths (<paths>) were not compared with it; a changed file belongs in paths
  ```

- 1회차 그룹의 PASS 구성원을 연결한 builder 완료가 `review-adjudication-required`, `review-group-mismatch`,
  `review-group-duplicate-member`, `review-group-unreadable-member`, `review-adjudication-invalid`,
  `review-adjudication-result-mismatch`, `review-not-run-not-rejectable`, `review-gap-not-rejectable`,
  `review-blocking-not-rejected`, `review-rejection-unbound` 중 하나와 기존 `FAIL review receipt`·`delivered non-PASS review`
  사유로 거부됩니다.

- Reviewer의 `settle --task` `observationErrors`나 그 reviewer를 연결한 builder 완료에 `review-input-changed:<path>`,
  `review-input-manifest-changed`, `review-input-manifest-missing`, `review-input-manifest-invalid` 중 하나가 있습니다. 그룹
  구성원이면 사유 뒤에 구성원 task id가 괄호로 붙습니다. `<path>`는 사본 경로
  (`.artifacts/state/claude-review-packets/<reviewId>.inputs/…`)이거나, reviewer가 path로 지목해 읽은 것으로 관측됐거나 읽기를 가릴
  수 없는 정산의 바뀐 원본 경로입니다.
- Parent reviewer의 `settle --task` `observationErrors`에 `review-requirements-changed`·`review-binding-changed`·
  `review-lifecycle-changed`·`review-verification-changed`·`review-scope-changed`·`review-runner-file-changed`·
  `review-template-changed`·`review-previous-result-changed` 중 하나가 있습니다.
  Native subject reviewer는 `observationErrors`에 `review-binding-changed`·`review-runner-file-changed`·`review-template-changed`·
  `review-previous-result-changed`가 있고 `settle --task --judgment`도 그 사유로 거부됩니다. 그 reviewer를 연결한 subject의 `settle --task --judgment`도 같은 사유로
  거부됩니다.
- Reviewer child의 Grep·Glob이 `KNU review read: a Grep without a path searches the whole repository; …`,
  `KNU review read: Grep path <path> is the repository root or a directory above it; …`,
  `KNU review read: Grep path <path> is outside packet.boundaries.allowedReadPaths; give a path inside them` 꼴로 거부됩니다.
  Researcher·explorer child는 `KNU read: a Grep without a path searches the whole repository; give a path inside the task readScope`,
  `KNU read: Grep path <path> is outside the task readScope; give a path inside it` 꼴로 거부되고, child task를 찾으면 끝에
  `(task readScope: <경로>, …)`(정렬한 앞 8개, 나머지는 `and <수> more`)가 붙습니다.
  Glob은 path가 범위 안이어도 `Glob pattern <pattern> with path <path> reaches <닿는 경로>, outside …; give a pattern that stays inside it`
  (거부 기록 `pattern-outside-read-paths`)나 `Glob pattern <pattern> with path <path> reaches the repository root or a directory above it; …`
  (거부 기록 `pattern-whole-repository`)로 거부됩니다. Brace가 너무 많은 pattern은 `is past the brace check limit`입니다.
  또는 reviewer settle 출력 `readOutsidePaths`(read 범위 밖 Read 대상)에 경로가 있습니다.
- Parent reviewer의 `settle --task` `observationErrors`에 `review-result-unparsed`나 `review-packet-settled`가 있고 출력
  `resultPath`가 null입니다. 응답이 text 한 조각이면 울타리에서 읽었거나 읽지 못했을 때 출력 `resultShape`가 울타리 줄 수·앞뒤
  글 길이를, 결과 JSON text(울타리 줄이 없으면 전체, 있으면 text를 끝내는 울타리 하나의 안)가 JSON이 아니면 `resultParseError`가
  그 text 안에서 멈춘 줄·열·offset을 적습니다.
- 정산·완료가 `adapter/role/settings drift`로 거부됩니다. 또는 거부 없이 settle 결과의 `identityOutsideChanges`·
  `reviewInputOriginalsChanged`에 경로가 있습니다(기록만 남는 관측이고 결과는 유효).
- Read-only subject(쓰기 범위 없음)를 review하려는데 다음 중 하나로 거부됩니다.

  ```text
  subject response artifact does not match the settled response
  read-only subject review needs its response artifact
  records[<n>]: RED record needs purpose "red" and an integer expectedExit from 1 to 255
  ```

- `settle --task <reviewerTaskId> --judgment <file>`이 `parent-adjudication: this reviewer has no native subject`로 거부됩니다.
- reviewer PASS를 연결해 builder를 완료하려는데 다음 중 하나로 거부됩니다.

  ```text
  subject has an unsettled or released review attempt: <taskId>
  subject has a review dispatch not observed by hooks: <taskId>
  review dispatch check unavailable: <reason>
  subject has a review whose child transcript changed after settlement: <taskId>
  unreadable native task: <taskId>
  ```

## 원인

- `nativeRequest.issuedAt`부터 `expiresAt`까지는 최대 30분입니다. 넘으면 model policy가 `invalid-input`으로 거부하고,
  입력 필드 사유는 `binding-lifetime-exceeds-30m`입니다.
- 선택 근거(`selectionBasisRef`)와 fact `sourceRef`는 영문자·숫자로 시작하고 `#`·`//`·`.`·`..` 경로 조각을 쓸 수 없습니다.
  숨김 디렉터리 경로처럼 `.`으로 시작하는 참조는 `unsafe-reference:<field>`입니다.
- 쓰기 범위가 있는 task의 `impactRisk`가 intake가 판정한 요청 risk보다 낮으면 `risk-downgrade`입니다. 쓰기 범위가 빈 explorer·researcher의
  `read`·`extract`와 `knu_reviewer`(kind `review`)는 비교하지 않고 등록하며, prepare 결과와 task 기록의 `requestRisk`에 두 위험을 남깁니다.
  Envelope 위험 값이 `low`·`medium`·`high` 밖이면 모든 task가 `risk-downgrade`입니다.
- Task `readScope`가 빈 배열이면 model policy가 `invalid-input`으로 거부합니다.
- Task 분류 field(`kind`·`impactRisk`·`complexity`·`uncertainty`·`childValue`)의 허용 값·뜻·profile 조건은
  [분류 field 값 표](../../agent-workflows/adapters/claude-model-profiles.md#분류-field-값과-profile-입장-조건)입니다. 허용 밖 값은 `invalid-input`이고 입력 사유는
  `invalid-value:nativeRequest.task.<field>`(준 값 앞 60자와 허용 값)입니다. `childValue`는 1~300자 글이어야 하고 빈 값·301자 이상·
  글이 아닌 값은 그 규칙을 말하는 입력 사유로 거부합니다. `uncertainty`는 결과 사실의 불확실성이 아니라 task 정의
  (범위·acceptance·oracle)가 정해졌는가이고 `complex-critical` 밖 profile은 `resolved`만 받습니다(`uncertainty`). Profile 사유
  `kind`·`impact-risk`·`complexity`·`uncertainty`·`critical-signal`·`role`·`effort-tier`·`child-value`는 사유마다 고른 profile이
  받는 값과 그 값을 받는 다른 profile을 한 줄로 안내합니다. `kind-role`은 profile이 아니라 kind와 역할의 짝이 정하므로 안내 줄이
  그 kind가 받는 역할과 그 역할이 받는 kind를 적습니다.
- Kind `build` spec은 `prepare`와 등록 모두 `implementation-retired`로 거부합니다. 구현 child 경로(build kind와 executor 역할)는
  철회됐습니다. Parent가 직접 구현하고 그 diff를 `/knu-review --parent-subject`로 리뷰받습니다.
- Task `facts`에는 kind별 필수 fact가 모두 있어야 하며, 빠지면 `required-facts`입니다. 필수 fact는 model policy 기준으로 다음과
  같습니다.

  | kind      | 필수 fact                                                                                        |
  | --------- | ------------------------------------------------------------------------------------------------ |
  | `extract` | `source-bound`, `fixed-input`, `single-step`, `output-schema`, `acceptance`, `independent-check` |
  | `read`    | `source-bound`, `bounded-scope`, `acceptance`, `oracle`, `independent-qa`                        |
  | `review`  | `source-bound`, `bounded-scope`, `acceptance`, `oracle`, `independent-qa`, `fresh-context`       |

- Effort는 역할 파일의 `effort`가 정합니다. 등록은 그 값(`medium`·`high`·`xhigh`)을 기대값으로 기록하고, 없거나 다른 값이면
  `invalid-role-effort`입니다. Model policy는 `knu_explorer_xhigh`를 `bounded-extraction`과 거기서 결속한
  1단계 재시도(`bounded-standard`)에서만 허용합니다. 어긋나면 `effort-tier`입니다. `bounded-extraction`은 `knu_explorer_xhigh`만
  받아 `knu_explorer`는 `role`이고, `knu_explorer_xhigh`는 kind `extract`만 받아 그 밖은 `kind-role`입니다.
- 추출(kind `extract`)은 impact `low`·complexity `bounded`·uncertainty `resolved`일 때만 독립 QA 없이 등록됩니다. 쓰기 범위가 빈
  `knu_researcher`는 kind `read`·`extract` 모두 독립 QA 없이 등록되고, 정산이 Parent 인용 대조 출력(`quoteCheck`)을 요구합니다.
  어느 profile이든 그 밖의 추출과 다른 kind는 `reviewDisposition.required:true`나 연결된 review가 없으면
  `independent QA required for this profile`입니다.
- Reviewer 없는 researcher 정산은 인용 대조 출력이 없으면 `researcher without a linked reviewer requires a quote-check output`,
  출력의 task id·응답 digest가 다르면 `quote-check-task-mismatch`·`quote-check-response-mismatch`, 응답에 없는 주장을 대조했으면
  `quote-check-claim-not-in-response:<url>`, 출력을 읽지 못하면 `quote-check-output-unreadable`·`quote-check-output-invalid`로
  거부합니다. 출력 파일이 저장소 밖(scratchpad 포함)이거나 native task evidence(`.artifacts/state/claude-native/`) 안이어도
  `quote-check-output-unreadable`입니다. 판정 파일의 `quoteCheck`가 template 그대로 `null`이면 `quote-check-unfilled`입니다. `missing`·`raw-missing`·`no-quote`는
  거부 사유가 아니라 evidence 후보 제외입니다.
- Effort 판정은 `completion.json`에 고정하지 않고 `settle`·`complete`가 관측할 때마다 child transcript의 assistant 행 `effort`로
  합니다. Foreground 완료는 PostToolUse가 기록한 child transcript 위치를, background 완료는 정산한 transcript를 읽습니다.
  - `effort-transcript-pending`: transcript가 없거나 마지막 행이 미완성이거나 assistant 행이 아직 없습니다. Host가 transcript를
    비동기로 기록하므로 완료 직후에 나올 수 있습니다. Task 수명(`expiresAt`)이 지나도 그대로면 모델 능력표가
    effort 미지원으로 둔 ID를 포함해 `effort-unobserved`가 됩니다. 판정은 기록되지 않고 관측마다 다시 계산되므로, 그 뒤 transcript가 나타나 오류가 사라져도
    한 번 수명 만료 판정을 받은 task의 결과는 쓰지 않습니다.
  - `effort-transcript-foreign`: 경로·세션·child·prompt가 등록과 맞지 않거나, 정확한 판으로 등록했는데 다른 모델이 있습니다.
  - `effort-transcript-too-large`: child transcript가 한도(`CHILD_TRANSCRIPT_BYTE_LIMIT`, 64 MiB)를 넘습니다. 한도는 메모리
    보호이며, 그 아래에서는 크기와 관계없이 모든 행을 검사합니다.
  - `effort-unobserved`: assistant 행에 `effort`가 없습니다. 이미 기록된 행은 바뀌지 않습니다.
  - `effort-mismatch`: 관측 effort가 역할 파일의 기대값과 다릅니다.
  - 뒤의 두 사유는 역할 표 `CLAUDE_ROLE_MODELS`에 있는 모델의 행과 정확한 판으로 등록한 task에서만 거부입니다. 그 밖의 모델은
    `effortDiffers`로 남기고 받으며, 능력표가 effort 미지원으로 둔 ID의 행은 보지 않습니다
    ([역할 effort](../../agent-workflows/adapters/claude-model-profiles.md#역할-effort와-effort-변형)).
- 모델 판(`expectedResolvedModel`, `--reviewer-model`)은 `claude-`로 시작하는 전체 ID여야 하고, 아니면 `exact expected model required`입니다.
  `exactModel`(`--exact-model`)은 판과 함께만 적습니다. Agent 도구는 alias 네 개만 받으므로 그 판의 계열에 alias가 없고 역할 정의의
  ID와도 다르면 그 판을 고를 수 없어 `exact-model-alias-missing`입니다.
- 공통 intake가 모든 한국어 조사 표현을 읽기 intent로 분류하지는 않습니다. `조사해줘`·문장 끝 `조사`는 `analyze`지만
  `살펴봐줘`·`확인해줘`, `원인` 없이 쓴 `파악해줘`처럼 인식하지 않는 표현은 `unknown`으로 남습니다. 추출 요청의 `나열해줘`·
  `추출해줘`도 `unknown`이라 등록이 `intake-not-child-ready`로 거부됩니다.
- `prepare --spec`·`settle --judgment`에 준 파일이 symlink면 `artifact symlink`로 거부합니다. 조상 디렉터리의 symlink(macOS
  `/var` → `/private/var` 등)는 풀어 읽습니다.
- 공통 PASS 규칙은 `notRun`·`knownGaps`·coverage gap이 하나라도 있으면 PASS를 거부합니다. 읽기 전용 reviewer에게 검증 명령을
  실행하지 말라고 하면서 실행 결과 칸을 비우게 하면, 실행하지 않은 검증이 `notRun`으로 들어가 PASS가 거부됩니다.
- 읽기 전용 reviewer는 packet의 runner(`authority.runnerOwner`)가 될 수 없습니다.
- Helper가 만든 review는 결과 template 파일과 runner 파일(runner 기록)의 digest를 등록 prompt에 결속합니다. Reviewer 결과의
  `commandsActuallyRun`이 runner 파일의 기록과 하나라도 다르면(추가·삭제·변경) 정산을 거부합니다.
- `parent-adjudication` reviewer는 native subject가 없어 `settle --judgment`로 정산할 수 없습니다.
- Read-only subject의 응답은 helper가 `subject-response.txt`에 한 번 쓰고 reviewer 등록 때 정산된 응답과 대조합니다. 파일을 고치면
  거부됩니다. 다른 native task 기록은 대소문자를 바꾼 경로,
  symlink, `.artifacts` 아래에서 연결된 디렉터리, Parent subject 경로로도 `native task evidence is not review input`으로
  거부됩니다. `.artifacts` 밖 디렉터리 안의 symlink와 hard link는 탐지하지 않으므로 native 기록을 연결해 두지 않습니다.
- 리뷰 회차 입력: `--round`는 양의 정수이고, 2회차부터 `--previous-result`가 필요하며 1회차에는 줄 수 없습니다. 직전 결과는
  root 안의 일반 파일로 native task 기록이 아니며, verdict·findings가 있는 result JSON이거나 1회차 그룹의 `review-adjudication/v1`
  처분 기록입니다. 처분 기록이면 기록이 가리키는 result마다 같은 조건을 보고, 기록 자체가 validator 규칙을 어기면
  `previous-result-invalid: adjudication record <kind> <id>`입니다. 2회차부터 처분 기록의 round는 N-1이어야 하고
  (`previous-result-round-mismatch`), 4회차부터는 직전 세 회차가 quality stop이면 세 칸을 채운 표 파일, 앞 회차 사슬이 끊기면 표
  파일을 판정 입력으로 받습니다(`stop-analysis-required`·`stop-analysis-invalid`·`stop-analysis-stale`·`stop-analysis-cells-missing`,
  [same-host review](../../agent-workflows/adapters/claude-same-host-review.md#same-host-independent-review)). `--criteria`는 `review-criteria/` 아래 있는 기준 문서 id 목록이거나
  `none` 하나입니다. `none`은 기준 문서 없이 리뷰하는 비교 측정(교정·baseline) 전용 값이고 필수 리뷰에는 쓰지 않습니다.
- Ignored 리뷰 입력: review snapshot은 tracked·비ignored 파일만 결속합니다. 그래서 helper는 reviewer read path 중 ignored read path
  아래 파일과 기록 위치(`.plans/`·`.artifacts/`·`.local-docs/`) 아래 ignored 파일(runner 출력, 2회차 직전 결과 포함)을 따로
  고정합니다. Ignored read path 아래 파일은 `.artifacts/state/claude-review-packets/<reviewId>.inputs/`에 원래 경로 그대로 복사해
  reviewer가 사본을 읽고, ignored가 아닌 read path 아래 파일은 원본을 그대로 결속합니다. 두 경우 모두 digest를
  `<reviewId>.inputs.json`에 쓰고(사본은 `copies`에 원본 경로와 함께) prompt 마지막 줄 `KNU_REVIEW_INPUTS_FILE:<path> <sha256>`로
  결속합니다. `prepare`·`settle`·builder 완료가 reviewer의 read 범위에서 대상을 다시 계산해 대조합니다.
  - `review-input-stale: <path>`(등록)·`review-input-changed:<path>`(정산): 사본이나 원본으로 결속한 파일이 생기거나 사라지거나
    바뀌었습니다. 사본을 만든 뒤 원본만 바뀐 것은 거부가 아니라 settle 결과 `reviewInputOriginalsChanged`의 기록입니다. 다만
    reviewer의 Read·Grep·Glob이 그 원본이나 상위 디렉터리를 path로 지목한 것이 transcript에 보이거나, reviewer의 읽기를 가릴 수
    없는 정산(transcript를 읽을 수 없음, 그 밖 도구, `REPL` 안 읽기의 행이 없거나 묶이지 않음, 대소문자만 다른 대상)이면 `review-input-changed:<원본 경로>`입니다. Path 없는
    검색과 저장소 root 검색은 원본을 지목한 것이 아니어서, 그런 검색만으로 저장소 전체 판정이 된 정산은 기록만 남깁니다.
  - `review-input-manifest-changed`: manifest 파일이 prompt의 digest와 다릅니다.
  - `review-input-manifest-missing`: 대상 ignored 입력이 있는데 prompt에 줄이 없습니다. Lead가 줄을 지운 spec, 줄을 쓰기 전 helper로
    만든 reviewer, `register --input` 직접 등록이 해당합니다. Native subject review는 runner 출력이 늘 대상이라 이전 helper로 만든
    reviewer를 지금 정산하거나 builder에 연결하면 이 사유가 먼저 나옵니다.
  - `review-input-manifest-invalid`: 줄 형식이 틀리거나, 경로가 helper 디렉터리 밖이거나, manifest를 읽을 수 없거나 JSON이 아니거나,
    `copies` 형식이 틀립니다.
  - `review-input-too-large`: 대상이 2,000개, 파일 하나가 8 MiB, 합계가 32 MiB를 넘습니다.
  - `review-input-not-a-file`: 복사할 대상이 일반 파일도 symlink도 아닙니다.
  - `review-input-path-case`: read path가 저장된 이름과 대소문자만 다릅니다. 대소문자를 무시하는 파일 시스템은 그 경로로 파일을 읽어 주지만
    Git은 아무것도 내지 않아 결속이 비게 되므로 거부합니다.
  - 그 밖의 비ignored 디렉터리 안 ignored 파일(package 의존성·build 산출물), symlink가 가리키는 파일의 내용(링크 문자열만 결속),
    runner가 실행된 시점의 입력은 결속하지 않습니다.
- Runner 파일: `review`는 결과에 옮길 runner 기록(`commandsActuallyRun`)을 `<reviewId>.runner.json`에 쓰고 prompt 줄
  `KNU_REVIEW_RUNNER_FILE:<path> <sha256>`과 prompt 기록으로 결속합니다. 등록 뒤 그 파일이 바뀌거나 사라지면
  `review-runner-file-changed`입니다. Reviewer 결과의 `commandsActuallyRun`이 그 파일의 기록과 다르면 지금처럼
  `review commandsActuallyRun differs from the bound runner records`입니다. 같은 `command`의 기록 둘은 `label`이 달라야 하고,
  `label` 없이 같으면 `records[<n>].command repeats records[<m>]`으로 거부합니다. Runner 식별자는 ASCII 글자·숫자로 시작해 글자·숫자·
  `_`·`-`만 쓰는 64자 이하 이름이라, 한글 세션 이름은 `runner identifier required: …`로 거부합니다.
- 결과 template 파일: `review`는 결과 template을 `<reviewId>.template.json`에 쓰고 prompt 줄
  `KNU_REVIEW_RESULT_TEMPLATE_FILE:<path> <sha256>`과 prompt 기록(`template`)으로 결속합니다. 등록 뒤 그 파일이 바뀌거나 사라지면 `review-template-changed`입니다. Native
  subject는 그 reviewer를 연결한 subject 정산이 reviewer의 helper 디렉터리 추출(requirement·binding·초안 절·범위 기록·runner·template)을
  다시 대조하므로, reviewer 정산 뒤 추출이 바뀌거나 prompt 기록이 사라져도 subject 정산이 거부됩니다.
- Prompt 한도: reviewer prompt는 12,000자까지입니다. 넘으면 부분별 글자 수(`instructions`·`runner records`·`acceptance and criteria`·
  `context`·`round`·`files`)가 사유에 붙습니다. 결과 template과 packet은 파일이라 acceptance가 많아도 prompt가 길어지지 않고, 보통은
  runner 기록 줄(`runner records`)이나 기준 문서 줄이 큽니다.
- Read 경계 hook: 읽기 역할 넷(`knu_reviewer`·`knu_researcher`·`knu_explorer`·`knu_explorer_xhigh`) frontmatter의 PreToolUse
  hook이 path 없는·빈 path·저장소 root와 그 상위·read 범위(reviewer는 `readScope`와 packet `allowedReadPaths`, 나머지는
  `readScope`) 밖 Grep·Glob을 거부하고 task 디렉터리 `review-read-denials.jsonl`에 줄로 남깁니다. 정산은 그 기록에 있고 child
  transcript의 결과가 그 거부인 호출만 의존 판정에서 빼므로 저장소 전체 판정(`basis: repository`)이 되지 않습니다. 기록에 읽지 못하는
  줄이 있으면 기록 전체를 쓰지 않습니다. 기록은 있는데 transcript 결과가 성공이거나 없으면(hook이 기록 뒤 답을 내기 전에 끝남) 그
  검색은 실행된 것이고 `dependencyJudgment.reason`이 `read-denial-unconfirmed:<Tool>`인 저장소 전체 판정입니다. Read는 거부하지
  않습니다. Reviewer의 read 범위 밖 Read 대상은 `readOutsidePaths`에 기록만 하고, 나머지 역할의 Read는 의존 판정에 들며
  `readOutsidePaths`는 비어 있습니다. Child task를 찾지 못하면(transcript·marker·task 기록이 맞지 않을 때)
  path 없음·root·상위만 거부하고 기록을 남기지 않습니다. 신뢰하지 않은 폴더 세션처럼 hook이 돌지 않으면 거부도 기록도 없습니다.
- Adapter identity: 등록 때와 hook·정산 때의 identity가 다르면 `adapter/role/settings drift`입니다. Source digest는
  `native-session.mjs`·`native-task-helper.mjs`·hook 진입 dispatcher `scripts/htyc.mjs`에서 시작하는 정적 import 닫힘의 파일들이고
  역할 파일과 settings digest가 함께
  듭니다. 닫힘 밖 `scripts/agents/claude`·`scripts/agents/common` script(dispatch 전 검사 도구 등)의 변경은 거부하지 않고
  `identityOutsideChanges`에 기록합니다.
- 2회차 범위: Parent subject의 2회차 이상은 `review-run`이 직전 회차의 범위 기록과 지금 tree를 비교해 `deltaScope`를 정합니다.
  `review`를 직접 부르면 범위가 없어 `delta-scope-required`입니다. Reviewer가 읽는 범위 기록(delta 회차면 늘 read path)이 등록 뒤
  바뀌면 `review-scope-changed`, 초안의 `## Verification` 절 추출이 바뀌면 `review-verification-changed`입니다.
- Runner log 검사: `runner-log-check.mjs`는 record가 가리키는 log마다 마지막 줄 전체 `exit=<n>` 줄을 record `exit`와 대조합니다
  (`exit-mismatch`). 그 앞에 줄 전체 `exit=<n>` 줄이 더 있고 0이 아닌 값이 있는데 record `exit`가 0이면, 한 log에 여러 실행을 이어
  적어 앞선 실패가 끝 exit에 가려진 것으로 보고 `repeated-step-exit-hidden`입니다. `rg exit=1`처럼 명령 이름을 붙인 줄은 세지 않습니다.
- 이어 쓴 record: `carriedFrom`은 Parent subject `review-run` 2회차부터(`--previous-result` 필요)만 받고 1회차·native subject·
  `review` 직접 실행·Codex 경로는 `carry-path-unsupported`나 `carry-basis-missing`입니다. `carried-record-mismatch`는 record가 만든
  회차 runner 파일과 다르거나 그 log가 그 뒤 바뀐 것, `carried-header-mismatch`는 `carriedFrom`이 log를 만든 회차가 아닌 것,
  `carry-round-diff-not-docs`는 그 회차 뒤 `.md` 아닌 변경·새 `.md`·지운 `.md`가 있거나 그 회차 범위 기록이 없어 회차 diff를 알 수
  없는 것, `carry-doc-referenced`는 `scripts/`
  파일이 바뀐 문서를 이름으로 가진 것입니다. 모두 그 record를 이번 회차에 다시 실행해 기록하면 풀립니다. `carry-confirm-exists`는
  이어 쓴 회차의 `--out` 아래 `confirm/evidence.json`이 등록 전에 이미 있는 것(앞 등록과 같은 `--out`이거나 확인 실행이 등록 전에 옮김)이라,
  새 `--out`으로 다시 등록하고 확인 실행을 다시 돌려 그 등록 뒤에 새 `--out` 아래로 옮깁니다.
- 확인 대조: `carry-confirm-pending`은 확인 실행이 `<out-dir>/confirm/evidence.json`을 아직 옮기지 않은 것(확인 실행이 끝나지 않았거나
  끝난 기록을 다른 이름으로 둠)이라 확인 실행이 끝나 그 경로로 옮긴 뒤 같은 명령으로 다시 정산합니다. `carry-confirm-missing: <record>`는 그 이름의 확인 record가 없고, `carry-confirm-mismatch: <record>`는
  확인 실행의 exit·조각·test 결과 줄이 이어 쓴 결과와 다르거나 이어 쓴 출력이 등록 뒤 바뀐 것(확인 실행이 그 log에 덮어씀 포함)이며, `carry record`는 `<reviewId>.carry.json`이 없거나 prompt 기록 digest와
  다르고, `snapshot`은 확인 실행 중 checkout이 바뀐 것입니다. 결과를 쓰지 않으므로 확인 기록을 이번 회차 record로 써서
  `review-run`을 다시 실행합니다.
- `review-run`의 참조 검사: `plan-reference-check`는 exit code가 아니라 기준 대비로 판정합니다. 기준(`--plan-baseline`)과 view
  (`--plan-view`)에 함께 돌려, 옮긴 계획은 목적지 경로로 맞춘 뒤 기준에 없던 위반이 있거나 새 unavailable 대상이 checkout에 없으면
  실패입니다.
- Reviewer prompt 기록: `review`는 reviewer마다 prompt의 sha256을 `.artifacts/state/claude-review-packets/<reviewId>.prompt.json`에
  한 번 쓰고, registry는 모든 `knu_reviewer` 등록에서 그 기록과 prompt를 대조합니다. Review id는 native subject면 packet id
  `review-<reviewId>`, Parent subject면 prompt의 `KNU_REVIEW_PACKET_FILE:` 경로에서 얻습니다.
  - `review-prompt-changed`: 등록한 prompt가 `review`가 만든 prompt와 한 글자라도 다릅니다. Spec의 prompt를 손으로 고쳤거나 다른
    구성원의 기록과 섞인 것입니다.
  - `review-prompt-unbound`: 기록이 없거나 review id를 얻을 수 없습니다. Prompt에서 packet 파일 줄을 지웠거나, 기록 파일을 지웠거나,
    `review` 없이 만든 prompt를 직접 등록한 것입니다.
- Parent subject 입력: `paths`의 `.codex/state/`·`.claude/projects/` 아래 경로는 host·세션
  상태라 `local-state-path:<path>`로, Home(`~`) 경로와 절대 경로는 저장소 기준 상대 경로가 아니라
  `path-not-repository-relative:<path>`로 거부합니다(`lifecycleDraft`도 같음). 추적 `.claude/` 설정·skill·역할 파일은 해당하지
  않습니다. 등록이 `unsafe-path`로 거부할 read path(Unicode 글자·숫자, `.`·`_`·`-`·괄호·대괄호 밖 문자가 든 경로 조각, NFC가 아닌 경로 등)는 `review`가
  파일을 쓰기 전에 같은 사유로 거부합니다. Untracked 경로의 `[`·`]`는 snapshot 검사(`adapter-contract.mjs`)가 그대로 막아 commit한
  경로만 등록됩니다.
  Ignored 입력은 사본 경로로 읽으므로 이름과 무관하게 등록됩니다. `request`에 완료형 구현
  서술 문장(`고쳤다`·`구현했다` 등)이 있으면 `request-implementation-marker` 경고와 packet `evidence.environment`의 문장 수만 남고
  리뷰는 진행됩니다. 걸린 문장은 packet `objective`(request 요약)에 그대로 남습니다.
- `requirementSections`: plan의 지정 절만 `<reviewId>.requirements.md`로 잘라 reviewer read path에 넣습니다. Heading은 `#`를 뺀
  정확한 문자열이며 code fence 안 줄은 heading이 아닙니다. 없으면 `requirement-heading-missing`, 두 번 이상이면
  `requirement-heading-duplicate`, root 안의 일반 파일이 아니면 `requirement-path-unreadable`, 형식이 `[{path, headings}]`가 아니면
  `requirementSections-invalid`, `paths`가 그 plan이나 그 위 디렉터리를 가리키면 `requirement-path-in-paths`입니다. 정산은 등록한 prompt나
  read 범위가 추출을 가리킬 때 추출이 prompt 기록의 digest와 다르거나 기록이 없으면 `review-requirements-changed`입니다.
- 요구 원본과 참조 경로: native subject `--requirement-source`와 Parent subject `requirementSources`는 사용자 요구 원본 파일을 packet
  요구 원천과 read path에 넣습니다. subject read path와 겹치면 `requirement-source-in-paths`, 저장소 파일이 아니면
  `requirement-source-invalid`, Parent subject에 `--requirement-source`를 주면 `requirement-source-native-only`입니다. Parent subject
  `referencePaths`는 read path에만 들고, `paths`와 겹치면 `reference-path-in-paths`, dirty·untracked 변경이 있거나 `--basis` commit부터
  HEAD까지 바뀌면 `reference-path-changed`입니다. `--basis`가 commit이 아니면(plan 참조) 비교하지 않고 출력 `warnings`에
  `reference-paths-unchecked`가 나옵니다. 목록이 서로 다른 경로의 배열이 아니면 `requirement-sources-invalid`·`reference-paths-invalid`,
  참조 경로가 저장소 파일·디렉터리가 아니면 `reference-path-invalid`입니다.
- 리뷰어 입력 추출: `review`는 고른 기준 문서에 걸린 binding 행을 `<reviewId>.binding.md`로, `lifecycleDraft`의 `## Lifecycle` 절을
  `<reviewId>.lifecycle.md`로 reviewer마다 쓰고 prompt 기록이 그 digest를 결속합니다. 정산은 등록한 prompt나 read 범위가 추출을 가리킬
  때 추출이 기록의 digest와 다르거나 기록이 없으면 `review-binding-changed`·`review-lifecycle-changed`입니다. Native subject
  reviewer는 review id를 packet id에서 얻어 binding 추출을 같은 방식으로 대조하고, `--judgment` 정산도 같은 사유로 거부합니다.
  binding이나 pack이 추출 규칙([리뷰어 입력](../../agent-workflows/review-criteria/README.md#리뷰어-입력)의 멈춤 조건)과 맞지 않으면
  0행으로 넘기지 않고 `binding-values-invalid`로 리뷰를 만들지 않습니다. 이 검사는 binding 전체의 형식(절 heading·표 머리·규약 행이
  기준 항목을 가리키는지·pack 발견)을 보므로, 리뷰 대상 경로가 걸리지 않는 행이 틀려도 관련 없는 리뷰까지 멈춥니다. 틀린 행 하나를
  0행으로 넘기면 걸려야 할 리뷰에서 그 규약이 조용히 빠지기 때문입니다. CLI 출력 경로가 없거나 규칙에 맞지 않으면
  `context-output-missing`·`context-output-invalid`입니다.
- RED 기록은 `purpose:"red"`와 1~255의 `expectedExit`를 함께 가져야 합니다. 실패한 프로세스 exit는 이 범위뿐이므로 한쪽만 있거나
  다른 값이면 거부합니다.
- builder 연결은 같은 subject를 검토한 **모든** reviewer의 결과를 확인합니다. 아직 결과가 기록되지 않은 reviewer(`unsettled`),
  hook이 기록하지 않은 reviewer 호출(hook 장애 중 재호출 등), 읽을 수 없는 세션 transcript, 정산 뒤 재개된 reviewer, 손상된 task 기록은
  FAIL을 숨길 수 있으므로 PASS 연결을 막습니다. 다른 checkout에서 복사된 기록(task.json의 `root`가 이 checkout과 다른 절대 경로 문자열)은 이
  subject를 가리키지 않으면 이 subject의 리뷰일 수 없어 건너뜁니다. 비었거나 깨졌거나 `root`가 없거나 절대 경로가 아닌 기록, symlink, 이 subject를 가리키는 복사본은
  `unreadable native task`로 막습니다.
- 1회차 그룹의 non-PASS 구성원은 Parent의 `review-adjudication/v1` 처분 기록이
  [builder 완료와 1회차 그룹](../../agent-workflows/adapters/claude-same-host-review.md#builder-완료와-1회차-그룹)의 조건을 모두
  만족할 때만 완료를 막지 않습니다. 그룹 밖 reviewer(PASS 포함), 같은 번호로 다시 보낸 구성원, 그룹 줄이 없는 단일 reviewer의
  FAIL은 처분 기록으로 마감하지 않습니다.

## 해결

- 등록 입력은 `node scripts/htyc.mjs claude:native prepare --spec <JSON file>`로 조립합니다. Spec은 Lead가 고른 role·profile·선택 근거·
  scope·acceptance·QA disposition·facts만 담고, helper는 수명(기본 15분, 최대 30분)·도구 목록·ID를 채워 register합니다.
  출력의 `dispatchAuthorized:false`는 host 권한이 아니라는 뜻입니다. 만료되면 새로 prepare합니다.
- 참조는 `plan:<Plan ID>/<절>`·`owner-request:<ID>`처럼 영문자로 시작하는 형식을 씁니다.
- `risk-downgrade`(쓰기 범위 task)는 요청 risk를 낮추지 말고 task `impactRisk`를 요청 risk 이상으로 올리거나 요청을 나눕니다.
  읽기 위임과 reviewer는 요청 문장을 바꿔 다시 등록하지 않습니다. 선언 위험으로 등록되고 `requestRisk`(`belowIntake:true`)가 남습니다.
- `required-facts`·빈 `readScope`의 `invalid-input`은 원인 절의 kind별 필수 fact와 `readScope` 규칙대로 spec을 고칩니다.
- `knu_explorer_xhigh`의 `effort-tier`는 Haiku 추출이면 `bounded-extraction`으로, Sonnet 추출·읽기면 `knu_explorer`로 다시
  prepare합니다. Effort 변형은 추출(`knu_explorer_xhigh`)에만 있습니다. `invalid-role-effort`는 역할 파일을 고치고 새 세션에서 관측한 뒤 위임합니다.
- `implementation-retired`는 구현을 위임하지 말고 Parent가 직접 구현한 뒤 `/knu-review --parent-subject`로 리뷰받습니다.
- `independent QA required for this profile`은 task 사실을 바꾸지 말고 `reviewDisposition.required:true`로 두고 review를 연결합니다.
  공식 근거 조사라면 쓰기 범위가 빈 `knu_researcher`로 등록하고 인용 대조로 정산할 수 있습니다.
- 인용 대조 거부는 `/knu-delegate`의 공식 근거 조사 절차대로 첫 `settle` 결과의 `quoteCheckResponsePath`를 `--response`로 다시
  대조하고, 응답에 있는 주장만 선택합니다. 출력 파일을 손으로 고치지 않습니다.
- `effort-transcript-pending`은 잠시 뒤 `settle --task`를 다시 실행합니다. 나머지 effort 사유(`effort-transcript-too-large` 포함)는
  그 결과를 쓰지 않고 새 task로 다시 위임합니다. `effort-transcript-too-large`는 task를 나눠 다시 위임하고 transcript를 손으로
  추출해 정산하지 않습니다. 수명이 지난 뒤의 `effort-unobserved`도 결과를 쓰지 않습니다. `effort-mismatch`는 역할 파일의 effort를 무시하는 설정이 있는지 먼저 확인합니다(`CLAUDE_CODE_EFFORT_LEVEL`
  환경변수, effort 상한 설정, 역할 파일을 바꾼 뒤 재시작하지 않은 세션).
- 모델 판 거부는 판이 필요 없으면 `expectedResolvedModel`·`exactModel`을 지우고 다시 `prepare`합니다. 한 판의 결과만 써야 하는 측정이면
  alias가 있는 계열의 전체 ID를 적습니다. `exact-model-alias-missing`이면 그 판은 등록한 호출로 고를 수 없습니다.
- 요청 문장은 분석·검토처럼 intake가 인식하는 동사로 씁니다. 추출 요청도 `나열해줘`·`추출해줘` 대신 `분석해줘`·`조사해줘`로 씁니다.
  분류를 우회하려고 intent를 직접 조작하지 않습니다.
- `invalid-value:<field>`와 분류 profile 사유는 [분류 field 값 표](../../agent-workflows/adapters/claude-model-profiles.md#분류-field-값과-profile-입장-조건)의 뜻대로 값을 고르고, 그 값을 고른 profile이 받지
  않으면 안내 줄의 다른 profile로 다시 prepare합니다. 거부를 피하려고 뜻과 다른 값을 넣지 않습니다. Task 정의가 정해지지 않았으면
  `uncertain`과 `complex-critical`입니다. 그 밖의 profile 사유는 안내 줄의 `next:` 행동을 따릅니다.
- Researcher·explorer의 read 경계 거부는 거부 기록으로 정산 의존 판정에서 빠지므로 결과는 쓸 수 있습니다. 거부 뒤 답에 gap이
  남으면 prompt에 Grep·Glob을 `readScope` 안 path로 부르라고 적거나, 넓은 질문이면 `readScope`에 찾을 top-level 디렉터리를
  나열해 새로 위임합니다. Glob `pattern` 거부(reviewer 포함)는 `..`이나 절대 경로로 path 밖에 닿은 것입니다. Child는 찾을 디렉터리를
  path로 주고 `pattern`은 그 아래 상대 pattern(`**/*.md` 등)으로 다시 부르며, Parent는 필요하면 그 규칙을 prompt에 적습니다. Brace가
  한도를 넘은 pattern은 나눠 부릅니다.
- 검증 명령은 Parent(runner)가 실행하고 `node scripts/htyc.mjs claude:native review`로 packet을 만듭니다. `review --subject <taskId>`만 실행하면
  이번 회차의 `snapshotDigest`와 `logHeader`가 나옵니다. Runner는 `logHeader`를 검증 로그 첫 줄에 두고, 각 기록을
  `{command, exit, environment, observedResult, outputPaths, sourceDigest}`로 남깁니다(`sourceDigest`는 그 digest,
  `outputPaths`는 `.artifacts/` 아래나 계획 단위 `work/` 아래). 이어서 `--runner-evidence <file> --basis <ref>`를 더하면
  packet·reviewer prompt·결과 template·reviewer spec이 나옵니다. 결과 template의 `commandsActuallyRun`은 runner 기록에서만
  채워지고 builder의 응답·추론은 packet에 들어가지 않습니다. Reviewer는 자신이 실행했다고 주장하지 않으며, 실행하지 않은 검증을
  PASS로 바꾸지 않습니다. 다른 회차의 digest나 추가 필드가 있는 기록은 거부됩니다. 선택 필드 `carriedFrom`(앞 회차 log를 이어 쓴
  record)은 Parent subject `review-run` 2회차부터만 받습니다(그 밖은 `carry-path-unsupported`).
- 수정 전 실패(RED)는 exit를 뒤집지 말고 `purpose:"red"`·`expectedExit`로 기록합니다. 기대와 같은 exit만 known failure에서
  빠지고, 다른 exit(0 포함)는 known failure로 남아 PASS를 막습니다.
- Read-only subject는 `review --subject <taskId>`로 그대로 review합니다. 응답을 Parent가 파일로 옮겨 `--parent-subject`로
  우회하지 않습니다. `subject response artifact does not match`는 artifact가 바뀐 것입니다. 손으로 고치지 말고 파일을 지운 뒤
  `review`를 다시 실행하면 정산된 응답으로 다시 씁니다.
- Parent가 직접 작성한 변경은 native subject task가 없습니다. `review --parent-subject <file> --session <session_id>`는 `settlement:"parent-adjudication"`을
  표시하고 QA가 필요한 일반 review task spec을 만듭니다. 이 reviewer는 `complete`로 PASS 정산되지 않습니다. Parent가
  reviewer의 `settle --task` 출력에서 `observationErrors`가 비었는지(effort 사유 포함)와 변경 경로, finding 재현으로
  판정합니다. 모델이 요청과 다른 것은 오류가 아니라 `modelUse`의 표시입니다. Source 대조는 settle이 합니다: `review-snapshot-mismatch`·`post-completion-source-drift`가 없으면 logHeader의 source와
  같습니다(저장소 전체 판정은 같은 tree의 fast-forward·squash merge도 같은 source로 보고 `headChanged`만 남기므로 `finalSnapshot`
  digest를 logHeader digest와 손으로 비교하지 않습니다). `completion.json`의 `valid`만으로는 판정하지 않습니다. Review를 만든 뒤 source가 바뀌면 `prepare`가 `review-snapshot-stale`로 거부합니다.
- Parent review의 settle `observationErrors`에 `review-packet-unread`가 있으면 reviewer가 prompt의 packet 파일을 성공적으로
  읽지 않은 것입니다. `review-packet-changed`는 packet 파일이 prompt의 digest와 다른 것입니다. `review-packet-missing`은 Parent reviewer spec의
  prompt에서 packet 파일 줄이 빠진 것입니다. 그런 prompt는 지금 등록부터 `review-prompt-unbound`로 거부되므로, Helper가 packet 파일 줄을 쓰기 전 버전으로 등록한 Parent reviewer를 지금 정산할 때 나옵니다. 세 사유 모두 결과를 쓰지 말고 파일을
  고치지 않은 채 `review-run`을 다시 실행해 새 reviewer로 재리뷰합니다(Parent subject의 2회차 이상은 `review` 단독을 받지 않음). `review-requirements-changed`(requirement 추출이나 그 prompt 기록이
  바뀌거나 사라짐)와 `review-binding-changed`·`review-lifecycle-changed`(binding 행 추출·초안 절 추출이나 그 prompt 기록이 바뀌거나
  사라짐, native subject reviewer 포함), `review-previous-result-changed`(prompt 기록이 결속한 helper 디렉터리의 직전 결과 파일이
  바뀌거나 사라짐)도 같습니다.
- `review-result-unparsed`는 Parent reviewer 응답이 text 한 조각이 아니거나, 그 결과 JSON text(울타리 줄이 없으면 전체, 있으면
  text를 끝내는 ` ``` `·` ```json ` 울타리 하나의 안)가 이 review 결과 template 모양의 JSON 객체(같은 `packetId`, `verdict` 문자열,
  `findings` 배열, `unjudgedBehaviors`가 있으면 배열)가 아닌 것입니다(울타리 둘·앞 글 안 울타리·닫는 줄 뒤 글·울타리 없는 앞 글 뒤 JSON·다른 packet id 포함). 모양은
  출력 `resultShape`(응답이 text 한 조각일 때)의 울타리 줄 수·앞뒤 글 길이에서, JSON 문법 오류(잘못된 escape 등)는 `resultParseError`의 자리에서 확인합니다.
  응답에서 JSON을 손으로
  잘라 결과로 쓰지 않고, 처분 기록 `reviews[].resultPath`에 응답 문자열을 저장하지 않습니다. 결과 없는 회차로 기록하고 `review-run`으로
  새 review를 만들어 재리뷰합니다(같은 reviewerSpec을 다시 등록하면 그 정산은 아래 `review-packet-settled`). 규칙은
  [정산 결과 파일과 packet 닫힘](../../agent-workflows/adapters/claude-same-host-review.md#정산-결과-파일과-packet-닫힘)이
  소유합니다.
- `review-packet-settled`는 그 packet을 다른 Parent reviewer task가 이미 정산한 것입니다(같은 reviewerSpec을 다시 등록함). 결과
  파일과 닫힘 기록은 첫 정산의 것이고 이 task는 쓰지 않습니다. 이 task를 `release --task <taskId> --ended`로 해제하고, 다시
  리뷰할 때는 `review-run`으로 새 review를 만듭니다.
- 첫 `settle --task` 출력이 `confirmPending: true`면 오류가 아니라 PASS에 확정할 줄이 있는 것입니다. 처분 기록을 쓰고
  `settle --task <taskId> --adjudication <파일>`로 닫습니다. 그 단계의 거부는 사유가 가리키는 것을 고칩니다:
  `review-adjudication-invalid`는 위반 줄의 처분, `adjudication-review-missing`·`adjudication-result-mismatch`는 처분 기록
  `reviews[]`의 task id와 결과 경로입니다. `review-result-changed`면 결과 파일을 고치지 말고 `review-run`으로 다시 리뷰합니다.
  `review-record-unreadable`도 그 packet의 기록이 깨진 것이라 고쳐 쓰지 않고 다시 리뷰합니다(native subject는 새 subject task로). `review-confirm-raised`는 이미 올린
  PASS이므로 결함을 고친 뒤 다음 회차로 갑니다. Native subject 정산의 `review-confirm-required: <task id>`는 그 reviewer의 PASS에
  확정할 줄이 남은 것이라, 그 reviewer를 `reviewAdjudication`과 함께 먼저 판정합니다(그 판정이 다른 이유로 `valid: false`여도 확정은 남음). 규칙은
  [정산 결과 파일과 packet 닫힘](../../agent-workflows/adapters/claude-same-host-review.md#정산-결과-파일과-packet-닫힘)이 소유합니다.
- `review-prompt-changed`·`review-prompt-unbound`는 prompt나 기록을 고쳐 맞추지 않습니다. `review` 출력의 `reviewerSpec`(그룹이면
  구성원 각자의 spec)을 그대로 `prepare`하고, 바꿀 것이 있으면 `review`를 다시 만듭니다.
- `local-state-path`는 그 경로를 `paths`에서 빼고 리뷰 대상인 추적 파일만 줍니다. `path-not-repository-relative`는 저장소 root 기준
  상대 경로로 고칩니다. `unsafe-path:nativeRequest.task.readScope:<path>`는 그 추적 파일을 `paths`에서 빼거나 등록할 수 있는
  이름의 경로로 줍니다. `request-implementation-marker` 경고는 `request`를
  요구사항 문장(사용자 요청·issue·plan acceptance)으로 고쳐 `review`를 다시 실행합니다. `requirement-heading-*`는 plan의 heading을
  `#`를 뺀 그대로 적거나, 같은 heading이 두 번 있으면 plan heading을 고유하게 만든 뒤 다시 실행합니다. `requirement-path-in-paths`는 그
  plan이나 디렉터리를 `paths`에서 빼고 판정 원본 절은 `requirementSections`로만 줍니다.
- `binding-values-invalid`는 메시지가 가리키는 binding 절 heading·표 머리·행이나 pack을 고친 뒤 `review`를 다시 실행합니다(binding·pack을
  고치는 변경이면 그 수정도 리뷰 대상에 넣음). 관련 없는 리뷰가 멈췄으면 그 행을 고친 commit을 먼저 두고(또는 그 행을 고치는 PR이
  merge된 뒤) 리뷰를 다시 만듭니다. 검사를 건너뛰는 option은 없습니다. `context-output-missing`은 추출 kind의 `-out` flag를 더하고,
  `context-output-invalid`는 리뷰 대상·원본과 겹치지 않는 저장소 안 새 상대 경로(Codex는
  `.artifacts/state/codex-native/<sessionId>/<reviewId>.binding.md`·`<reviewId>.lifecycle.md`)를 줍니다.
- `commandsActuallyRun` 불일치는 reviewer가 runner 기록을 바꾼 것입니다. 결과를 고치지 말고 `review-run`으로 새 review를 만들어 다시
  review합니다.
  `review-runner-file-changed`·`review-scope-changed`·`review-verification-changed`·`review-template-changed`도 파일을 되돌려 맞추지
  않고 `review-run`을 다시 실행해 재리뷰합니다. `reviewer-prompt-exceeds-12000-chars`는 사유의 부분별 글자 수에서 큰 부분(보통
  `runner records`)을 줄입니다: runner 기록을 합치거나 `observedResult`를 결과 조각으로 줄입니다. `requirement-source-in-paths`·
  `reference-path-in-paths`는 그 경로를 한쪽에만 두고, `reference-path-changed`는 그 파일을 `paths`로 옮겨 리뷰 대상에 넣습니다.
  `runner identifier required`는 한글 세션 이름 대신 ASCII 별칭(예: `oss-review-p6-pr4`)을 runner 식별자로 씁니다. Review-read
  hook 거부는 reviewer가 path를 read 범위 안 경로로 주어 다시 부르면 되고, 거부 기록이 정산을 막지 않습니다. 같은 `command` 기록의 거부는 기록마다 `label`(두 실행의 차이)을 더합니다.
- `review-run failed checks=…`는 `review-run.json`의 `checks[].outputPath` 출력을 읽고 원인을 고친 뒤 runner부터 다시 실행합니다.
  등록된 task가 없으므로 release할 것이 없습니다. `refused=…`는 `error`의 사유를 이 문서에서 찾아 해소하고, `registered`에 task id가
  있으면 `release --task <taskId> --not-dispatched`로 닫은 뒤 다시 실행합니다. `error=…`(`unexpected: true`)는 `error`의 Git·파일
  오류를 해소하고 같은 방법으로 `registered`를 닫습니다. `checks=plan-view-binding`은 promote view를 지금 staged 파일로 다시 만들고
  기준이 view를 만든 `.plans` 사본인지 확인합니다.
- `exit-mismatch`는 record `exit`를 log의 끝 exit 줄과 맞추거나 log에 끝 exit 줄을 남깁니다. `repeated-step-exit-hidden`은 실패한
  실행과 통과한 실행을 record(와 log) 둘로 나누고, 수정 전 실패면 RED 기록(`purpose:"red"`·`expectedExit`)으로 둡니다. 검색의 0건
  exit를 줄 전체 `exit=1`로 적은 것이면 `rg exit=1`처럼 명령 이름을 붙여 적습니다.
- `delta-scope-required`는 `review` 대신 `review-run`을 같은 인자와 `--out`으로 실행합니다. 전 범위가 필요하면
  [QA 리뷰 회차](../../agent-workflows/qa.md#리뷰-회차)의 조건에 해당하는 항목을 `--risk-trigger`로 선언합니다.
- `adapter/role/settings drift`는 등록 뒤 등록·정산 code(정적 import 닫힘)·역할 파일·settings가 바뀐 것입니다. 그 task의 결과는 쓸
  수 없으므로 child 종료를 확인해 release하고 다시 등록합니다. `identityOutsideChanges`·`reviewInputOriginalsChanged`만 있으면
  결과는 유효하고, 바뀐 원본은 사본 디렉터리의 그 회차 판과 대조해 다음 회차 입력에 반영합니다.
- `parent-adjudication` 거부는 정상입니다. `settle --task <reviewerTaskId>`로 관측만 정산하고 아래 Parent 판정 절차를 따릅니다.
- `unsettled`는 해당 reviewer의 완료 알림을 기다려 정산한 뒤 다시 연결합니다. 결과 없이 release했다면 되돌릴 수 없습니다.
- `unreadable native task`의 기록이 다른 checkout(지운 linked worktree 등)에서 복사된 것이면(task.json의 `root`가 이 checkout과 다른 경로) 그
  디렉터리를 저장소 밖 보관 절차로 `<archive>/artifacts/` 아래에 옮깁니다. 계획 단위 `work/`(이행 중 옛 모양 계획은
  `.artifacts/plans/`)는 리뷰 입력 위치이고 리뷰 입력 검사는 옮긴 native 기록을 알아보지 못하므로 그곳에 두지 않습니다. Worktree 증거를 가져올 때 runtime 기록을 가져오지 않는 규칙과 보관 절차는
  [Local artifacts](../../../../.artifacts/README.md#배치-규칙)입니다. 이 checkout의 기록이면 아래와 같습니다.
- 나머지 builder 연결 거부는 기존 결과를 신뢰할 수 없다는 뜻입니다. 기록을 고치거나 지우지 말고, hook을 확인한 뒤 새 builder task와
  새 review로 해소합니다.
- FAIL은 review 완료입니다. Finding을 판정하고 수정한 뒤 새 builder task와 새 review로 해소합니다. 다른 reviewer의 PASS를
  연결해 FAIL을 덮을 수 없습니다. 예외는 1회차 그룹에서 Parent가 재현해 기각한 non-PASS 구성원뿐입니다.
- 회차 입력 거부: `--round <N>`을 줍니다. 2회차부터는 직전 회차 result 파일이나 처분 기록을 `--previous-result`로 주고,
  1회차에는 빼고 `--criteria`의 빈 목록·중복·없는 id와 `none`을 다른 id와 섞은 목록을 고칩니다. 처분 기록이 가리키는 result 파일을 고쳐 맞추지 말고 기록의 경로를
  고칩니다. `previous-result-round-mismatch`면 `--round`를 처분 기록 round + 1로 고치거나 그 회차의 처분 기록을 줍니다.
  `stop-analysis-required`면 그 subject의 처분 기록으로 `node scripts/agents/common/review-stop-analysis.mjs build`로 표를 만들어
  (quality stop이면 세 칸을 채움) `--stop-analysis`로 주고, `stop-analysis-stale`이면 표를 다시 만들며, `stop-analysis-invalid`의
  사슬 기록 detail이면 그 회차 기록을 detail이 적은 사슬 기록(1회차는 그 기록과 같은 그룹의, 사슬 기록이 담지 않은 구성원 기록까지)으로
  바꿉니다. 표의 기록이나 칸 값을 손으로 고쳐 맞추지 않습니다.
- `review-input-*`는 입력을 되돌려 맞추지 않습니다. 그 reviewer 결과를 쓰지 말고 `review-run`으로 review를 다시 만들어 새 reviewer로 재리뷰합니다.
  이전 helper로 만든 reviewer의 `review-input-manifest-missing`도 같습니다. 재발을 막으려면 `review` 생성부터 그 reviewer 정산과
  연결 builder 완료까지 사본 디렉터리(`<reviewId>.inputs/`)와 원본으로 결속한 ignored 경로를 바꾸지 않고, 정산 뒤 쓰는 result·처분
  기록·재현 로그는 리뷰 read path 밖에 둡니다. Ignored read path의 원본은 리뷰 중 고쳐도 기록만 남습니다. Reviewer가 그 원본이나 상위 디렉터리를 path로 지목해 읽었거나 읽기를
  가릴 수 없는 정산이면 거부됩니다.
  `review-input-too-large`는 read path를 좁히고, `review-input-not-a-file`은 그 대상을 read path에서 빼고,
  `review-input-path-case`는 read path를 저장된 대소문자로 고칩니다.
- 1회차 그룹 입력 거부: 구성은 1회차에만, 인원은 2·3명, `--composition`과 `--reviewers`는 함께, `e3`는 `--criteria`와 함께 줍니다.
  `e3`는 기준 항목을 나누므로 `--criteria none`과 함께 쓸 수 없습니다(`composition-e3-criteria-required`).
  `criteria-items-too-few`는 고른 기준 문서의 항목이 인원보다 적은 것이므로 인원을 줄이거나 `e2`를 씁니다.
  `unsafe-reference:selectionBasisRef`는 `--basis`를 `plan:<Plan ID>/<절>`처럼 영문자로 시작하는 형식으로 고칩니다.
- `review-adjudication-required`·`review-adjudication-invalid`·`review-adjudication-result-mismatch`는 처분 기록을 고칩니다. 기록은
  round 1이고, 결과를 전달한 구성원을 모두 `reviews`에 두며, 각 `resultPath`는 전달된 result를 그대로 저장한 파일입니다. Result
  파일을 고쳐 맞추지 않습니다.
- `review-adjudication-invalid: duplicate-result-id`는 구성원이 `m<i>-` id 접두 지시를 어겨 두 result에 같은 finding id가 있는
  것입니다. 기록이나 result를 고쳐 풀 수 없으므로 native 경로는 새 builder task와 새 review로 갑니다. Parent 경로는 구성원마다
  기록을 하나씩 쓰고(구성원 사이 `duplicateOf` 없음) 그 사실을 처분 요약에 적습니다.
- `review-blocking-not-rejected`는 기각하지 않은 blocking finding이 남은 것이고, `review-rejection-unbound`는 기각 근거가 같은
  snapshot의 재현 로그가 아닌 것입니다. 재현 실행을 첫 줄이 builder snapshot의 `logHeader`인 로그로 `.artifacts/` 아래나 계획 단위 `work/` 아래에 남기고 `reason`에
  backtick 경로로 적습니다. 리뷰 전 runner 출력은 다른 경로 표기나 같은 bytes의 사본으로도 근거가 되지 않습니다. 재현되면 기각하지 말고 수정한 뒤 새 builder task로 갑니다.
- `review-gap-not-rejectable`·`review-not-run-not-rejectable`·`review-group-mismatch`·`review-group-duplicate-member`·
  `review-group-unreadable-member`(결과가 JSON result가 아니거나 receipt를 읽을 수 없는 non-PASS 구성원)는 처분으로 풀 수 없습니다. 새 builder task와 새 review로 해소합니다.

## 복구 등록 거부

실패한 task를 다시 위임하는 등록은 spec의 `recovery: {of: <첫 taskId>, cause}`로만 합니다. 이 절은 그 등록의 거부 사유를
다룹니다. Registry는 workflow를 준비하기 전에 복구 결속을 판정합니다. 그래서 `recovery-*` 사유는 `workflow not ready:` 없이
그대로 나옵니다. 형식 오류만 helper가 다른 spec 오류와 함께 `invalid prepare spec:`으로 보여 줍니다.

```text
recovery-cause: quota
recovery-not-bound: task facts differ from the first task
invalid prepare spec: recovery-format: {of: <first taskId>, cause}
```

복구 사유를 고친 뒤에도 일반 등록 사유(`workflow not ready: ...`)가 나올 수 있습니다. 거부된 등록은 아무것도 쓰지 않습니다.

- `cause`는 `result-error`, `omission`, `context-missing` 중 하나입니다.
- `result-error`와 `omission`은 사다리를 한 단계 올립니다. `context-missing`은 같은 profile과 role로 다시 등록하고(0단계)
  prompt에만 맥락을 더할 수 있습니다.
- 1단계는 `bounded-standard` + role R(Sonnet high)에서 `complex-critical` + 같은 R(Opus high)로 올립니다. R은 `knu_explorer`,
  `knu_researcher`입니다. 추출은 `bounded-extraction` + `knu_explorer_xhigh`(Haiku xhigh)에서 `bounded-standard` +
  같은 역할(Sonnet xhigh)로 올리는 1단계도 있습니다(kind `extract`). 1단계 위의 단계는 없습니다.
- 1단계 retry만 `critical-signal` 요건을 면제받습니다. 다른 admission 검사는 모든 등록에 그대로 적용됩니다.
- 같은 session과 같은 사실의 retry는 한 번만 등록됩니다.

### 사유와 다음 행동

사유는 아래 순서로 판정하고 처음 걸린 하나만 보고합니다. 위 사유를 고쳐도 아래 사유가 다시 나올 수 있습니다.

1. `recovery-cause`
   - 원인: `cause`가 위 세 값이 아닙니다. `register --input`에서는 문자열이 아닌 `cause`도 이 사유입니다. `prepare`에서는
     helper가 문자열이 아닌 `cause`를 먼저 `recovery-format`으로 거부합니다. `cause`나 `of`가 없으면 `recovery-format`입니다.
   - 다음 행동: spec을 고칩니다. 실패가 결과 오류인지, 누락인지, 맥락 부족인지 사실대로 고릅니다.
2. `recovery-not-bound`
   - 원인: `of`의 첫 task가 없거나, 다른 session의 task이거나, 첫 task와 사실이 다릅니다. 비교하는 사실은 request, `kind`,
     `impactRisk`, `complexity`, `uncertainty`, `childValue`, `owner`, `readScope`, `writeScope`, `acceptance`,
     `reviewDisposition`, `facts`입니다. 배열은 순서까지 같아야 합니다.
   - 다음 행동: spec을 고칩니다. `of`를 현재 session의 첫 `taskId`로 맞추고 위 사실을 첫 task와 같게 둡니다. 사실을 바꿔야 하면
     그것은 복구가 아니므로 `recovery` 없이 일반 등록으로 하고, 이름만 바꿔 상한을 초기화하지 않습니다.
3. `recovery-chain`
   - 원인: 첫 task가 이미 bound retry입니다. Retry의 retry는 없습니다. `bounded-standard`의 `knu_explorer_xhigh`는 결속
     재시도로만 생기므로 그 task의 재시도는 이 사유입니다.
   - 다음 행동: 멈추고 Owner에게 묻습니다.
4. `recovery-step`
   - 원인: 요청한 profile·role이 첫 task에서 올라가는 사다리 단계와 다릅니다. 단계를 건너뛰거나 그대로 두는 경우와
     `context-missing`인데 profile이나 role을 바꾼 경우가 해당합니다. `result-error`·`omission`은 올릴 단계가 없는 첫 task에서도
     이 사유입니다. `knu_reviewer`와 `complex-critical`의 `knu_explorer`·`knu_researcher`에는 올릴 단계가 없습니다.
   - 다음 행동: 사다리 단계에 맞춰 spec의 profile·role을 고칩니다. 올릴 단계가 없으면 멈추고 Owner에게 묻습니다.
5. `recovery-not-ran`
   - 원인: 첫 task의 실행 관측이 유효하지 않습니다. `attempt.json`이나 `completion.json`이 없거나, 저장된 관측이 유효하지
     않거나, 지금 관측에 오류가 있거나, 관측 effort가 역할 effort와 다릅니다. 모델 능력표가 effort 미지원으로 둔 exact ID만 effort
     검사에서 제외됩니다. 괄호 안에 관측 오류가 붙습니다. 첫 task 완료 뒤 working tree를 바꾸면(편집, commit) 관측 오류가 생겨 이
     사유가 됩니다.
   - 다음 행동: 첫 task 완료부터 retry 등록까지 working tree를 바꾸지 않습니다. 첫 task를 먼저 정산합니다. 완료 알림 뒤 `settle --task <첫 taskId>`를 실행하고 `observationErrors`를 읽습니다.
     `effort-transcript-pending`이면 잠시 뒤 다시 정산합니다. 정산 뒤에도 오류가 남으면 첫 task는 복구 대상이 아닙니다. 위
     해결 절의 사유별 절차를 따르고 Owner에게 묻습니다. Dispatch 없이 release한 task도 실행되지 않았으므로 복구 대상이 아닙니다. 실행·관측된 task라도 `release`하면 무효로 표시되어
     이 사유가 됩니다. 관측된 1차 task는 `release`하지 말고 정산합니다.
6. `recovery-accepted`
   - 원인: 첫 task의 `accepted.json`이 있습니다. 유효한 `complete`가 이미 결과를 채택했습니다.
   - 다음 행동: retry하지 않고 채택된 결과를 씁니다. 더 바꿀 것이 있으면 새 요청으로 다룹니다.
7. `recovery-used`
   - 원인: 이 session과 사실의 marker가 이미 있어 한 번뿐인 retry를 썼습니다. 같은 사실의 첫 task가 둘이어도 retry는 하나를
     공유합니다. 대체된(superseded) 첫 task는 `recovery-step` 다음에 바로 이 사유로 보고합니다. Retry가 그 뒤 파일을 바꿔도 같습니다.
   - 다음 행동: 멈추고 Owner에게 묻습니다. 새 이름으로 다시 등록하지 않습니다.

### 형식 오류와 hook 거부

- `recovery-format`: `recovery`가 `of`·`cause` 두 키의 객체가 아니거나 `of`가 task ID 형식이 아닙니다. `cause`나 `of`가 빠진
  경우도 여기에 속합니다. `prepare`에서는 helper가 문자열이 아닌 `cause`까지 `invalid prepare spec: recovery-format: ...`으로
  거부합니다. `register --input`의 최상위 `recovery`는 registry가 같은 이름으로 거부하지만, 문자열이 아닌 `cause`는
  `recovery-cause`로 보고합니다. Spec을 고칩니다.
- `recovery-unregistered`: 등록 입력의 `nativeRequest.task.recovery`를 registry가 쓰지 않았습니다. 직접 적은 값은 registry가
  묶은 값과 같지 않으면 거부됩니다. 그 필드를 지우고 spec의 `recovery`로 `prepare --spec`을 다시 실행합니다.
- PreToolUse의 `recovery binding mismatch` 거부: 첫 task의 `recovery.json`이 이 retry를 가리키지 않습니다. 기록이 지워졌거나
  바뀐 것입니다. 이 retry는 등록될 때 이미 marker를 썼으므로 다시 등록해도 `recovery-used`입니다. 기록을 고치거나 지우지 말고
  아래 절처럼 Owner에게 넘깁니다.

### 등록된 retry가 실행되지 않은 경우

retry가 등록된 뒤에 실행되지 않아도 한 번뿐인 retry는 이미 썼습니다. 결속 만료, 입력 파일 변경, 오래된 workflow, 주입 실패로
task가 이미 시도된 상태가 이에 해당합니다. 첫 task는 이미 대체되어 더 완료할 수 없습니다. 다른 retry를 등록하지 말고 Owner에게
넘깁니다.

### 기록과 상한

- 유효한 `complete`는 `accepted.json`을 씁니다.
- Bound retry는 다른 등록 검사가 모두 통과한 뒤에만 다음 순서로 씁니다. 먼저 `.artifacts/state/claude-native/recovery/<sessionId>/<fact digest>.json`
  marker를, 그다음 첫 task의 `recovery.json`을, 그다음 retry의 `task.json`을 쓰고 마지막으로 첫 task를 대체됨으로
  표시합니다(`observation-error.json`의 `superseded-by-recovery`).
- Registry는 bound retry의 상한만 강제합니다. `recovery` 없이 같은 사실로 다시 등록하면 일반 admission을 받고 면제는 없습니다.
  그 상한은 [orchestration.md](../../agent-workflows/orchestration.md)의 "이름만 바꾼 새 task로 상한을 초기화하지 않습니다"를
  따르는 Lead 운영 규칙입니다.
- 실패한 Agent 호출(PostToolUseFailure)은 확인된 model이 없습니다. 관측에 `effective-model-mismatch`가 남으므로 retry에 묶을 수
  없고 등록은 `recovery-not-ran`으로 거부됩니다. 다음 행동은 Lead와 Owner가 원인을 보고 정합니다.

## 검증

```bash
node --test scripts/ci/agents/claude/claude-native-session.test.mjs \
  scripts/ci/agents/claude/claude-native-session-groups-and-models.test.mjs \
  scripts/ci/agents/claude/claude-native-session-evidence.test.mjs \
  scripts/ci/agents/claude/claude-native-task-helper.test.mjs \
  scripts/ci/agents/claude/claude-native-task-helper-review-rounds.test.mjs \
  scripts/ci/agents/claude/claude-subagent-model-routing.test.mjs \
  scripts/ci/agents/common/cross-model-handoff-contract.test.mjs
```

`registration names the concrete policy reason`과 `claude-native-task-helper.test.mjs`의 prepare·review·Parent-authored 테스트가
등록 사유 표시, runner 기록 형식, `parent-adjudication` 경로를 고정하고, `a helper-built review cannot add, drop or change
runner records`가 runner 기록 결속을 고정합니다.
`read-only reviewer cites runner-owned checks`, `reviewer registration rejects the reviewer as runner`,
`a reviewer FAIL receipt cannot be bypassed` 테스트가 위 규칙을 고정합니다. 1회차 그룹은 `a group FAIL rejected with a bound
reproduction log`, `only the members of one first-round group`, `a first-round composition builds one frozen review per member`
테스트가 고정합니다. 4회차부터의 quality stop gate는 `G2: round 4 after three non-PASS rounds`, `G4·G5·G21: a chain that breaks`,
`G6·G14·G20·G22·G23·G30: a table the chain does not bind` 테스트가 고정합니다. 회차 입력과 ignored 리뷰 입력은 `a review names its round`, `round 2 takes an adjudication record`,
`a review binds the bounded ignored inputs`, `a changed, added, deleted or relinked input copy`,
`a reviewer reads ignored inputs from copies`, `an ignored input with a name registration refuses is read through its copy`,
`a missing, misplaced, unreadable or other manifest`, `a read path in another case than its stored name`,
`builder completion judges the manifest of every delivered group member`
테스트가 고정합니다. Runner 파일과 기록 `label`은 `runner records move to a runner file the prompt names`,
`a runner file changed after registration fails the settlement`, `records that share a command are told apart by a label`이,
`review-run`과 2회차 범위는 `review-run checks, builds, selects the role and registers`, `review-run registers nothing when a check fails`,
`review-run records a request review refuses`, `review-run judges plan references against the baseline`,
`a later round of a Parent subject gets its scope from review-run`, `review alone refuses a later round of a Parent subject`가,
adapter identity 범위는 `claude-native-session-groups-and-models.test.mjs`의 `the identity closure is the static imports of the registry and the task helper and the dispatcher`,
`a change to the dispatcher the hooks run is identity drift at the call and at settlement`,
`a script outside the identity closure changes without refusing the call or the settlement`가, runner log 검사는
`scripts/ci/agents/common/runner-log-check.test.mjs`의 `an earlier whole-line exit that failed behind a final exit=0`,
`a search exit written with its command name is not a step exit`가 고정합니다. Effort·QA 규칙은
`extract QA exemption keeps the low, bounded, resolved range`,
`the capability table lists effortless exact IDs`, `a Haiku ID with effort support is held to the role effort`,
`a Haiku first task with effort support binds a retry only after running at the role effort`,
`bounded-extraction takes only the xhigh explorer`, `the xhigh explorer works in bounded-standard only as a bound extraction retry`,
`the xhigh explorer never takes a repository read`, `a bound extraction retry climbs to bounded-standard in the same role`,
`registration binds the role effort`, `foreground effort matches, mismatches or stays unobserved`,
`a foreground transcript written after PostToolUse is pending`, `a Parent-judged reviewer whose effort differs`,
`a child transcript over the limit is refused` 테스트가 고정합니다. Read-only subject와 RED 기록은
`a read-only subject is reviewed from its bound response`, `a changed response artifact is refused`,
`other native task evidence never enters a review read path`, `a RED record passes only at its declared expected exit`
테스트가 고정합니다. Builder 연결 거부는 `hook-less retry`,
`each reviewer session transcript`, `settled sibling review resumed`, `foreground-completed reviewer cannot be resumed`,
`a task copied from another checkout blocks a linked builder only when it may be its review` 테스트가 고정합니다. Reviewer
prompt 기록과 Parent subject 입력은 `registration refuses a reviewer prompt that is not the one review recorded`,
`a native reviewer registers only with the prompt its review recorded`, `each first-round group member registers only with its own recorded prompt`,
`a Parent subject path into local state is refused`, `a request that narrates the implementation warns`,
`requirementSections hands the reviewer only the named plan sections`, `requirementSections refuses a missing or repeated heading`,
`a Parent subject path naming the extracted plan or a directory above it is refused`,
`a requirement extract changed after the review` 테스트가 고정합니다.

## 참고

- [독립 review disposition](../../agent-workflows/qa.md)
- [Claude Code adapter의 same-host 독립 review](../../agent-workflows/adapters/claude-same-host-review.md)
