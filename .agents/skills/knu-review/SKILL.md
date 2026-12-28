---
name: knu-review
description: 이 저장소에서 code review·"리뷰해줘" 요청이나 Codex Parent가 위임한 lane·자신의 변경에 독립 리뷰(knu_reviewer)를 붙일 때 기준 문서를 고르고 reviewer dispatch를 만들고 등록해 spawn하는 절차입니다. Child 역할에서는 쓰지 않습니다.
---

# KNU 독립 리뷰

규칙의 원본은 [QA workflow](../../../docs/development/agent-workflows/qa.md)의
[Portable QA packet](../../../docs/development/agent-workflows/qa.md#portable-qa-packet)과
[리뷰 회차](../../../docs/development/agent-workflows/qa.md#리뷰-회차), Codex 회차 운용은
[Context delivery](../../../docs/development/agent-workflows/adapters/codex-delegation.md#context-delivery)입니다. 등록·회차·처분 기록과
ledger reader를 모은 reference는 [Codex same-host review](../../../docs/development/agent-workflows/adapters/codex-same-host-review.md)입니다.

Reviewer에게 기대 결론을 주지 않습니다. QA packet의 요청·acceptance·요구 절에 결론·범위 축소 문구("flag하지 말 것", "최대 low",
"계획이 그렇게 정함" 등)를 쓰지 않고, 범위는 읽기 범위(변경 파일과 그 소비자·실행 경로)·기준 선택으로만 줄입니다.

리뷰 근거는 이 절차로 등록·spawn한 reviewer child의 관측뿐입니다. Host 자체 리뷰(built-in `/review`, Codex Ultra 자식, fork
자식)의 결과는 보조 의견으로 표시하고 PASS·완료 근거나 finding 처분 근거로 쓰지 않습니다. 보조 의견이 결함을 가리키면 Parent가
재현해 다음 회차 입력으로 씁니다.

1. 등록 전에 아래 [Dispatch 전 단계](#dispatch-전-단계)를 실행합니다. 그 검사가 실패하거나 자체 정합 점검이 파일을 고치면 그
   뒤에 등록합니다. `(cd "$(git rev-parse --show-toplevel)" && node scripts/htyc.mjs codex:delegate -- review-run --lanes <laneId[,laneId…]> --token <dispatch token> --round <N> --paths <리뷰 대상 경로[,경로…]> --out <출력 디렉터리>)`가
   기준 문서 선택, 리뷰어 입력 수집, reviewer dispatch 등록을 한 번에 합니다. Reviewer는 계층과 무관하게 `knu_reviewer`(effort pin
   xhigh)와 `review` profile model(GPT-6.2 Sol)입니다. 리뷰 대상 경로는 lane이나 Parent가 바꾼 파일과 그 소비자·실행 경로입니다(Dispatch 전 단계의
   Subject 경로). 다른 기준 문서가 필요하면
   `--criteria documents,agent-workflow-tooling`처럼 id를 더해 override하고, PR `## Lifecycle` 초안 파일이 있으면
   `--lifecycle-draft <경로>`를 더합니다. Runner를 돌린 회차는 `--runner-evidence <runner 기록 JSON>`을 더해 그 기록의 증거 요약을
   `<출력 디렉터리>/evidence-summary.json`에 씁니다(Claude 증거 요약과 같은 형식. 읽을 수 없거나 record가 없거나 `gaps[]` 행의 이유가
   비거나 `targets` 모양이 틀리면 `runner-evidence-invalid`로 등록하지 않음). Stdout은 `review-run ok …` 또는
   `review-run failed …` 한 줄이고 결과는 `<출력 디렉터리>/review-run.json`(`sessionId`·`taskName`·`reviewId`·등록 `digest`·`spawnArguments`·`criteria`·`contextInputs`, 증거
   요약을 쓴 회차는 `evidenceSummary`의 `path`·`digest`)과 `<출력 디렉터리>/spawn-arguments.json`(spawn 도구 입력 다섯 key)입니다. 기준
   선택, 입력 추출, 등록 가운데 하나라도 거부되면 exit 1이고 등록하지 않으며
   `review-run.json`의 `error`에 사유가 남습니다. 출력 디렉터리가 저장소 안이면 Git이 ignore하는 경로여야 하고, 아니면
   `out-directory-not-ignored`로 파일을 쓰지 않고 실패합니다(저장소 밖 디렉터리는 그대로 받음). `binding-values-invalid`·`context-output-*`는
   [등록·리뷰 거부 해소](../../../docs/development/troubleshooting/tooling/claude-native-registration-and-review-rejections.md#해결)를 따릅니다.
   `review`와 등록, 기준 선택·리뷰어 입력 CLI를 따로 실행하는 경로도 그대로 동작합니다.
2. 기록을 확인합니다. 기준 문서 선택은 `.artifacts/state/codex-native/<sessionId>/<reviewId>.criteria.json`에 남고, 선택 규칙은
   Claude 진입점과 같은 [자동 선택](../../../docs/development/agent-workflows/review-criteria/README.md#자동-선택)입니다. 기록의
   `documents`(문서·항목과 선택 이유), `documentCount`·`itemCount`가 그 리뷰의 기록입니다. `unmatchedPaths`의 경로는 기준 없이
   리뷰되므로 spawn 전에 확인하고, override한 기록에는 자동 선택 결과(`automatic`)도 남습니다. 리뷰어 입력은
   `.artifacts/state/codex-native/<sessionId>/<reviewId>.context.json`의 `inputs`(intent·결정 기록·정책 문서·binding 행 추출·초안 절
   추출과 포함 이유)이고 [리뷰어 입력](../../../docs/development/agent-workflows/review-criteria/README.md#리뷰어-입력)을 따릅니다.
   고른 기준 문서에 걸린 binding `## 고른 값`·`## 저장소 규약` 행은
   `.artifacts/state/codex-native/<sessionId>/<reviewId>.binding.md`에(걸린 행이 없으면 파일을 만들지 않음), 초안의 `## Lifecycle`
   절만 `.artifacts/state/codex-native/<sessionId>/<reviewId>.lifecycle.md`에 남습니다.
3. 1단계 전에 실행한 [Dispatch 전 단계](#dispatch-전-단계)의 기록을 QA packet `commands`에 넣습니다. 증거 요약을 쓴 회차는
   `review-run.json`의 `evidenceSummary` 값으로 `commands` 첫 줄에 `KNU_REVIEW_EVIDENCE_SUMMARY_FILE:<path> sha256:<digest>`를 두고
   (`<path>`는 `path`, `sha256:<digest>`는 `digest` 그대로), 판정 지시에 "record 원출력보다 요약을 먼저 읽고, 원출력은 exit 0이 아니거나 실패한 record의
   상세, 요약과 다르다는 의심, finding 재현일 때만 연다"를 넣어 reviewer가 요약을 먼저 읽게 합니다. 요약 파일은 읽기 범위에 둡니다.
   `spawn-arguments.json`의 내용(`review-run.json`의 `spawnArguments`)을 그대로 spawn 도구에 넘깁니다. 메시지는 QA packet입니다. Frozen source 기준(HEAD·변경 파일),
   lane acceptance, 2단계 기록의 기준 문서, 읽기 범위를 담고, 2회차부터는 직전 회차의 finding과 처분, 그 뒤의 수정 diff, 수정이
   닿은 절·함수를 delta로 줍니다. 계획 리뷰의 등급별 리뷰 여부·입력은 [계획 리뷰 등급](../../../docs/development/agent-workflows/session-continuity.md#계획-초안-staging과-promote)이,
   2회차부터 delta만 읽는 범위와 전 범위로 돌아가는 조건은 [리뷰 회차](../../../docs/development/agent-workflows/qa.md#리뷰-회차)가
   정합니다. 4회차부터 `review-run`과 `review`에 `--stop-analysis <표 파일>`(그 dispatch token의 처분 기록으로
   `node scripts/htyc.mjs common:review-stop-analysis build`가 만든 `review-stop-analysis/v1`)을 줍니다. 없으면
   `stop-analysis-required`이고, 표가 quality stop이면 세 칸이 있어야 하며 `codex:register`도 같은 판정을 다시 합니다
   ([회차와 후속 질문](../../../docs/development/agent-workflows/adapters/codex-same-host-review.md#회차와-후속-질문)). 2단계 리뷰어 입력의
   `inputs[].path`를 읽기 범위에 넣고 입력 줄에는 경로와 포함 이유만 적습니다(원본 초안과 binding 문서는 넣지 않음. 입력이 없으면
   "없음", 초안이 없으면 "등급 기록 없음: feature로 봄", 초안 절 추출이 있으면 그 `변경 등급`·`등급 근거`·`정책 영향 없음`·`인용 규칙`은
   근거가 아니라 diff와 대조할 주장).
   판정 지시에는 "요구가 말하지 않은 동작은 intent·결정 기록과 합리적 사용자 기대로 판정하고, 판정하지 않은 동작은 결과
   `unjudgedBehaviors`에 이유와 함께 적는다"와 "같은 유형의 결함이 다른 위치에도 있으면 그 finding의 `sameTypeLocations`에
   `path:line`으로 적는다"를 넣습니다. 회차별 보고 범위, 기본 severity·낮춤 근거·severity 순서, 미판정 줄의 `boundary`와 2회차부터의
   `otherLowCount`도 [Severity](../../../docs/development/agent-workflows/qa.md#severity)와 그 packet 절대로 적으라고 넣습니다([Portable QA packet](../../../docs/development/agent-workflows/qa.md#portable-qa-packet)). 실행 중이거나 멈춘
   reviewer에 대한 `followup_task`·`send_message`는 hook이 `review-child`로 deny하므로 더할 질문은 새 회차로 보냅니다. Spawn 전에 그
   메시지의 요청·acceptance·요구 절 문장을 `{"request": …, "acceptance": […], "requirements": …}` JSON 파일로 출력 디렉터리에 두고
   `node scripts/htyc.mjs common:review-prejudgment-phrases --input <파일> --session <sessionId> --host codex`로 사전 판단 문구를
   셉니다. 출력 `count`가 0보다 크면 `matches`의 문장(지적하지 말 것, severity 상한, 계획이 이미 골랐다는 문장)을 위 규칙대로
   고칠지 판단하고, 고치지 않고 보내면 QA packet의 `environment`에 `review-prejudgment-phrase=<count>`를 적습니다(0이면 packet은
   그대로). 이 검사는 막지 않고 경고마다 발동 기록 한 줄을 남깁니다
   ([사전 판단 문구 경고](../../../docs/development/agent-workflows/review-criteria/README.md#사전-판단-문구-경고)).
4. Reviewer 완료 뒤 `$knu-settle`로 reviewer를 수락합니다. 리뷰 대상 lane은 결과를 반영한 뒤 수락합니다. 결과의 `dispatchId`는 그 회차의 `reviewId`입니다. Parent가 finding을
   재현하거나 [QA Gate](../../../docs/development/agent-workflows/qa.md#gate)대로 근거를 남기고 기각하며, 구현자 자신의 PASS는
   독립 리뷰가 아닙니다.

## Dispatch 전 단계

해당하는 단계만 실행하고, 각 실행은 QA packet `commands`와 runner 기록 JSON(`{"records": [{command, exit, observedResult,
outputPaths}]}`와 선택 `gaps[]`, 출력 디렉터리)에 남깁니다. 도구의 위반 종류와 규칙은
[결정적 검사](../../../docs/development/agent-workflows/review-criteria/README.md#결정적-검사)입니다. 아래 항목 이름과 순서는
Claude knu-review의 같은 절과 같습니다.

- Subject 경로: `--paths`에 바뀐 파일과 함께 그 소비자·실행 경로(호출부, 그 동작을 실행하는 test·CLI 진입)를 넣습니다.
  Acceptance가 근거로 가리키는 절(PR 본문의 절 등)과 PR 본문이 이름으로 적은 실행 기록(RED log 등)은 QA packet의 읽기 범위에
  적고, 등록 전에 적은 기록 수와 넣은 기록 수를 맞춥니다. `--paths`는 기준 선택과 입력 수집에만, `--lifecycle-draft`는 본문의
  `## Lifecycle` 절에만 쓰입니다. Run plan이 local과 CI로 나누는 suite는 acceptance에 `pnpm test:repo-policy` 같은 전체 명령
  이름 대신 "run plan의 local 목록 통과와 공백 행 기록"으로 적습니다(전체 명령 이름으로 적으면 나눠 돌린 회차가 `notRun`으로
  FAIL이 됨).
- Runner 환경: 회차 runner는
  `node scripts/htyc.mjs common:review-runner --spec <JSON> --header "<logHeader>" --out <회차 새 디렉터리>`로 돌립니다. Spec의 step마다 새
  log(header, node version, 출력, 명령 자신의 `exit=`)와 runner evidence JSON(record와 `gaps[]`)을 쓰고 끝에 `runner-log-check`까지
  돌립니다. 결과 조각을 뽑지 못한 step이 있으면 evidence를 쓰지 않고 exit 1입니다. Step 종류(RED, 시간 상한, coverage, 읽기 trace,
  잠금, run plan, base 이동 기록)와 spec 형식은 [`review-runner`](../../../scripts/agents/common/review-runner.mjs) 상단 주석이
  소유합니다(앞 회차 record 이어 쓰기 step은 Codex에서 쓰지 않음). Step이 부르는 재현 로그 script는
  `bash`로 실행합니다(명령 shell이 zsh면 파이프 앞 명령의 exit `${PIPESTATUS[0]}`가
  비어 있습니다). Codex는 helper가 logHeader를 주지 않으므로 runner가 로그 첫 줄 header(`<문구> sha256:<64 hex>`)를 정합니다.
  Digest는 그 회차 HEAD와 변경 파일(새 파일 포함) 내용으로 계산하고, 모든 log·`--header`·QA packet snapshot에 같은 값을 씁니다.
  Header 다음 줄에 `node --version` 출력을 남깁니다. 오래 도는 단계에는 시간 상한을 두고, 회차 log는 회차마다 새 경로에 써서
  이미 있는 log를 덮지 않으며, script 안에서 앞 출력을 지우는 대신 새 디렉터리를 씁니다.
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
  `--` 앞에 둡니다.
  Runner의 선택기 대상 suite 몫(이 저장소는
  `pnpm test:repo-policy`의 두 suite)은
  [Pre-PR CI lane preflight](../../../docs/development/github/branch-and-pr-strategy.md#pre-pr-ci-lane-preflight) 표가
  `repoPolicy`·`agentWorkflow` 행을 고른 PR에서 전체 실행 대신 run plan을 따릅니다. Runner 전에
  `node scripts/htyc.mjs common:evidence-selector plan --base <base sha> --out <out-dir>/run-plan.json`(RED test는 `--add <test>`
  반복)을 실행해 plan `local` 목록의 test를 4개씩 돌리고(`node --test --test-concurrency=4 <목록>`. local 목록이 비면 그 실행을 건너뜁니다. 인자 없는 `node --test`는
  저장소의 test를 모두 찾음), plan의 `gaps`를 runner evidence
  최상위 `gaps[]`에 그대로 옮깁니다(그 runner 기록 JSON을 `review-run --runner-evidence`로 줌. `runner-log-check`는 run plan
  파일을 `outputPaths`에 둔 record를 보고 `check`·`reason`·`receiver`가 같은 evidence 행이 없는 plan 행을 `run-plan-gap-missing`으로
  거부합니다). Runner가 뺀 검사는 같은 `gaps[]`에 `{ "check", "reason", "receiver" }`(받는 곳 `ci`·`post-run`·`post-merge`·`none`.
  `post-merge`는 merge 뒤에만 관측되는 확인이고 merge한 writer가 함)로 적습니다. 직접 적는 `ci` 행에는 그 검사를 돌리는 CI target
  이름을 `"targets": ["<project>:<target>"]`로 더합니다. `review-runner`가 spec의 `base` step ref로 이 변경의 CI 목록을 만들어
  대조하고, CI 계획에 없는 검사는 `post-merge`나 `none`으로 적습니다([Runner 기록](../../../docs/development/agent-workflows/review-criteria/README.md#runner-기록)).
  그 ref(`origin/dev`)가 낡지 않게 매 회차 runner 전에 `git fetch origin`을 합니다.
  받는 곳이 `post-run`인 행의 test는 리뷰 중 background로 돌려 merge 전에 결과를 확인합니다. 두 lane이 모두 꺼진 PR은 대상 suite를 돌지 않고 run plan도 쓰지
  않습니다. Agent 표면(`nx.json`의 `agentSurface`와 `scripts/ci/agents/**`)을 바꾸지 않은 PR의 run plan은
  `reason: no-agent-surface`이고 local 목록이 바뀐 test와 `--add` test뿐입니다. 그 PR의 CI가 도는 suite마다 받는 곳 `ci` 공백 행이
  하나 들고, base index를 읽지 않아 `fetch`가 필요 없습니다. `closedUnaffected`도 세지 않은 빈 목록이라, CI가 뺀 test는
  agent workflow 행의 step summary에서 봅니다. CI 계획 함수가 답하지 못하면 plan을 쓰지 않고 exit 1입니다. 아래 index 규칙은 표면을
  바꾼 PR과 `--ci-source none` 실행의 것입니다.
  그 밖의 runner 몫(preflight 표의 다른 lane 명령, 대상 밖 targeted test, RED·회귀 전후·mutation·같은 유형 검색·문서
  결정적 검사)은 local 상한에 들지 않습니다. 1회차에는 해당하는 것을 모두 돌고, 2회차부터는 이번 고침이 닿는 것만 다시
  돕니다([리뷰 회차](../../../docs/development/agent-workflows/qa.md#리뷰-회차)). 고침을 commit한 뒤
  `node scripts/htyc.mjs common:evidence-selector ci-targets --base <직전 회차 head> --out <새 .json 파일>`로 닿는 CI target을
  봅니다. 직전 회차에 통과했고 그 뒤 변경이 닿지 않는 검사(그 검사의 CI target이 목록에 없음)는 돌지 않고, `gaps[]`에 받는 곳
  `ci`와 `targets`, 이유 "직전 회차에 통과, 그 뒤 변경이 닿지 않음"을 적습니다. Lockfile·공유 계약·`package.json`이 바뀌면 1회차
  범위를, 인증·DB migration·배포 설정이 바뀌면 관련 통합 test를 다시 돌고, CI가 돌지 않는 검사(mutation, evidence 재현 등)는 늘
  다시 돕니다. 이 좁힌 목록은 고르는 데만 쓰고 record `outputPaths`에 넣지 않습니다. 공백 행을 대조하는 CI 목록은 `base` step ref로
  만든 하나뿐이고, 좁힌 목록을 함께 두면 `ci-target-unknown`으로 거부됩니다. Run plan은 `--base`를 HEAD와의 merge-base로 풀어(CI plan의 비교
  base와 같음. run plan `base`·`requestedBase`·`changedPaths`) 그 commit의 index
  (`.artifacts/tools/evidence-selector/index/<sha>.json`)로 고르고, index가 없거나 base와 다르면 `mode: full`(대상 전체, 상한·공백
  행 없음)입니다. 그 index는 1회차 runner 전에 `node scripts/htyc.mjs common:evidence-selector fetch --base <base sha>`로 그 commit의
  `dev` push CI run artifact를 받고(`run-in-progress`면 그 run이 끝난 뒤 다시), 받지 못하면 그 회차는 `mode: full`입니다
  (`index` 하위 명령은 남지만 plan은 CI가 만든 index만 읽습니다. 그 밖의 index는 없는 것으로 봅니다). 리뷰 중 base가 바뀌면 다음 회차 runner 전에 같은 명령으로 받습니다.
  `plan` 실행은 runner record로 남기고(`review-runner` step의 `runPlan`이 `gaps`도 옮김) 그 `outputPaths`에는 plan이 쓴
  파일 가운데 run plan 파일만 둡니다(목록 파일은 첫 줄이 header가 아니어서 `header-mismatch`). 닫힌 미영향 목록은 run plan의
  `closedUnaffected`를 근거로 삼습니다. 닫힌 미영향 test(agent workflow suite의 PR CI가 base index의 닫힌 trace로 빼는
  test, run plan `closedUnaffected`)는 공백 행이 아니고 수락 전 확인이 없습니다. 상위 집합 suite와 그
  부분 집합을 함께 돌지 않고(인자 없는 `pnpm test:repo-policy`는 `--suite repo-policy`·`--suite agent-workflow`를 모두 포함),
  포맷·lint는 CI와 같은 바뀐 경로 범위로 돌리며(basis 대비 바뀐 경로만. 저장소 전체 `prettier . -c`는 쓰지 않음), 무거운 suite끼리
  병렬로 돌리지 않습니다. Checkout을 여러 세션이 함께 쓰는 운영이면 runner 뒤 등록 앞에
  `node scripts/htyc.mjs common:dispatch-stability --board <조율 기록> --checkout <checkout 이름> --out <새 파일>`로 같은 checkout의
  `writer-active` 줄이 없고 HEAD·branch·status가 90초 동안 그대로인지 봅니다. Exit 1이면 등록하지 않고 출력의 이유부터 풉니다.
  `checkout-name-unread` 줄은 마지막 칸을 checkout으로 읽지 못해 `main`으로 셌다는 알림이니(이유가 함께 나옴) 그 줄이 같은 checkout을
  뜻하는지 봅니다. `checkout-not-on-board`는 `--checkout` 이름이 보드의 어느 줄에도 없다는 알림이니 철자를 확인합니다. 그
  checkout에 쓰거나 리뷰하는 세션이 없으면 줄이 없는 것이 맞습니다.
  Reviewer를 부를 때 `node scripts/htyc.mjs common:review-watch --out <새 파일> --seconds <상한> <읽기 범위 파일...>`을 background로
  함께 시작하면 리뷰 중 바뀐 파일을 바로 알립니다(`--until <파일>`이 생기면 끝나고, 바뀐 것이 있으면 exit 1).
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
2. 새 파일: frozen source는 HEAD와 변경 파일이고 새 파일도 `--paths`에 경로로 넣으므로 stage하지 않습니다. Tracked 파일만 보는
   검사(`pnpm test:repo-policy`)가 새 파일을 보게 하려면 commit한 snapshot에서 실행하고, commit 전이면 저장소 밖 독립 clone에서
   새 파일을 add한 뒤 실행해 record로 남깁니다. 메인 checkout의 stage를 바꾸지 않습니다.
3. RED 사유: RED 기록이 있으면 `node scripts/htyc.mjs common:red-reason-check --log <file> --expect <regex>`로 실패 사유를
   대조합니다. 입력은 `node --test` spec reporter, Vitest 기본 reporter(TTY·pipe로 받은 non-TTY tree, `Unhandled Errors` 절
   포함)나 Playwright list reporter의 자르지 않은 출력입니다. `no-failure-blocks`이거나
   block이 `'test failed'`뿐이면 module 수준 오류가 block 밖에 찍힌 것이므로 `--test-isolation=none`으로 다시 실행합니다.
   대조는 첫 RED를 본 그때 하고 실패한 줄이 의도한 단언인지 봅니다(준비 단계의 다른 실패는 RED가 아님). 구현 전 code로 되돌려
   RED를 볼 때는 저장소 root에서 code만 되돌리고 새 test와 test가 읽는 기록 파일은 그대로 둡니다. 끝나면 `git status`로 옛 판이
   남지 않았는지 확인합니다(구현을 commit하기 전이면 옛 판이 남아도 `git status`에 나오지 않을 수 있으니 되돌리기 전에 둔 사본과
   견줌).
4. 인용: 리뷰 입력에 계획·증거·readiness Markdown이 있으면 `node scripts/htyc.mjs common:citation-check <md file...>`을
   실행합니다.
5. 계획 리뷰 등급: 계획 리뷰면 등급을 선언하고
   `node scripts/htyc.mjs common:plan-shape-check --revision <before.md> <after.md> --declared <P0|P1|P2|P3>`을 실행합니다(P0는
   리뷰 없음, P1은 reviewer 없음.
   [계획 리뷰 등급](../../../docs/development/agent-workflows/session-continuity.md#계획-초안-staging과-promote)). 파일마다 등급이 다르면
   등급마다 나눠 실행합니다. P2·P3면
   `node scripts/htyc.mjs common:plan-reference-check <plan md...>`도 그 절 3번의 기준 대비 판정(기준과 promote view에 함께
   돌려 기준에 없던 위반이 0)으로 실행합니다. 이 두 검사와 4단계 인용 검사의 출력은 파일로 남겨 `--paths`와 QA packet의 읽기
   범위에 넣습니다(무엇을 검사했는지 reviewer가 보게 함). 파일·디렉터리를 지우거나 옮기는 계획은
   [원형 실행](../../../docs/development/agent-workflows/plan-authoring/core.md#structural-change-impact-inventory) 결과를 근거로 함께 둡니다.
6. Mutation: 검사·harness 변경의 test 보호를 주장하면 `node scripts/htyc.mjs common:mutation-harness --spec <JSON>`을
   실행합니다(spec은 계획 증거 위치의 리뷰 디렉터리). 판정 분기의 test 보호를 주장하는 변경은 저장소 밖 독립 clone에서 바뀐 판정
   module의 연산자 mutation sweep(비교·논리 연산자, 경계값, 조건 반전)을 돌려 survivor 목록을 runner 기록에 두고, survivor를 동등으로
   처분할 때마다 동등을 보이는 재현 입력과 출력(결과가 달라질 수 있는 입력을 찾아본 범위 포함)을 붙입니다.
7. Runner 기록 검사: 1단계 등록 전에 `node scripts/htyc.mjs common:runner-log-check --evidence <JSON> --header "<logHeader>"`를
   runner 기록 JSON과 위 header로 실행하고 exit 0이 아니면 등록하지 않습니다. 위치 인자는 받지 않고 usage와 함께 exit 2입니다.
   이 실행은 같은 기록의 record가 될 수 없습니다. 조각 위반의 `suggestion`은 그 log 결과 줄에서 맞는 조각 모양입니다.
   최상위 `gaps[]` 행의 받는 곳이 목록 밖이면 `gap-receiver-unknown`입니다. `ci` 행에 `targets`가 없으면 `ci-targets-missing`, 기록에 CI
   목록이 없으면 `ci-list-missing`, 목록에 없는 이름이면 `ci-target-unknown`입니다. Run plan이나 CI 목록을 다른 commit에서
   만들었으면 `evidence-of-another-commit`이니 지금 commit에서 다시 만듭니다.
   경고(`evidence-commit-unknown`·`absence-without-control`·`pipe-exit-without-results`·`ignored-root-search`·exit 0인
   record의 log에 도구 실패 줄이 있는 `failure-line-with-exit-0`)는 exit를 바꾸지 않으니 양성 대조를 더하거나 검색·실패한
   명령을 고쳐 다시 돌리고, 그럴 수 없으면 그 이유를 그 record의 log에 적습니다.
   Codex는 이어 쓰지 않습니다. 이 실행에는 carry basis가 없으므로 앞 회차 log를 이어 쓴 record(Claude `review-run` 필드
   `carriedFrom`)는 `carry-basis-missing`으로 실패합니다.
