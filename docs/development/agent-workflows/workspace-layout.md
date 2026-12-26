# Workspace layout manifest

작업 공간 root(계획 문서, 계획 진행 증거, script 출력, host runtime state, 제품 문서)의 위치와 성격은 manifest
두 파일이 값으로 가진다. 이 문서는 필드 의미, 그 값을 쓰는 검사·생성과 위치 모델(계획 단위·runtime root·자가개선 증거 자리·
세 층 도구)·보존 분류·이행·이동 절차를 소유한다. `plans`·`artifacts`·`artifact-plans`·`tools`·`state` root의 `ruleOwner`가 이
문서다. 그 밖 root의 배치 규칙은 그 root의 `ruleOwner`(`.gitignore`, 제품 문서 README 등)가 소유하고, 계획 lifecycle·staging
절차는 [Session continuity](./session-continuity.md)가 소유한다. `session-continuity.md`·`.artifacts/README.md`·`.plans`
아래 추적 `README.md`·`AGENTS.md`는 위치 문장 대신 이 문서를 가리킨다.

- [core 기본 manifest](../../../scripts/artifacts/workspace-layout.core.json)(`htyc-workspace-layout-core/v1`): consumer
  저장소의 logical root와 기본 경로, 보존 어휘, 생성 주체 어휘, 작업 종류 layout, 저장소 모드와 추적 범위 guard 상한,
  추적 plan의 checkpoint 규칙. 이 저장소 이름은 넣지 않는다.
- [KNU binding](../../../scripts/artifacts/workspace-layout.knu.json)(`htyc-workspace-layout-binding/v1`): core logical
  root를 이 저장소의 지금 이름에 대응시키고, 이 저장소에만 있는 root, tools kind, guard 입력을 더한다.

[`scripts/artifacts/workspace-layout.mjs`](../../../scripts/artifacts/workspace-layout.mjs)가 두 파일을 읽고 검증한다. module을
import할 때는 읽지 않고 값을 쓰는 함수 안에서 읽는다. hook 처리기가 이 module을 간접 import하므로, manifest가 없거나
깨져도 hook 경로에 JSON 읽기 실패가 생기지 않게 하려는 것이다.

## 위치 모델

- 계획 단위 디렉터리: umbrella와 umbrella 없는 계획은 `<plans root>/<Plan ID>/`, 하위 계획은 `<plans root>/<umbrella>/<bounded>/`다
  (깊이 둘). 단위마다 계획 파일 `plan.md`와 작업 디렉터리 `work/`를 둔다. 디렉터리 이름은 그 `plan.md`가 선언한 Plan ID이고
  `work`는 Plan ID로 쓰지 않는다. 부모에 딸린 상세·reference 문서(Markdown)는 그 단위 디렉터리에 둘 수 있다. 이 저장소 plans
  root는 `.plans`, consumer는 `.htyc/plans`다.
- `work/` 아래: `<phase|YYYY-MM-DD>/[<topic>/]`와 그 아래 작업 종류 디렉터리(아래 작업 종류)를 둔다. 계획 진행용
  script·log·JSON·diff·screenshot·리뷰 입력과 결과가 여기 있다. 작업 종류 이름은 `research/`(근거 snapshot. 사실마다 출처를
  달고 확인하지 못한 것은 미검증으로 표시), `plan-drafts/`(계획 초안 staging, `SOURCE-MANIFEST.tsv`, `promote-receipt.json`),
  `review/`(리뷰 입력: subject, runner script·로그, runner evidence), `review-results/`(회차별 `r<N>-result.json`,
  `r<N>-adjudication.json`, 재현 로그. 정산 뒤에 쓰므로 리뷰 read path 밖)다. umbrella 자신의 조율 기록은
  `<plans root>/<umbrella>/work/<YYYY-MM-DD>/<topic>/`이다. 이 저장소는 plans root 전체를, consumer는 `.htyc/.gitignore`의
  `plans/**/work/`로 `work/`를 Git에서 뺀다.
- staging: `work/<phase|YYYY-MM-DD>/[<topic>/]plan-drafts/` 아래에 plans root와 같은 상대 경로로 둔다(예:
  `plan-drafts/.plans/<umbrella>/<bounded>/plan.md`). 승격 절차와 등급은
  [Session continuity](./session-continuity.md#계획-초안-staging과-promote)가 소유한다.
- lifecycle: 끝나거나 취소·보류돼도 단위 디렉터리를 옮기지 않고 Status로만 나타낸다. 옛 lifecycle 디렉터리
  (`lifecycleDirectories`)는 역사로 고정하고 새 문서를 쓰지 않는다.
- `.artifacts`: repo-only 도구 출력(`tools/<kind>/`), 외부 참조(`references/<source>/`), runtime root(`state/<kind>/`)다. 계획
  증거는 두지 않는다(이행 중 옛 모양 계획은 아래 이행).
- runtime root: host runtime 기록은 `state` root(이 저장소 `.artifacts/state/<kind>/`, consumer `.htyc/state/<kind>/`)에 둔다.
  kind는 manifest가 `root: state`로 표시한 `claude-native`·`claude-review-packets`(packet 옆 `<reviewId>.evidence.json` 포함)·
  `codex-native`·`edit-sensors`다. 생성 주체는 host adapter이고 그 checkout에 묶여 복사하지 않는다(`copy: forbidden`). Codex hook
  기록(`.codex/state`)은 workspace-write child가 쓸 수 없는 host 보호 자리라 옮기지 않고 `protectedRuntime`으로 적는다.
  `evidence-selector`의 index·그림자 기록은 repo-only 도구 출력이라 `tools/`에 남는다.
- 자가개선 증거: 사건 표·집계는 `tools/<kind>/`(kind 이름과 보존은 manifest, consumer `.htyc/artifacts/tools/<kind>/`)에 두고,
  고침 하나의 fixture·승인 기록은 그 고침을 한 계획의 `work/`(계획이 없으면 umbrella `work/<YYYY-MM-DD>/`)에 둔다.
- 세 층 도구: 여러 저장소·세션에서 같은 단계는 일반화 도구(bundle 명령, Node, tracked)다. 이 저장소 값에 묶인 도구는
  repo-only(`.artifacts/tools` 또는 tracked `scripts/`, 예: 아래 이동 도구)다. 한 세션의 일회 측정은 그 계획 `work/` 아래에
  두고 기한 뒤 archive한다.
- consumer: `.htyc/plans/<umbrella>/<bounded>/{plan.md,work/}`, `.htyc/artifacts/`(repo-only 도구 출력·참조와 README),
  `.htyc/state/`(runtime root)다.

## root 필드

| 필드                   | 의미                                                                                                                                                                                                                  |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                   | root 식별자. 다른 필드·검사는 경로 대신 이 값으로 root를 찾는다                                                                                                                                                       |
| `core`                 | binding에서, 대응하는 core logical root의 `id`                                                                                                                                                                        |
| `path`                 | 저장소 상대 POSIX 경로(`directory` 또는 `file`)                                                                                                                                                                       |
| `purpose`              | 그 root에 두는 것                                                                                                                                                                                                     |
| `ruleOwner`            | 배치·lifecycle 규칙을 소유한 추적 문서나 파일                                                                                                                                                                         |
| `tracking`             | `tracked` 또는 `ignored`. `.gitignore`와 같아야 한다(guard가 대조)                                                                                                                                                    |
| `trackedFiles`         | ignored root 안에서 추적하는 파일(root 상대 경로)                                                                                                                                                                     |
| `trackedFilesOwner`    | 추적 예외 목록을 `.gitignore`만 아는 root. override 대상에서 빠진다                                                                                                                                                   |
| `creator`              | 만드는 주체: `core-scaffold`, `host-adapter`, `human`, `repository-script`                                                                                                                                            |
| `children`             | 허용 하위 구조: `markdown-only`, `declared-plan-id`(첫 단이 계획에 선언된 Plan ID), `tool-kinds`, `plan-units`(계획 단위 디렉터리, 아래 계획 단위), `state-kinds`(첫 단이 runtime kind), `{ names }`(첫 단 이름 목록) |
| `retention`            | 보존 분류(아래). 추적 root에는 두지 않는다(Git 이력이 보존한다)                                                                                                                                                       |
| `copy`                 | 다른 checkout·worktree로 복사: `allowed`, `forbidden`, `unspecified`                                                                                                                                                  |
| `archive`              | 저장소 밖 보관 위치의 공통 폴더 이름(binding `archive.folders`)                                                                                                                                                       |
| `reviewInput`          | 리뷰 입력 결속 대상 root                                                                                                                                                                                              |
| `overridable`          | `KNU_ARTIFACTS_DIR`이 대체하는 root                                                                                                                                                                                   |
| `lifecycleDirectories` | binding `plan-units` root에서, 역사로 고정한 옛 lifecycle 디렉터리 이름(새 문서를 쓰지 않음)                                                                                                                          |
| `protectedRuntime`     | binding에서, host가 보호해 child가 쓸 수 없어 state root로 옮기지 않는 runtime 기록 자리(core 대응 없음)                                                                                                              |
| `modes`                | core에서, 그 tracked root가 있는 저장소 모드(`repositoryModes`). 없으면 모든 모드                                                                                                                                     |
| `ignorable`            | core에서, setup이 ignore로 바꿀 수 있는 tracked root                                                                                                                                                                  |
| `limits`               | core에서, 그 root 아래 추적 파일의 크기 상한: `fileBytes`(파일당), `totalBytes`(합계)                                                                                                                                 |
| `indexReadme`          | core에서, scaffold가 없을 때만 색인 README를 만드는 tracked 디렉터리                                                                                                                                                  |

## 보존

- `retention.class`는 아래 네 분류다. 분류에 따른 기록·외부 보관 절차는
  [`.artifacts/README.md`](../../../.artifacts/README.md#보존과-정리)가 소유한다.

  | 분류                                                     | 예시와 보존 조건                                                                                                                      |
  | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
  | `current-input`(현재 입력)                               | 진행 중인 검증의 baseline, 승인된 결정의 유일한 근거. 현재 caller와 다음 작업의 인계가 해소되기 전 유지                               |
  | `regenerable-output`(재생성 가능한 출력)                 | generator/version, source commit·입력과 실행 명령이 확인된 schema·report. 재생성 확인, 필요한 참조 인계와 정리 권한 확인 후 제거 가능 |
  | `historical-observation`(역사적 관측 원본)               | provider job log, incident, 당시 CI 시간·메모리 측정, 시각적 비교 결과. 재실행은 새로운 관측이므로 필요한 원본을 별도 보존            |
  | `sensitive-or-undetermined`(민감하거나 판단 불가한 자료) | 계정 캡처, credential 의심 파일, 소유권·재생성 방법이 불명확한 출력. 자동 열람·복사·압축·삭제를 보류하고 별도 disposition 확인        |

- `retention.until`은 기계가 판정할 수 있는 종료 조건이다. `plan-closed`는 그 Plan ID의 계획이 terminal이나 archived로
  읽히는 것, `task-settled`는 host adapter가 그 task의 수락 표식을 남긴 것이다. 판정할 조건이 없는 root·kind에는 두지
  않는다. 파일 나이 조건은 없다.
- 재생성 가능 분류는 caller code가 generator·입력·실행 명령을 기록하는 것을 확인한 kind에만 둔다. 확인하지 못하면
  민감하거나 판단 불가한 자료다.
- 어휘를 바꾸면 schema id의 version을 올린다.

## tools kind

`toolKinds`는 `resolveArtifactPath()`가 첫 segment로 받는 kind마다 `retention`과 `overridable`을 둔다. 목록은 닫지
않는다. manifest에 없는 kind는 override를 따른다. host runtime kind는 `root`로 `state-kinds` root의 `id`를 가리키고
`overridable: false`다. 그 root마다 kind가 하나 이상 있어야 한다.

## 계획 단위

core `planUnits`는 `plan-units` root 아래 계획 단위 디렉터리 모양이다: `root`(그 core root `id`), `depth`(단위 디렉터리 깊이),
`planFile`(단위의 계획 파일 이름), `workDirectory`(단위의 작업 디렉터리 이름). core에서 `plan-units` root와 `state-kinds`
root는 하나씩이고, binding은 그 둘을 같은 `children` 값의 root로 대응시킨다. core root 하나는 binding root 하나만 대응한다.

binding `transition`은 이행 기간에만 함께 읽는 옛 모양이다: `removedBy`(지우는 단계), `roots`(binding root `id`),
`planDirectories`(plans root 첫 단의 옛 디렉터리 이름). `workDirectory`와 `lifecycleDirectories` 이름은 쓰지 않는다.
[`workspace-layout.mjs`](../../../scripts/artifacts/workspace-layout.mjs)의 `planUnitRule()`·`planDirectoryPlace()`가 plans root
아래 디렉터리를 root·고정(`lifecycleDirectories`)·이행(`planDirectories`)·단위·단위 `work/`·무효(`work`를 단위 이름으로 씀,
`depth`보다 깊은 단위)로 나눈다.

[plan-store](../../../scripts/agents/common/plan-store.mjs)는 이 판정으로 계획을 읽는다.

- 발견 후보는 plans root 바로 아래 Markdown(옛 모양)과 단위 디렉터리의 `planFile`이다. 단위 계획의 끝남·취소는 Status로
  판정하고 디렉터리를 옮기지 않는다. 고정 lifecycle 디렉터리의 보관 판정과 이행 디렉터리 읽기는 단위 전과 같다.
- 단위 `work/`는 읽지 않고 항목 수 상한(512)에도 세지 않는다. 그 안의 staging 사본·증거 Markdown은 계획이 아니고 Plan ID
  선언(`declaredPlanIds()`)에도 들지 않는다.
- identity issue: `unit-name-mismatch`(단위 `planFile`의 Plan ID가 디렉터리 이름과 다름), `unit-shape`(무효 자리). identity
  issue가 있으면 발견 결과는 비고 resume은 막힌다.

[`plan-reference-check`](../../../scripts/agents/common/plan-reference-check.mjs)의 Plan ID 색인도 단위 `work/`와 무효 자리를
읽지 않는다. 단위 디렉터리 사이 상대 링크와 Plan ID 참조는 다른 계획 문서처럼 푼다.

리뷰 증거(runner 기록 `outputPaths`·`coverageDir`, 처분 기각의 재현 log, review packet `permittedOutputPaths`)는 `.artifacts/`
아래나 계획 단위 `work/` 아래에 둔다. `unitWorkDirectory()`가 경로가 든 단위 `work/` 디렉터리를 돌려주고(고정·이행 디렉터리,
단위의 `work/` 밖, 빈·`.`·`..` segment면 `null`), Claude native session의 `reviewEvidenceRoot()`가 두 root 가운데 하나를 고른다.
`coverageDir`는 `.artifacts/` 아래나 그 record 출력이 든 단위 `work/` 아래여야 한다. native 증거 판정의 디렉터리 링크 scan과
리뷰 입력 기록의 native 증거 제외도 두 root에 적용한다. manifest는 plans root 아래 경로에서만 읽고, hook이 막는 파일 쓰기는
디렉터리가 아니라 읽지 않는다.

## 이행

binding `transition`이 있는 동안 이 저장소는 옛 모양과 단위 모양을 함께 읽는다. 모든 이동 묶음이 끝나면
`transition.removedBy`가 그 항목과 이 절의 읽기를 지운다.

- 옛 모양 계획(plans root 바로 아래 `<Plan ID>-plan.md`, 이행 디렉터리 `planDirectories` 아래 계획)은 이행 중 증거를 지금 자리에
  쓴다: `.artifacts/plans/<umbrella>/<bounded>/<phase|YYYY-MM-DD>/[<topic>/]`(umbrella 자신은 `<umbrella>/<umbrella>/`, umbrella
  없는 계획은 `<Plan ID>/<Plan ID>/`). 계획 파일이 아직 없는 새 계획의 staging도 같다. scaffold가 계획 모양을 보고 자리를 고른다
  (아래 작업 종류). 새 계획은 단위 모양으로 만든다.
- `artifact-plans` root의 첫 단은 선언된 Plan ID다(layout guard `undeclared-plan-id`).
- 옛 결과 경로 읽기: 처분 기록(`review-adjudication/v1`)은 쓸 때의 경로를 그대로 적으므로, 이동 묶음 뒤에도 그 기록과
  `reviews[].resultPath`를 읽는 곳(Claude helper의 앞 회차 입력, Claude native session의 그룹 처분, 공통 처분 기록 검사와 ledger
  reader, stop-analysis 표 만들기·검사, Codex ledger)은 [`paths.mjs`](../../../scripts/artifacts/paths.mjs)의
  `readableEvidencePath()`로 연다. 그 자리에 파일이 있으면 그 파일을, 없으면 `locationModelPath()`가 위치 모델 규칙으로 준 자리를
  읽는다. 규칙은 runtime kind의 `.artifacts/tools/<kind>/…` → `.artifacts/state/<kind>/…`(M0)와 이행 root
  `.artifacts/plans/<u>/<b>/…` → `.plans/<u>/<b>/work/…`(umbrella 자신의 `<u>/<u>/…`는 `.plans/<u>/work/…`, M1~M3)뿐이고,
  archive처럼 규칙 밖 이동은 풀지 않는다. 두 자리 모두 없으면 읽는 곳이 지금처럼 거부하고, stop-analysis 표 검사의 bytes digest
  대조는 새 자리 파일에도 그대로다. 이 읽기는 binding `transition`과 함께 지운다.
- 옛 모양 literal은 이 절과 이행 test만 허용 목록(`category: old-shape`)에 두고 이행 항목과 함께 지운다(아래 일치 test).

## 작업 종류

core의 `workKinds`는 계획의 phase 디렉터리(`<phase|YYYY-MM-DD>/[<topic>/]`) 아래에 작업 종류마다 만들 디렉터리를
정한다. `id`, `purpose`, `directories`(phase 디렉터리 상대 template, 비면 phase 디렉터리 자체)이고,
template의 `{name}`은 `workNames`의 입력이다. `workNames`는 입력 이름마다 한 디렉터리 이름의 문법(앞뒤를 고정한
정규식)을 두며 `phase`·`topic`은 반드시 있다.

[`scaffold.mjs`](../../../scripts/artifacts/scaffold.mjs)(`pnpm scaffold -- <kind> --umbrella <Plan ID> --plan <Plan ID>
--phase <phase> [--topic <topic>] [--<입력> <값>…]`)가 phase 디렉터리와 이 디렉터리를 만든다. 단위 모양 계획은 그 단위의
작업 디렉터리(`<plans root>/<umbrella>[/<bounded>]/work/`) 아래, 이행 중 옛 모양 계획은 binding root `artifact-plans`의
`<umbrella>/<bounded>/` 아래다. 단위 모양은 단위 자리(고정 lifecycle·이행·`work` 디렉터리가 아닌 곳)에 일반 파일인 계획 파일
(`planUnits.planFile`)이 있는 경우이고, bounded가 umbrella와 같으면 umbrella 단위다. symlink 계획 파일과 `work` 안의 파일은
계획 파일이 아니다. 계획 증거의 위치는 이 manifest 값이 정한다. `resolveArtifactPath()`는 script 출력 위치(`tools/<kind>/`)만
계산하므로 scaffold는 그것을 쓰지 않는다.

- 디렉터리만 만들고 파일은 쓰지 않는다. 있으면 누락분만 만든다. 같은 입력이면 같은 경로를 만들고, 출력은 이번 실행에서
  만든 디렉터리 목록(`created`)만 첫 실행과 다르다. 그 뒤 실행의 출력은 같다.
- umbrella는 계획 문서 header에 선언된 Plan ID여야 하고(guard `undeclared-plan-id`와 같은 규칙) bounded는 Plan ID
  문법을 따른다. `workNames` 문법은 새로 만드는 디렉터리에만 적용하고 이미 있는 디렉터리의 역사 이름은 받는다.
- 모든 검사가 끝난 뒤에 만든다. 절대 경로, 경로 구분자(`/`·`\`와 Windows 드라이브 `:`), `.`·`..`, symlink를 지나는 경로,
  디렉터리가 아닌 기존 항목, 그 root를 ignore하지 않는 `.gitignore`는 거부한다.
- `--check`는 `.gitignore`와 맞지 않는 manifest ignored root를 layout guard와 같은 판정(`gitignore-mismatch`)으로
  보고하고 exit 1이다. `.gitignore`는 고치지 않는다.

## 이동 절차

옛 모양 경로는 묶음별로 위치 모델 자리로 옮긴다. 순서는 runtime 묶음(checkout마다, 그 checkout이 이 위치 모델을 받은 뒤 첫
native task 전)을 먼저 하고, 계획 묶음(umbrella 단위, 그 밖 계획, archive 후보, 다른 clone)을 그 뒤에 한다.

1. dry-run: 아래 이동 도구 `plan`으로 목록을 만들어 그 묶음 증거에 둔다. 위치 모델 규칙과 다른 이동(`offModel`)이 있으면, 그
   단위에 앞 회차 정산 뒤 다음 회차 등록 전인 리뷰 묶음이 있는지 확인한다. 옛 결과 경로 읽기가 그 이동을 풀지 못한다.
2. 승인: 묶음마다 Owner에게 묻고 답 원문을 그 묶음 증거의 `owner-decisions.md`에 둔다.
3. 창 조건: 옮기는 경로를 묶은 열린 review packet·native task가 0이다(도구가 잰다). 같은 checkout을 쓰는 다른 writer가 없고
   조율 잠금을 잡았는지는 writer가 적용 전에 확인한다. 공통 제약이 잠금 위치로 적은 디렉터리는 그 묶음에서 옮기지 않는다(spec
   `exclude`). runtime 묶음은 그 checkout의 열린 task가 0이어야 한다. 그 checkout의 옛 자리(`tools/<kind>/`) 열린 native task는
   이 위치 모델을 받기 전에 옛 code로 release한다(받은 뒤의 `release`는 state 자리만 찾아 그 task를 닫지 못하고, 도구는 옛 자리
   task도 세어 runtime 묶음을 막는다). 받은 뒤 runtime 묶음 전에는 Edit·Write 뒤와 turn 끝 Stop hook의 편집 센서(새 세션이면
   SessionStart의 편집 센서 baseline도)가 `.artifacts/state/edit-sensors/`를 먼저 만들어 그 묶음이 `target-exists`가 되니, 받기
   (fast-forward)부터 `apply`까지 한 turn에서 Bash만 쓴다.
4. 적용: 도구 `apply`. 다시 쓰는 문서는 계획 파일, plans root `README.md`, 사람이 계속 쓰는 조율 문서(handoff·session-inputs·
   공통 제약·보드·열린 inbox 노트, spec `documents`)뿐이다. 증거 안 파일·끝난 노트·archive·고정 lifecycle 문서는 그대로 두고,
   receipt의 옛 경로 → 새 경로 표가 그 문서들이 읽는 길이다.
5. 적용 뒤: layout guard·`plan-reference-check --root .`(도구가 전후를 잰다)와 `pnpm check:fast`(적용 전과 실행 시간 비교)를
   다시 돌리고 receipt를 묶음 증거에 둔다. 원본은 rename이라 남지 않고 archive 삭제는 사람이 한다. 되돌림은 `revert`다.

## 이동 도구

이행 중 옛 모양 경로를 위치 모델 자리로 옮기는 repo-only 도구는
[`workspace-move.mjs`](../../../scripts/artifacts/workspace-move.mjs)다. 묶음 하나를 spec(`workspace-move-spec/v1`)으로 받는다.

- spec: `bundle`(묶음 이름), `moves`(`from`·`to` 저장소 상대 경로. 서로 겹치거나 `to`가 `from` 안이면 거부), `exclude`(옮기는
  경로 안에서 옮기지 않을 경로, 예: 지금 잠금 디렉터리), `documents`(다시 쓸 조율 문서: handoff·session-inputs·공통 제약·보드·열린
  inbox 노트), `scan`(링크만 읽는 디렉터리·파일. 디렉터리는 그 아래 Markdown을, 파일은 Markdown일 때만 읽는다).
- `plan --spec <spec> [--format json|tsv]`: 같은 입력이면 같은 dry-run(`workspace-move-plan/v1`, `digest`는 그 본문의 sha256)이고
  아무것도 바꾸지 않는다. 이동마다 종류(`model`은 `locationModelPath()` 자리, `plan-file`은 단위 자리의 계획 파일, 그 밖은
  `off-model`이고 `offModel`에 따로 보인다)·파일 수·크기·들어오는 링크 수·rename 목록(제외 경로를 둘러 나눈다)과 충돌
  (`source-missing`·`target-exists`·`target-parent`)·제외 경로·다시 쓸 링크(문서·줄·옛 대상·새 대상)를 보인다.
- 현재 문서(다시 쓰는 문서)는 plans root 아래 고정 lifecycle·`work/` 밖의 Markdown(계획 파일, `README.md`, 이행 중 계획)과 spec
  `documents`다. 고정 lifecycle 문서와 `scan` 아래 Markdown은 링크를 읽기만 한다. 옮기는 증거 안 파일은 읽지도 다시 쓰지도 않아
  byte 그대로 옮겨진다. 링크는 code 밖의 inline 링크(그림 포함)와 참조 정의이고, 옮기는 현재 문서는 그 안 상대 링크를 새 자리
  기준으로 다시 쓴다.
- `apply --spec <spec> --approval <승인 기록> --digest <dry-run digest> --receipt <새 디렉터리>`: digest가 지금 dry-run과 같고
  승인 기록을 읽을 수 있고 충돌이 없을 때만 적용한다. 옮기는 경로를 입력으로 묶은 열린 review packet(`checkOpenPackets()`)과 그
  경로를 읽거나 쓰는 열린 Claude native task(완료·release 기록이 없는 task. 기록을 읽을 수 없거나 없으면 모든 경로를 묶는다)가
  있으면 거부한다. registry의 task는 registry가 주는 task id 모양(UUID) 이름의 디렉터리이고, 그 밖 항목(hook의 `pending-stops`·
  `recovery` 기록, 리뷰 색인 `review-tasks`)은 task가 아니라 세지 않으며 registry를 옮기는 묶음에서는 registry와 함께 옮겨진다.
  묶음이 packet·registry 디렉터리 자체를 옮기면 그 안의 열린 packet·task가 모두 막는다. 두 디렉터리는 지금 자리와 runtime 이동 전 자리(`tools/<kind>/`)를
  함께 읽는다. 원본과 대상의 가장 가까운 기존 디렉터리가 다른 filesystem이면 멈춘다. receipt는
  옮기는 경로 밖의 새 디렉터리여야 한다.
- `task.json` 없는 task 복구: 등록이 도중에 멈추면 UUID 디렉터리만 남아 모든 경로를 묶고 `claude:native release`로도 닫히지
  않는다. 사람이 그 디렉터리에 `attempt.json`·`launch.json`이 없고 등록한 세션이 끝났음을 확인한 뒤, 그 디렉터리 하나를 저장소 밖
  `Archives/<repo>/artifacts/`([보관 자리](../../../.artifacts/README.md))로 옮기고 다시 `plan`부터 한다.
- 적용 순서는 다시 쓸 문서 백업 → rename(대상의 부모 디렉터리만 만든다) → 링크 재작성이다. plan reference check
  (`checkPlanReferences()`, 현재 문서와 읽기만 하는 문서)와 layout guard(`checkWorkspaceLayout()`)를 전후로 돌린다. 현재 문서에 새
  위반이 생기면 적용을 되돌리고(receipt `status: undone`) 거부한다. 다른 문서의 새 위반·unavailable 링크와 guard의 새 issue는
  receipt에 목록으로만 남긴다.
- receipt(`receipt.json`, `workspace-move-receipt/v1`): 옛 경로 → 새 경로 표(`table`), 실제 rename, 다시 쓴 문서의 전후 sha256과
  백업(`backup/`), 승인 기록 sha256, 참조·guard 전후 수와 새 항목.
- `revert --receipt <디렉터리>`: 다시 쓴 문서가 적용 뒤 그대로이고 rename 대상이 있고 원본 자리가 비어 있으며, apply와 같은 창
  조건을 되돌려 옮기는 경로(rename 대상)에 재어 열린 review packet·native task가 묶지 않을 때만(packet·registry 디렉터리 자체를
  되돌리면 그 안의 열린 것이 모두 막는다), 문서를 백업으로 되돌린 뒤 rename을 거꾸로 돌리고 `revert.json`을 쓴다. 도구는
  아무것도 지우지 않는다. 대상용으로 만든 디렉터리와 백업은 남고, 원본·archive 삭제는 사람이 한다.

## Consumer workspace

core `trackedScope.workspace` root(`.htyc`)는 consumer 저장소의 workflow 상태 단일 root다. 추적은 default-deny이고 그 아래
tracked root(`.gitignore`, `config.json`, `baselines/`, `plans/`, vendored 모드의 `vendor/`)와 ignored root의 `trackedFiles`
(`.htyc/artifacts/README.md`)만 추적한다. `plans`는 기본 추적이고 setup이 ignore로 바꿀 수 있다(`ignorable`). 이 저장소는 binding이
지금 이름을 대응시키고 `.htyc`를 쓰지 않는다.

`pnpm scaffold -- consumer --mode <managed|vendored> [--plans tracked|ignored] --root <저장소>`가 core 값으로 consumer 저장소에
다음을 만든다. 이 저장소의 checkout(root에 binding 파일이 있는 clone·linked worktree 포함)이나 그 안 경로를 가리키면 대소문자가
달라도 거부한다.

- `.htyc/.gitignore`: `/*` 뒤에 manifest 순서로 그 모드의 tracked root와 ignored root의 `trackedFiles`를 다시 연다. managed에는
  `!/vendor/`가 없고 `--plans ignored`는 `!/plans/`를 뺀다. 맨 끝 `plans/**/work/`는 `plans` 추적 여부와 상관없이 모든 계획
  단위의 작업 디렉터리를 Git에서 뺀다. 파일이 있고 규칙이 다르면 덮지 않고 거부한다(줄 끝 CRLF·LF 차이는 같은 규칙이다). 이
  마지막 규칙이 없는 기존 파일도 거부되므로 그 줄을 손으로 더한다.
- `indexReadme` 디렉터리(`docs/product/`, `docs/policies/`, `docs/architecture/`)의 `README.md`: 없을 때만 목적 제목, 같은
  규칙은 한 문서만 소유한다는 문장, 문서·상태·소유 규칙 색인 표를 만든다. 있으면 그대로 둔다.
- 경로가 symlink를 지나면 거부하고, 모든 검사가 끝난 뒤에 쓴다. 같은 입력이면 같은 결과이고 출력은 `created`·`kept`만 첫
  실행과 다르다. `config.json`(필드 schema `htyc-config/v1`)과 `.htyc/artifacts/README.md`는 만들지 않는다.

## Override

`KNU_ARTIFACTS_DIR`이 설정된 호출에서만 [`paths.mjs`](../../../scripts/artifacts/paths.mjs)가 manifest를 읽는다. hook
caller는 env `{}`를 넘기므로 읽지 않는다.

- host runtime kind(`root: state`)는 `resolveArtifactPath()`가 manifest를 읽지 않고 `paths.mjs`의 `STATE_DIRECTORY`·
  `STATE_KINDS`(test가 manifest state root·kind와 대조)로 `.artifacts/state/<kind>/`에 푼다. override가 있어도 옮기지 않는다.
  그 기록은 그 checkout에 묶이고 리뷰 연결 판정이 그 위치를 읽는다. 그 밖의 `overridable: false` kind는 override가 있어도
  `.artifacts/tools/<kind>/`에 쓴다.
- 저장소 밖을 가리키는 override는 허용한다(CI의 `runner.temp` 등).
- 저장소 안을 가리키는 override는 ignored root의 엄격한 하위만 허용한다. 그 root의 `trackedFiles`, `trackedFilesOwner`가
  있는 root, `markdown-only`·`plan-units`·`state-kinds` root(override 허용 root 아래에 있어도 그 안), root 자신과 저장소 root는 거부한다. 거부 메시지는 허용 root를 manifest 값으로 보여 준다.

## Layout guard

`pnpm check:fast`가 [`workspace-layout-check.mjs`](../../../scripts/git/workspace-layout-check.mjs)를 돌린다. 탐지만 하고
옮기거나 지우지 않는다. 아래 추적 범위 guard도 같은 실행에서 돈다.

| kind                      | 판정                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `retired-root`            | binding `retiredRoots`의 옛 top-level 이름(한 segment)                                                                                                                                                                                                                                                                                                                                                                                                    |
| `outside-manifest-root`   | top-level 이름이 manifest root, 추적 top-level 이름, `guardExclusions` 어디에도 없음. 추적 top-level 디렉터리 안의 중첩 항목은 보지 않는다. 그 clone의 `.git/info/exclude`(위치는 `git rev-parse --git-path info/exclude`, linked worktree는 공통 git dir) 규칙이 이름 자체를 제외하면(`git check-ignore`가 고른 규칙의 출처가 그 파일이고 `!` 패턴이 아님) 세지 않고, 추적 `.gitignore`·`core.excludesFile`이 정한 무시와 U+FFFD가 든 이름은 그대로 센다 |
| `plans-non-markdown`      | `markdown-only` root 안, 또는 `plan-units` root 안 단위 `work/` 밖의 Markdown 밖 파일. 단위 `work/`는 열지 않는다                                                                                                                                                                                                                                                                                                                                         |
| `artifacts-unknown-child` | `{ names }` root의 첫 단에 목록·`trackedFiles` 밖 이름                                                                                                                                                                                                                                                                                                                                                                                                    |
| `undeclared-plan-id`      | `declared-plan-id` root의 첫 단 이름, 또는 `plan-units` root의 단위 디렉터리 이름이 계획 문서 header에 선언된 Plan ID가 아님                                                                                                                                                                                                                                                                                                                              |
| `plans-unit-shape`        | `plan-units` root의 무효 자리: `work`를 단위 이름으로 쓴 디렉터리, `depth`보다 깊은 단위 디렉터리                                                                                                                                                                                                                                                                                                                                                         |
| `state-unknown-kind`      | `state-kinds` root의 첫 단이 그 root를 가리키는 runtime kind 디렉터리가 아님                                                                                                                                                                                                                                                                                                                                                                              |
| `gitignore-mismatch`      | root의 `tracking`, `trackedFiles`가 `git check-ignore --no-index` 결과와 다름                                                                                                                                                                                                                                                                                                                                                                             |

`guardExclusions`는 추적 `.gitignore`의 비agent 규칙 중 top-level에 생길 수 있는 것이고 top-level 이름에만 적용한다
(manifest root 아래의 하위 규칙에는 적용하지 않아 `.DS_Store`도 보고한다). 경로가 추적 top-level
디렉터리 안으로 고정된 규칙은 넣지 않는다. test가 `.gitignore`와 이 목록을 양쪽으로 대조한다.

## 추적 범위 guard

[`tracked-scope.mjs`](../../../scripts/git/tracked-scope.mjs)가 index(stage된 내용)를 읽는다. layout guard가 함께 돌리고
`tracked scope: <파일 수> files, <bytes> bytes` 용량 줄을 출력한다. CI 보장은 repo-policy suite의 test가 이 저장소 index에
guard를 돌리는 것이다(새 workflow 단계 없음).

- 범위: core workspace root 아래 root, binding에서는 그에 대응하는 root와 core 대응이 없는 이 저장소 root. 제품 문서
  root는 보지 않는다.
- allowlist: ignored root의 `trackedFiles`, tracked root 아래 추적 파일. `trackedFilesOwner` root의 추적 파일은
  `.gitignore`가 정하므로 강제 추적만 본다.
- 상한을 올리는 변경은 manifest PR로 리뷰한다.

| kind                      | 판정                                                                                                                                                  |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tracked-forced`          | 범위 안 추적 파일을 `.gitignore`가 ignore하거나(`git add -f`) ignored root의 `trackedFiles` 밖에 있음. 사용자 exclude 파일·`info/exclude`는 읽지 않음 |
| `tracked-too-large`       | 가장 가까운 root의 `limits.fileBytes`, 없으면 core `trackedScope.fileBytes`(128 KiB)를 넘음. `vendor`는 파일당 256 KiB                                |
| `tracked-total-too-large` | root 아래 allowlist 합계가 `limits.totalBytes`(`vendor` 4 MiB)를 넘음                                                                                 |
| `tracked-binary`          | NUL byte가 있음                                                                                                                                       |
| `tracked-secret`          | 고정 pattern(private key, AWS·GitHub·Slack·Google·API key, URL 안 자격 증명)에 맞음. 값은 출력하지 않는다                                             |
| `checkpoint-*`            | tracked `plans` root 아래 Markdown이 아래 checkpoint 규칙을 어김                                                                                      |

### Checkpoint

core `checkpoint`는 consumer 추적 plan(`.htyc/plans`)의 `## Checkpoint` 절 규칙이다. 이 저장소의 계획 root는 ignored라 대상이
아니다. [Plan authoring core](./plan-authoring/core.md#12-checkpoint-and-final-report) 12절의 세션 인계 checkpoint와 다른, plan
문서의 절 규칙이다.

- 항목은 실제 날짜만 담은 `- YYYY-MM-DD` bullet과 그 아래 `  - <필드>: <내용>` 줄이다. 필수 필드는 `상태`·`다음 행동`, 선택
  필드는 `결정`·`근거`(artifacts 링크)·`blocker`이고 이름은 manifest 값이다.
- 필드 하나의 줄 수는 필드 줄과 더 들여 쓴 이어지는 줄마다 렌더링 글자 수(링크 대상 `](…)`, `**`, backtick 제외)를
  `lineWidth`(100)로 나눠 올림한 합이고 `maxLines`(2) 이하다.
- kind는 `checkpoint-unknown-field`, `checkpoint-missing-field`, `checkpoint-field-too-long`, `checkpoint-malformed`(날짜가
  아닌 항목 bullet, 이름 없는 필드 줄, 한 항목에서 반복된 필드, 그 밖의 줄)다. 절은 다음 `#`·`##` heading에서 끝나고 fenced
  code 안의 heading은 절로 읽지 않는다.
- Status 줄, 일반 목록 항목 길이, context 분리는 guard 밖이다.

## 일치 test

[`workspace-layout.test.mjs`](../../../scripts/artifacts/workspace-layout.test.mjs)가 root 이름을 literal로 가진 code를
manifest에 묶는다.

- 이름 있는 상수: plan-store `PLAN_ROOT`, `paths.mjs` 기본 위치, Codex hook 기록·registry 위치, 리뷰 입력 결속 root
  목록, CI 분류기의 작업 공간 목록, Codex context 경로의 root가 manifest 값과 같아야 한다.
- root literal scan: 대상은 추적 `.mjs`·`.js`·`.ts`·`.cjs`·`.sh`·`.py`·`.json`·`.toml` 파일이다(`apps/`·`packages/`,
  test, fixture, manifest 제외). 찾는 이름은 `.plans`, `.artifacts`, `.local-docs`, `.codex/state` 넷이고,
  이 이름이 들어간 줄마다 literal이 manifest root 경로와 같고 binding `rootLiteralAllowlist`에 (파일, 줄 내용) 그대로 있어야
  한다. 줄 전체 주석, 속성 접근(`value.name`, `value?.name`)과 spread identifier는 literal이 아니고, escape한 regex 안의
  root 이름은 literal이다. 그 밖 manifest root(`.claude`, 제품 문서 root)는 scan하지 않는다. CI 분류기에 있는
  것만 이름 있는 상수 test가 본다.
- 허용 목록 항목은 `file`, `text`(앞뒤 공백을 뺀 줄), `count`(같은 줄이 여러 번일 때), `category`, `transition`(그 literal을
  manifest 읽기로 바꿀 단계, 단계를 소유한 계획은 `rootLiteralTransitionPlan`)이다. 새 literal, 바뀐 줄, root 이름 변경은
  목록을 함께 고치지 않으면 실패한다.
- 옛 모양 literal scan: agent workflow 표면(`docs/development/**`, `scripts/**`, `.claude/**`, `.agents/**`, `.codex/**`,
  `AGENTS.md`, `CLAUDE.md`, `.artifacts/README.md`, `.plans` 아래 추적 `README.md`. manifest 제외)의 줄에 옛 모양 literal이 있으면
  허용 목록에 `category: old-shape` 항목이 (파일, 줄 내용) 그대로 있어야 한다. 옛 모양은 tools root 아래 runtime kind,
  `<plans root>/<이행 디렉터리>/<`, `<artifact-plans root>/<`이고 test가 manifest 값으로 만든다. `.codex/state`는 보호 runtime
  자리라 옛 모양이 아니다. 그 항목의 `transition`은 binding `transition.removedBy`이고 이 문서의 이행 절과 이행 test만 둔다. 표면
  밖(`apps/**` 등)은 보지 않는다.
