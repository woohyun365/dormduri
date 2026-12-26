# Session continuity

새 session은 이전 transcript를 복제하는 대신 현재 repository evidence로 작업을 재구성합니다.

공통 계획·인계 계약은 host와 독립적입니다. 실제 대화/child/state 재개는 선택한
[host adapter](./adapters/README.md)의 지원 여부와 현재 권한으로 확인합니다. 저장된 경로나 Plan ID만으로
소유권·실행 승인이 생기지 않습니다.

공통 읽기 경로 진단은 다음 명령을 명시적으로 호출할 수 있습니다. 자동 hook이나 dispatch가 아닙니다.

```sh
node scripts/htyc.mjs common:workflow-entry --host claude-code --mode fresh --request '변경 내용을 설명해줘.'
node scripts/htyc.mjs common:workflow-entry --host codex --mode resume --request '지정 작업을 분석해줘.' --plan .plans/example-plan.md
```

Host는 Lead가 실제 session을 확인해 명시합니다. 다른 host 이름을 쓰거나 경로를 전달해 권한·모델을 가장하지 않습니다.
Common CLI는 문서 readset·기존 ContextPack과 선택된 계획 metadata만 반환합니다. Fresh는 계획·memory를 탐색하지 않습니다.
Git 기준점은 `git branch --show-current`, `git rev-parse HEAD`, `git status --short`로 직접 확인합니다.
`node scripts/htyc.mjs codex:preflight`는 **Codex 전용 snapshot CLI**이며 공통 CLI의 alias가 아닙니다.

## Fresh task

1. current user request를 읽습니다.
2. branch, `HEAD`, `git status --short`를 확인합니다.
3. 요청과 직접 관련된 production code, contract, test, tracked docs만 읽습니다.
4. 사용자가 plan을 명시했거나 작업 복잡도가 요구할 때만 active plan을 읽습니다.
5. host runtime memory, wiki, project memory, finished plan을 기본 입력으로 읽지 않습니다.

## Resume task

다음 중 하나가 참일 때만 resume 경로를 사용합니다.

- 사용자가 `이어서`, 특정 plan 또는 phase 재개를 명시함
- current request가 같은 task를 계속하는 내용이고, 그 task의 명시적으로 확인한 active workflow가 존재함
- current request가 interruption 또는 compaction 이후 같은 task의 계속을 요구하고, bounded checkpoint가 존재함

host runtime memory 또는 active runtime이 존재한다는 사실만으로 fresh request를 resume으로 바꾸지 않습니다.
항상 current request가 같은 task의 연속성을 나타내는지 먼저 확인합니다.

Resume 순서:

```text
current request
→ branch / HEAD / working tree
→ explicit selected plan / task identity
→ 선택한 adapter가 지원하는 bounded context diagnostics (선택 사항)
→ relevant plan checkpoint (사용 가능성 확인 후)
→ code/test/git log freshness verification
→ relevant tracked policy/architecture/runbook
```

checkpoint가 working tree나 최신 요청과 충돌하면 현재 판단 근거로 사용하지 않습니다. 다른 작업/세션의 파일을
자동 수정·삭제하지 않으며, 현재 작업 소유권과 권한이 확인된 경우에만 해당 checkpoint를 갱신합니다. 외부 게시·비가역
단계는 요약·checkpoint의 다음 행동만으로 실행하지 않고, 실행 직전에 plan 원문의 그 단계 조건을 다시 읽습니다.

재개 입력: checkpoint에는 계획의 Plan ID(`expectedPlanId`)와, checkpoint 때 그 host preflight가 낸 `snapshot`(`branch`,
40자 `head`, 64자 `diffHash`)을 `checkpointSnapshot`으로 적습니다. "이어서" 요청만으로는 두 값을 채우지 못해 판정이
`identity-mismatch`·`snapshot-unknown`으로 남습니다.

- Claude는 `claude:preflight`·`claude:workflow`의 `--continuation '<JSON>'`으로 두 값을 줍니다(4096자 상한, 세부는
  [Claude adapter](./adapters/claude-code.md#plan-continuity)). `--mode resume`과 `--plan`으로 명시 선택한 계획을 공통
  reader(`plan-store.mjs` `readPlan`)가 state `active`로 읽고 Plan ID와 snapshot 셋이 모두 맞을 때만 `candidate`입니다.
  reader가 다른 state로 읽으면 `active-plan-required`, Plan ID가 다르면 `identity-mismatch`, branch·HEAD·`diffHash`(추적
  변경과 무시되지 않은 untracked 파일 포함) 가운데 하나라도 다르면 `source-changed`로 `needs-review`입니다
  (`plan-store.mjs` `assessPlanContinuation`). 어느 Status 낱말을 어느 state로 읽는지는 그 reader가 소유합니다.
- Codex는 `codex:workflow` CLI에 이 입력이 없고(`--continuation`은 usage 오류), Codex 쪽에는 checkpoint와 대조할
  snapshot(`diffHash`) 계산도 없어 판정이 `needs-review`로 남습니다. `prepareCodexWorkflow` API는 `continuation`을 받아
  같은 판정을 부르지만 top-level `currentSnapshot`을 그 판정에 넘기지 않습니다. Lead는 Plan ID와 branch·HEAD·
  `git status`를 직접 대조합니다.
- 어느 판정도 실행 권한이 아닙니다(`grantsExecutionAuthority: false`).

### Codex child 재개 (조건부)

다음 native cold-resume/operator 설명은 Codex에서만 읽습니다. 다른 host는 adapter의 관측된 lifecycle을 따릅니다.
부모 대화 resume과 child 재개/정리는 [Subagent lifecycle](./subagent-lifecycle.md)의 다른 자원 계약입니다.
누락된 native tool이 resume으로 생긴다고 가정하지 않고
[도구 미노출과 restart/resume](../troubleshooting/tooling/agent-thread-limit-reached.md#도구-미노출과-restartresume)에 따라
current schema·pending 작업·정확한 scope를 다시 확인합니다.

저장된 child ID는 현재 소유·실행 권한 증거가 아닙니다. Cold-root 이후 lazy reload를 지원하는 구현은 있지만 실제 적용과
재개 성공은 [Cold resume 경계](./subagent-lifecycle.md#cold-resume-경계)에 따라 재확인합니다. 목록에서 사라졌다고 영구 소실이나
자동 복원으로 판단하지 않습니다. 선택적 shared server, 정상 exit/resume, archive/delete의 서로 다른 영향은
[operator 절차](../troubleshooting/tooling/agent-thread-limit-reached.md#선택적-agents-운영과-정상-exitresume)가 소유하며 일반 resume 요청으로 서버 시작·전역 설정·history 정리를 실행하지 않습니다.

## Diagnostic contract

공통 진단은 요청·source identity·계획 상태·불완전한 evidence를 구별합니다. Codex의 실제 preflight JSON 필드는 [Codex diagnostic contract](./adapters/codex-diagnostics.md#diagnostic-contract)가 소유합니다.

### Identity and freshness

공통 plan reader의 identity와 source 재확인에 host session metadata를 혼합하지 않습니다. Codex 계획 재개 진단의 identity는 [host identity](./adapters/codex-diagnostics.md#identity)를 따릅니다.

### Bounded reads and failure handling

공통 reader의 bounded-path/중복/상태 검사는 아래 lifecycle 계약을 따릅니다. Codex 계획 읽기의 경로 검사와 실패 처리는 [host bounded reads](./adapters/codex-diagnostics.md#bounded-reads-and-failure-handling)에서 확인합니다.

## Portable handoff

로컬 context 파일이 있다고 다른 clone/기기가 재개할 수 있는 것은 아닙니다. 장기 결정과 불변 조건은 기존 policy/architecture
문서에, 구현·검증 evidence는 PR/테스트/CI에, 미해결 작업은 기존 Issue에 둡니다. 필요한 경우 outcome, acceptance,
evidence 링크, blocker와 다음 행동만 이 owner들에 연결합니다. raw plan/transcript/checkpoint 전체를 추적하지 않습니다.

로컬 기억이 없으면 tracked code/contract/test와 Issue/PR에서 재구성합니다. 필요한 portable evidence가 없으면 gap으로
명시하고 재조사하며, 결과를 바꾸는 중요한 결정이 빠졌을 때만 질문합니다. 과거 답변이나 pointer만으로 채우지 않습니다.

### 기억 없는 checkout에서 이어받기

```text
current request + AGENTS.md
→ branch/HEAD/working tree + 최소 tracked owner 문서
→ 권한 있는 current work item과 연결 PR/검증 근거
→ 다음 한 가지 작업의 outcome/결정/acceptance/non-scope/dependency 확인
→ 현재 code/test와 delta 대조 → 필요한 계획·readiness → 승인된 작업
```

1. 요청에 Issue URL/번호가 있으면 현재 본문·최신 결정 댓글·연결 PR의 상태를 읽는다. 없으면
   [Work item discovery](../github/issues-and-work-tracking.md#이어받을-work-item-찾기)에 따라 해당 owner 범위에서 찾는다.
   전체 backlog의 최신 번호나 local 파일명만으로 다음 작업을 고르지 않는다.
2. 인계에는 축약 문자만이 아닌 **작업 전체 이름**, outcome, accepted decision, AC, source/test, 선행 조건과 다음 단일
   행동이 있어야 한다. 조건부 작업은 trigger·필요 evidence·Owner 판단·NO-GO/종료 조건을 함께 읽는다. 이전 작업의
   완료나 패키지 설치만으로 조건부 작업을 자동 활성화하지 않는다.
3. 과거 계획이 없더라도 위 정보가 충분하면 tracked plan-authoring 규칙으로 현재 baseline의 bounded plan을 작성할 수
   있다. 원문 전체 복제는 필요 없지만 중요한 요구가 빠졌다면 재설계로 채우지 않고 gap/OQ로 남긴다. 분석 요청을
   구현이나 새 plan 생성으로 확대하지 않으며, 과거 readiness는 현재 변경의 검증을 대신하지 않는다.
4. GitHub 접근 불가와 work item 없음은 구분한다. 인증·권한·offline·검색 범위 제한을 보고하고 기존 인증 owner 경로를
   따른다. 확인하지 못한 Issue 상태/댓글/다음 순서를 만들거나 private archive·다른 세션을 뒤져 빈칸을 채우지 않는다.
   안전한 tracked-source 조사는 계속하되, 빠진 결정이 필요한 실행은 멈추고 Issue URL·허용된 본문 또는 Owner 결정을 요청한다.

개발자 요청 예시:

> 이 checkout의 AGENTS.md와 Issue #N의 현재 본문·결정 댓글·연결 PR을 읽고, 다음 Backend 작업 한 가지의 범위와
> 수용 기준을 설명해줘. 로컬 계획이나 지난 대화는 없다고 가정해줘. 근거가 부족하면 무엇이 필요한지 알려주고
> 아직 구현하지 마.

이 경로는 문서 기반 협업 계약이며 모든 prompt를 가로채는 hook, 자동 Issue fetcher 또는 자동 작업 선택기가 아니다.
Portable 인계 성공을 주장할 때는 고정 commit의 실제 history-free checkout에서 허용된 Issue 접근 사례와 접근 불가
사례를 나눠 검증한다. 기존 preflight fixture나 대화만 분리한 shared-filesystem child는 이를 대신하지 못한다.

### 원본 보존과 인계는 다른 책임

재생성 가능한 출력과 당시 상황을 다시 얻을 수 없는 관측 원본은 [Artifact 보존 규칙](../../../.artifacts/README.md#보존과-정리)을
따른다. 원문을 외부에 보관했더라도 현재 결정·AC가 private 경로에만 있으면 portable handoff가 완료된 것이 아니다.
반대로 핵심 인계가 끝났다고 역사 원본이나 다른 작업의 유일한 근거를 삭제할 권한이 생기지도 않는다.

## Bounded checkpoint

Checkpoint는 다음 경우에만 만듭니다.

- context가 compaction에 가까움
- session interruption이나 handoff 직전
- multi-phase 작업의 commit/stage 경계를 완료함
- 다른 session이 즉시 이어받아야 함

내용은 [Agent execution contract](./agent-execution-contract.md)의 handoff schema를 따릅니다. 일반 turn마다 만들지
않습니다. 완료 시 해당 작업의 priority pointer는 현재 scope 소유권과 문서화된 lifecycle/API가 확인될 때만 비웁니다.
확인할 수 없으면 유지·보류하고 stale 입력을 사용하지 않는 진단을 남깁니다. 다른 세션의 pointer/state를 손으로 정리하지
않습니다. 승격된 context도 현재 참조·역사 원본 보존·정리 권한을 확인한 뒤 처리합니다.

## Active plan lifecycle

- 공통 authoring root는 `.plans/`입니다. lifecycle 디렉터리 README 네 개를 빼고 Git/formatter에서 제외하며 runtime memory나
  제품 source of truth가 아닙니다.
- 계획은 계획 단위 디렉터리의 `plan.md`입니다(umbrella와 umbrella 없는 계획 `.plans/<Plan ID>/`, 하위 계획
  `.plans/<umbrella>/<bounded>/`). 단위 디렉터리와 `work/`의 위치 모델은
  [Workspace layout manifest](./workspace-layout.md#위치-모델)가 소유합니다.
- top-level `Plan ID`·`Status`·owner·AC·source snapshot을 명시하고 task당 canonical path/writer 하나를 유지합니다.
- root `README.md`는 navigation이며 active plan이 아닙니다. supporting 상세와 독립 bounded plan을 구분합니다.
- 새 계획 생성은 승인된 planning 행동입니다. Analyze만 요청받고 계획 파일을 자동 생성하지 않습니다.
- 기존 legacy 원본은 actual caller 전환과 별도 승인된 migration receipt 이전까지 보존합니다. 자동 복사·이중 canonical
  root·symlink·전체 archive 검색으로 missing pointer를 숨기지 않습니다. 공통 reader는 legacy root로 fallback하지 않습니다.
- 완료 상태는 changed files, verification, commit/stage state와 blocker를 가리켜야 합니다.
- 현재 결정할 수 없는 provider/account/domain/instance 값은 tracked readiness/evidence handoff로 옮깁니다.
- 실제 AC를 충족한 완료 plan만 `Status: finished`로 표시합니다. 계획 단위 디렉터리는 옮기지 않습니다. current priority 해제는 위
  소유권/lifecycle 경계를 따릅니다.
- `.plans` 문서 끝 `## 개정 이력` 절에 개정과 상태 정정마다 한 줄(날짜·바꾼 범위·근거 링크)을 둡니다. 마지막 개정은 이
  절에서 찾습니다. Header·Status·결정 칸 형식은 [Plan authoring core](./plan-authoring/core.md#6-required-plan-structure)를
  따릅니다.

### Lifecycle 디렉터리와 이동

계획 단위 디렉터리는 계획 문서(Markdown)와 그 계획의 작업 디렉터리 `work/`를 둡니다. 계획 진행용 script·log·JSON·diff·
screenshot·review 입력은 그 단위의 `work/`에 둡니다. 위치 모델과 `work/` 하위 구조는
[Workspace layout manifest](./workspace-layout.md#위치-모델)가, 이행 중 옛 모양 계획(root 바로 아래 계획 파일, `supporting/`
아래 계획)과 그 증거 자리는 [이행](./workspace-layout.md#이행)이 소유합니다.

| 위치                                                      | 용도                                                                                     | 날짜 기준                   |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------- | --------------------------- |
| root                                                      | navigation README(이행 중 옛 모양 계획 파일)                                             | 없음                        |
| `<Plan ID>/`, `<umbrella>/<bounded>/`                     | 계획 단위: `plan.md`, 부모에 딸린 상세·reference 문서, `work/`                           | 없음                        |
| `supporting/<parent Plan ID>/`                            | 이행 중 옛 모양: 부모에 딸린 상세·reference·하위 bounded plan 문서                       | 없음(부모를 따름)           |
| `pending/`·`finished/`·`cancelled/`의 `YYYY/MM/<domain>/` | 역사로 고정한 옛 lifecycle 디렉터리: 그때 보류·완료·취소한 계획. 새 문서를 쓰지 않습니다 | 그때의 작성일·완료일·결정일 |

- 계획이 끝나거나 취소·보류돼도 단위 디렉터리를 옮기지 않고 Status로 나타냅니다. 하위 계획은 부모 단위 아래에 그대로 둡니다.
- 옛 모양 계획을 단위 자리로 옮기는 일은 [이동 절차](./workspace-layout.md#이동-절차)를 따릅니다. 그 밖의 이동도 agent가
  **제안**하고 사용자(Owner)가 확인한 뒤 수행합니다. Plan ID는 유지하고, 옮긴 문서의 상대 링크와 inbound 링크를 새 위치
  기준으로 보정합니다. Ignored `.plans`·`.local-docs` 아래 inbound 링크는 `rg --no-ignore`로 찾습니다. root에 중복 실행 계획이나
  자동 redirect를 만들지 않습니다.
- 취소·대체 계획은 `Status: cancelled` 또는 `superseded`로 기록하고, 파일 상단에 결정일·종료 사유·후속 계획 링크(있을 때)·
  남은 미완료/NO-GO 경계를 적습니다. 과거 Authority·lease·next action을 현재 실행 승인으로 재사용하지 않습니다.
- 추적하는 파일은 `supporting`·`pending`·`finished`·`cancelled`의 `README.md` 네 개뿐입니다. 이 README는 용도 요약과 위치
  모델·이 절로 가는 링크만 담고, 로컬 목록과 링크는 비추적 root `README.md`가 소유합니다.

### 계획 초안 staging과 promote

계획 개정(새 계획 포함)은 아래 등급마다 리뷰 방식이 다릅니다. P0 밖의 개정은 `.plans`를 직접 고치지 않고 초안을
staging에서 완성해 승격합니다. 경로는 모두 저장소 root 기준(`.plans/x-plan.md`)으로 적습니다.

- **P0 기계적**: 문서 하나의 상태 정정(Status 줄, 표의 상태 칸, 목록 항목의 `[ ]`→`[x]` 체크와 그 줄 끝에 더한 날짜·PR·증거),
  링크·anchor만의 수정, Owner가 확인한 lifecycle 이동과 그에 따른 링크 보정, 개정 이력 줄, 시각 탐색 회차 기록(회차 기록·비교
  이미지·Owner 원문 경로를 더하고 contract는 그대로). 리뷰 없이 아래 P0 경로로 고칩니다.
- **P1 추가 기록**: intake 판정 bullet, 원천·근거 링크 추가, 결정 칸 근거 갱신(결정 값 그대로), 다른 readiness가 넘긴 영향을
  받는 계획에 적는 bullet, 처리 시점이 기존 착수·readiness인 등록부 행, 범위만 정한 새 draft. 아래 1~3과 5를 거치고
  reviewer 없이 승격합니다.
- **P2 계약 변경**: phase contract·owned·acceptance·RED·순서·선행·결정 행 변경, Owner 답 반영. 아래 1~5를 거치고 4의 리뷰는
  단일 reviewer 1회차에 바뀐 절만 줍니다.
- **P3 구현 착수 readiness**: 구현 PR 직전 readiness contract와 그 readiness가 쓰는 phase contract 작성. 아래 1~5를 거치고 4의
  리뷰는 단일 reviewer가 readiness 대상 전체를 읽습니다.

등급은 개정마다 Parent가 선언합니다. `node scripts/htyc.mjs common:plan-shape-check --revision <고치기 전 사본|-> <고친 판>
--declared <P0|P1|P2|P3>`가 바뀐 줄로 최소 등급(P0~P2)을 내고, 선언이 그보다 낮으면 `grade-below-minimum`으로 exit 1입니다.
Parent는 최소 등급보다 올리기만 합니다. 검사가 가르지 못하는 다음 개정은 Parent가 올려 선언합니다: 처리 시점이 기존 착수·
readiness가 아니거나 순서·범위를 바꾸는 등록부 행, Owner 답을 계획 문장으로 옮기는 개정, 다른 계획의 범위를 바꾸는 새 draft의
그 계획 몫, phase contract·acceptance·RED를 담은 새 계획(검사는 새 문서를 P1로 냄)은 P2이고, readiness contract 작성은
P3입니다. 검사는 고치기 전 판과 고친 판의 줄을 비교해 바뀐 줄마다 등급을 매기고 가장 높은 값을 냅니다. 한 hunk에서 지운 줄과
더한 줄은 앞에서부터 짝짓고, 남는 줄은 지운 줄·고친 줄입니다. 줄의 절은 그 줄에서 위로 가장 가까운 heading(지운 줄은 고치기 전
판에서 찾고, fence 안 `#` 줄은 heading이 아님)입니다. 표 본문 행은 머리 행·정렬 줄 아래에서 칸 수가 머리 행과 같은 행이고, 칸은
`\|`로 escape하지 않은 `|`로 나눕니다.

- P0: header의 Status 줄을 고친 줄(더하거나 지운 Status 줄은 아님), `## 개정 이력` 절의 줄, 표 본문 행에서 머리가 `상태`인
  열 칸만 바뀐 행, link target만 바뀐 줄, 목록 항목의 `[ ]`를 `[x]`로 바꾸고 줄 끝에만 글자를 더한 줄, heading에 `탐색 회차`가
  들고 아래 P2 keyword는 없는 절에 지운 줄 없이 더한 줄
- P1: 표 본문 행에서 머리가 `근거`로 시작하는 열 칸만 바뀐 행, 더한 Markdown 링크를 빼면(그 옆 구분 공백 하나를 함께 빼도 됨) 고치기
  전 줄과 같은 줄(연속 공백은 하나로 봄), 지운 줄 없이 더한 줄 가운데 P0·P2가 아닌 줄, 새 문서(`-`)
- P2: 지운 줄 없이 더한 줄 가운데 절 heading에 `contract`·`Owned`·`owned`·`RED`·`Acceptance`·`결정`·`Phase`·`순서`·`선행`·
  `멈춤`·`범위`·`규칙`·`목표`·`Open Questions` 가운데 하나가 든 줄과 header의 `Parent`·`선행`·`선후행` 줄, 고치기 전·뒤에
  그대로인 줄 가운데 fence를 열거나 닫아 heading 여부가 바뀐 줄, 그 밖에 지우거나 고친 줄

**P0 경로**: `.plans`는 Git이 추적하지 않아 고치기 전 판을 나중에 얻을 수 없습니다. 그래서 고치기 전 사본과 고친 판을 그 작업의
evidence 위치에 먼저 만들고 `--revision <사본> <고친 판> --declared P0`이 exit 0일 때만 고친 판을 `.plans`에 쓴 뒤 3의 검사를
합니다. 3의 기준 둘은 쓰기 전에 남깁니다. 하나는 그때의 `.plans` 전체 사본(계획 단위 `work/`는 뺌)이고, 하나는 고치거나 옮길 파일과 그 파일을 가리키는
계획에 실행한 `--root .` 결과입니다. view는 그 사본에 고친 판을 덮고 옮기는 문서의 원본을 지운 것입니다. 3의 검사가 실패하면
`.plans`를 쓰기 전 상태로 되돌리고 다시 시작합니다. exit 1이면 `.plans`는 그대로 두고 그 사본을 원본으로 삼아 올린 등급의
staging을 시작합니다.

1. **Staging**: 그 계획 단위의 `work/<phase|YYYY-MM-DD>/` 아래에 둡니다(이행 중 옛 모양 계획과 계획 파일이 아직 없는 새
   계획은 [이행](./workspace-layout.md#이행)의 옛 자리이고, `pnpm scaffold`가 자리를 고릅니다). 주제가 여럿이면 `<topic>/`을
   한 단 더 둡니다. 그 아래 `plan-drafts/.plans/`에 `.plans`와 같은 상대 경로로 초안을 둡니다. 기존 문서는 원본을
   복사해서 시작합니다.
2. **원본 manifest**: `plan-drafts/SOURCE-MANIFEST.tsv`의 첫 줄은 `sha256	source	destination` header입니다. 그 아래에
   고치거나 옮기는 원본마다 복사 시점의 sha256, 원본 경로, 승격 경로를 한 줄씩 적습니다. 새 문서는 줄이 없습니다.
   옮기는 문서는 source와 destination이 다르고, 이동은 리뷰 PASS와 별개로 위 이동 규칙의 Owner 확인을 받습니다.
3. **검사**: staged 파일마다 manifest의 원본(새 문서는 `-`)과 함께 `plan-shape-check.mjs --revision`을 선언 등급으로
   실행해 exit 0을 확인합니다. 승격 view를 만듭니다. 현재 `.plans` 전체 사본(계획 단위 `work/`는 뺌)에 staged 파일을 덮고, 옮기는 문서의 원본을 지운
   것입니다. 같은 staging 디렉터리 아래(예: `review/promote-view/`)에 두고, view의 모든 계획 파일에
   `plan-reference-check.mjs --root <view>`를 실행합니다. 다른 계획에서 들어오는 링크도 함께 검사하기 위해서입니다. 같은 검사를
   view를 만든 `.plans` 사본(기준)에도 실행해, 기준에 없던 위반이 0이면 통과입니다. 기존 위반 때문에 둘 다 exit 1인 것은
   실패가 아닙니다. view는 ignored 위치라, view 안에서 없는 대상은 위반이 아니라 `unavailable-target`·`unavailable-link`
   목록으로 나옵니다. 이 목록은 PASS가 아닙니다. 기준에 없던 항목마다 의도한 local 파일인지 확인하고, 오타나 이동 누락이면
   고칩니다. 승격한 뒤에는 승격한 파일과 그 파일을 가리키는 계획에 저장소 root 기준(`--root .`)으로 다시 실행하고, 승격 전 같은
   파일 묶음의 `--root .` 실행을 기준으로 같은 방식으로 판정합니다. 이때 `.plans` 밖 대상은 위반으로 판정되고, `.plans` 안
   대상은 여전히 목록으로 나오므로 같은 방식으로 확인합니다. 근거 문서가 있으면 `citation-check.mjs`도 실행합니다. 바뀐 plan
   파일(staged 파일, P0면 고친 판)에는 `node scripts/htyc.mjs common:plan-shape-check <plan md...>`를 실행해 경고 목록
   (header·Status 줄 길이, Status 하위 bullet, 표 행의 날짜 뒤 변경 표시, contract 절 목록 항목의 생략·재사용 낱말에 관측
   닫힘·수락 전 확인이 없음(`skip-rule-check-missing`))을 runner 기록에 남깁니다. 경고는 exit 0이고, 의도한 예외는 항목마다
   이유를 적습니다.
4. **리뷰**: P2·P3만 [독립 리뷰](./qa.md#리뷰-회차)를 받습니다. P3는 staged 파일과 manifest의 원본을 파일 단위 read path로
   줍니다. P2의 1회차는 단일 reviewer에게 바뀐 절(`<plan>.scope.diff`: 원본과 staged 파일의 바뀐 절과 그 앞뒤)과
   그 절이 인용한 결정 행만 주고 계획 파일 전체는 read path에 넣지 않습니다. 원본이 없는 새 문서는 바뀐 절이 곧 전체이므로 staged
   파일을 줍니다. 한 staging에 P2·P3 파일이 섞이면 파일마다 그 등급의 입력을 줍니다. Claude `review-run`은 두 등급 모두에 계획 검사 출력
   다섯(`<out>/checks/`의 `plan-shape-check.log`, `plan-reference-check`로 시작하는 JSON 셋, `citation-check.log`)을 read
   path에 더합니다. 2회차부터는 리뷰 회차의 범위를 따릅니다.
   `plan-drafts/`는 정산 뒤 receipt를 쓰는 곳이므로 디렉터리 read path로 주지 않습니다. runner 로그에는 staged 파일의
   sha256을 남깁니다.
5. **Promote**: P2·P3는 PASS한 reviewer를 정산한 뒤, P1은 3의 검사를 통과한 뒤 합니다. 먼저 세 가지를 확인하고, 하나라도
   어긋나면 멈추고 다시 staging합니다.
   - 원본 sha256이 manifest와 같은가
   - 새 문서와 이동 destination 경로가 아직 비어 있는가(덮어쓰지 않습니다)
   - staged sha256이 리뷰한 값(P1은 3의 검사를 실행한 값)과 같은가

   확인이 끝나면 복사하고, 옮긴 원본을 지우고, 들어오는 링크를 3의 root 기준 검사로 확인합니다. 그리고
   `plan-drafts/promote-receipt.json`을 남깁니다. 필드는 다음과 같습니다.
   - `schema`: `plan-promote-receipt/v1`
   - `promotedAt`: ISO 8601 시각
   - `staging`·`sourceManifest`: root 기준 경로
   - `sourceShaCheck`: `all-match`
   - `grade`: 선언한 등급, `minimumGrade`: 3의 `--revision`이 낸 최소 등급 가운데 가장 높은 값
   - `copied[]`: `path`(승격 경로), `sha256`(복사 뒤 값), `existed`(복사 전에 있었는지. 기존 문서를 고친 경우만 true)
   - `removedMovedOriginals`: 지운 원본 경로 목록
   - `dryRun`: 시험 실행은 `true`로 `promote-receipt.dry-run.json`에 따로 남깁니다.

### Supporting 문서 재개와 인계

문서 유형과 분할 기준은 [Plan authoring core](./plan-authoring/core.md#supporting-detail-and-bounded-plans)가 소유합니다.
작업별 상세 문서는 부모 계획 단위 디렉터리(이행 중 옛 모양 계획은 `supporting/<parent-plan-id>/`)에 둘 수 있으며 이
로컬 배치는 문서 유형이나 승인 상태를 결정하지 않습니다. 하위 bounded plan은 부모 umbrella 단위 아래 단위 디렉터리입니다.

- 재개 시 부모의 이유·영향 Phase·dependency·disposition을 읽고 현재 작업에 필요한 supporting만 따라갑니다. 전체 하위
  트리를 재귀적으로 로드하지 않습니다. 자식 경로로 시작했으면 backlink의 부모 연결과 실제 상태를 먼저 확인합니다.
- 공통 `discoverPlans`는 계획 단위의 `plan.md`와 root 바로 아래(옛 모양) 문서 가운데 active/implementation-ready metadata
  문서만 발견합니다. 단위 `work/`는 읽지 않습니다. 중첩 supporting과 단위의 상세 문서는 부모 링크 또는 명시적 경로로
  `readPlan`에 전달합니다. `README.md`·finished/cancelled·terminal·reference 문서는 명시적으로 선택해도 재개 후보가 아닙니다.
  비실행 상세는 header에 `- Document Type: reference`를 선언합니다. supporting/pending 위치나 status 한 줄만으로
  참고 자료라고 추측하지 않으며, 유형 선언 중복/미지원 값 또는 실행 metadata 누락은 해당 문서를 unknown으로 남깁니다.
  `assessPlanContinuation`은 명시적 resume·Plan ID·branch/HEAD/diff hash 일치를 검사하며 결과는 승인 아닌 후보입니다.
- Header는 처음 unfenced `## ` heading 또는 EOF까지이며 최대 64 KiB만 파싱합니다(경계 확인용 1 byte 추가 읽기).
  완전한 header 뒤 큰 본문은 읽기 실패가 아닙니다. Header 경계 미확인·미종결 fence·short read·읽기 실패와
  512개 filesystem entry 한도/unsafe path는 identity 검사를 불완전하게 하여 재개와 discovery 후보를 차단합니다.
  Fenced/indented 예시, blockquote, 본문의 선언은 canonical metadata가 아닙니다.
- `complete`/`issues`는 전체 corpus의 metadata 감사 결과이며 readiness로 재정의하지 않습니다. `identityComplete`/
  `identityIssues`는 모든 header의 선언 검사와 중복 검사가 완료됐는지 별도로 표시합니다. 모든 실제 canonical ID는
  reference·README·archive·terminal에도 중복 검사하며, 잘못된 ID 문법/중복 ID 필드는 fail-closed입니다.
  완전한 header에서 ID 부재를 확인한 unknown 문서나 무관한 lifecycle warning은 감사 gap으로 보존하되 정상 selected
  plan을 전역 차단하지 않습니다. 해당 malformed 문서 자체는 재개할 수 없습니다. `readPlan`은 선택 문서 state/reasons와
  corpus 감사/identity 결과를 함께 반환합니다. 불완전한 감사를 전체 PASS라고 하지 않으며, 파일이 이동됐으면 새 명시적 경로를 확인합니다.
- 로컬 supporting 파일만으로 다른 clone에 인계됐다고 판단하지 않습니다. [Portable handoff](#portable-handoff)에 따라
  현재 결정·AC·evidence·blocker·다음 행동을 권한 있는 기존 Issue/PR 또는 canonical 문서에 남깁니다. Raw 계획 전체를
  추적하거나 local 경로를 장기 결정의 유일한 근거로 삼지 않습니다.
- 완료·보관 시 부모/자식 링크와 상태 요약을 함께 확인하고, 실제 이동 경로에 맞게 링크를 보정합니다. 독립 미완료 plan은
  부모와 함께 완료 처리하거나 finished 아래에 묻지 않고 active 진입점과 portable work item에서 발견 가능하게 유지합니다.
  원본 보존과 runtime 상태 정리는 각각 기존 보존·소유권 경계를 따릅니다.

### 취소·대체 종료와 host 교체

- AC 미충족 작업의 취소/대체는 Status `cancelled` 또는 `superseded`로 기록하고 계획 단위 디렉터리는 옮기지 않습니다.
  실패·미입증·대체 plan 연결을 보존하고 `finished`로 표시하지 않습니다.
- 인계 시 Plan ID/path, branch/HEAD/diff, 변경·검증·blocker·다음 행동, 이전 writer 해제와 새 writer를 명시합니다.
  두 host가 동시에 같은 파일을 쓰지 않습니다. 이전 reasoning 대신 source/AC·재현 가능한 evidence를 독립 QA에 줍니다.
- Host와 선택적 orchestration plugin은 같은 repository 계획을 소비하도록 [adapter](./adapters/README.md)에서 연결합니다.
  실제 로딩·대화/session 기능은 각 adapter의 관측 대상이며 공통 continuity가 지원을 보장하지 않습니다.
- native/plugin이 별도 위치에 만든 초안은 출처와 채택 여부를 기록한 뒤 명시적으로 repository 계획으로 채택합니다.
  미지원 설정을 Home/plugin 패치로 가장하거나 runtime state를 옮기지 않습니다. 해당 모드의 미지원만 표시합니다.

## Closeout

작업 종료 시 plan과 host runtime memory를 진행 결과처럼 보고하지 않습니다. 실제 파일 변경, 검증 결과와 blocker를 보고하고 active
runtime이 있다면 지원 API와 정확한 소유권으로 정리합니다. 미지원 종료는 완료로 가장하지 않습니다. local state가 tracked source of truth를 대신하지 않게 정리합니다.

세션을 끝내기 전에 임시 디렉터리(host가 준 scratchpad 포함)의 증거 가운데 남길 것을 계획 단위 `work/`나 `.artifacts/tools/`로 옮기고, 자기가
임시 디렉터리에 만든 일회용 clone을 정확한 경로로 지운 뒤 지운 경로와 남긴 경로를 보고합니다. 주인이 불분명한 것과 다른 세션의 디렉터리는 지우지 않습니다.

Host별 자동 기록·보존 설정은 해당 [adapter](./adapters/README.md)가 소유합니다.
