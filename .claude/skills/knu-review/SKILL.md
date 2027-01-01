---
name: knu-review
description: 이 저장소에서 code review·"리뷰해줘" 요청이나 위임 결과·Parent가 작성한 변경을 같은 host의 독립 knu_reviewer로 검토받을 때 review packet을 만들고 기준 문서를 고르고 reviewer를 등록하는 절차입니다.
---

# KNU 독립 리뷰

규칙의 원본은
[Same-host independent review](../../../docs/development/agent-workflows/adapters/claude-same-host-review.md#same-host-independent-review)입니다.
Reviewer에게 기대 결론을 전달하거나 PASS로 유도하지 않습니다. Subject의 request·acceptance·요구 절에 결론·범위 축소 문구("flag하지
말 것", "최대 low", "계획이 그렇게 정함" 등)를 쓰지 않고, 범위는 paths·기준 선택으로만 줄입니다.

리뷰 근거는 이 절차로 등록한 reviewer task의 관측뿐입니다. Host 자체 리뷰(built-in `/code-review`, Ultracode·Workflow 리뷰, fork
자식, Codex Ultra 자식)의 결과는 third-party 리뷰 도구와 같은 보조 의견으로 표시하고 PASS·완료 근거나 finding 처분 근거로 쓰지
않습니다. 보조 의견이 결함을 가리키면 Parent가 재현해 다음 회차 입력으로 씁니다.

## Native subject 경로 (위임한 task의 QA)

Builder 판정에 reviewer를 연결하는 규칙은 [`/knu-settle`](../knu-settle/SKILL.md)의 3단계입니다.

1. `(cd "${CLAUDE_PROJECT_DIR}" && node scripts/htyc.mjs claude:native review --subject <taskId>)`로 이번 회차 `logHeader`와 digest를 받습니다.
2. Runner(Parent)가 `logHeader`를 첫 줄에 둔 검증 로그를 남기고 runner evidence JSON을 만듭니다. 각 기록은
   `{command, exit, environment, observedResult, outputPaths, sourceDigest}`이고 수정 전 실패(RED)는
   `purpose:"red"`·`expectedExit`를 더합니다. Exit를 뒤집어 기록하지 않습니다. 같은 `command`를 두 번 실행했으면 기록마다
   `label`(두 실행의 차이)을 더합니다. `label` 없이 `command`가 같은 기록은 거부됩니다. 선택 필드
   `carriedFrom`(그 log를 만든 회차 reviewId)은 Parent subject `review-run` 2회차부터 앞 회차 record를 이어 쓸 때만 둡니다(아래
   Runner 환경). 그 밖의 경로는 `carry-path-unsupported`로 거부합니다.
3. `(cd "${CLAUDE_PROJECT_DIR}" && node scripts/htyc.mjs claude:native review-run --subject <taskId> --runner-evidence <absolute-evidence-path> --basis <ref> --round <N> --out <out-dir> --session ${CLAUDE_SESSION_ID})`
   이 명령이 결정적 검사, `review`, `prepare`를 이어 실행합니다. 출력과 실패 처리는 아래 [review-run 결과](#review-run-결과)를
   따릅니다. 사용자 요구 원본 파일(세션 요청을 옮긴 파일 등)이 있으면 `--requirement-source <저장소 안 경로>`(반복)로 packet 요구
   원천과 read path에 넣습니다(subject read path와 겹치면 `requirement-source-in-paths`).
4. `review-run.json`의 `reviewers[]`마다 `invocationFile`의 내용 그대로 Agent를 호출합니다.
5. 알림 뒤 `/knu-settle`로 reviewer를 정산합니다.

## Parent 작성 diff 경로

Native subject가 없는 Parent 변경의 검토입니다. Builder의 `reviewerTaskId`를 대신할 수 없습니다.

1. Subject 파일은 `{"request": "...", "owner": "parent", "acceptance": ["..."], "paths": ["..."]}` JSON입니다. `request`는 요구사항(사용자
   요청·issue·plan acceptance를 옮긴 문장)이고 구현 설명·추론·자기평가는 넣지 않습니다. `owner`는 작성자 식별자, `acceptance`는 판정
   기준 문장, `paths`는 리뷰 대상 파일과 그 소비자·실행 경로입니다([Dispatch 전 단계](#dispatch-전-단계)의 Subject 경로. native task
   기록과 local state는 넣을 수 없음). 선택 필드
   `requirementSections: [{"path": "<plan 경로>", "headings": ["<절 heading>"]}]`는 plan의 판정 원본 절(acceptance·invariant·Owner 결정
   기록)만 helper가 잘라 reviewer 입력으로 주고, plan 파일은 read path에 넣지 않습니다(`paths`에 그 plan이나 그 위 디렉터리를 함께 주면
   `requirement-path-in-paths`로 거부). Heading은 `#`를 뺀 정확한 문자열이고 plan 안에 한 번만 있어야 합니다. 선택 필드
   `lifecycleDraft: "<경로>"`는 PR 본문 초안 파일이고 helper가 그 `## Lifecycle` 절만 잘라 reviewer가 등급·정책 줄을 diff와 대조합니다
   (원본 초안은 read path가 아님. 없거나 `## Lifecycle` 절이 없거나 둘 이상인 파일은 `lifecycle-draft-invalid`). 선택 필드
   `requirementSources: ["<경로>"]`는 plan 밖 요구 원본(세션 요청·Owner 답 기록 파일, ignored 증거 가능)을 packet 요구 원천과 read path에
   넣고(`paths`와 겹치면 `requirement-source-in-paths`), `referencePaths: ["<경로>"]`는 바뀌지 않은 배경 파일(외부 provider 전제의
   researcher 근거 파일 등)을 read path에만 넣습니다(기준 자동 선택에 들지 않음. `paths`와 겹치면 `reference-path-in-paths`, dirty·
   untracked이거나 `--basis` commit 뒤 바뀌었으면 `reference-path-changed`, `--basis`가 commit이 아니면 비교하지 않고 `warnings`에 `reference-paths-unchecked`). 바뀐 파일은 `paths`에 둡니다(ignored 파일은 바뀜을 검사할
   수 없음). `(cd "${CLAUDE_PROJECT_DIR}" && node scripts/htyc.mjs claude:native review --parent-subject <absolute-subject-path> --session ${CLAUDE_SESSION_ID})`로
   `logHeader`를 받습니다.
   - `paths`의 `.codex/state/`·`.claude/projects/` 아래 경로는 `local-state-path:<path>`로, Home(`~`) 경로와
     절대 경로는 `path-not-repository-relative:<path>`로 거부됩니다(`lifecycleDraft`도 같음). 추적 `.claude/` 설정·skill·역할
     파일은 해당하지 않습니다.
   - `request`에 완료형 구현 서술(`고쳤다`·`구현했다` 등)이 있으면 출력 `warnings`에 `request-implementation-marker`가 나오고 packet
     `evidence.environment`에 그 문장 수가 남습니다. 리뷰를 막지는 않지만 걸린 문장은 packet `objective`에 그대로 남으니 `request`를
     요구사항 문장으로 고쳐 다시 `review`합니다.
   - `request`·`acceptance`·`requirementSections` 발췌에 사전 판단 문구(지적하지 말 것, severity 상한, 계획이 이미 골랐다는 문장)가
     있으면 `warnings`에 `review-prejudgment-phrase`가 나오고 packet `evidence.environment`에 그 문장 수가 남습니다. 막지 않으니 걸린
     문장을 결론·범위 축소 없는 요구 문장으로 고칠지 판단합니다
     ([사전 판단 문구 경고](../../../docs/development/agent-workflows/review-criteria/README.md#사전-판단-문구-경고)).
   - 출력 `warnings`의 입력 완전성 경고는 리뷰를 막지 않습니다. `acceptance-not-in-requirement-sections`(acceptance 문장이
     `requirementSections` 절에도 `requirementSources` 파일에도 글자 그대로 없음)는 plan·요구 원본 문장을 그대로 옮기고,
     `lifecycle-draft-verification-missing`(초안에 `Not tested` 줄이 있는 `## Verification` 절이 없음)은 초안에 검증 절을 채웁니다.
     `lifecycle-draft-verification-placeholder`(그 절에 HTML 주석이나 `… 뒤 채움` 같은 자리표시가 남음. 리뷰가 채우는 `Review evidence`·
     `Finding disposition` 줄은 보지 않음)는 등록 전에 실행한 결과로 바꿉니다. `layout-owner-not-in-read-paths`·
     `policy-history-rule-not-in-read-paths`는 경고가 가리키는 규칙 owner 문서를 `paths`에 더할지 판단합니다.
     `evidence-claim-source-missing`(`--basis` commit 대비 바뀐 `docs/evidence/**` 문서의 추가 줄 수치가 runner 출력과
     `docs/evidence/**` 밖 subject `paths` 파일 어디에도 없음)은 그 원천 출력 파일을 `paths`에 더하고,
     `evidence-source-outside-read-paths`(그 수치 가운데 `docs/evidence/**` 밖 subject `paths` 파일에 없는 것을 출력에 가진 record의 읽기
     trace가 read path 밖 ignored 파일을 읽었거나, trace가 없거나, node가 아닌 process·worker 읽기를 보지 못함. Trace가 없는 record는 한
     줄로 묶임)는 경고가 적은 수치의 원천 파일을 `paths`에 더하거나 record를 읽기 trace로 감쌉니다.
2. 그 digest로 runner evidence를 만듭니다(기록 형식은 native subject 경로 2단계와 같습니다).
3. `(cd "${CLAUDE_PROJECT_DIR}" && node scripts/htyc.mjs claude:native review-run --parent-subject <absolute-subject-path> --runner-evidence <absolute-evidence-path> --basis <ref> --round <N> --out <out-dir> --session ${CLAUDE_SESSION_ID})`
   이 명령이 결정적 검사, `review`, `prepare`를 이어 실행합니다. 출력과 실패 처리는 아래 [review-run 결과](#review-run-결과)를
   따릅니다. 2회차부터는 이 명령만 Parent subject를 받습니다(공통 절의 회차 입력).
4. `review-run.json`의 `reviewers[]`마다 `invocationFile`의 내용 그대로 Agent를 호출합니다. Packet은 prompt에 싣지 않고
   `.artifacts/state/claude-review-packets/<reviewId>.json`에 씁니다. Prompt에는 `KNU_REVIEW_PACKET_FILE:<경로> <digest>` 한 줄만
   남고 reviewer가 그 파일을 먼저 읽습니다. `reviewers[].packetFile`이 같은 경로와 digest입니다.
5. 정산은 `parent-adjudication`입니다. `/knu-settle`의 reviewer 종류 구분을 따릅니다. PASS에 확정할 줄이 있으면 첫 정산 뒤 처분
   기록으로 한 번 더 정산해야 packet이 닫힙니다.

## review-run 결과

- Stdout은 `review-run ok …` 또는 `review-run failed …` 한 줄이고 결과는 `<out-dir>/review-run.json`입니다. 다른 출력(설치
  안내 등)이 stdout에 섞여도 그 파일로 결과를 읽습니다. `--out`은 저장소 안 ignored 디렉터리이고 리뷰 read path 밖(예: 계획 증거
  위치의 `review/r<N>-run/`)에 둡니다. Packet 디렉터리(`.artifacts/state/claude-review-packets/`), native task 기록, subject
  `paths` 안이면 `out-directory-required`로 거부됩니다. lockfile이 바뀐 직후에는 helper 전에 저장소의 frozen install 명령(이 저장소: `pnpm install --frozen-lockfile`)을 먼저 실행합니다.
- 검사(`checks[]`의 이름·exit·`outputPath`)가 하나라도 실패하면 exit 1이고 등록하지 않습니다. 검사가 실행되지 못했으면(exit 2 이상)
  그 오류 첫 줄이 `checks[]`의 `reason`과 stdout `reason=`에 남습니다(예: 계획 view나 기준 사본에 든 `work/`의 빈 `.md`는
  `<경로>: empty file`). `review`나 `prepare`가 요청을 거부해도 exit 1이고 `error`에 사유가 남습니다. 예상하지 못한 오류(Git·파일 쓰기 실패)도 같은 기록에 `unexpected: true`로
  남고 stdout은 `error=`입니다. 구성원 일부만 등록된 뒤 실패했으면 `registered`의 task를
  `(cd "${CLAUDE_PROJECT_DIR}" && node scripts/htyc.mjs claude:native release --task <taskId> --not-dispatched)`로 닫습니다.
- 통과하면 `reviewers[]`에 구성원마다 `taskId`, 등록한 호출 전체인 `invocationFile`, `specFile`, `packetFile`·`promptFile`·
  `runnerFile`·`evidenceSummaryFile`·`inputsFile`이 있습니다. Agent는 `invocationFile`의 JSON(`subagent_type`·`description`·`prompt`와, 들어 있으면 `model`)을 그대로
  입력으로 호출합니다. 짧은 `agentInput`(marker 한 줄, hook이 prompt를 주입)도 결과에 남지만 기본 경로가 아닙니다. Hook 뒤에
  auto classifier(판정 없는 거부 포함)·다른 hook·permission rule이 거부해 child 없이 오류만 돌아온 호출은 같은 task를
  같은 `invocationFile` 입력으로 한 번 더 보냅니다. 그 재호출도 `task already attempted`면(child가 없다고 확인되지 않음)
  같은 호출을 다시 보내지 않고 [registry 4단계](../../../docs/development/agent-workflows/adapters/claude-native-registry.md)대로
  그 `specFile`을 새로 `prepare`해 전체 `invocation`으로 한 번 보냅니다(native subject 경로는 새 review).
- 등록한 reviewer를 부르기 전에 결속이 만료되면(PreToolUse `expired binding`) 그 task를
  `(cd "${CLAUDE_PROJECT_DIR}" && node scripts/htyc.mjs claude:native release --task <taskId> --not-dispatched)`로 닫고, 같은
  snapshot·runner evidence로 새 `--out`의 `review-run`을 합니다.
- Reviewer가 사용량 제한(429)으로 결과 없이 끝나면 스스로 재시도하거나 다른 모델로 바꾸지 않고 사용자에게 알립니다. 한도가 풀리면
  child 종료를 확인하고 그 task를
  `(cd "${CLAUDE_PROJECT_DIR}" && node scripts/htyc.mjs claude:native release --task <taskId> --ended)`로 닫은 뒤, 같은 `specFile`을 다시
  `prepare`해 나온 `invocation`으로 부릅니다. API 연결 오류로 결과 없이 끝난 호출도 같은 순서로 다시 부릅니다(`attempt.json`이
  없으면 `--not-dispatched`). 결과가 없으므로 리뷰 회차로 세지 않습니다. 그사이 입력이 바뀌었으면 `prepare`가 거부하니 새 `review-run`을
  합니다. Native subject 경로는 새 review입니다.
- `evidenceSummaryFile`(`.artifacts/state/claude-review-packets/<reviewId>.evidence.json`)은 reviewer가 record 원출력보다 먼저
  읽는 증거 요약입니다. Record마다 이름·`command`·exit·log 결과 조각(test·통과·실패 수, 실패 test 이름과 첫 실패 줄, 형식 모름),
  runner evidence `gaps[]`의 증거 공백표, `--basis` 대비 바뀐 code 줄 coverage가 듭니다. 결과의 `shadowRecord`는 선택기 그림자
  기록(`.artifacts/tools/evidence-selector/shadow/<reviewId>.json`)이고 reviewer 입력이 아닙니다. 쓰지 못하면 `shadowError`만
  남고 등록은 그대로입니다.
- `reviewerRole`(역할과 선택 이유), `warnings`, `criteriaSelection`, 2회차부터 `deltaScope`가 함께 남습니다. Checkout을 여러
  세션이 함께 쓰는 운영이면 Agent 호출 전에 `boardLine`을 그 조율 기록에 적습니다(`--board-session <세션 이름>`과
  `--board-checkout <checkout 이름>`으로 채움. 이름은 소문자·숫자·붙임표 64자 이하이고, 안 적으면 `main`).
- 모델 판은 적지 않습니다. Reviewer는 역할 정의에 적힌 ID로 돕니다. 특정 판을 요청할 때만 `--reviewer-model <ID>`를, 재채점처럼 그
  판의 결과만 쓸 때는 `--exact-model`까지 더합니다.
- `review`와 `prepare`를 따로 실행하는 경로도 그대로 동작합니다(1회차와 native subject). 그때는 dispatch 전 7단계 검사를 직접
  실행합니다.

## Dispatch 전 단계

해당하는 단계만 실행하고, 각 실행은 runner evidence record로 남깁니다. 명령은 `scripts/agents/common/` 아래 도구이고 위반 종류와
규칙은 [결정적 검사](../../../docs/development/agent-workflows/review-criteria/README.md#결정적-검사)입니다. 아래 항목 이름과
순서는 Codex knu-review의 같은 절과 같습니다.

- Subject 경로: subject `paths`에 바뀐 파일과 함께 그 소비자·실행 경로(호출부, 그 동작을 실행하는 test·CLI 진입)를 넣습니다.
  Acceptance가 근거로 가리키는 절(PR 본문의 절 등)은 `requirementSections`·`lifecycleDraft`로, PR 본문이 이름으로 적은 실행
  기록(RED log 등)은 runner 기록 `outputPaths`나 subject `paths`로 reviewer 입력에 두고, 등록 전에 적은 기록 수와 넣은 기록 수를
  맞춥니다. Run plan이 local과 CI로 나누는 suite는 acceptance에 `pnpm test:repo-policy` 같은 전체 명령 이름 대신 "run plan의
  local 목록 통과와 공백 행 기록"으로 적습니다(전체 명령 이름으로 적으면 나눠 돌린 회차가 `notRun`으로 FAIL이 됨). Parent 작성
  diff는 runner가 `--basis` 대비 diff(`git diff <basis>`)를 회차 출력 파일로 남기고 그 경로를 runner 기록 `outputPaths`에 둬
  reviewer가 읽게 합니다.
- Runner 환경: 회차 runner는
  `node scripts/htyc.mjs common:review-runner --spec <JSON> --header "<logHeader>" --out <회차 새 디렉터리>`로 돌립니다. Spec의 step마다 새
  log(header, node version, 출력, 명령 자신의 `exit=`)와 runner evidence JSON(record와 `gaps[]`)을 쓰고 끝에 `runner-log-check`까지
  돌립니다. 결과 조각을 뽑지 못한 step이 있으면 evidence를 쓰지 않고 exit 1입니다. Step 종류(RED, 시간 상한, coverage, 읽기 trace,
  잠금, run plan, base 이동 기록, 앞 회차 record 이어 쓰기)와 spec 형식은
  [`review-runner`](../../../scripts/agents/common/review-runner.mjs) 상단 주석이 소유합니다. Step이 부르는 재현 로그 script는
  `bash`로 실행합니다(Bash tool shell이 zsh면 파이프 앞 명령의 exit
  `${PIPESTATUS[0]}`가 비어 있습니다). 로그 첫 줄 `logHeader` 다음 줄에 `node --version` 출력을 남깁니다. 오래 도는 단계에는
  시간 상한을 두고, 회차 log는 회차마다 새 경로에 써서 이미 있는 log를 덮지 않으며, script 안에서 앞 출력을 지우는 대신 새
  디렉터리를 씁니다.
  Runner를 중단했으면 다음 runner를 시작할 때 앞 회차가 만든 저장소 밖 독립 clone·container를 찾아 정리합니다. macOS의 시간 상한은
  `perl -e 'alarm shift; exec @ARGV or die "exec: $!\n"' N <명령>`으로 둡니다. `exec`는 shell 함수를 실행하지 못하고, `or die`가 없으면
  명령이 돌지 않은 채 exit 0이 됩니다. 함수로 만든 단계는 script 파일로 옮겨 `bash <파일>`로 넘깁니다. 독립 clone에 원본 `node_modules`를 symlink하지 않습니다. 그 clone에서 pnpm
  script를 돌리면 pnpm의 실행 전 의존성 확인이 install을 돌려 원본 `node_modules/.pnpm-workspace-state-v1.json`을 clone 경로로
  덮어씁니다. `npm_config_verify_deps_before_run=false`로는 막히지 않고 `pnpm_config_verify_deps_before_run=false`여야 막힙니다
  (`mutation-harness`와 `prototype-probe`는 `--link-node-modules`일 때 이 값을 줌). 덮였으면 원본에서
  `pnpm install --frozen-lockfile --offline`으로 되돌립니다(받아 둔 적 없는 새 package가 lockfile에 있으면 실패하니 `--offline`을
  뺌). 실행 중인 standalone server의 산출물 경로(예: `.next/standalone`)에 build하지 않습니다(그 server가 읽는 산출물이 덮임).
  Runner가 도는 동안 같은 checkout에서 library `dist`를 다시 만드는 명령(안에서 `pnpm shared:build`를 부르는 `pnpm typecheck`,
  `pnpm infra:check:static` 등)을 따로 돌리지 않습니다(그 `dist`를 읽는 test가 import 오류로 실패함). 같은 checkout에서 server와
  build를 함께 돌리면 build 산출물을 scratch 경로로 복사해 그 사본으로 server를 띄웁니다.
  `sort`·`uniq -c` 집계는 `LC_ALL=C`로 돌리고, `rg`에는 늘 검색 경로를 주며(경로가 없으면 stdin을 기다림) `--glob` 같은 option은
  `--` 앞에 둡니다. Agent를 부르기 전에 cwd를 저장소 root로 돌립니다(하위 디렉터리면 hook이 `foreign session/root`로 거부).
  Runner 식별자(`runner`)는 ASCII 이름(글자·숫자로 시작, `_`·`-`)이라 한글 세션 이름은 ASCII 별칭(예:
  `oss-review-p6-pr4`)을 씁니다. 회차 diff가 바뀐 문서(`.md`)뿐이고 새로 만들거나 지운 `.md`가 없고 바뀐 `.md`의 경로나 파일 이름을
  가진 tracked `scripts/` 파일이 없는 Parent subject 2회차부터는 다시 돌 검사 가운데 앞 회차 실행 시간이 60초 이상인 code 검사 record(test·검사 도구
  실행)를 그 회차 log 그대로 `carriedFrom`으로 이어 써 리뷰를 먼저 보내고, runner 시작 때 그 record의 확인 실행을 1~2갈래로 시작합니다. 확인 실행은 같은 `command`로 첫 줄이 이번 회차 `logHeader`인 새 log를 쓰고, 모두 끝나면 그 record들을
  runner evidence 모양으로 다른 이름(예: `<out-dir>/confirm/evidence.json.part`)에 쓰고, `review-run`이 그 `--out`으로 등록을 마친 뒤(exit 0)에
  `<out-dir>/confirm/evidence.json`으로 옮깁니다. 등록보다 먼저 끝나도 그 전에는 옮기지 않습니다. 확인 실행은 새 출력
  경로에만 쓰고 tracked 파일과 리뷰 read path를 바꾸지 않습니다. 문서 검사·같은 유형 검색·evidence 재현·diff record는 매 회차 다시
  돌립니다. Evidence 재현 record는 `runner-read-trace.mjs`로 감쌉니다(`review-runner` step은 `"trace": true`). 감싼 실행
  `node scripts/htyc.mjs common:runner-read-trace --header "<logHeader>" --out <trace.json> --log <log> -- <명령>`이 log를 쓰고,
  record `command`는 감싼 명령(argv를 공백으로 이은 문자열), `outputPaths`는 그 log와 trace입니다. Runner를 돌리기 전에 같은
  `review-run` 인자에 `--budget-check`를 더해 한 번 실행합니다(`--out`은 등록 `--out`과 같은 경로 key root 아래 다른 디렉터리,
  예: 등록이 `<증거>/review/r1-run`이면 `<증거>/review/r1-budget`. `--runner-evidence`는 이어 쓸 record가 있는 회차에만 그 record를
  담은 evidence로 줌. `review-runner` spec의 첫 step에 `"stopOnFailure": true`로 두면 넘었을 때 나머지 step을 돌지 않음). 결정적 검사·packet·등록 없이 prompt 부분별 글자 수와 남은 글자 수를
  stdout 한 줄과 `<out-dir>/budget-check.json`에 내고, 12,000자를 넘으면 exit 1이니 큰 부분을 줄인 뒤 runner를 돌립니다. 요청의 입력
  경고는 여기서도 `warnings`에 나옵니다(runner evidence를 보는 `evidence-*` 경고는 뺌). 이
  글자 수는 native task 표지가 없는 prompt 기준입니다. 등록이 prompt 끝에 빈 줄과 `KNU_NATIVE_TASK:<id>:<digest>` 줄을 붙이므로
  `invocationFile`의 `prompt`는 126자까지 더 깁니다(사전 검사가 기록 수를 가장 긴 폭으로 세어 보통 몇 글자 덜 길고, RED 안내 줄을
  늘 세므로 RED 기록이 없는 회차는 사전 검사 값과 거의 같음). Runner가
  뺀 검사는 runner evidence 최상위 `gaps[]`에 `{ "check", "reason", "receiver" }`(받는 곳 `ci`·`post-run`·`post-merge`·`none`.
  `post-merge`는 merge 뒤에만 관측되는 확인이고 merge한 writer가 함)로 적고, 이유가
  빈 행은 `runner-gap-reason-missing`으로 등록되지 않습니다. 직접 적는 `ci` 행에는 그 검사를 돌리는 CI target 이름을
  `"targets": ["<project>:<target>"]`로 더합니다. `review-runner`가 spec의 `base` step ref로 이 변경의 CI 목록을 만들어 대조하고,
  CI 계획에 없는 검사는 `post-merge`나 `none`으로 적습니다([Runner 기록](../../../docs/development/agent-workflows/review-criteria/README.md#runner-기록)).
  그 ref(`origin/dev`)가 낡지 않게 매 회차 runner 전에 `git fetch origin`을 합니다.
  Node test record를 `NODE_V8_COVERAGE=<출력 경로 아래 새 디렉터리>`로
  돌려 그 디렉터리를 record `coverageDir`로 적으면 증거 요약이 바뀐 code 줄 coverage를 셉니다. Runner의 선택기 대상 suite 몫(이
  저장소는 `pnpm test:repo-policy`의 두 suite)은
  [Pre-PR CI lane preflight](../../../docs/development/github/branch-and-pr-strategy.md#pre-pr-ci-lane-preflight) 표가
  `repoPolicy`·`agentWorkflow` 행을 고른 PR에서 전체 실행 대신 run plan을 따릅니다. Runner 전에
  `node scripts/htyc.mjs common:evidence-selector plan --base <base sha> --out <out-dir>/run-plan.json`(RED test는 `--add <test>`
  반복)을 실행해 plan `local` 목록의 test를 4개씩 돌리고(`node --test --test-concurrency=4 <목록>`. local 목록이 비면 그 실행을 건너뜁니다. 인자 없는 `node --test`는
  저장소의 test를 모두 찾음), plan의 `gaps`를 runner evidence
  최상위 `gaps[]`에 그대로 옮깁니다(`runner-log-check`는 run plan 파일을 `outputPaths`에 둔 record를 보고 `check`·`reason`·`receiver`가
  같은 evidence 행이 없는 plan 행을 `run-plan-gap-missing`으로 거부합니다). 받는 곳이 `post-run`인 행의 test는 리뷰 중 background로 돌려 merge 전에 결과를 확인합니다. 두
  lane이 모두 꺼진 PR은 대상 suite를 돌지 않고 run plan도 쓰지 않습니다. Agent 표면(`nx.json`의 `agentSurface`와
  `scripts/ci/agents/**`)을 바꾸지 않은 PR의 run plan은 `reason: no-agent-surface`이고 local 목록이 바뀐 test와 `--add` test뿐입니다.
  그 PR의 CI가 도는 suite마다 받는 곳 `ci` 공백 행이 하나 들고, base index를 읽지 않아 `fetch`가 필요 없습니다. `closedUnaffected`도
  세지 않은 빈 목록이라, CI가 뺀 test는 agent workflow 행의 step summary에서 봅니다. CI 계획 함수가 답하지 못하면 plan을 쓰지 않고
  exit 1입니다. 아래 index 규칙은 표면을 바꾼 PR과 `--ci-source none` 실행의 것입니다.
  그 밖의 runner 몫(preflight 표의 다른 lane 명령, 대상 밖
  targeted test, RED·회귀 전후·mutation·같은 유형 검색·문서 결정적 검사)은 local 상한에 들지 않습니다. 1회차에는 해당하는 것을
  모두 돌고, 2회차부터는 이번 고침이 닿는 것만 다시 돕니다([리뷰 회차](../../../docs/development/agent-workflows/qa.md#리뷰-회차)).
  고침을 commit한 뒤 `node scripts/htyc.mjs common:evidence-selector ci-targets --base <직전 회차 head> --out <새 .json 파일>`로
  닿는 CI target을 봅니다. 직전 회차에 통과했고 그 뒤 변경이 닿지 않는 검사(그 검사의 CI target이 목록에 없음)는 돌지 않고,
  `gaps[]`에 받는 곳 `ci`와 `targets`, 이유 "직전 회차에 통과, 그 뒤 변경이 닿지 않음"을 적습니다. Lockfile·공유 계약·`package.json`이
  바뀌면 1회차 범위를, 인증·DB migration·배포 설정이 바뀌면 관련 통합 test를 다시 돌고, CI가 돌지 않는 검사(mutation, evidence
  재현 등)는 늘 다시 돕니다. 이 좁힌 목록은 고르는 데만 쓰고 record `outputPaths`에 넣지 않습니다. 공백 행을 대조하는 CI 목록은
  `base` step ref로 만든 하나뿐이고, 좁힌 목록을 함께 두면 `ci-target-unknown`으로 거부됩니다. Run plan은
  `--base`를 HEAD와의 merge-base로 풀어(CI plan의 비교 base와 같음. run plan `base`·`requestedBase`·`changedPaths`) 그 commit의
  index(`.artifacts/tools/evidence-selector/index/<sha>.json`)로 고르고, index가 없거나 base와 다르면 `mode: full`(대상 전체,
  상한·공백 행 없음)입니다. 그 index는 1회차 runner 전에 `node scripts/htyc.mjs common:evidence-selector fetch --base <base sha>`로
  그 commit의 `dev` push CI run artifact를 받고(`run-in-progress`면 그 run이 끝난 뒤 다시), 받지 못하면 그 회차는 `mode: full`입니다
  (`index` 하위 명령은 남지만 plan은 CI가 만든 index만 읽습니다. 그 밖의 index는 없는 것으로 봅니다). 리뷰 중 base가 바뀌면 다음 회차 runner 전에 같은 명령으로
  받습니다. `plan` 실행은 runner record로 남기고(`review-runner` step의 `runPlan`이 `gaps`도 옮김) 그 `outputPaths`에는 plan이 쓴
  파일 가운데 run plan 파일만 둡니다(목록 파일은 첫 줄이 header가 아니어서 `header-mismatch`). 닫힌 미영향 목록은 run plan의
  `closedUnaffected`를 근거로 삼습니다. 닫힌 미영향 test(agent workflow suite의 PR CI가 base index의 닫힌 trace로 빼는
  test, run plan `closedUnaffected`)는 공백 행이 아니고 수락 전 확인이 없습니다. `review-run`은
  `--basis`가 가리키는 commit의 index로 그림자 기록을 씁니다. 상위 집합 suite와 그 부분 집합을 함께 돌지 않고(인자 없는
  `pnpm test:repo-policy`는 `--suite repo-policy`·`--suite agent-workflow`를 모두 포함), 포맷·lint는 CI와 같은 바뀐 경로 범위로
  돌리며(`FORMATTING_SCOPE=changed FORMATTING_PATHS=<basis 대비 바뀐 경로의 JSON 배열> node scripts/ci/lanes/check-formatting.mjs`.
  저장소 전체 `prettier . -c`는 쓰지 않음), 무거운 suite끼리 병렬로 돌리지 않습니다. Checkout을 여러 세션이 함께 쓰는 운영이면
  runner 뒤 등록(`review-run`) 앞에
  `node scripts/htyc.mjs common:dispatch-stability --board <조율 기록> --checkout <checkout 이름> --out <새 파일>`로 같은 checkout의
  `writer-active` 줄이 없고 HEAD·branch·status가 90초 동안 그대로인지 봅니다. Exit 1이면 등록하지 않고 출력의 이유부터 풉니다.
  `checkout-name-unread` 줄은 마지막 칸을 checkout으로 읽지 못해 `main`으로 셌다는 알림이니(이유가 함께 나옴) 그 줄이 같은 checkout을
  뜻하는지 봅니다. `checkout-not-on-board`는 `--checkout` 이름이 보드의 어느 줄에도 없다는 알림이니 철자를 확인합니다. 그
  checkout에 쓰거나 리뷰하는 세션이 없으면 줄이 없는 것이 맞습니다. Agent를 부를 때
  `node scripts/htyc.mjs common:review-watch --inputs <inputsFile> --out <새 파일> --seconds <상한> <tracked 리뷰 대상 파일...>`을
  background로 함께 시작하면 리뷰 중 바뀐 packet 입력과 대상 파일을 바로 알립니다(`--until <파일>`이 생기면 끝나고, 바뀐 것이 있으면
  exit 1. 유효 여부는 정산이 판정). `inputsFile`은 ignored 입력이 있는 회차에만 있으니 없으면 `--inputs`를 뺍니다.
- Runner 기록 내용: record에는 명령·exit·출력 경로와 log의 결과 조각만 두고, Parent가 의심한 finding 위치나 결론 문장을 넣지
  않습니다.

1. 자체 정합 점검: 수정이 규칙·수치·범위를 바꾸면 같은 유형의 서술(같은 문서의 다른 절·표, 다른 owner 문서, 개수·합계)을 전 범위에서
   검색합니다. 다음 회차를 요청하기 전에 blocking 전부를 한 번에 고치고, 같은 유형 검색은 문장 단위(줄바꿈·연속 공백을 접는 검색
   또는 `rg -U`)로 저장소 전체 tracked 경로(ignored 원천은 `rg --no-ignore`)에서 하고, 결정적 검사를 통과시킨 뒤 요청합니다.
   계획 리뷰는 바뀐 결정·관계마다 그것을 말하는 문장 목록(같은 계획의 다른 절, 다른 owner 문서, 다른 언어로 적은 code 주석, 그
   값을 소유한다고 적은 문서, 그 글을 읽는 test)을 만들어 문장마다 판정합니다. 정합 검색 출력은 줄마다 판정한 기록(줄, 해당
   여부, 고친 곳)을 log에 남기고 검색 exit 0을 판정으로 쓰지 않습니다.
   로그에는 검색마다 명령과 exit 줄(`rg exit=1`은 0건)을 남기고, record는 검색을 모두 실행한 묶음의 exit 0과
   조각(`` `rg exit=1` `` 등)으로 씁니다. 0건 검색을 실패 record로 남기지 않고 exit를 뒤집는 명령(`|| true`, `!`)도 쓰지 않습니다.
   검색 exit 줄은 명령 이름을 붙여 적습니다(`rg exit=1`). 줄 전체 `exit=` 줄은 묶음의 끝 exit에만 씁니다. 검사는 record의
   log마다 마지막 줄 전체 `exit=` 줄을 record `exit`와 대조하고(`exit-mismatch`), 그 앞의 줄 전체 `exit=` 줄이 0이 아닌데 record가
   0이면 `repeated-step-exit-hidden`으로 실패합니다. 한 묶음을 여러 번 실행했으면 실행마다 record를 나눕니다.
   0건으로 부재를 주장하는 검색은 같은 검색을 수정 전 판처럼 결과가 있어야 하는 대상에 돌린 양성 대조를 같은 record에 두고 그 exit
   줄을 `control rg exit=0`처럼 적습니다(없으면 `runner-log-check`가 `absence-without-control` 경고). 검색을 pipe로 넘기면 검색
   자신의 exit(`${PIPESTATUS[0]}`)를 적습니다(pipe 끝 명령의 exit 0에 결과 줄이 없으면 `pipe-exit-without-results` 경고).
   Ignored·hidden 경로의 부재 검색은 `rg --no-ignore --hidden`으로 합니다(ignored root 아래 디렉터리를 `--no-ignore` 없이 검색한
   `rg exit=1`은 `ignored-root-search` 경고). macOS `git grep -E`의 `\b`는 조용히 0건이므로 낱말 경계 검색은 `rg`나
   `git grep -P`로 합니다.
2. 새 파일: snapshot은 HEAD 기준이라 stage와 무관하고 새 파일은 내용 digest로 들어가므로 stage하지 않습니다. Tracked 파일만
   보는 검사(`pnpm test:repo-policy`)가 새 파일을 보게 하려면 commit한 snapshot에서 실행하고, commit 전이면 저장소 밖 독립
   clone에서 새 파일을 add한 뒤 실행해 record로 남깁니다. 메인 checkout의 stage를 바꾸지 않습니다.
3. RED 사유: RED 기록이 있으면 `red-reason-check.mjs`로 실패 사유를 대조합니다. 입력은 `node --test` spec reporter, Vitest
   기본 reporter(TTY·pipe로 받은 non-TTY tree, `Unhandled Errors` 절 포함)나 Playwright list reporter의 자르지 않은 출력입니다.
   `no-failure-blocks`이거나 block이 `'test failed'`뿐이면 module 수준 오류가 block 밖에 찍힌 것이므로
   `--test-isolation=none`으로 다시 실행합니다. 대조는 첫 RED를 본 그때 하고 실패한 줄이 의도한 단언인지 봅니다(준비 단계의
   다른 실패는 RED가 아님). 구현 전 code로 되돌려 RED를 볼 때는 저장소 root에서 code만 되돌리고 새 test와 test가 읽는 기록 파일은
   그대로 둡니다. 끝나면 `git status`로 옛 판이 남지 않았는지 확인합니다(구현을 commit하기 전이면 옛 판이 남아도 `git status`에
   나오지 않을 수 있으니 되돌리기 전에 둔 사본과 견줌).
4. 인용: 리뷰 입력에 계획·증거·readiness Markdown이 있으면 `citation-check.mjs`를 실행합니다(staged 계획 파일은 5단계의
   `review-run`이 실행합니다).
5. 계획 리뷰 등급: 계획 리뷰면 등급을 선언하고 `plan-shape-check.mjs --revision`을 실행합니다(P0는 리뷰 없음, P1은 reviewer 없음.
   [계획 리뷰 등급](../../../docs/development/agent-workflows/session-continuity.md#계획-초안-staging과-promote)). P2·P3면
   `plan-reference-check.mjs`도 그 절 3번의 기준 대비 판정으로 실행합니다. `review-run`에
   `--plan-grade <P2|P3> --plan-drafts <staging 디렉터리> --plan-view <promote view> --plan-baseline <view를 만든 .plans 사본>`을
   함께 주면 이 검사들을 실행합니다. 등급이 파일마다 다르면 `--plan-grade`에 staged 파일을 빠짐없이
   `<승격 경로>=P2,<승격 경로>=P3`로 적습니다. SOURCE-MANIFEST의 원본 sha256을 대조하고, view와 기준의 결속을 대조하고
   (`plan-view-binding`: view는 staged 파일을 그대로 담고 나머지 계획은 기준과 같으며 기준의 manifest 원본은 그 sha256), 등급 검사를 선언 등급으로 돌리고, 참조 검사는
   기준과 view에 함께 돌려 기준에 없던 위반이 0이고 새 unavailable 대상이 checkout에 있으면 통과로 판정하며(둘 다 exit 1인
   기존 위반은 실패가 아님. 새 unavailable 목록은 `checks/plan-reference-check.json`에 남으니 항목마다 확인), staged 계획에
   인용 검사를 돌립니다. 등급·참조·인용 검사 출력은 reviewer read path와 prompt `Plan checks` 한 줄로 reviewer에게 갑니다.
   P2 파일의 바뀐 절 입력 `<plan>.scope.diff`(바뀐 절의 앞뒤)도 이 명령이 SOURCE-MANIFEST 원본과 staged
   파일로 만들어 `paths`에 더하고(`planScopeDiffs`), 원본이 없는 새 계획은 staged 파일 전체를 더합니다(`planNewFiles`). 원본이 있는
   P3 파일은 더하지 않으므로 Parent가 `paths`에 넣고, 빠진 파일은 경고 `plan-revised-not-read`가 알립니다. 인용한 결정
   행도 Parent가 `paths`로 줍니다. 파일·디렉터리를 지우거나 옮기는 계획은
   [원형 실행](../../../docs/development/agent-workflows/plan-authoring/core.md#structural-change-impact-inventory) 결과를 근거로 함께 둡니다.
6. Mutation: 검사·harness 변경의 test 보호를 주장하면 `mutation-harness.mjs`를 실행합니다(spec은 계획 증거 위치의 리뷰
   디렉터리). 판정 분기의 test 보호를 주장하는 변경은 저장소 밖 독립 clone에서 바뀐 판정 module의 연산자 mutation sweep(비교·논리
   연산자, 경계값, 조건 반전)을 돌려 survivor 목록을 runner 기록에 두고, survivor를 동등으로 처분할 때마다 동등을 보이는 재현 입력과
   출력(결과가 달라질 수 있는 입력을 찾아본 범위 포함)을 붙입니다.
7. Runner 기록 검사: runner evidence의 `runner-log-check.mjs --evidence <JSON> --header "<logHeader>"`는 `review-run`이 실행하고
   exit 0이 아니면 등록하지 않습니다. 출력은 `<out-dir>/checks/`에 남습니다. 경고는 `<out-dir>/checks/runner-log-check.json`의
   `warnings`에만 남고 등록은 이어지므로, 경고에 대응하려면 `review-run` 전에 `review-runner` 출력이나 같은 option으로 직접 실행한 출력의 `warning` 줄을 봅니다. `review`를 따로 실행할 때는 그 직전에 같은 option으로
   직접 실행하고 exit 0이 아니면 dispatch하지 않습니다. 위치 인자는 받지 않고 usage와 함께 exit 2입니다. 이 실행은 같은 evidence의
   record가 될 수 없습니다. 조각 위반의 `suggestion`은 그 log 결과 줄에서 맞는 조각 모양입니다. 최상위 `gaps[]` 행의 받는 곳이
   목록 밖이면 `gap-receiver-unknown`입니다. `ci` 행에 `targets`가 없으면 `ci-targets-missing`, evidence에 CI 목록이 없으면
   `ci-list-missing`, 목록에 없는 이름이면 `ci-target-unknown`입니다. Run plan이나 CI 목록을 다른 commit에서 만들었으면
   `evidence-of-another-commit`이니 지금 commit에서 다시 만듭니다.
   경고(`evidence-commit-unknown`·`absence-without-control`·`pipe-exit-without-results`·`ignored-root-search`·exit 0인
   record의 log에 도구 실패 줄이 있는 `failure-line-with-exit-0`)는 exit를 바꾸지 않으니 양성 대조를 더하거나 검색·실패한 명령을 고쳐 다시 돌리고, 그럴 수
   없으면 그 이유를 그 record의 log에 적습니다. 이어 쓴 record(`carriedFrom`)가
   있으면 `review-run`이 그 회차의 packet·runner 파일·입력 manifest·범위 기록으로 `<out-dir>/checks/carry-basis.json`을 써서
   `--carry-basis`로 넘깁니다. Basis에 그 회차가 없으면 `carry-basis-missing`, 그 회차 runner 파일 record와 다르거나 출력이 바뀌었으면
   `carried-record-mismatch`, log 첫 줄이 그 회차 header가 아니면 `carried-header-mismatch`, 그 회차 뒤 diff에 `.md`가 아닌 경로·새
   `.md`·지운 `.md`가 있거나 그 회차 범위 기록이 없으면 `carry-round-diff-not-docs`, tracked `scripts/` 파일이 바뀐 `.md`의 경로나 파일 이름을 가지면 `carry-doc-referenced`로 등록하지
   않습니다. 1회차·native subject·`review` 직접 실행의 이어 쓴 record는 `carry-path-unsupported`입니다. 확인 기록은 reviewId를 갖지
   않으므로 이어 쓴 회차는 새 `--out`으로 등록하고, `<out-dir>/confirm/evidence.json`이 등록 전에 이미 있으면 `carry-confirm-exists`입니다.
   그때는 새 `--out`으로 다시 등록하고 확인 실행을 다시 돌려 그 등록 뒤에 옮깁니다.

## 1회차 다중 reviewer

- [`qa.md` Independent review disposition](../../../docs/development/agent-workflows/qa.md#independent-review-disposition)
  trigger를 충족한 구현 변경의 1회차에만 `--composition e2|e3 --reviewers 2|3`을 더합니다. 계획 리뷰(P2·P3)는 단일입니다. `e3`는
  기준 문서(자동 선택이나 `--criteria`)가 필요하고 기준 항목을 구성원에게 연속 구간으로 나눕니다. 2회차부터는 단일 reviewer입니다.
- `review-run`이 구성원을 모두 등록하고 `review-run.json`의 `reviewers[]`(구성원마다 `taskId`·`invocationFile`·`specFile`)와
  `group`을 냅니다. Agent 호출 N개를 한 메시지에서 background로 보냅니다. 사용량 제한(429)이나 API 연결 오류로 결과 없이 끝난 구성원은
  위 `review-run` 결과의 429 순서대로 그 구성원만 task를 닫고 같은 `specFile`로 다시 등록해 부릅니다. Hook 뒤에 거부되어 child 없이
  오류만 돌아온 구성원은 같은 task를 같은 `invocationFile` 입력으로 한 번 더 보냅니다. Parent 작성 diff 경로에서 그 재호출도
  `task already attempted`면 그 `specFile`을 새로 `prepare`해 전체 `invocation`으로 한 번 보내고
  ([registry 4단계](../../../docs/development/agent-workflows/adapters/claude-native-registry.md)), 다시 실행되지 못하면 더 보내지 않고
  Owner와 다음 행동을 정합니다. 그 밖에는 같은 구성원 spec을 다시 `prepare`해 보내지 않습니다. Native subject 경로는 재등록하지 않고 새
  review를 만듭니다. 거부된 호출은 completion이 없어 builder
  완료의 구성원 번호 검사에서 빠지지 않습니다(`review-group-duplicate-member`).
- 집계·처분은 `/knu-settle`의 그룹 처분 기록을 따릅니다.

## 공통

- 회차 입력: `--round <N>`은 항상 줍니다. 2회차부터 `--previous-result <absolute-adjudication-path>`(직전 회차의
  `review-adjudication/v1` 처분 기록을 계획 증거 위치에 저장한 파일. 단일 reviewer 회차도 처분 기록이 그 result 파일을 가리킴)를
  더합니다. Prompt는 그 처분과 이유(미판정 줄 처분 포함)를 Parent 주장으로 적습니다. 회차와 처분 규칙은
  [QA 리뷰 회차](../../../docs/development/agent-workflows/qa.md#리뷰-회차)입니다. 처분 기록의 round가 N-1이 아니면
  `previous-result-round-mismatch`입니다. 4회차부터 `--stop-analysis <absolute-table-path>`를 줄 수 있습니다. Helper는 직전 처분
  기록에서 앞 회차를 따라가 직전 세 회차가 모두 non-PASS면 세 칸을 채운 표 파일이 있어야 등록하고(`stop-analysis-required`),
  따라가지 못하면 표 파일을 판정 입력으로 받습니다([quality stop gate](../../../docs/development/agent-workflows/adapters/claude-same-host-review.md#same-host-independent-review)).
- CLI 출력: `prepare`·`review`·`settle`은 결과를 만들면 결과 JSON 하나를 stdout에 쓰고, 그 결과의 판정 거부(`settle`의
  `valid: false`·`errors`와 `observationErrors`)는 그 JSON과 exit 1입니다. 입력 검사 거부(`invalid prepare spec`·
  `invalid review request`·`invalid parentSubject`·`invalid settle judgment: <사유>`)와 결과를 만들지 못한 오류(읽을 수 없는
  task·입력, 등록 거부)는 결과 JSON 없이 stdout이 비고 stderr 한 줄과 exit 1입니다. `review-run`의 stdout은 위 review-run 결과
  절의 요약 한 줄입니다.
- 2회차 범위: Parent subject의 2회차부터는 `review-run`이 직전 회차 뒤 바뀐 파일로 범위를 정해 `deltaScope`에 남깁니다. 바뀐
  파일이 모두 직전 subject `paths` 안이면 `delta`(바뀐 파일과 직전 blocking finding 위치)이고, 새 파일(`new-file`), 직전
  `paths` 밖 변경(`outside-previous-paths`), `--risk-trigger <qa.md trigger 항목>` 선언(`risk-trigger`), 직전 회차의 범위 기록
  없음(`previous-scope-record-missing`)이면 `full`과 그 이유입니다. 직전과 이번 회차 subject `paths` 안 ignored 파일도 같은
  규칙입니다. 직전 회차 입력 manifest의 원본 digest와 지금 원본을 비교해 바뀐 파일은 `delta`에 들고 manifest에 없던 파일은
  `new-file`입니다. Delta 경로는 prompt 회차 줄이 아니라 범위 기록 `<reviewId>.scope.json`에 있고 줄은 경로 수만 적습니다. 그래서 회차마다
  새로 생기는 runner 출력·재현 로그는 subject `paths` 밖에 둡니다. Read path는 줄이지 않고 prompt의 회차 줄이 읽을 범위를
  지시합니다. `review`를 직접 부른 Parent subject의 2회차 이상은 `delta-scope-required`로 거부됩니다. Runner 검사는 이번 고침이
  닿는 것만 다시 실행합니다(Runner 환경). 회차 diff가 문서(`.md`)뿐이면(새·지운 `.md` 없음, 그 문서를 글자로 가진 `scripts/` 파일 없음) 다시 돌 검사 가운데 앞 회차에 오래 걸린 code 검사 record는 앞 결과로 이어 써 리뷰를 먼저 보내고, 리뷰 중
  다시 돌려 정산 전에 결과 단위로 대조합니다(Runner 환경, 7단계, [`/knu-settle`](../knu-settle/SKILL.md)).
- 기준 문서: `review`가 리뷰 대상 경로(Parent subject `paths`, native subject의 관측 변경 경로)로 고르고
  ([자동 선택](../../../docs/development/agent-workflows/review-criteria/README.md#자동-선택)) 출력 `criteriaSelection`에 문서·
  항목 수와 경로 키가 맞지 않은 경로(`unmatchedPaths`)를, `.artifacts/state/claude-review-packets/<reviewId>.criteria.json`에
  선택 이유를 남깁니다. `unmatchedPaths`의 경로는 기준 없이 리뷰되므로 dispatch 전에 확인합니다. 다른 문서가 필요하면
  `--criteria documents,agent-workflow-tooling`처럼 id를 줘 override하고, 기록에는 자동 선택 결과도 남습니다.
  `--criteria none`(기준 문서 없음)은 기준 효과를 재는 비교 측정(교정·baseline)용이고 필수 리뷰에는 쓰지 않으며, 기록에 override
  `none`이 남습니다.
- 리뷰어 입력: `review`가 같은 리뷰 대상 경로로 intent·결정 기록·정책 문서, 고른 기준 문서에 걸린 binding 행과 `lifecycleDraft`의
  `## Lifecycle` 절을 고르고([리뷰어 입력](../../../docs/development/agent-workflows/review-criteria/README.md#리뷰어-입력)) read path와
  prompt 입력 줄에 넣습니다. 두 추출은 reviewer마다 `.artifacts/state/claude-review-packets/<reviewId>.binding.md`·
  `<reviewId>.lifecycle.md`에 쓰고 prompt 기록이 digest로 결속하므로, 리뷰 중 바뀌면 정산이 `review-binding-changed`·
  `review-lifecycle-changed`로 거부합니다. 출력 `contextInputs`에 경로를, `<reviewId>.context.json`에 포함 이유를 남깁니다.
  binding·pack이 추출 규칙과 맞지 않으면 `review`가 `binding-values-invalid`로 멈춥니다.

- Reviewer prompt는 12,000자를 넘을 수 없습니다. 결과 template은 `.artifacts/state/claude-review-packets/<reviewId>.template.json`으로
  빠지고 prompt에는 `KNU_REVIEW_RESULT_TEMPLATE_FILE:<경로> <digest>` 한 줄과 먼저 읽으라는 지시만 남습니다(등록 뒤 바뀌면 정산이
  `review-template-changed`로 거부). Parent 경로는 packet이 파일로 빠진 뒤 크기입니다. Runner 기록은 `<reviewId>.runner.json`
  (`commandsActuallyRun`)과 증거 요약 `<reviewId>.evidence.json`으로 빠지고, prompt에는 `KNU_REVIEW_RUNNER_FILE:<경로> <digest>`
  한 줄과 runner 부분(요약을 먼저 읽으라는 지시 한 줄, `KNU_REVIEW_EVIDENCE_SUMMARY_FILE:<경로> <digest>` 한 줄, record 수·exit 0
  아닌 수 한 줄. RED record가 있으면 RED 안내 줄, 이어 쓴 record는 그 record 줄이 더해짐)만 남아 runner 부분이 record 수와
  무관합니다. Reviewer는 runner 파일의 `commandsActuallyRun`을 결과에 그대로 옮기고, 등록 뒤 runner 파일이 바뀌면
  `review-runner-file-changed`, 요약 파일이 바뀌면 `review-evidence-summary-changed`로 정산이 거부합니다. 넘으면 오류가 부분별 글자
  수(`instructions`·`runner records`·`acceptance and criteria`·`context`·`round`·`files`)를 내니 큰 부분을 줄입니다. 보통은 기준
  문서·요구 원천(`acceptance and criteria`)이나 이어 쓴 record 줄입니다. runner 기록의 낱개 줄은 log에 두고 record에는 요약 조각만
  둡니다. 긴 명령은 script 파일에 두고 record `command`에는 그 실행 한 줄을 적습니다(이어 쓴 record의 `command` 글자는 prompt에
  그대로 실립니다). Runner 전에 `--budget-check`(Runner 환경)로 미리 잽니다. `e3`에서 넘으면 구성원 배정 줄이 없는 `e2`를 고려합니다.
- `reviewerSpec`의 prompt는 고치지 않고 등록합니다. `review`가 reviewer마다 prompt digest를
  `.artifacts/state/claude-review-packets/<reviewId>.prompt.json`에 남기고, 등록은 다른 prompt를 `review-prompt-changed`로, 기록이
  없거나 packet 파일 줄이 빠진 prompt를 `review-prompt-unbound`로 거부합니다(registry 직접 등록도 같음). 바꿀 것이 있으면 `review`를
  다시 만듭니다.
- Ignored 리뷰 입력(계획 staging, 증거, runner 출력, 직전 결과)은 사본으로 고정됩니다. Helper가 ignored read path 아래 입력을
  `.artifacts/state/claude-review-packets/<reviewId>.inputs/`에 원래 경로 그대로 복사해 그 디렉터리를 read path로 주고,
  `KNU_REVIEW_INPUTS_FILE:` manifest가 사본마다 원본 경로와 digest를 결속합니다. `review` 생성부터 그 reviewer 정산과 연결
  builder 완료까지 사본이 바뀌면 `review-input-stale`·`review-input-changed`로 거부됩니다. 원본을 고친 것은 거부하지 않고 정산
  출력 `reviewInputOriginalsChanged`에 기록만 남습니다. 다만 reviewer의 Read·Grep·Glob이 바뀐 원본이나 그 상위 디렉터리를
  path로 지목한 것이 관측되거나 reviewer의 읽기를 가릴 수 없으면(transcript를 읽을 수 없음, 그 밖 도구, `REPL` 안 읽기의 행이 없거나 묶이지 않음)
  `review-input-changed:<원본 경로>`로 거부됩니다. Path 없는 검색과 저장소 root 검색은 원본을 지목한 것이 아닙니다. Ignored가 아닌 read path 아래 `.plans/`·`.artifacts/`·`.local-docs/`의 ignored
  파일은 사본 없이 지금처럼 원본이 결속되므로 리뷰 중 바꾸지 않습니다. Tracked·비ignored 리뷰 대상은 snapshot이 결속하므로
  reviewer가 실행 중일 때 수정하지 않습니다.
- 마지막 입력 수정 뒤 runner를 실행하고 바로 `review-run`을 실행합니다. Runner가 실행된 시점의 입력은 결속되지 않으므로 runner
  로그에 입력 sha256을 남기는 관례는 유지합니다. 그 회차가 읽은 판은 사본 디렉터리에 남습니다.
- Read path는 가능하면 파일로 줍니다. 디렉터리를 주면 그 아래 ignored 파일 전체가 복사되고 결속됩니다. 정산 뒤 쓸 result·처분
  기록·재현 로그는 리뷰 read path 밖(예: 리뷰 대상과 다른 `review/` 디렉터리)에 둡니다.
- 같은 subject(같은 변경; 새 builder task로 고쳐도 같음)의 연속 non-PASS 회차가 3회에 이르면 quality stop입니다. 회차는
  reviewer 실행 수가 아니라 리뷰한 snapshot 수입니다. Owner에게 다음 행동을 묻습니다. 묻기 전에 그 subject의 처분 기록으로
  `node scripts/htyc.mjs common:review-stop-analysis build --record <처분 기록> --out <표 파일>`(기록은 회차 순으로 반복)을 만들고
  세 칸을 채웁니다(`/knu-settle` 회차 처분 기록). 다음 회차는 그 표 파일을 `--stop-analysis`로 줍니다.
