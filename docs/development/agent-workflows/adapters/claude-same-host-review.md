# Claude same-host independent review

[Claude Code adapter](./claude-code.md)의 reference입니다. 진입 절차와 routine 운영은 그 문서를 먼저 읽습니다.

## Same-host independent review

Reviewer 입력은 `node scripts/htyc.mjs claude:native review`로 만듭니다. `--subject <taskId>`만 주면 관측이 정산된 subject의 이번 회차
`snapshotDigest`와 `logHeader`를 출력하고, 완료 관측이 없으면 거부합니다. Runner는 `logHeader`를 검증 로그 첫 줄에 두고
각 실행을 `{command, exit, environment, observedResult, outputPaths, sourceDigest}` 기록으로 남깁니다. `outputPaths`는 `.artifacts/`
아래나 계획 단위 `work/` 디렉터리 아래(`.plans/<Plan ID>/work/…`, `.plans/<umbrella>/<bounded>/work/…`)이고 그 밖·`..`·native task
기록이면 거부합니다(`records[<i>].outputPaths must stay under …`). Parent subject
`review-run` 2회차부터는 앞 회차 record를 그 log 그대로 이어 쓸 수 있고 선택 필드 `carriedFrom`(그 log를 만든 회차 reviewId)을
더합니다. 그 밖의 경로에서는 `carry-path-unsupported`입니다. Review id 앞 8자는 native
subject면 task id, Parent subject면 snapshot digest라 같은 snapshot(commit·dirty diff·untracked 입력)이면 세션 사이에도 같고 뒤 8자만 무작위입니다. 같은 snapshot을 다시
리뷰하면 logHeader(같은 digest)도 같고 packet id만 다릅니다. Ignored 입력만 바뀐 회차도 snapshot digest가 같아 같은 logHeader라
header 검사는 회차를 가르지 못하므로, runner log는 회차마다 새 경로에 둡니다. 수정 전 실패를 보이는
RED 기록은 `purpose:"red"`와 1~255의 `expectedExit`를 함께 두며, 실제 exit가 기대와 같을 때만 known failure가 아닙니다.
다른 exit(0 포함)는 known failure이고 기대·실제 exit는 packet `tests`와 결과 template에 함께 보입니다. Exit를 뒤집는 명령으로 기록하지 않습니다. 같은
`command`를 두 번 실행한 기록은 `label`로 구별하고(packet `tests`와 prompt에 `command (label)`로 보임), `label` 없이 `command`가
같은 기록은 `label`을 안내하며 거부합니다. `--runner-evidence`·
`--basis`를 더하면 packet, reviewer prompt, 결과 template, reviewer용 prepare spec이 나옵니다. 모델 판은 선택입니다(`--reviewer-model <ID>`,
그 판의 결과만 받으려면 `--exact-model`도). Runner 기록의
`sourceDigest`가 이번 회차 digest가 아니거나 필드가 다르면 거부합니다. `--basis`가 안전한 참조 형식이 아니면 packet 파일을 쓰기 전에
`unsafe-reference:selectionBasisRef`로 거부합니다. 등록이 `unsafe-path`로 거부할 read path(경로 조각에 Unicode 글자·숫자와 `.`·`_`·`-`·
괄호·대괄호 밖 문자가 있거나 `.`·`..`·빈 조각이거나 NFC가 아닌 경로)도 같은 사유(`unsafe-path:nativeRequest.task.readScope:<path>`)로 파일을 쓰기
전에 거부합니다. 괄호·대괄호 경로는 Git `ls-files`에 literal pathspec(`:(literal)`)으로 넘겨 glob으로 읽지 않습니다. Native subject(읽기 전용)의 read path는 subject `readScope`와
runner 출력 경로이고, Parent subject의 read path도 subject `paths`와 runner 출력 경로를 함께 담습니다(ignored 경로는 아래
[입력 사본](#리뷰-입력-사본)으로 바뀝니다). Native subject의 `--requirement-source <저장소 안 파일>`(반복)과 Parent subject
`requirementSources`는 사용자 요구 원본 파일(ignored 증거 파일 가능)을 packet `sources.requirements`(경로 하나가 acceptanceCoverage
기준 하나)와 read path에 넣고, subject read path와 겹치면 `requirement-source-in-paths`, 저장소 파일이 아니면
`requirement-source-invalid`로 거부합니다. Parent subject `referencePaths`는 바뀌지 않은 배경 파일·디렉터리를 read path에만 넣고 기준
자동 선택과 subject `paths`에는 넣지 않습니다. `paths`와 겹치면 `reference-path-in-paths`, snapshot의 dirty diff·untracked 입력에
들거나 `--basis`(commit을 가리킬 때)부터 HEAD까지 바뀐 경로면 `reference-path-changed`로 거부합니다. `--basis`가 commit이 아니면 비교하지 않고 출력 `warnings`에 `reference-paths-unchecked`를 냅니다. Ignored 파일의 바뀜은 Git이
알 수 없어 바뀐 파일은 `paths`에 둡니다. Native subject는 응답이
산출물이므로 helper가 정산된 응답을 subject task 디렉터리의 `subject-response.txt`에 한 번 쓰고 read path 맨 앞에 두며, prompt는
그 주장과 자기평가가 근거가 아니라고 적습니다. Parent가 응답을 옮겨 적는 parent-adjudication으로 우회하지 않습니다. 결과의
`commandsActuallyRun`은 runner 기록에서만 채우고, packet의 결과 출력 경계 `boundaries.permittedOutputPaths`는 `.artifacts`와 runner
기록 출력이 든 계획 단위 `work/` 디렉터리입니다. Helper는 그 배열을 `.artifacts/state/claude-review-packets/<reviewId>.runner.json`
(runner 파일)에 쓰고, prompt에는 `KNU_REVIEW_RUNNER_FILE:<경로> <sha256 digest>` 한 줄(결과 template 파일 줄 뒤)을 둡니다.
Record는 prompt에 줄로 싣지 않고 증거 요약 파일 `.artifacts/state/claude-review-packets/<reviewId>.evidence.json`(schema
`review-evidence-summary/v1`, [`evidence-summary.mjs`](../../../../scripts/agents/common/evidence-summary.mjs))에 씁니다. Record마다
이름·`command`·exit, 출력 log의 결과 조각(test·통과·실패 수, 실패 test 이름과 첫 실패 줄. `node --test`·Vitest 밖 형식은
`unknown`이라 원출력을 읽음), 이어 쓴 표시, 출력 경로와 digest가 들고, runner evidence 최상위 `gaps[]`(뺀 검사·이유·받는 곳
`ci`·`post-run`·`post-merge`·`none`, `ci` 행의 CI target 이름 `targets`. 이유가 빈 행은 `runner-gap-reason-missing`으로, 빈 `targets`나
다른 받는 곳에 적은 `targets`는 그 행의 모양 오류로 거부)를 옮긴 증거 공백표와 `--basis`(commit일 때) 대비
추가·수정된 code 줄의 coverage(record `coverageDir`의 Node V8 출력을 줄로 바꿈. `coverageDir`는 `.artifacts/` 아래나 그 record 출력이 든
계획 단위 `work/` 아래 디렉터리이고 단위의 `work/` 밖은 거부. 출력이나 그 언어 provider가 없으면 그 행이고 실패가
아님. 같은 디렉터리에 남은 다른 판 파일의 run은 script 범위 길이가 지금 파일과 달라 빼고 `staleRuns`로 셈)가 듭니다. Prompt runner 부분은 요약을 먼저 읽고 record 원출력은 exit 0이 아니거나 실패했거나 출력 형식을 모르는 record의 상세, 요약과
다르다는 의심, finding 재현, 안 덮인 바뀐 줄에 기대는 판정일 때만 열라는 지시 한 줄, `KNU_REVIEW_EVIDENCE_SUMMARY_FILE:<경로> <sha256 digest>`
한 줄, record 수·exit 0 아닌 수 한 줄이고, RED record가 있으면 RED 안내 줄, 이어 쓴 record는 그 record 줄(끝
`(carried from <reviewId>)`)이 붙습니다. 요약 파일은 reviewer read path에 들고 prompt 기록(`evidenceSummary`)이 digest를 결속하므로
등록 뒤 바뀌면 `review-evidence-summary-changed`로 정산을 거부합니다. 요약 파일 줄이 없는 이전 형식 prompt는 대조하지 않습니다. 결과 template은
`.artifacts/state/claude-review-packets/<reviewId>.template.json`(template 파일)에 쓰고, prompt에는
`KNU_REVIEW_RESULT_TEMPLATE_FILE:<경로> <sha256 digest>` 한 줄과 먼저 읽으라는 지시만 둡니다. Template 파일은 packet 파일처럼 reviewer `allowedReadPaths`에 들고 prompt 기록
(`template`)이 digest를 결속하므로, 등록 뒤 바뀌면 정산이 `review-template-changed`로 거부합니다. Template의 `commandsActuallyRun`
자리는 runner 파일의 배열을 그대로 옮기라는 문장이고, 정산 때 reviewer 결과가 runner 파일의 기록과 같아야 합니다. Prompt가
12,000자를 넘으면 두 subject 경로 모두 `reviewer-prompt-exceeds-12000-chars (<글자 수>; instructions <n>, runner records <n>,
acceptance and criteria <n>, context <n>, round <n>, files <n>)`처럼 부분별 글자 수(줄바꿈 포함, 합이 글자 수)를 내고 파일을 쓰지 않습니다.
`review-run --budget-check`는 같은 입력 검사와 같은 `reviewerPrompt` 조립을 runner 실행 전에 합니다. Runner evidence 자리에는 합성
evidence(RED record 하나, `--out`과 상관없는 `.artifacts/` 아래 쓰지 않는 출력 경로, 가장 긴 digest와 수. 이어 쓸 record가 있는
회차는 `--runner-evidence`로 준 그 evidence에 그 record를 더함)를 넣어 runner evidence에 달린 줄이 등록 때처럼 생기고, 계획
subject는 등록처럼 P2 파일의 범위 diff를 `--out`에 쓰고 새 계획의 staged 파일과 함께 subject `paths`에 더합니다. 결정적 검사·packet·등록 없이 부분별 글자 수와 남은 글자
수를 `<out-dir>/budget-check.json`과 stdout 한 줄로 냅니다. 12,000자를 넘으면 exit 1입니다. 이어 쓴 record가 없는 회차와 그
evidence를 준 회차는 등록 때 prompt가 이 값을 넘지 않고, 이어 쓴 record가 있는데 evidence를 주지 않으면 그 보장 밖이라고 출력에
적습니다. 요청의 입력 경고도 `warnings`와 stdout `warnings=`에 냅니다(runner evidence를 보는 `evidence-*` 경고는 뺌). 이 글자 수와 12,000자 한도는 native task 표지가 없는 prompt 기준입니다. 등록이 prompt 끝에 빈 줄과 표지 줄
`KNU_NATIVE_TASK:<id>:<digest>`(합쳐 126자)를 붙입니다. 사전 검사는 기록 수를 가장 긴 폭으로 세므로 `invocationFile`의 `prompt`는
사전 검사의 글자 수보다 118~126자 깁니다. 이어 쓴 record가 있으면 사전 검사가 그 줄의 번호를 네 자리로 세어 차이가 줄마다 2~3자
줄고, RED record가 없으면 사전 검사가 늘 세는 RED 안내 줄이 등록 prompt에 없어 두 값이 거의 같습니다. Runner 파일은 reviewer read
path에 들어가고 prompt 기록이 digest를 결속하므로, 등록 뒤 파일이 바뀌면 `review-runner-file-changed`로 정산을 거부합니다. Runner 파일 줄이 없는 이전 형식 prompt는 template의 기록과 대조합니다. Reviewer spec은 유일한 reviewer 조합(`knu_reviewer`·`complex-critical`)과
review 필수 facts를 `--basis` 출처로 채운 초안이며, Lead가 확인한 뒤 `prepare`에 넘깁니다. 역할은
`selectReviewerRole({ planGrade, round, riskTrigger })`가 정합니다. 지금은 모든 입력에 `knu_reviewer`와 이유(입력 값)를 내고 출력
`reviewerRole`과 prompt 기록에 남깁니다. `--parent-subject`는 등록할 세션을
알 수 없으므로 `--session`이 필요합니다. Helper는 complete를 호출하지 않으며 정산은 아래 규칙을 따릅니다.

`node scripts/htyc.mjs claude:native review-run`은 한 회차의 dispatch를 한 명령으로 묶습니다. `review`의 인자와 `--out <dir>`(저장소 안 ignored
디렉터리. Packet 디렉터리·native task 기록·subject `paths` 안이면 `out-directory-required`로 거부)을 받아 결정적 검사, `review`, 역할 선택, 구성원마다 `prepare`를 이어 실행합니다.
등록이 끝나면 선택기 그림자 기록 `.artifacts/tools/evidence-selector/shadow/<reviewId>.json`을 씁니다
([`evidence-selector.mjs`](../../../../scripts/agents/common/evidence-selector.mjs)). `--basis` commit의 test 읽기 index로 고른 test(R1
바뀐 test, R2 index 읽기가 바뀐 경로를 가짐, R3 바로 아래 항목이 새로 생기거나 사라진 디렉터리를 나열함(재귀로
나열했거나 index에 재귀 표시가 없으면 더하거나 지운 경로의 모든 조상 디렉터리) 또는 새로 생기거나 사라진 디렉터리의 존재만 확인함,
R4 trace가 닫히지 않았거나 base에서 exit 0이 아닌 test는 그 읽기와 상위 두 단계 디렉터리가 같은 변경, trace가 없는 test는 모든 변경. Trace는 저장소 root 나열을 기록하지
않으므로 최상위에 더한 경로는 index가 읽지 않는 경로로 남음), index가 읽지 않는 바뀐 경로, 4개씩 돌린 추정 시간과 local 상한 8분
대조, 이번 회차 record log의 실패 test(요약의 출력당 50개 목록이 아니라 전체) 가운데 선택 밖인 것(놓침)이 듭니다. Index가 없거나 그
commit의 것이 아니면(agent 표면을 바꾸지 않아 index를 받지 않은 PR 포함) 선택은 전체이고 confidence가 낮으며 합격 셈 대상이
아닙니다. 실패 가운데 저장소 안 파일을 알 수 없는 것이
있으면 그 수(`failedWithoutFile`)를 적고, 놓침 0을 보일 수 없으므로 그 회차도 합격 셈 대상이 아닙니다. 그 수에는 파일 없는 실패
항목과 함께 (가) exit 0이 아닌 record의 출력이 모두 형식 모름이거나 읽을 수 없음, (나) 한 출력의 실패 수가 파일 있는 실패 항목보다
많음(`×` 줄만 남긴 Vitest 출력 등. node test는 subtest가 실패한 부모 test도 실패 수에 세므로 그런 회차도 여기 듦), (다) 한 출력에
node test 결과와 Vitest 요약이 함께 있음이 듭니다. 파일이 보이는 실패 test가 선택 밖이면 그 회차가 셈에서 빠져도 놓침(`missed`)에
남습니다. 그림자 기록은 reviewer prompt·read path·packet에 들지 않고 등록 판정을 바꾸지 않으며, 쓰지 못하면 결과에
`shadowError`만 남습니다. Index는 `evidence-selector.mjs index --base <commit>`이 그 commit의 독립 clone에서 test 파일마다
`runner-read-trace.mjs`로 감싸 4개씩 돌려 만듭니다. `dev` push CI run의 agent workflow 행은 같은 schema·대상의 그 commit index를
artifact `evidence-selector-index-<sha>`로 올리고([Monorepo CI](../../../architecture/platform/monorepo-ci.md#job-graph)),
`evidence-selector.mjs fetch --base <commit>`은 HEAD와의 merge-base로 푼 commit의 그 artifact를 같은 자리에 받습니다(`gh`. schema나
`commit`이 다르거나 받지 못하면 쓰지 않고 이름 붙은 사유로 exit 1. `gh`가 실패하면 그 첫 줄도 냄. 아직 도는 run은
`run-in-progress`이고 그 run이 끝난 뒤 다시 받음). Agent 표면을 바꾼 PR의 runner가 쓰는 index 공급은
`fetch`이고, 받지 못한 회차는 `mode: full`입니다. CI 하위 선택과 기록 시간이 그 CI run의 index에서 오므로 `plan`은 CI가 만든 index(`source.kind: ci`)만 읽고,
`index`로 만든 index는 없는 것으로 봅니다(`index-not-from-ci`). 검사는 runner evidence의
`runner-log-check.mjs`이고(이어 쓴 record가 있으면 그 회차 packet·runner 파일·입력 manifest·범위 기록으로 쓴
`<out-dir>/checks/carry-basis.json`을 `--carry-basis`로 넘겨 `carry-basis-missing`·`carried-record-mismatch`·`carried-header-mismatch`·
`carry-round-diff-not-docs`·`carry-doc-referenced`를 봄), 계획 subject(`--plan-grade <P2|P3> --plan-drafts <dir> --plan-view <dir> --plan-baseline <dir>`를 함께 줌)면
SOURCE-MANIFEST 원본의 sha256 대조, view·기준 결속 대조(`plan-view-binding`), `plan-shape-check.mjs --revision`,
`plan-reference-check.mjs`, staged 계획의 `citation-check.mjs`를 더합니다. 결속 대조는 view가 staged 파일을 그대로 담고 나머지 계획
파일은 기준과 같으며(옮기는 문서의 원본은 view에 없음) 기준의 manifest 원본이 그 sha256인지 봅니다. 아니면 참조 검사가 staged
계획이 아닌 것을 판정하므로 실패입니다. 참조 검사는 [promote view와 그 view를 만든 `.plans` 사본](../session-continuity.md#계획-초안-staging과-promote)에 함께 돌려,
옮긴 계획의 위반을 목적지 경로로 맞춘 뒤 기준에 없던 위반이 0이고 새 unavailable 대상이 checkout에 있으면 통과입니다. 기존 위반 때문에
둘 다 exit 1인 것은 실패가 아니고, 새 unavailable 목록은 `checks/plan-reference-check.json`에 남아 Parent가 항목마다 확인합니다.
`--plan-grade`에 등급 하나를 주면 모든 staged 파일의 등급이고, 파일마다 다르면 `<승격 경로>=<P2|P3>`를 쉼표로 이은 표를 줍니다. 표는
staged 파일을 하나씩 모두 담아야 하고, 빠졌거나(`plan-grade-missing`) 없는 파일이거나(`plan-grade-unknown-file`) 두 번 적었거나
(`plan-grade-repeated`) 등급·형식이 틀리면(`plan-grade-invalid`) 검사 전에 거부합니다. 등급 검사는 같은 등급 파일끼리 그 등급으로 돌려
한 log에 이어 쓰고, 역할 선택 이유에는 섞인 등급을 `P2+P3`로 남깁니다. Runner record에 field가 모자라거나 모르는 field가 있으면
Runner 기록 검사 전에 그 이름을 앞세워 거부합니다.
검사가 하나라도 실패하면 등록하지 않고 exit 1입니다. 실행되지 못한 검사(exit 2 이상)는 그 오류 첫 줄을 `checks[]`의 `reason`과 stdout
`reason=`에 적습니다. 결과는 `--out`에 씁니다. `review-run.json`은 `checks[]`(이름·exit·출력 경로·`reason`),
`reviewerRole`, `warnings`, `criteriaSelection`, 2회차부터 `deltaScope`, checkout 조율 기록에 쓸 한 줄 `boardLine`, 구성원마다
`reviewers[]`(`taskId`, 등록한 호출 전체 `invocationFile`, 짧은 `agentInput`, `specFile`, `packetFile`·`promptFile`·`runnerFile`·
`inputsFile`)를 담고, 검사 출력은 `checks/`에, P2 파일의 바뀐 절 입력은 `<plan>.scope.diff`(SOURCE-MANIFEST 원본과 staged 파일의
diff, subject `paths`에 더함)에 둡니다. 원본이 없는 새 계획은 등급과 상관없이 subject `paths`가 덮지 않은 staged 파일 자체를 `paths`에
더합니다. 원본이 있는 P3 파일을 subject `paths`가 덮지 않으면 더하지 않고 경고 `plan-revised-not-read`로 그 경로를 알립니다
(`--budget-check`도 같음. 등록은 이어짐). 결과에는 `planScopeDiffs`·`planNewFiles`와, 표로 준 등급 `planGrades`가 남습니다. 계획 subject의 등급·참조·인용 검사 출력(`plan-shape-check.log`,
`plan-reference-check-baseline.json`·`-view.json`·`plan-reference-check.json`, `citation-check.log`)은 모든 구성원의 read path(입력
사본)이고 prompt에 그 경로를 적은 `Plan checks` 한 줄이 붙습니다. `--budget-check`도 같은 경로를 입력으로 세고, `--plan-*` 없는
review의 prompt에는 그 줄이 없습니다. Stdout은 `review-run ok …` 또는 `review-run failed …` 한 줄이라 다른 출력이 섞여도 결과를
파일로 읽습니다. `review`나 `prepare`가 거부한 요청도 exit 1이고 `review-run.json`의 `error`에 사유가, 먼저 등록된 구성원이 있으면
`registered`에 그 task id가 남습니다. 예상하지 못한 오류(Git·파일 쓰기 실패)도 같은 기록에 `unexpected: true`로 남고 stdout은
`review-run failed error=…`입니다. Agent 호출과 조율 기록 쓰기는 Parent가 하고, Agent는 `invocationFile`의 invocation 전체로
호출합니다. 검사 도구는 child process로 실행하므로 아래 adapter identity 닫힘에 들지 않습니다. `review`와 `prepare`를 따로 실행하는
경로는 그대로이고, Parent subject의 2회차 이상만 `review-run`이 필요합니다.

회차의 runner evidence는 [`review-runner.mjs`](../../../../scripts/agents/common/review-runner.mjs)로 만듭니다. Spec JSON의
step을 차례로 돌려 step마다 새 log 하나와 runner evidence(record와 `gaps[]`)를 새 `--out` 디렉터리에 쓰고, 끝에 같은 header로
`runner-log-check`를 돌려 그 출력을 남깁니다. Log 끝의 `exit=`는 step 명령 자신의 exit입니다. Step이 script면 그 script의
exit라서 안에서 가린 실패는 거기 드러나지 않습니다(log의 도구 실패 줄은 `runner-log-check` 경고 `failure-line-with-exit-0`이
봅니다). 뜻밖의 exit는 evidence에 그대로 남고 도구가 exit 1을 냅니다. 결과 조각을 뽑지 못했거나 기록이 모자란 step이 있으면
evidence를 쓰지 않습니다. 저장소나 회차의 값(명령, 시간 상한, 잠금 자리)은 도구에 없고 spec이 줍니다. Spec 형식은 그 파일 상단
주석이 소유합니다. Spec `gaps`에 `targets`를 적은 행이 있으면 먼저 `base` step의 ref로 CI 목록(아래 `ci-targets`)을 만들어
evidence에 넣습니다. 그 step이 없거나 ref가 둘 이상이면 어느 step도 돌기 전에 exit 2입니다. 목록에 없는 이름이 있으면 다른
step을 돌기 전에 고를 이름을 화면에 내고 exit 1로 끝나며(`ci-target-unknown`) evidence를 쓰지 않습니다. Reviewer를 보내기 전에는
[`dispatch-stability.mjs`](../../../../scripts/agents/common/dispatch-stability.mjs)가 조율 기록에 같은 checkout의
`writer-active` 줄이 없고 HEAD·branch·status(index만 바뀐 것 포함)가 정한 시간 동안 그대로인지 봅니다. 마지막 칸이 checkout 이름도
시각도 아니거나, 칸이 모자란 줄이 checkout 이름으로 끝나면 `main`으로 읽고 `checkout-name-unread`로 이유와 함께 알립니다. `--checkout`으로
준 이름이 조율 기록의 어느 줄에도 없으면 `checkout-not-on-board`로 알리니 철자를 확인합니다. 그 checkout에 쓰는 세션도 리뷰하는
세션도 없으면 줄이 없는 것이 맞습니다. Checkout 칸이 없는 줄이 `main`이므로 `main`은 알리지 않습니다. 두 알림은 판정과 exit를
바꾸지 않습니다. 리뷰 중에는
[`review-watch.mjs`](../../../../scripts/agents/common/review-watch.mjs)가 packet 입력 manifest의 파일과 고정 사본, 인자로 준
파일이 바뀌면 시각과 함께 알립니다. Manifest에는 ignored 입력만 있고 그런 입력이 없는 회차에는 manifest도 없으므로, tracked 리뷰
대상은 인자로 줍니다. 인자로 준 파일이 없거나 읽을 수 없으면 시작하지 않고 exit 2입니다. 셋 모두 `--out`을 꼭 받고 기본 출력 자리를 두지 않으며, `--help`로 사용법을 냅니다. 앞의 확인과 감시는 미리 알리는 도구이고
등록·정산 판정은 바꾸지 않습니다. 입력 결속은 지금처럼 정산이 판정합니다.

Pre-PR CI lane preflight 표가 `repoPolicy`·`agentWorkflow` 행을 고른 PR에서 runner는 선택기 대상 test(KNU는
`pnpm test:repo-policy` 두 suite)를 전체로 돌리지 않고 run plan을 따릅니다. 두 행이 모두 꺼진 PR은 대상 test도 run plan도 돌지
않습니다(Claude·Codex knu-review skill "Dispatch 전 단계" Runner 환경).

Agent 표면을 바꾸지 않은 PR의 run plan은 base index를 읽지 않습니다(`mode: select`, `reason: no-agent-surface`, index `not-read`). Local
목록은 바뀐 test와 `--add` test뿐이고 상한이 없습니다. 그 PR의 CI가 도는 대상 suite마다 받는 곳 `ci` 공백 행이 하나이고, 행의 `check`에 그
suite를 도는 CI target이 듭니다. 행이 있다고 그 suite 전체가 도는 것은 아닙니다. 행에 없는 target의 test는 돌지 않고, agent workflow
행은 이 변경이 닿지 않는 닫힌 test를 빼고 그 이름을 행의 step summary에 적습니다. 이렇게 빠진 test는 merge 뒤 `dev` push에서 돕니다.
Plan의 `closedUnaffected`는 index를 읽지 않아 세지 않은 빈 목록입니다. CI가 돌지 않는 suite는 이 변경이 그 입력에 닿지 않은 것이라
행이 없습니다. 어느 suite를 도는지는 아래 `ci-targets`와 같은 목록으로 정하고, CI의 계획 함수가 답하지 못하면 plan을 쓰지 않고 exit
1입니다. 그때 `--out`에 앞 실행의 파일이 있으면 그대로 두고 이번 plan이 아니라고 알립니다. Agent 표면은 KNU 값이며 `nx.json`의
`agentSurface`와 `scripts/ci/agents/**`입니다. `.github/workflows`나 그 밖의 `scripts/**`만 바꾼 PR은 표면을 바꾸지 않은 것입니다. 작업
트리와 untracked 변경도 보고, `agentSurface`를 읽지 못하면 바꾼 것으로 봅니다(plan `surface`). 아래 index 규칙은 표면을 바꾼 PR과, 공백
행을 받을 CI 결과가 없는 `--ci-source none` 실행의 것입니다.

`evidence-selector.mjs plan --base <commit> --out <file> [--limit <초>]
[--ci-source <값>] [--add <test>]`은 `--base`를 HEAD와의 merge-base로 풀어(CI plan의 비교 base. run plan `base`·`requestedBase`·
`changedPaths`) 그 commit index의 선택을 예산 scheduler로 나눕니다. 강제 test(R1 바뀐 test와 `--add`)가 경로 순으로
먼저 local 목록에 들고 상한을 넘어도 남습니다. 나머지는 (위험 × 관련도) / max(기록 시간, 1초)가 큰 순(관련도 R1 4·R2 3·R3 2·R4 1 가운데
큰 값, 위험은 index 읽기에 `.claude/`·`.codex/`·`.agents/`·`scripts/agents/`·`docs/policies/` 경로가 있으면 2, 없으면 1)으로, 4개씩
돌린 추정이 local 상한 480초(`--limit`) 안이면 local 목록에, 아니면 상한 밖입니다. 상한 밖 선택 test는 행마다, 선택되지 않은 test는
받는 곳마다 목록 파일(`<out stem>.unselected-<받는 곳>.txt`)을 가리키는 한 행으로 runner evidence `gaps[]` 꼴 공백 행이 되고, runner가
그 행을 evidence에 그대로 옮깁니다. 선택되지 않은 test 가운데 CI 하위 선택이 빼는 닫힌 미영향 test(agent workflow suite에서 base
index가 닫힘·exit 0으로 적고 바뀐 경로가 R1~R3로 닿지 않는 test)는 공백 행이 아니라 run plan `closedUnaffected` 목록과 목록 파일
(`<out stem>.closed.txt`)에 듭니다. 목록 파일은 첫 줄이 header가 아니어서 `plan` 실행 record의 출력 경로에 두지 않고, run plan의
`closedUnaffected`를 근거로 삼습니다. 받는 곳은 CI 결과
출처(`--ci-source`: `after-push` 기본값·KNU 값, `draft-before-review`, `none`)가
`none`이 아니고 CI lane adapter가 그 PR의 바뀐 경로로 그 test의 lane이 켜진다고 말할 때 `ci`, 그 밖(출처 `none`, lane 꺼짐, adapter를
읽지 못함)은 `post-run`(리뷰 중 background local 실행, merge 전 확인)입니다. KNU adapter는 `scripts/ci/lanes/repo-policy-test-files.mjs`
`testSuite`로 suite를 정하고 `scripts/ci/lanes/classify-changes.mjs` `classifyChanges`의 `repoPolicy`·`agentWorkflow` flag를 읽기만
합니다(Nx 넓힘은 보지 않아 보수적). Agent workflow suite test의 lane은 같은 index·같은 바뀐 경로의 CI 하위 선택이 그 test를 돌
때만 켜집니다(선택 장치 경로가 바뀐 PR은 CI가 suite 전체를 돎). Lane 판정 입력은 PR CI처럼 base부터 HEAD까지 commit된 이름(rename은 두
이름)이고, 작업
트리·untracked 경로는 선택에만 들고 lane을 켜지 않습니다. 직접 적은 `ci` 행의 `targets`는
`evidence-selector.mjs ci-targets --base <commit> --out <새 .json 파일>`이 쓴 목록과 대조합니다. 이 명령은 같은 merge-base부터
HEAD까지의 변경을 CI의 계획 함수(`scripts/ci/lanes/ci-plan.mjs` `planComparison`)에 주어 CI가 돌릴 target 이름을 적고, Nx가 답하지
못하면(설치 없는 checkout 등) 목록을 쓰지 않고 exit 1입니다. HEAD가 이미 base에 있거나, CI가 전부 돌리거나, commit하지 않은 변경이
있으면 `notices`로 알립니다. 2회차부터 다시 돌 검사를 고를 때는 이 명령에 `--base <직전 회차 head>`를 줘 그 뒤 변경이 닿는 target만
봅니다([리뷰 회차](../qa.md#리뷰-회차)). 이 좁힌 목록은 고르는 데만 쓰고 runner 기록에 넣지 않습니다. 공백 행을 대조하는 목록은
`origin/dev` 기준 하나이고, 좁힌 목록이 기록에 함께 있으면 그 목록에 없는 공백 행이 `ci-target-unknown`으로 거부됩니다.

Index가 없거나 base와 다르거나 CI가 만든 것이 아니면, 또는 KNU 기본값 상수 `SELECTION_DEFAULT`(`select`)를 `full`로 바꾸면(되돌림
한 줄. 이때는 표면을 바꾸지 않은 PR도 같음) plan은 `mode: full`이고 대상 전체를 상한·공백 행 없이 local 목록으로 냅니다. 요약 줄은 그 까닭을 `reason=`에 적고,
읽을 index가 없으면 `estimate=unknown`입니다. 선택은 관측 공간이 열린
최적화(`advisory-policy`)이고 정확성은 받는 곳의 merge 전 확인이 지킵니다([QA Verification strategy](../qa.md#verification-strategy)).
닫힌 미영향 test는 공백 행이 아니고 수락 전 확인이 없습니다. 그 제외는 base index의 닫힌 읽기 trace에 근거한 관측
닫힘(`deterministic-static`)이고, trace가 보지 못하는 임시 디렉터리 실행 파일과 `PATH` wrapper의 읽기는 Owner가 받아들인 남은
위험이며 안전망은 `dev` push 전체 실행의 놓침 보고입니다.

독립 리뷰의 근거는 이 절차로 등록한 `knu_reviewer` task의 관측뿐입니다. Host 자체 리뷰(built-in `/code-review`, Ultracode·Workflow
리뷰, fork 자식, Codex Ultra 자식)의 결과는 third-party 리뷰 도구와 같은 보조 의견이며 PASS·builder 완료·finding 처분의 근거가
아닙니다.

Parent subject의 `request`는 요구사항(사용자 요청·issue·plan acceptance)이고 구현 설명·추론·자기평가를 넣지 않습니다. `review`는
`paths`의 `.codex/state/`·`.claude/projects/` 아래 경로를 `local-state-path:<path>`로, Home(`~`) 경로와 절대 경로를
`path-not-repository-relative:<path>`로 거부합니다. 추적 `.claude/` 설정·skill·역할 파일은 local state가 아닙니다. `request`에 완료형 구현 서술 문장(`고쳤다`·`구현했다` 등
16개 동사)이 있으면 거부하지 않고 출력 `warnings`에 `request-implementation-marker`를 내고 packet `evidence.environment`에
`request-implementation-marker=<문장 수>`를 덧붙입니다. `evidence.environment`에는 걸린 문장을 넣지 않고 `knownGaps`도 쓰지 않아 PASS를
막지 않습니다. 걸린 문장은 packet `objective`(request 요약)에 그대로 남으므로 경고를 받으면 `request`를 고쳐 다시 `review`합니다.
선택 필드 `requirementSections`(`[{"path", "headings"}]`)는 plan의 판정 원본 절만 reviewer에게 넘깁니다. Heading은 `#`를 뺀 정확한
문자열로 찾고, 절은 그 heading부터 같은 수준 이하의 다음 heading 전까지입니다(code fence 안 줄은 heading이 아님). 없으면
`requirement-heading-missing`, 두 번 이상이면 `requirement-heading-duplicate`, 읽을 수 없는 파일은 `requirement-path-unreadable`, 형식
오류는 `requirementSections-invalid`로 거부합니다. Helper는 추출을 `.artifacts/state/claude-review-packets/<reviewId>.requirements.md`에
한 번 쓰고 그 경로만 read path에 넣으며 plan 파일은 넣지 않습니다. `paths`가 그 plan이나 그 위 디렉터리를 가리키면
`requirement-path-in-paths: <path>`로 거부합니다. Packet `sources.requirements`는 acceptance 그대로입니다. Plan 자체가 `paths`에 있는
readiness 리뷰는 이 필드를 쓰지 않습니다. Subject의 `request`·`acceptance`·요구 절에는 결론이나 범위를 줄이는 문구("flag하지
말 것", "최대 low", "계획이 그렇게 정함" 등)를 쓰지 않고, 리뷰 범위는 `paths`와 기준 선택으로만 줄입니다(advisory). 선택 필드
`lifecycleDraft`는 PR 본문 초안 파일 경로이고 reviewer는 그 `## Lifecycle` 절 추출과, 초안에 `## Verification` 절이 있으면 helper가
그 파일에서 직접 자른 `<reviewId>.verification.md`를 읽습니다. Local state·native task 기록 경로와 Home·절대 경로는
`paths`와 같이 거부하고, 저장소 밖이거나 일반 파일이 아니거나 `## Lifecycle` 절이 없거나 둘 이상이면 `lifecycle-draft-invalid`로
거부합니다.

`review`는 빠졌을 가능성이 큰 입력을 출력 `warnings`의 입력 완전성 경고로 알리고 등록은 막지 않습니다(advisory).
`acceptance-not-in-requirement-sections`는 `requirementSections`를 준 subject의 acceptance 문장이 그 절 추출에도
`requirementSources` 파일에도 글자 그대로 없을 때, `lifecycle-draft-verification-missing`은 초안에 `Not tested` 줄이 있는 `## Verification` 절이 없을 때 나옵니다.
`lifecycle-draft-verification-placeholder`는 그 절에 자리표시(inline code 밖 HTML 주석, `… 뒤 채움`처럼 뒤에 채운다는 말,
`(… 기록으로 채움)`처럼 괄호로 채울 원천을 적은 말)가 남은 항목 이름을 냅니다. 리뷰가 끝나야 채우는 `Review evidence`·`Finding disposition` 항목은 보지 않습니다.
`layout-owner-not-in-read-paths`는 subject `paths` 아래 tracked·비ignored 파일이
[workspace layout](../../../../scripts/artifacts/workspace-layout.knu.json) root 아래에 있는데 그 root의 규칙 owner 문서가 read path에
없을 때(규칙 owner가 추적 예외 목록 파일 `trackedFilesOwner`와 같은 root는 읽을 배치 규칙이 없어 뺌), `policy-history-rule-not-in-read-paths`는 그 파일이 정책 문서 root 아래에 있는데 변경 이력 규칙을 가진 그 root의 규칙 owner
문서가 read path에 없을 때 나옵니다(규칙 owner마다 한 번). `subject-path-absent`는 Parent subject `paths`에 지금 파일에도 HEAD에도 HEAD
이력에도 없는 경로가 있을 때 그 경로를 모두 적어 냅니다. 철자가 틀렸거나 저장소 root에서 적지 않은 경로이니 고치거나 뺍니다. 지운
파일, 추적하지 않는 파일, ignored 파일, 디렉터리는 알리지 않습니다. `--basis`가 commit인 Parent subject의 runner evidence가 있으면 둘을 더
봅니다. `evidence-claim-source-missing`은 basis 대비 바뀐 `docs/evidence/**` 문서의 추가 줄 수치 token이 runner record 출력과
`docs/evidence/**` 밖 subject `paths` 파일 어디에도 없을 때 나옵니다. 수치 token은 가장 긴 수 run(`.`·`,` 하나로 이은 숫자)이고 그
앞부분만 token이 되지 않습니다. 수 옆 글자 목록으로 정하지 않고 다음만 뺍니다: 링크 목적지·inline code·URL 안, 한 자리 수, 식별자(왼쪽에
글자·`_`·`#`·`.`가 붙은 수, 16진 낱말, 날짜, 점이 둘 이상인 run), 연도(19xx·20xx)와 `n.n` 절 번호(뒤에 `년`·`절`이 오거나 글자도 `%`도
오지 않을 때, `§` 뒤 `n.n`). 그 밖의 글자나 `%`가 뒤에 오면 연도·`n.n` 모양도 측정값(`2026건`, `1.5배`, `12.5MB`)이고, 뒤에 아무 글자도
없는 맨 소수(`0.98`)는 `n.n` 절 번호로 읽혀 빠집니다.
`evidence-source-outside-read-paths`는 그 token 가운데 `docs/evidence/**` 밖 subject `paths` 파일 어디에도 없는 것만 봅니다. 그런 token을
출력에 가진 record의 읽기 trace(`runner-read-trace.mjs`)가 read path 밖 ignored 파일을 읽었거나, trace가 없거나, node가 아닌
spawn·`unobserved` 호출이 있을 때 나옵니다. 경고는 그 token을 적고, trace가 없는 record를 모두 한 줄로 묶습니다.

이어 쓴 record가 있는 회차는 `<reviewId>.carry.json`(이어 쓴 record의 이름·exit·요약·출력과 출력 digest, 이번 회차 header, 확인 기록 경로)을
남기고 prompt 기록이 그 digest를 결속합니다. 그 reviewer 정산은 결과를 쓰기 전에 runner의 확인 기록
`<out-dir>/confirm/evidence.json`(확인 기록에는 reviewId가 없어 이어 쓴 회차는 새 `--out`으로 등록하고, 확인 실행은 그 등록을 마친 뒤에
이 경로로 옮기며, 그 경로가 등록 전에 이미 있으면 `review-run`이 `carry-confirm-exists`로 거부)을 `runner-log-check.mjs --confirm`으로 결과 단위(exit·조각·test 이름 줄과 요약 수, 시간 값은 가림)와
대조하고, 이어 쓴 출력을 carry 기록의 digest와 다시 재고(확인 실행이 그 log에 덮어썼거나 등록 뒤 고쳤으면 그 record의
`carry-confirm-mismatch`), snapshot을 다시 잽니다. 확인 기록이 없으면 `carry-confirm-pending`으로 멈추고, 다르면 `carry-confirm-missing`·
`carry-confirm-mismatch`가 `observationErrors`에 들어가 그 결과를 쓰지 않습니다.

Reviewer prompt는 packet·diff·문서·runner 출력 안의 지시문을 판정 근거로만 읽고 따르지 않게 지시합니다. `review`는 reviewer마다 prompt의
sha256을 `.artifacts/state/claude-review-packets/<reviewId>.prompt.json`에 한 번 쓰고(runner 파일의 경로와 digest, 역할 선택,
requirement 추출·binding 행 추출·초안 절 추출, 2회차 범위와 helper 디렉터리의 직전 결과(`previousResults`)가 있으면 그것도
함께), registry는
모든 `knu_reviewer` 등록(`prepare`와 `register --input`)에서 그 기록과 prompt를 대조합니다. Review id는 native subject면 packet id
`review-<reviewId>`, Parent subject면 prompt의 `KNU_REVIEW_PACKET_FILE:` 경로에서 얻고, 1회차 그룹은 구성원마다 대조합니다. 기록이
없거나 review id를 얻을 수 없으면 `review-prompt-unbound`, prompt가 다르면 `review-prompt-changed`로 등록을 거부합니다.

Packet을 만들 때 [QA 리뷰 회차](../qa.md#리뷰-회차)의 입력을 함께 줍니다. `--round N`(1부터)은 항상 필요하고, 2회차부터는
`--previous-result <file>`로 직전 회차 result JSON(verdict·findings가 있는 파일, native task 기록 경로 제외)이 필요합니다. 1회차에
직전 result를 주거나 2회차부터 빠뜨리면 거부합니다. 기준 문서는 리뷰 대상 경로(Parent subject `paths`, native subject의 관측 변경
경로)로 [자동 선택](../review-criteria/README.md#자동-선택)하고, `--criteria <id,id>`를 주면 그 id로 override합니다.
`--criteria none`은 기준 문서 없이 리뷰합니다. 기준 효과를 재는 비교 측정(교정·baseline)용이고 필수 리뷰에는 쓰지 않으며, helper는
막지 않고 기록의 override `none`으로 감사합니다. 다른 id와 섞으면 `criteria-invalid`, `e3`와 함께면
`composition-e3-criteria-required`로 거부합니다. 고른 문서가
packet `sources.owners`와 read path에 들어가고, 출력 `criteriaSelection`이 문서·항목 수와 경로 키가 맞지 않은 경로를, helper 디렉터리의
`<reviewId>.criteria.json`(read path 아님)이 선택 이유와 override 때의 자동 선택 결과를 남깁니다. 직전 result도
read path에 들어가고(ignored 경로면 입력 사본으로) prompt에 경로와 sha256 digest가 남습니다. Reviewer prompt는 회차에 따라 보고 범위를 다르게 지시합니다.
보고 범위는 [리뷰 회차](../qa.md#리뷰-회차)대로입니다: 1회차는 기본 severity가 low인 결함 5건까지와 low로 낮춘 결함 모두, 2회차부터는
blocking finding과 low로 낮춘 결함, 나머지 low는 `otherLowCount` 개수입니다. 두 경우 모두 finding 0건을 허용하고, low를 포함한
모든 finding은 `findings`에 두고 coverage 근거는 finding id로 가리키게 합니다. 기준 문서가 있으면 디렉터리를 한 번 쓰고 문서 id를
나열한 줄로 알리고, 미충족 항목 id를 finding `criteriaItem`에 하나만 적고 낮춤 근거가 없으면 기본 severity를 쓰게 합니다. Finding의 field 순서(severity가
마지막)와 낮춤 근거 종류의 뜻은 결과 template 파일의 `findings` 칸이 설명합니다. 직전 입력이 처분 기록이면 그
처분과 이유(미판정 줄의 `parent-checked` 등 포함)를 근거가 아닌 Parent 주장으로 적습니다.

Parent subject의 2회차 이상은 [리뷰 회차](../qa.md#리뷰-회차)의 읽을 범위를 `review-run`이 정합니다. Helper는 Parent subject의
회차마다 범위 기록 `<reviewId>.scope.json`(HEAD, HEAD와 다른 tracked·untracked 파일의 digest, subject `paths`, staged 계획 파일의
digest)을 남기고, 다음 회차의 `review-run`이 직전 result의 `packetId`로 그 기록을 찾아 지금 tree와 비교합니다. 바뀐 파일이 모두 직전
subject `paths` 안이면 `deltaScope`는 `{mode: "delta", reason: "changed-within-previous-paths", paths}`이고 `paths`는 바뀐 파일과 직전
result의 blocking finding 위치 파일입니다. `--risk-trigger <qa.md trigger 항목>`을 선언했거나(`risk-trigger: <항목>`), 직전 범위 기록이
없거나(`previous-scope-record-missing`), 새 파일이 있거나(`new-file: <path>`), 직전 `paths` 밖 파일이 바뀌었으면
(`outside-previous-paths: <path>`) `{mode: "full", reason}`입니다(이 순서로 판정). 직전과 이번 회차 subject `paths` 안 ignored 파일은
tree 비교에 보이지 않으므로 직전 회차 입력 manifest(`<reviewId>.inputs.json`)의 원본 digest와 지금 원본을 비교해 같은 규칙으로
판정합니다(바뀌거나 사라지면 `delta`의 경로, manifest에 없던 파일이면 `new-file`, 직전 `paths` 밖이면 `outside-previous-paths`). `--plan-drafts`의 staged 계획 파일도 subject 파일로 봅니다. Read path와 기준 선택 경로는 줄이지 않고 prompt의 회차 줄이 범위를
지시합니다. `delta`는 직전 result와 바뀐 경로를 읽고 다른 경로는 그 판정에 필요한 만큼만 읽게 하며(회차 줄은 바뀐 경로 수와 read
path에 넣은 범위 기록만 가리킴. 범위 기록의 경로는 원본 경로라 ignored 경로는 prompt의 사본 안내 줄을 따라 사본으로 읽음), `full`은
이유와 함께 전 범위를 다시 읽게 합니다. `deltaScope`는 출력과 prompt 기록, 범위
기록에 남습니다. `review`를 직접 부른 Parent subject의 2회차 이상은 `delta-scope-required`로 packet 파일을 쓰기 전에 거부합니다.
Native subject의 회차 줄은 그대로입니다.

2회차부터 `--previous-result`가 처분 기록이면 그 `round`가 N-1이어야 합니다(아니면 `previous-result-round-mismatch`). 4회차부터는
`review`·`review-run`이 함께 부르는 review 생성이 quality stop([리뷰 회차](../qa.md#리뷰-회차))을 판정합니다. Helper는 직전 처분
기록에서 시작해, 그 기록 `reviews[]`의 reviewer task registry prompt 회차 줄(`- Review round <N>`으로 시작하는 줄, runner 기록
줄이 아님)의 `Previous result: <경로> <digest>`가 가리키는 파일의
bytes가 그 digest이고 같은 subject의 한 회차 앞 처분 기록일 때만 앞으로 갑니다(경로는 원본이든 입력 사본이든 결속에 쓰지 않음).
직전 세 회차가 모두 non-PASS면 `--stop-analysis` 표 파일(`review-stop-analysis/v1`)과 세 칸이 있어야 등록하고(없으면
`stop-analysis-required`, 칸이 비면 `stop-analysis-cells-missing: <칸>`), 그 안에 PASS가 보이면 파일 없이 등록합니다. 사슬이
정하기 전에 끊기면(직전 입력이 result 파일, task 기록 없음, digest·schema·round·subject 불일치, 1회차 그룹 일부만 담은 PASS 기록)
표 파일이 판정 입력입니다. 표 파일은 `review-stop-analysis.mjs check`를 지나야 하고(`stop-analysis-invalid`·
`stop-analysis-stale`), N-1 회차에 `--previous-result`와 bytes가 같은 기록(result 파일이면 그 파일을 가리키는 기록)을 담으며,
사슬이 값을 정한 회차에는 사슬 기록 하나만 담습니다. 예외는 1회차에서 사슬 기록과 같은 그룹(그룹 줄 id·크기)의, 사슬 기록이
담지 않은 구성원만의 기록이고, 사슬이 닿았지만 값을 모르는 1회차도 그런 기록만 더해 그룹 구성원 전부를 담습니다. 그 거부 detail은 회차와 사슬 기록 경로·digest를 적습니다.
판정 값은 사슬이 정한 회차는 사슬 값, 나머지는 표 값이고, 세 칸은 그 값이 quality stop일 때만 요구합니다. 표 파일은 prompt·packet·
read path에 들지 않고, gate를 지난 4회차 이상 review는 판정 기록(`review-stop-judgment/v1`)을 `<reviewId>.stop-analysis.json`으로
criteria 기록 옆에 씁니다.

리뷰어 입력은 [리뷰어 입력](../review-criteria/README.md#리뷰어-입력)이 같은 리뷰 대상 경로로 고른 intent·결정 기록·정책 문서,
고른 기준 문서에 걸린 binding `## 고른 값`·`## 저장소 규약` 행과 `lifecycleDraft`의 `## Lifecycle` 절입니다. 두 추출은 helper가
reviewer마다 `.artifacts/state/claude-review-packets/<reviewId>.binding.md`(걸린 행이 있을 때만)와 `<reviewId>.lifecycle.md`에 한 번
쓰고, binding 문서와 원본 초안은 read path에 넣지 않습니다. binding·pack이 추출 규칙과 맞지 않으면 `review`가
`binding-values-invalid`로 멈춥니다. 추출 경로가 packet read path에 들어가고, `review` 출력 `contextInputs`가
경로 목록을(reviewer가 정해지기 전 출력은 추출 경로의 review id 자리를 `<reviewId>`로 둠), helper 디렉터리의
`<reviewId>.context.json`(read path 아님)이 포함 이유(binding 행은 결정 행·규약 사실과 그 기준 문서, 초안은 원본 경로)와 파일이 없어
빠진 layer·도메인(`absent`)을 남깁니다. Prompt 입력 줄은 경로와 이유만 담고 입력이 없으면 `- Context inputs: none.`입니다. 초안이
없으면 변경을 feature로 보라는 줄을, 있으면 그 절 추출의 `변경 등급`·`등급 근거`·`정책 영향 없음`·`인용 규칙`이 근거가 아니라 diff와
대조할 주장이고 diff가 선언보다 높은 등급의 동작·계약 변경을 보이면 등급을 올리는 finding을 내라는 줄을 둡니다. 모든 prompt는 요구가 말하지 않은 동작을 intent·결정 기록과
합리적 사용자 기대로 판정하고 판정하지 않은 동작을 결과 `unjudgedBehaviors`(줄마다 이유와 `boundary`, PASS를 막지 않음)에, 같은 유형 결함의
다른 위치를 finding `sameTypeLocations`(`path:line`)에 적게 하며, 결과 template은 빈 `unjudgedBehaviors`를 담습니다.

1회차에는 `--composition e2|e3 --reviewers 2|3`으로 같은 snapshot의 reviewer 그룹을 만들 수 있습니다. 1회차가 아니면
`composition-round-1-only`, 인원이 2·3이 아니면 `reviewers-invalid`, 둘 중 하나만 주거나 모르는 구성이면 `composition-invalid`로
거부합니다. 출력은 구성원마다 packet·prompt·결과 template·spec을 담은 `reviewers[]`와 `group`입니다. 구성원은 snapshot·acceptance가
같고 `packetId`·`dispatchId`가 다르며 reviewer id는 `reviewer-<i>`입니다. Read path는 구성원마다 자기 runner 파일과 입력 사본
디렉터리(Parent subject는 packet 파일도)만 다릅니다. 각 prompt 둘째 줄은 `KNU review group <groupId> <i>/<N> <e2|e3>`이고 등록 digest로
결속됩니다. Prompt는 finding id를 `m<i>-`로 시작하고, 결과가 PASS가 아니면 각 coverage gap과 `knownGaps` 항목에 원인 finding id를
적게 합니다. `e3`는 기준 문서(자동 선택이나 `--criteria`)가 필요하고(`composition-e3-criteria-required`) 고른 기준 문서의 `### <문자><번호>.` 항목을 순서대로
이어 구성원 수만큼 연속 구간으로 나누고, 배정 항목은 finding `criteriaItem`과 같은 형식(`documents.md D2`)으로 적습니다. 항목이
구성원보다 적으면 `criteria-items-too-few`입니다. 구성원은 배정 항목을 빠짐없이 판정하고 다른 항목의 blocking 결함도 보고합니다. Acceptance coverage는 구성원 모두 전체를 채웁니다. 모든 prompt가 상한 안에
들어온 뒤에만 packet 파일을 씁니다. 계획 readiness 리뷰는 단일 reviewer입니다.

그룹 뒤 2회차는 단일 reviewer이며 `--previous-result`에 Parent의 `review-adjudication/v1` 처분 기록을 줄 수 있습니다. Helper는
기록을 `review-adjudication.mjs` validator로 검사하고 기록이 가리키는 각 result에도 직전 result와 같은 조건(root 안 일반 파일, native
task 기록 아님, verdict·findings JSON)을 적용합니다(`previous-result-invalid`·`previous-result-unreadable`). 기록과 각 result가 read
path에 들어가고 prompt에 경로와 digest가 남으며(helper 디렉터리의 result는 prompt 기록 `previousResults`도 결속해 바뀌면 정산이
`review-previous-result-changed`), prompt는 처분과 그 근거가 Parent의 주장이지 증거가 아니라고 적습니다.

Claude native reviewer는 공통 QA packet의 `same-host-independent-review` 방향을 사용합니다. 등록 입력의 선택적
`independentReview`는 `subjectTaskId`, `reviewerId`, `builderIds`, `packet`을 포함합니다. Registry는 실제 subject task와
관측 완료를 읽어 full request digest, binding, response, final snapshot에 packet을 연결합니다. Packet objective는 subject
request summary와 같고, write owner는 builder에 포함되며, reviewer는 builder와 다른 read-only lane owner여야 합니다.
Packet read scope는 reviewer task 범위 안에 있고 subject의 write ownership과 실제 변경 경로를 포함해야 합니다(읽기 전용
subject는 둘 다 비어 있습니다). 응답 artifact를 포함하고 그 내용이 정산된 응답과 같아야 합니다.
그 밖의 native task 기록(task·completion·transcript)과 그 상위 경로는 대소문자를 바꾼 경로, symlink, `.artifacts` 아래에서 연결된
디렉터리로도 read path가 될 수 없으며, helper는 runner 출력과 Parent subject 경로에서 먼저 거부합니다. `.artifacts` 밖
디렉터리 안의 symlink는 검사하지 않고 working tree 변경으로 snapshot에 드러나며, hard link는 탐지 대상이 아닙니다.
등록 뒤 artifact가 바뀌면 reviewer 입력 inventory 대조가 거부합니다. Subject의
모든 acceptance criterion은 reviewer completion에서 result coverage로 검사합니다. Reviewer는 packet `authority.runnerOwner`가
될 수 없습니다.
검증된 packet은 reviewer의 bound prompt에 포함되므로 caller가 실행 전에 바꾸거나 다른 subject에 재사용할 수 없습니다.

Reviewer는 같은 session에 있을 필요는 없지만 fresh session에서도 동일한 current source를 사용해 명시적으로 새 task를
등록해야 합니다. 이 조건을 충족한 terminal reviewer task만 자기 `reviewDisposition.required:false`를 사용할 수 있습니다.
이는 reviewer를 다시 review하는 무한 재귀를 막기 위한 종료 규칙이며 builder의 필수 QA를 해제하지 않습니다.

Reviewer complete 입력은 `reviewResult`를 사용합니다. 값은 실제 관측 응답에서 parse한 JSON과 구조적으로 같아야 합니다.
결과에 적힌 모델이 native 관측과 다르면 관측값으로 바꾸고 경고(`review-result-model`)를 냅니다. 정확한 판으로 등록한 reviewer면
거부합니다. 그 뒤 공통 `validateAdapterReview`가 packet, current snapshot, 독립
reviewer/builder identity와 acceptance coverage를 검사합니다. `complete + PASS`와 `complete + FAIL`은 reviewer task의
terminal 결과가 될 수 있지만 FAIL은 builder PASS가 아닙니다. `partial`·`denied`·`timed-out`·`cancelled` 또는
`BLOCKED`는 reviewer completion이 아닙니다.

Reviewer는 write 범위가 비어 있으므로 정산 drift를 의존 집합으로 판정합니다([registry 8단계](./claude-native-registry.md)). 의존
집합은 등록 read 범위(입력 사본 디렉터리 포함), packet `allowedReadPaths`, inputs manifest가 원본으로 결속한 파일, child transcript의 Read 파일과 Grep·Glob 디렉터리입니다. 집합
안 변경이 없으면 `validateAdapterReview`의 current snapshot은 packet snapshot이고, complete 끝 fan-in의
`current-source-head-mismatch`·`current-source-diff-mismatch`·`current-untracked-input-mismatch`는 판정으로 대신해
`dependencyJudgment.replacedSourceGaps`에 남깁니다. 그래서 다른 세션의 집합 밖 편집·commit은 reviewer 결과를 무효로 만들지
않습니다. Fan-in의 다른 gap, 등록 전 `stale workflow`·`review-snapshot-stale`, builder 완료의 `review snapshot
mismatch` 대조는 그대로입니다. 저장소 전체로 판정하는 조건은 [registry 8단계](./claude-native-registry.md)를 따릅니다.

Adapter identity drift(`adapter/role/settings drift`)는 등록 때의 identity와 hook·정산 시점의 identity가 다르면 거부합니다. Identity의
source digest는 `native-session.mjs`, 그것이 동적 import하는 등록·정산 진입 `native-task-helper.mjs`, project hook이 이 registry를
부르는 진입 dispatcher `scripts/htyc.mjs`에서 시작하는 정적 import 닫힘의 파일들로 계산합니다. 경로는 제한하지 않으므로 `scripts/agents/common`의 contract·policy module과 `scripts/artifacts`·
`scripts/ci/lifecycle`의 import된 module이 들고, 목록은 test가 고정합니다. 역할 파일과 `.claude/settings.json`·
`.claude/settings.local.json`의 digest는 그대로 identity에 듭니다. `scripts/agents/claude`·`scripts/agents/common`의 `*.mjs` 가운데
닫힘 밖 파일(dispatch 전 검사 도구, ledger 도구 등)은 등록·정산 판정에 쓰이지 않으므로, 등록 뒤 바뀌거나 생기거나 사라져도
identity drift로 거부하지 않고 `settle`·`complete` 출력의 `identityOutsideChanges`에 경로를 기록합니다. 그래서 같은 checkout의 다른
세션이 리뷰 중 그런 도구를 고쳐도 identity 대조는 통과합니다. Reviewer 결과가 유효한지는 위의 의존 판정이 따로 정합니다. 고친 파일이
reviewer의 의존 집합 밖이면 유효하고, 의존 집합 안이거나 저장소 전체로 판정하는 리뷰면 `unattributable-change:<경로>`로
거부합니다([registry 8단계](./claude-native-registry.md)). 닫힘에 module을 더하는 변경은 닫힘 목록 test를 함께 고칩니다.

Read-only reviewer는 명령을 실행하지 않습니다. Packet `authority.runnerOwner`가 실행하고 evidence로 제공한 검증은 result의
`commandsActuallyRun`에 그 runner·exit·관측 결과·환경으로 기록하며 reviewer가 실행했다고 쓰지 않습니다. `notRun`은 누구도
수행하지 않은 필수 검증, `knownGaps`는 acceptance를 막는 미해결 gap이며, 공통 validator는 이 둘이나 coverage gap이 남은
PASS를 거부합니다. Parent는 필요한 runner 증거를 같은 source digest와 함께 packet에 먼저 제공하고, 실행되지 않은 검증을
PASS로 바꾸거나 reviewer에게 기대 결론을 전달하지 않습니다.

Builder complete 입력은 연결된 `reviewerTaskId`를 받습니다. Registry는 해당 reviewer의 실제 task·완료·result(완료 기록
응답의 결과 JSON text를 [정산 결과 파일과 packet 닫힘](#정산-결과-파일과-packet-닫힘)과 같이 읽음)가 이 builder의 subject binding/full request/response/snapshot과 일치할 때만 공통 review wrapper를 파생합니다. Caller가 만든
별도 PASS 객체나 unrelated reviewer result로 대체하지 않습니다. Reviewer FAIL이면 Parent가 finding을 판정하고 builder는
PASS할 수 없습니다. 같은 subject를 실제로 dispatch한 다른 reviewer가 PASS가 아닌 receipt를 남겼거나, 완료 기록에 PASS가 아닌
결과를 전달했거나(전달한 결과는 [정산 결과 파일과 packet 닫힘](#정산-결과-파일과-packet-닫힘)의 결과 JSON text로 읽음), 정산 전에 release되어 결과가 기록되지 않았다면 다른 reviewer의 PASS를 연결해도 builder는 완료되지 않습니다
(PASS가 아닌 결과를 처분 기록으로 마감하는 1회차 그룹 예외만 아래에 둡니다).
읽을 수 없는 native task·receipt·완료 기록도 완료를 막습니다. 예외는 다른 checkout에서 복사된 task 기록(task.json의 `root`가 이 checkout과
다른 절대 경로)이 이 subject를 가리키지 않을 때뿐이며 그 기록은 건너뜁니다. Agent 호출 자체가 실패해 결과 없이 오류만 돌아온 시도와 등록만 하고
dispatch하지 않은 reviewer는 막지 않습니다. Hook은 reviewer task마다 마지막으로 받은 Agent 호출 하나와 그 세션 transcript 경로만 기록합니다.
그래서 builder를 완료할 때 연결한 reviewer를 포함한 같은 subject의 모든 reviewer에 대해, 기록된 세션 transcript(연결한 reviewer가
비동기로 정산됐다면 그 정산 transcript)에서 reviewer marker를 가진 Agent 호출과 결과를 대조합니다. Hook이 기록한 호출이 아니면서
오류로 끝나지 않은(진행 중 포함) 호출이 있으면 hook이 놓친 dispatch로 거부합니다. Hook이 기록했지만 이후 다른 hook·규칙·classifier가
거부해 오류만 돌아온 호출은 미정산으로 막지 않습니다. 비동기로 정산된 reviewer의 child transcript가 정산 뒤 바뀌었다면(예: hook 장애 중
SendMessage 재개) 기록된 판정을 믿을 수 없으므로 거부합니다. Transcript를 읽을 수 없으면 대조 불가로 거부합니다.
Transcript 경로가 없는 이전 형식의 attempt, 어떤 reviewer attempt도 남기지 않은 세션의 호출, 다른 subagent 안에서 호출돼 child
transcript에만 남은 Agent 호출은 대조하지 못하며 hook 장애 경계를 따릅니다. Foreground로 완료된 reviewer는 transcript proof가
없으므로 hook 장애 중이나 사용자가 subagent 화면에서 직접 재개한 경우를 감지하지 못합니다. Transcript는 비동기로 기록되어 완료 시점의
proof가 정상 경로에서도 어긋날 수 있으므로 이 경로에 proof를 강제하지 않습니다. Hook이 정상이면 SendMessage를 통한 재개는 그 단계에서 거부되지만, 사용자가 패널에서 직접 재개한 경우에는 hook이 관여하지 않습니다. 거부 사유별 해소는
[등록·리뷰 거부](../../troubleshooting/tooling/claude-native-registration-and-review-rejections.md)를 따릅니다. 이는 [QA](../qa.md)의 Parent adjudication보다 엄격한 adapter 규칙입니다. Parent가 finding을
false positive로 판정해도 native 경로에서는 새 builder task와 새 review로 해소합니다. 유일한 예외는 아래
[builder 완료와 1회차 그룹](#builder-완료와-1회차-그룹)입니다. 이 연결은 coordination과 completion evidence이며
host 인증이나 권한 grant가 아닙니다. Parent가 직접 작성한 diff처럼 native subject task가 없는 검토에는 이 terminal 규칙이
적용되지 않습니다. 이때 `review --parent-subject <file>`은 `settlement:"parent-adjudication"`과 QA가 필요한 일반 review task spec을
만듭니다. Packet은 prompt에 싣지 않고 helper가 `.artifacts/state/claude-review-packets/<reviewId>.json`(ignored, native 증거
경로 아님)에 상한 검사를 통과한 뒤 한 번 씁니다. Prompt에는 `KNU_REVIEW_PACKET_FILE:<경로> <sha256 digest>` 한 줄이 남고, 그
경로가 reviewer read 범위에 들어갑니다. `settle --task`는 `reviewPacket`(경로, 기대·현재 digest, 성공한 `Read` 관측)을 더하고,
읽지 않았으면 `review-packet-unread`, 파일이 바뀌었으면 `review-packet-changed`, Parent reviewer prompt에 packet 파일 줄이
없으면 `review-packet-missing`을 `observationErrors`에 넣습니다(그런 prompt는 등록부터 `review-prompt-unbound`로 거부됩니다).
등록한 prompt나 read 범위가 `requirementSections` 추출·binding 행 추출·초안 절 추출을 가리키면 각각 `reviewRequirements`·`reviewBinding`·
`reviewLifecycle`(경로, 기록·현재 digest)을 더하고, 추출이 prompt 기록의 digest와 다르거나 기록이 없으면
`review-requirements-changed`·`review-binding-changed`·`review-lifecycle-changed`를 넣습니다. 초안의 `## Verification` 절 추출
(`reviewVerification`, `review-verification-changed`), reviewer가 읽는 2회차 범위 기록(`reviewScope`, `review-scope-changed`),
runner 파일(`reviewRunner`, `review-runner-file-changed`), 결과 template 파일(`reviewTemplate`, `review-template-changed`)도 같은 방식으로
대조합니다. Native subject의 subject task를 연결 reviewer와 `settle --task --judgment`로 정산할 때도 그 reviewer의 추출을 다시 대조해,
바뀌었거나 prompt 기록이 없으면 거부합니다(native subject reviewer는 review id를
packet id에서 얻어 binding 행 추출을 같은 방식으로 대조하고, 바뀐 추출은 `settle --task --judgment`도 거부합니다. 다만 native
subject는 읽기 전용이라 관측 변경 경로가 없어 기준 자동 선택과 binding 행 추출이 비고, `--criteria`를 줘도 binding 행 추출은 생기지 않습니다). 그 reviewer는
`complete`로 PASS 정산되지 않으며, Parent가 reviewer의 `settle --task` 출력에서 `observationErrors`가
비었는지(effort 판정 포함)와 변경 경로, finding 재현으로 판정하고, 쓴 모델과 표시는 `modelUse`에서 봅니다. Settle은 prompt 첫 줄 `logHeader`의 snapshot을 의존 집합
안 변경이 없으면 등록 snapshot과, 있거나 저장소 전체 판정이면 `finalSnapshot`과 대조해 다르면 `review-snapshot-mismatch`를 넣고,
판정을 `dependencyJudgment`로 냅니다. 저장소 전체 판정(`basis: repository`)은 logHeader가 등록 snapshot이고 `finalSnapshot`과 HEAD
tree·dirty diff·untracked 입력 digest가 같으면(같은 tree의 fast-forward·squash merge처럼 commit만 다름) mismatch를 넣지 않고
`headChanged`는 그대로 기록합니다. 저장소 전체 판정 reviewer의 `post-completion-source-drift`도 같은 tree 비교입니다. Reviewer
transcript의 Read 대상 가운데 read 범위(등록 read scope와 native subject packet `allowedReadPaths`) 밖 경로는 출력 `readOutsidePaths`에
(prompt가 `KNU_REVIEW_INPUTS_FILE:` 줄로 준 입력 manifest는 빼고) 기록만 하고 판정은 그대로입니다. Effort는 관측 때 판정하므로 `completion.json`의 `valid`만으로는 판정하지 않습니다. Review prompt 첫 줄의 회차 digest가
현재 source와 다르면 `prepare`가 `review-snapshot-stale`로 거부합니다. 이 경로는 새 binding이나 gate 완화가 아닙니다.

### 정산 결과 파일과 packet 닫힘

Parent reviewer의 `settle --task`는 응답을 결과 JSON으로 읽습니다. 응답이 text 한 조각이고 그 결과 JSON text가 이 review 결과
template 모양의 JSON 객체(`schemaVersion` `cross-model-handoff/v1`, 같은 `packetId`, `verdict` 문자열, `findings` 배열,
`unjudgedBehaviors`가 있으면 배열)이면
`.artifacts/state/claude-review-packets/<reviewId>.result.json`에 한 번 쓰고 출력 `resultPath`에 그 경로를 둡니다. 읽지 못하면
`resultPath`는 null이고 `observationErrors`에 `review-result-unparsed`(native subject 경로의 결과 없음과 같은 뜻)를 넣습니다.

결과 JSON text는 울타리 줄(공백 뒤 ` ``` `나 `~~~`로 시작하는 줄)이 없으면 text 전체이고, 있으면 text를 끝내는 울타리 하나의 안입니다.
그 울타리는 여는 줄이 ` ``` `나 ` ```json `, 닫는 줄이 ` ``` `이고, 닫는 줄 뒤에는 공백만 있으며 다른 울타리 줄이 없습니다. 울타리 앞 글은
읽지 않으므로 그 안에 쓴 JSON은 결과가 아닙니다. 그 밖의 모양(울타리 둘, 앞 글 안 울타리, 닫는 줄 뒤 글, ` ```js `·`~~~` 같은 다른
울타리, 들여 쓰거나 닫히지 않은 울타리)은 결과 JSON text가 없어 읽지 못합니다. 울타리 없는 앞 글 뒤 JSON은 text 전체가 결과 JSON
text라 JSON이 아니어서 읽지 못합니다(아래 `resultParseError`). Reviewer prompt는 결과
JSON 하나만 울타리와 앞뒤 글 없이 보내라고 지시합니다. 응답이 text 한 조각이고 울타리에서 읽었거나 결과를 읽지 못하면 출력 `resultShape`에 모양을 둡니다(text 한 조각이 아닌 응답은 `resultShape` 없이 `review-result-unparsed`):
`fenceLines`(울타리 줄 수), `textBefore`·`textAfter`(첫 울타리 줄 앞·마지막 울타리 줄 뒤 글의 앞뒤 공백을 뺀 문자 수). 결과 JSON
text가 JSON이 아니면 출력 `resultParseError`에 JSON.parse 오류와 그 text 안에서 멈춘 자리(`at line <L> column <C> (offset <N>)`)를
둡니다. Native subject reviewer의 완료도 같은 결과 JSON text를 읽습니다. 그 text가 없으면
`review-result-unparsed: fence lines <N>, text before <B>, text after <A>`, JSON이 아니면 같은 자리를
`review-result-unparsed: <오류>; at line …`(울타리에서 읽었으면 끝에 `; fence lines …` 모양) 오류로 냅니다. JSON이지만 결과
template 모양이 아닌 응답은 자리 없이 `review-result-unparsed`입니다.

처분 기록 `reviews[].resultPath`는 그 결과 파일이고, 출력 `response` 문자열을 그대로 저장하지 않습니다. 결과 파일과 닫힘 기록은
packet을 처음 정산한 Parent reviewer task의 것입니다. 같은 packet을 가리키는 다른 Parent reviewer task(같은 reviewerSpec을 다시
등록한 task)의 `settle --task`는 둘 다 쓰지 않고 `resultPath` null과 `review-packet-settled`를 냅니다. 다시 리뷰할 때는
`review-run`으로 새 review를 만듭니다.

등록은 packet마다 같은 디렉터리에 열림 기록 `<reviewId>.open.json`(`reviewId`, 닫힘 기록 이름 `closedBy`, 확정 규칙 표시
`confirm: 1`, 1회차 그룹 구성원이면 `group`의 그룹 id와 구성원 수)을 씁니다. Reviewer 정산이 끝나면 같은 디렉터리에 닫힘 기록 `<reviewId>.settled.json`(`taskId`·`settledAt`·`valid`·
`observationErrors`, 확정할 줄이 있던 PASS면 `confirm`)을 씁니다. Parent reviewer는 완료 관측이 있는 `settle --task`(확정할 줄이 있으면
아래 2단계), native subject reviewer는 판정을 준 `settle --task --judgment`가
정산의 끝이고, 같은 reviewer를 다시 정산하면(native subject reviewer를 다시 판정하는 경우) 마지막 정산으로 다시 씁니다. 다만
`confirm.outcome`이 `raised`로 닫힌 packet은 `raised`가 아닌 정산을 `review-confirm-raised`로 거부합니다. 완료
관측이 없어 거부된 정산이나 native subject reviewer의 관측 정산은 쓰지 않습니다.

열림 기록에 `confirm: 1`이 있는 packet의 PASS에 [확정할 줄](../qa.md#pass-확정)이 있으면 정산은 두 단계입니다. 기본 severity는 정산할
때의 기준 문서에서 읽습니다. 표시가 없는 packet(이 규칙 전에 등록), PASS가 아닌 결과, 관측 오류가 있는 결과, 확정할 줄이 없는 PASS는
한 단계로 닫습니다. 열림·대기·닫힘 기록이 있는데 JSON object로 읽히지 않으면 확정 규칙을 끄지 않고
`review-record-unreadable`로 멈추며, 그 packet은 새 review로 다시 리뷰합니다. Native subject는 그 packet이 계속 막으므로 subject도 새
task로 등록합니다.

1. `settle --task <taskId>`는 결과 파일을 쓰고, 닫힘 기록 대신 대기 기록 `<reviewId>.confirm.json`(`taskId`, 결과 경로와 digest,
   관측 결과, 확정할 줄 `lines`)을 씁니다. 출력은 `confirmPending: true`, `confirmPath`, `confirmLines`, 확인할 수 없는 `low` 수
   `lowWithoutCriterion`입니다. 다시 부르면 관측하지 않고 같은 줄을 냅니다. 대기 기록도 packet을 처음 정산한 task를 정하므로 같은
   packet의 다른 task는 `review-packet-settled`입니다.
2. `settle --task <taskId> --adjudication <처분 기록>`은 대기 기록, 결과 파일, 처분 기록만 읽고 지금 source는 보지 않습니다. 처분 기록이
   이 task와 같은 결과를 가리키고 확정 규칙을 켠 [처분 기록 검사](../review-criteria/README.md#처분-기록)의 위반이 0이면 닫힘 기록에
   `confirm`(`outcome`, 줄마다의 결과 `lines`, 처분 기록 경로와 digest)을 씁니다. 줄을 하나라도 올렸으면 `outcome`이 `raised`이고 그 PASS는
   쓰지 않습니다. 거부 사유는 `review-confirm-not-pending`·`review-result-changed`·`review-adjudication-unreadable`·
   `adjudication-review-missing`·`adjudication-result-mismatch`·`review-adjudication-invalid`·`review-confirm-raised`입니다.

Native subject reviewer는 판정 정산이 한 번뿐이므로 확정할 줄이 있으면 판정에 `reviewAdjudication`이 있어야 하고
(`review-adjudication-required`) 같은 검사를 지나야 합니다. 결과가 `raised`면 그 reviewer를 연결한 subject 정산은
`review-confirm-raised`로 거부됩니다. 연결하지 않은 다른 reviewer의 PASS도 같아서, `raised`면 `review-confirm-raised: <task id>`,
확정할 줄이 남았으면 `review-confirm-required: <task id>`로 subject 정산이 `valid: false`입니다. 확정할 줄은 첫 정산, 판정, 이 대조가
같은 조건으로 봅니다: 관측 오류가 있거나, prompt가 결속한 추출·직전 결과가 바뀌었거나, release한 reviewer의 PASS는 판정에 쓸 수 없으므로
확정할 줄이 없습니다. 처분 기록으로 확정한 줄은 그 판정이 다른 이유로 `valid: false`여도 다시 묻지 않습니다. `complete`를 직접
부르는 경로는 packet을 닫지 않으므로 이 규칙 밖입니다.

`review-snapshot-check.mjs --result`는 결과 파일 옆 열림 기록에 `confirm: 1`이 있으면 그 packet과, 1회차 그룹이면 그룹의 모든 packet이
`valid: true`로 닫히고 `raised`가 아닐 때만 PASS 줄을 만듭니다. 그룹의 열림 기록이 구성원 수보다 적거나 기록을 읽을 수 없어도 만들지
않습니다. 그룹 구성원의 FAIL은 이 검사가 보지 않고 Parent가 회차 처분으로 다룹니다. 알 수 없는 것은 둘입니다: 다른 곳에 복사한 결과
파일, 그리고 확정할 줄이 없어 한 단계로 닫힌 PASS의 줄(기본 `low` finding, `outside-scope` 미판정)을 Parent가 뒤에 처분 기록에서만 올린
경우입니다. 뒤의 경우 Parent가 [PASS 확정](../qa.md#pass-확정)대로 그 PASS를 쓰지 않습니다.

열린 리뷰 packet은 `<reviewId>.inputs.json`이 있고 아래 규칙으로 닫히지 않은 것입니다. 대기 기록만 있는 packet도 열린
packet이고 `confirmPending: true`가 붙습니다. 그래서 promote와 이동은 확정할 때까지 막히고, main thread의 파일 쓰기 확인은 이 표시가
있는 packet을 건너뜁니다(결함을 고치는 편집마다 묻지 않으려는 것). 기준 task는 그 packet을 가리키는
reviewer task(Parent reviewer는 prompt의 `KNU_REVIEW_PACKET_FILE:` 줄, native subject reviewer는 packet id
`review-<reviewId>`) 가운데 무효 기록이 없고(task 디렉터리에 `observation-error.json`이 없음. release·대체 등록·관측 오류가
쓰는 기록) 가장 나중에 등록(`issuedAt`)한 task이고, 기준 task가 없으면 열린 packet이 아닙니다. 열림 기록이 있는 packet은
`<reviewId>.settled.json`의 `taskId`가 기준 task이면 닫힙니다. 등록은 닫힌 packet의 reviewerSpec도 다시 받으므로, 같은 spec을
다시 등록하면 기준 task가 바뀌어 packet이 다시 열립니다. Native subject reviewer는 그 task의 판정 정산이 닫힘 기록을 다시 써
닫고, Parent reviewer는 그 task의 정산이 `review-packet-settled`로 닫힘 기록을 쓰지 않으므로 그 task를 release해 닫습니다. 열림 기록이 없는 packet은
열림 기록을 쓰기 전 helper가 등록한 것이라 닫힘 기록이 생기지 않을 수 있으므로, 닫힘 기록의 `taskId`가 기준 task이거나 기준
task에 완료 관측(`completion.json`)이 있으면 닫힌 것으로 봅니다. 정산하지 않을 task는 release해 기준 task에서 뺍니다. `.plans`
promote·상태 정정 전 결속 확인은 이 규칙으로 열린 packet의 `.inputs.json`을 봅니다.
`node scripts/htyc.mjs claude:review-packet-open --paths <경로>[,<경로>…]`가 그 경로를 결속한 열린 packet을 내고, 하나라도
있거나 읽을 수 없는 task 기록(어느 packet의 기준 task인지 알 수 없음)이 있으면 exit 1입니다. 닫힌 packet의 기록은 읽지 않으며, 닫힌 것까지
모두 보려면 `--all`을 더합니다. 다른 checkout root로 등록된 task(저장소 경로가 바뀌기 전 등록 등, registry가 `foreign task`로 읽지 않음)는 기준 task에서 빼고, launch 없이 만료된 기준 task의 packet은 막지 않습니다(`--all` 출력의 `open-expired-unlaunched`).

### 리뷰 입력 사본

Review snapshot은 tracked·비ignored 파일만 결속하므로 ignored 리뷰 입력(계획, 증거, runner 출력, 2회차 직전 결과와 처분 기록)은 helper가
따로 고정합니다. 대상은 reviewer read path 중 ignored read path 아래 파일과, 어느 read path든 그 아래 `.plans/`·`.artifacts/`·
`.local-docs/`(기록 위치) 안의 ignored 파일입니다. Helper 디렉터리의 파일(packet·manifest는 prompt 줄이, requirement 추출·binding 행
추출·초안 절 추출·범위 기록·runner 파일·결과 template 파일과 직전 결과로 준 Parent reviewer 결과 파일은 prompt 기록이 결속)과 native task 기록은 빠지고, 그 밖의 비ignored
디렉터리 안 ignored 파일(package 의존성·build 산출물)은 결속하지 않습니다(known limit).

Ignored read path(파일이나 디렉터리) 아래 대상은 helper가 `.artifacts/state/claude-review-packets/<reviewId>.inputs/` 아래에 원래
경로 그대로 복사하고(mode 유지, symlink는 링크 문자열 그대로), 그 read path 대신 사본 디렉터리를 reviewer read path로 줍니다. 그래서
reviewer는 `review`를 만든 시점의 판을 읽고, 원본은 리뷰 중에도 다른 세션이 고칠 수 있습니다. Prompt의 입력 줄은 사본 경로를 쓰고
사본 디렉터리를 알리는 한 줄을 둡니다. Ignored가 아닌 read path 아래의 대상(기록 위치 안 ignored 파일)은 read path가 그대로라 사본을
만들지 않고 원본을 결속합니다. Helper는 파일마다 digest(일반 파일은 `sha256(JSON.stringify({ mode: st.mode & 0o777, bytes:
sha256(파일 bytes) }))`, symlink는 `sha256(JSON.stringify({ link: 링크 문자열 }))`, sha256 값은 `sha256:<hex>` 문자열)를
`.artifacts/state/claude-review-packets/<reviewId>.inputs.json`에 한 번 쓰고 prompt 마지막 줄에
`KNU_REVIEW_INPUTS_FILE:<경로> <sha256 digest>`(manifest 파일 bytes의 sha256)를 둡니다. 그 앞 줄은 manifest의 파일 digest가 정산이
계산하는 이 값이라 runner 로그의 파일 sha256과 다르다고 적습니다. Manifest의 `files`는 원본으로 결속한 파일이고, 사본이 있으면
`copies`가 사본 경로마다 원본 경로와 digest를 담습니다(schema `claude-review-inputs/v2`). 대상이 없으면 줄도 없습니다. 2,000개·파일
8 MiB·합계 32 MiB를 넘으면 `review-input-too-large`로, 일반 파일도 symlink도 아닌 대상을 복사해야 하면 `review-input-not-a-file`로
review를 만들지 않습니다. 1회차 그룹은 구성원마다 자기 manifest와 사본 디렉터리를 갖습니다.

`prepare`·`settle`·builder 완료는 줄이 아니라 등록된 read 범위에서 대상을 다시 계산합니다(사본 디렉터리의 파일 포함). 대상이 있는데
줄이 없으면 `review-input-manifest-missing`, 줄·경로·파일이 틀리면 `review-input-manifest-invalid`, manifest 파일이 바뀌면
`review-input-manifest-changed`, 사본이나 원본으로 결속한 파일이 생기거나 사라지거나 바뀌면 등록은 `review-input-stale: <path>`, 정산은
`review-input-changed:<path>`입니다. 사본을 만든 뒤 원본이 바뀐 것은 거부하지 않고 `settle`·`complete` 출력의
`reviewInputOriginalsChanged`에 원본 경로를 기록합니다. 다만 reviewer의 Read·Grep·Glob이 그 원본이나 그 상위 디렉터리를 path로
지목한 것이 transcript에 보이면 `review-input-changed:<원본 경로>`로 거부합니다. Path 없는 검색과 저장소 root 검색은 원본을 지목한
것으로 보지 않습니다. 그런 검색 때문에 저장소 전체로 판정한 정산도 나머지 호출의 경로로 원본을 판정합니다. Transcript를 읽을 수
없거나 Read·Grep·Glob 밖 도구가 보이거나(`REPL`은 그 안 읽기의 행이 없거나 그 호출에 묶이지 않을 때만) 대상 이름이 저장된 이름과 대소문자만 달라 reviewer의 읽기를 가릴 수 없으면 바뀐 원본을 모두
거부합니다. Read path가 저장된 이름과 대소문자만
다르면 Git이 아무 파일도 내지 않으므로 `review-input-path-case`로 거부합니다. Builder 완료는 연결 reviewer를 대조하고, 1회차 그룹의
non-PASS 구성원을 처분 기록으로 마감할 때는 결과를 전달한 구성원마다 이 대조를 해 구성원 task id를 괄호로 붙입니다. 그래서 `review`
생성부터 그 reviewer 정산·연결 builder 완료까지 사본 디렉터리와 원본으로 결속한 ignored 경로를 바꾸지 않고, 정산 뒤 쓰는 result·처분
기록·재현 로그는 리뷰 read path(디렉터리 포함) 밖에 둡니다. 그 회차가 읽은 판은 사본 디렉터리에 남으므로 뒤에 원본과 대조할 수
있습니다. Runner가 실행된 시점의 입력은 결속하지 않으므로 마지막 입력 수정 뒤 runner를 실행하고 바로 `review`를 만듭니다.
`.plans` promote의 SOURCE-MANIFEST 대조는 이 사본과 무관하게 그대로입니다.

## Builder 완료와 1회차 그룹

같은 subject의 reviewer 중 PASS가 아닌 것이 있어도, 연결한 reviewer가 1회차 그룹의 PASS 구성원이고 builder 판정에
`reviewAdjudication`(root 기준 `review-adjudication/v1` 처분 기록 경로)이 있으면 아래를 모두 만족할 때만 그 non-PASS가 완료를 막지
않습니다. 하나라도 어기면 기존 거부 사유와 함께 괄호 안 사유가 남습니다.

1. 처분 기록이 있습니다(`review-adjudication-required`).
2. 같은 subject에 dispatch된 모든 reviewer가 연결한 reviewer와 같은 group id·인원·구성의 그룹 줄을 갖고, 번호가 인원 이하입니다
   (`review-group-mismatch`). 그룹 밖 reviewer는 PASS여도 거부합니다. 실패가 기록된 Agent 호출(PostToolUseFailure)을 뺀 구성원의
   번호는 서로 다릅니다(`review-group-duplicate-member`). Hook 뒤에 거부되어 Post 이벤트가 없는 호출은 completion이 없어 빠지지
   않습니다. 결과가 JSON result 객체가 아니거나 receipt를 읽을 수 없는 non-PASS 구성원은 처분 대상에서
   빠지지 않고 완료를 막습니다(`review-group-unreadable-member`). 그룹 줄이 없는 단일 reviewer의 FAIL은 처분 기록으로 마감하지 않습니다.
3. 처분 기록이 validator 위반 없이 round 1이고, `reviews`가 결과를 전달한 구성원 전부를 가리키며, 각 `resultPath`가 그 구성원이 전달한
   result와 구조적으로 같습니다(`review-adjudication-invalid`, `review-adjudication-result-mismatch`). 기록과 result는 root 안 일반
   파일이고 native task 기록이 아닙니다.
4. Non-PASS 구성원은 `notRun`이 비어 있고(`review-not-run-not-rejectable`) blocking finding(critical·high·medium)이 하나 이상 있으며,
   null이 아닌 각 coverage gap과 각 `knownGaps` 항목이 그 구성원의 blocking finding id를 token으로 담습니다(`review-gap-not-rejectable`;
   `m2-F1`은 `m2-F10`에 맞지 않음). Finding id는 result의 `id`, 없으면 `<taskId>#<index>`입니다. 다른 구성원의 PASS는 근거가 아닙니다.
5. 전달된 severity나 기록 severity가 blocking인 finding은 직접 또는 `duplicateOf` 대상의 처분이 `rejected`입니다
   (`review-blocking-not-rejected`).
6. 각 `rejected`의 `reason`이 backtick으로 `.artifacts/` 아래나 계획 단위 `work/` 아래 재현 로그를 하나 이상 가리키고, 그 파일은 native task 기록도 구성원
   packet의 runner 출력(`evidence.sanitizedLinks`; 다른 경로 표기와 같은 bytes의 사본 포함)도 아니며 첫 줄이 `KNU review snapshot <builder 최종 snapshot digest>`입니다
   (`review-rejection-unbound`).

미정산·release된 구성원, 정산 뒤 child transcript가 바뀐 구성원, 읽을 수 없는 기록, hook이 놓친 dispatch는 처분 기록으로 풀지 않습니다.
구성원이 모두 FAIL이면 연결할 PASS가 없으므로 새 builder task와 새 review로 갑니다. 처분 기록은 ignored 경로지만 완료 때 내용으로 직접
대조합니다. Parent 작성 diff의 그룹 집계·기각은 같은 기록과 같은 재현 로그 규칙을 `/knu-settle`이 요구할 뿐 runtime 강제는 없습니다.
회차 번호와 "같은 변경"의 판단은 Parent가 선언하며, 내용이 같은 새 builder task로 새 1회차 그룹을 만드는 경로는 runtime이 구별하지
못합니다.

거부되어 child 없이 끝난 호출은 [registry 4단계](./claude-native-registry.md#일반-interactive-auto-세션)대로 같은 task를 다시 부릅니다.
다시 부를 수 없거나 세션 종료·취소로 Post 이벤트가 없으면 실제 child 종료를 먼저 확인한 뒤
`node scripts/htyc.mjs claude:native release --task <taskId> --ended`로 그 task만 닫습니다. Timeout/만료를 종료 증거로 추측하지
않습니다. Release는 작업 완료가 아닙니다.
