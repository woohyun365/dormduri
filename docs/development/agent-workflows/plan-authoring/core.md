# Plan authoring core

모든 architecture·feature·refactor 계획에 적용하는 공통 계약입니다. Domain semantics는 primary owner guide에
남기고 여기로 복사하지 않습니다.

## 1. Entry and authority

- 현재 요청이 `plan` 또는 명시적인 planning 결과를 요구하는지 먼저 확인합니다.
- Analyze 요청은 read-only 결과로 끝내며 plan file을 자동 생성하지 않습니다.
- Plan은 `produce-plan`만 승인하며 product code mutation을 승인하지 않습니다.
- 모호함과 외부 결정은 [Ambiguity and authority](../request-intake/ambiguity-and-authority.md)를 따릅니다.

계획 저장·발견·재개·완료/취소 보관은 [공통 lifecycle](../session-continuity.md#active-plan-lifecycle)이 소유합니다.
Native plan mode의 초안과 repository canonical 계획을 구분하며 local 파일만으로 portable 인계를 완료하지 않습니다.

## 2. Source of truth and freshness

다음 순서를 유지합니다.

1. current request와 same-thread 최신 evidence
2. current code, public contract, tests, tracked policy·architecture·runbook
3. current lockfile·generated schema·migration·runtime configuration
4. active branch, HEAD, working tree와 관련 issue/plan
5. historical document, local checkpoint, memory

package, framework, provider, 법·정책처럼 변할 수 있는 사실은 current version과 공식 primary source를 확인합니다.
외부 근거가 없으면 추측하지 않고 `gap`으로 남깁니다.

구현·리뷰 기준: [swe.md S2](../review-criteria/swe.md#s2-제품-정책-부합), [swe.md S7](../review-criteria/swe.md#s7-dependency-도입과-version-의존-동작)

## 3. Baseline and ownership

계획 시작 시 다음을 bounded baseline으로 기록합니다.

- objective와 non-goals
- branch, HEAD, changed/staged/untracked files
- protected user-owned files와 write owner
- current production owner, caller, public contract, persistence/runtime boundary
- 관련 policy, architecture, tests, issues, package/version
- 이미 구현된 범위와 실제 gap

과거 plan의 checkbox나 설명을 current implementation authority로 사용하지 않습니다. Generated file과 migration은
canonical owner/generator를 확인합니다.

## 4. Evidence labels

- `fact`: current repository 또는 dated official source로 직접 확인
- `inference`: fact에서 도출한 적용 판단
- `gap`: 접근할 수 없거나 owner decision이 없는 정보
- `confidence`: low | medium | high; source 개수가 아니라 직접성·freshness 기준

외부 source는 repo version과 적용 범위를 함께 기록합니다. Benchmark는 선택 근거이지 제품 요구사항이 아닙니다.
Researcher [인용 대조](../agentic-architecture-decisions.md#researcher-quote-check)가 `found`로 정산한 주장은 계획의 공식 근거
요약 표가 모두 반영하거나 제외 사유와 함께 두고, 그 표는 정산 기록(인용 대조 출력 경로)을 가리킵니다.

## 5. Decision, OQ, and future evidence

### Decision

```text
Decision ID / status
decision
source-backed facts
repository inference
rejected alternatives and reason
impact: contract, data, UX, security, operations, tests
revisit trigger
```

현재 evidence로 결정 가능한 것은 OQ로 미루지 않습니다.

대안은 diff가 작다는 이유만으로 고르거나 크다는 이유만으로 기각하지 않습니다. 배포 구조·CI/CD·인프라가 저장소의 지침·
code·설정에 있으면 그 instance·아키텍처 자원·성능에 맞는 권장안을 diff가 크더라도 고르고, 큰 권장안은 Phase로 나눠
전달합니다.

제품 plan은 이 작업이 정한 결정(pack 결정 id·판정·상태·고른 선택지·Owner 확인 출처)을 Decision 절에 담고, 이것이 readiness
gate `decisions` 입력의 원본입니다. PR이 그 결정을 [결정 기록](../../../architecture/decisions/README.md)에 옮기고, 이미 기록에
있는 결정(Inspect → `known`)은 id로만 인용합니다. Plan은 local lifecycle 기록이고 결정 기록이 durable 원본입니다. 판정과 질문은
[Discovery](./discovery.md)를 따릅니다.

Owner와 중요한 선택을 협의할 때는 이 Decision/OQ의 내용을
[짧은 decision packet](../owner-lead-collaboration.md#짧은-협의-decision-packet)으로 제시합니다. 새 ledger/schema나
모든 기술 선택의 재승인이 아니며(제품 결정의 durable 기록은 architecture owner의 결정 기록입니다), 유효한 유지안과 권장안의
반론을 현재 evidence에 맞게 포함합니다.

### Open Question

```text
question and impact
why current evidence cannot decide
owner
blocking or non-blocking
recommended default
disposition and required evidence
```

provider account, region, production hostname, actual budget처럼 미래 release 시점에만 결정 가능한 값은
`release-evidence-handoff`로 보내고 release `NO-GO` 조건과 evidence owner를 명시합니다.

### Owner shorthand and observable outcome

`10/10`, `future-ready`, `production-ready`, `완벽하게` 같은 owner shorthand는 사용자의 **intent and provenance**로
보존하되 그 표현 자체를 acceptance로 사용하지 않습니다. Current repository를 먼저 조사한 뒤 shorthand를 다음으로
번역합니다.

- current baseline과 **baseline-relative problem**
- 달성하려는 **observable quality attribute**
- 이를 증명할 contract, test, metric 또는 operator evidence
- 포함하지 않는 대안과 완료 이후 다시 판단할 조건

A prior assistant estimate, score, or rating is unverified provenance, not a fact. 새 계획은 그 평가를 반복하지 않고 current
evidence로 문제와 목표를 다시 세웁니다.

### Plan graph terminology

하나의 implementation plan은 **one primary owner**와 **one primary completion clock**을 가집니다. 요청한 문서 개수와 실제
implementation unit 개수는 별개입니다. 사용자가 한 문서를 요청했다면 umbrella/index plan 하나가 아래 graph와 생성
순서를 소유할 수 있지만, 독립 unit의 readiness와 완료 생명주기를 하나로 합치지 않습니다.

- `Phase`: 같은 plan owner와 completion clock 안에서 선행 결과를 다음 단계가 소비하는 실행 단계
- `dependent PR`: 같은 plan outcome 안에서 review·rollback 경계를 나눴고 선행 merge가 필요한 PR
- `sibling plan`: 공통 predecessor 또는 objective를 공유하지만 서로의 완료를 요구하지 않는 독립 plan
- `required successor`: predecessor는 자신의 bounded outcome을 완료할 수 있지만 umbrella objective를 끝내려면 반드시
  뒤따라야 하는 plan
- `conditional successor`: core outcome은 독립적으로 완료되며 current trigger가 성립할 때만 열리는 선택적 plan; trigger가
  없거나 evidence가 불리하면 `NO-GO`로 종료 가능

A `successor plan` is repository-local plan-graph shorthand. It is not a human assignment, agent handoff, branch, or commit, and PR
개수와도 일대일 대응하지 않습니다. Owner, start condition, owned paths, acceptance, verification, rollback, completion을
독립적으로 가져야 successor입니다.

다음 중 하나라도 독립적이면 plan 또는 successor 경계를 나눕니다.

- primary owner 또는 write owner
- completion clock이나 activation/release gate
- rollback, migration, trust, persistence 또는 runtime boundary
- independently reviewable acceptance와 verification
- optional technology/adoption trigger

Document length and file count are not a decomposition rule. A bounded multi-phase plan is not split merely because it is detailed,
uses deep reasoning, or touches many files. 반대로 짧은 문서라도 독립 owner·rollback·completion을 섞으면 분리합니다.

### Same-session follow-up classification

같은 대화에서 새로운 요청이나 아이디어가 이어져도 기존 plan에 바로 추가하지 않습니다. `refine`, `replace`, `split`,
`successor` 중 하나로 **classify before it is appended**.

- `refine`: owner, outcome, rollback, completion은 같고 evidence나 표현만 정교해짐
- `replace`: 최신 요청이 기존 선택을 폐기하고 같은 outcome의 결정을 대체함
- `split`: 이미 한 plan에 들어온 독립 owner/completion을 분리함
- `successor`: 현재 plan이 완료된 뒤 required 또는 conditional unit으로 이어짐

A long conversation or higher reasoning effort is not scope authority. 분석 깊이는 evidence coverage를 늘릴 수 있지만 plan의
owner, acceptance, write boundary를 자동으로 넓히지 않습니다.

### Supporting detail and bounded plans

Supporting은 기본 분할 전략이 아니라 필요한 부분만 상세화하는 선택적 수단입니다. 한 Phase의 절차가 비대해지거나,
진행 중 troubleshooting·추가 설계/구현·readiness 발견사항에 별도 조사와 검증이 필요할 때 사용합니다. 먼저 위 follow-up
classification으로 범위와 권한을 확인하며, 문서 길이만으로 새 plan·Phase·PR을 만들지 않습니다.

| 사례                                                           | 배치와 완료 책임                                     |
| -------------------------------------------------------------- | ---------------------------------------------------- |
| 기존 Phase의 짧은 수정·검증                                    | 부모에 inline으로 유지                               |
| 같은 outcome·owner·완료 기준의 복잡한 troubleshooting 절차     | Supporting 상세 문서로 추출하고 부모 lifecycle 공유  |
| Readiness 발견사항에 독립 수정 owner·검증·rollback 경계가 필요 | 위 plan-graph 규칙에 따라 별도 bounded plan으로 연결 |

Supporting은 계획 문서(Markdown)만 소유합니다. 계획을 진행하며 만든 script·log·JSON·diff·screenshot·review 입력은 실행
증거이므로 [위치 모델](../workspace-layout.md#위치-모델)에 따라 그 계획 단위의 `work/`에 둡니다(이행 중 옛 모양 계획은
[이행](../workspace-layout.md#이행)).
작업별 상세 문서의 로컬 배치는 아래 Session continuity를 따릅니다. 디렉터리 위치는 문서 유형이나 승인 상태를
결정하지 않습니다. 단순 상세 문서는 별도 completion clock을 만들지 않고, 독립 plan은 자신의 Plan ID·status·
readiness·acceptance·rollback을 소유합니다. 독립 작업의 실행 순서는 실제 dependency로 정하며 모두 successor로 간주하지
않습니다. 파일 하나가 PR 하나나 subagent 하나를 요구하지 않습니다.

- 부모는 발생 이유, 영향받는 Phase, dependency 순서, 현재 disposition과 상세 문서 링크를 유지합니다.
- Supporting은 부모 backlink, 문서 유형, 범위/owner, current baseline, 실행 전제·권한, 절차·검증·종료 조건을 명시합니다.
  비실행 상세는 첫 `## ` heading 전 header에 `- Document Type: reference`를 선언하고 독립 lifecycle을 만들지 않습니다.
  독립 plan은 이 선언으로 제외하지 않고 자신의 canonical `- Plan ID:`·`- Status:`를 유지합니다. 단순 위치/본문에서
  유형·ID·상태를 추론하거나 malformed 과거 계획을 참고 자료로 재분류하여 재개 차단을 우회하지 않습니다.
  Reference에 실제 Plan ID를 선언했다면 archive/navigation과 마찬가지로 전역 중복 검사 대상입니다.
  독립 plan의 세부 계약은 그 plan이 소유하고 부모는 상태 요약과 근거 링크만 유지하여 이중 갱신을 줄입니다.
- 발견사항이나 문서 생성 자체는 구현 승인이나 scope 확장이 아닙니다. 부모의 readiness가 독립 plan으로 전파되지 않으며,
  같은 outcome의 상세화도 실제 scope/assumption이 달라졌다면 영향 범위의 readiness를 다시 확인합니다.
- 이 tracked guide가 재사용 규칙의 owner입니다. `.plans` lifecycle 디렉터리의 README는 용도 요약과 원본 링크만 가진 안내이며
  규칙의 원본이나 사본이 아닙니다.
  재개·portable handoff·완료 후 발견 가능성은 [Session continuity](../session-continuity.md#supporting-문서-재개와-인계)를 따릅니다.

### Future option boundary

현재 채택하지 않는 technology, provider, service split 또는 operational capability는 장문의 speculative registry 대신
**compact revisit contract**로 남깁니다. 최소 항목은 current evidence, trigger, owner, required evidence, recommended default,
blocking 여부와 `GO`/`NO-GO` disposition입니다. Trigger가 생기기 전에는 dependency, empty module, adapter, deployment surface를
미리 만들지 않습니다.

## 6. Required plan structure

1. Plan ID, status, predecessor/successor
2. objective, success criteria, non-goals
3. source inventory and freshness
4. baseline: branch, HEAD, working tree, implementation state
5. facts, inferences, gaps
6. current owner map and problem/root cause
7. Decisions and rejected alternatives
8. target responsibility and architecture
9. scope and non-scope
10. dependencies and ordering
11. branch and PR execution strategy
12. implementation phases
13. verification matrix
14. final acceptance
15. risks and mitigations
16. follow-up candidates
17. Open Questions and release-evidence handoffs
18. phase checkpoint and next-session handoff

빈 heading을 채우기 위해 내용을 발명하지 않습니다. 적용되지 않는 항목은 이유와 함께 생략합니다.

첫 화면과 결정 칸은 다음처럼 가볍게 유지합니다.

- Header(첫 fence 밖 `## ` 줄 앞)에는 Plan ID·Document type·Status·Parent·선후행·owner·evidence 위치와 판정
  (`Evidence: required | not-applicable`. 판정 절차 문서는 `AGENTS.md` §4가 가리키므로 경로를 적지 않습니다)·원천과
  결정 근거·Owner 원문 링크·작성 기준·범위 요약만 둡니다. 필드에는 지금 값과 링크만 적습니다.
- Status는 `- Status: <lifecycle 값> — <현재 상태>. 다음: <다음 실행 단위>` 한 줄입니다. 하위 bullet 없이 고쳐 쓰고,
  현재 상태에는 지금 phase와(있으면) 그 readiness PASS 날짜를 둡니다.
- 결정 칸에는 지금 유효한 규칙만 둡니다. 뒤 결정이 바꾸면 결정 칸을 고쳐 쓰고 근거 칸에 바꾼 결정 id만 적습니다. 날짜
  주석을 달지 않고 결정 id와 ①② 번호는 바꾸지 않습니다.
- 취소·대체 종료 필드는 [Lifecycle 디렉터리와 이동](../session-continuity.md#lifecycle-디렉터리와-이동)을 따릅니다.

구현·리뷰 기준: [swe.md S1](../review-criteria/swe.md#s1-요구사항intentinvariant-부합)

### Structural change impact inventory

여러 파일의 계약을 함께 바꾸는 구조 변경 plan(모듈 처분, 역할·profile 개편, 문서 구조 분리 등)은 source inventory에 다음
네 가지를 남깁니다. 손으로 만든 영향 줄 목록은 완전성을 재현할 수 없으므로 근거로 쓰지 않습니다.

1. **기준 표:** 결정마다 단일 원본 한 곳. 다른 절은 이 표를 참조만 합니다.
2. **영향 목록:** 두 층으로 만듭니다.
   - 줄 층(증거): 식별자 패턴, import 그래프, 문서 anchor 링크로 scan한 모든 줄을 "PR X 변경" 또는 "영향 없음(이유)"으로
     분류합니다. 미분류는 0건이어야 합니다.
   - 블록 층(완전성 단위): 코드 top-level 문장, 문서 절, JSON root 자식을 블록으로 나눕니다. 블록은 그 안의 줄 행 class,
     계약 대상(PR Work가 지목한 파일·범위·절), consumer 전파(파일 단위 처분 대상의 이름·경로·export를 담은 블록)의
     합집합으로 표시합니다. 블록을 나누는 universe는 영향 분석 glob, 계약 대상 파일, 줄 행이 있는 파일(영향 없음 규칙
     파일과 다른 owner class 행만 있는 파일 제외)이며, 다른 owner의 규칙이 적용되는 파일은 뺍니다.
   - 회귀 목록: 리뷰가 지적한 줄과 결정 문서가 PR에 직접 인용한 범위를 기대 class와 함께 누적합니다. 모두 그 class
     블록 안에 있어야 합니다.
3. **PR 경계 상태표:** 기능 × 각 PR merge 직후의 동작·중단·대체. 빈 칸이 없어야 합니다.
4. **의미 검토 범위:** 도구가 좁힌 범위(표시되지 않은 블록)와 남은 공백을 적습니다.

영향 목록은 `node scripts/htyc.mjs plan:impact -- --spec <dir>`로 생성하고 검사합니다. 미분류 줄, stale 분류, override 없는 불일치, 블록과
겹치지 않는 계약 selector, 블록 밖 행, universe 밖 active 행, 회귀 목록 미포괄 등은 exit 1입니다. Git이 추적하지 않는 계획·기록도
대상이면 spec에 그 root를 적고, 0건을 근거로 쓰는 pattern에는 양성 대조를 둡니다. 앞 실행의 판정 표가 있으면 `--compare`로
다시 돌린 결과와 대조합니다(형식과 전체 실패 조건은
[plan 영향 목록 누락](../../troubleshooting/tooling/agent-plan-impact-inventory-misses.md#script-사용)). 리뷰 acceptance는 "목록이
완전하다"가 아니라 "분류가 정확하고, 표시되지 않은 블록 중 바뀌어야 하는 블록이 0이며, 상태표 빈 칸이 0"으로 씁니다.

미정 결정(채택 여부, 처분, 위치)에 따라 바뀌는 블록은 조건부로 보수적으로 표시합니다. 각 PR은 plan을 개정할 때 결정이 정해진
상태로 영향 목록을 다시 생성하고 그 PR 범위를 블록 단위로 리뷰합니다. 의미 단위 누락은 도구로 완전히 막을 수 없으므로, 도구는
의미 검토의 범위를 좁히는 데 씁니다. 사례와 도구표는
[plan 영향 목록 누락](../../troubleshooting/tooling/agent-plan-impact-inventory-misses.md)에 있습니다.

절차나 규칙을 적은 문서를 고치는 plan은 낱말 검색에 더해 상황 표를 만듭니다. 독자가 만나는 상황마다 한 줄로, 고친 뒤 할 일과 그것을
적은 자리(문서와 절)를 모두 적고, 자리마다 할 일이 같은지 원문과 견줍니다. 옛 규칙을 다른 낱말로 적은 자리는 낱말 검색에 걸리지
않습니다.

파일이나 디렉터리를 지우거나 옮기는 plan은 승격하기 전에 그 삭제·이동을 원형으로 돌려 봅니다.
`node scripts/htyc.mjs common:prototype-probe --spec <JSON> --out <새 디렉터리>`가 지금 tree(commit 안 된 변경 포함)의 격리 사본
둘을 만들고 그중 하나에 spec의 삭제·이동을 함께 적용합니다. Spec의 suite를 두 사본에서 돌려 새로 실패한 test와 줄어든 test
수를 보고하고, 사라진 경로를 가리키는 `.md` 문서의 링크(이미지와 HTML `src`·`href` 포함)·anchor와 이름 낱말이 남은 줄을 셉니다.
바꾼 사본의 index는 `git mv`·`git rm`을 한 상태라서 `git ls-files`로 목록을 읽는 suite도 commit 뒤의 목록을 봅니다. 원래 checkout은
읽기만 합니다. 다만 `--link-node-modules`로 이은 package 디렉터리에 suite가 스스로 쓰는 것(cache 등)은 원본에 남습니다. 모든 suite가
전과 같고 남은 줄이 없을 때만 exit 0이고 결과는 `probe.json`에 남습니다. 바꾸기 전에 통과한 test가 하나도 없는 suite와 바꾸기 전에도
어디에도 없던 낱말은 아무것도 보이지 못하므로 exit 1입니다. Test를 돌리지 않는 명령이라 `tests: false`로 적은 suite는 예외이고,
두 사본의 exit만 견줍니다. Spec 형식과 suite 판정은
[`prototype-probe`](../../../../scripts/agents/common/prototype-probe.mjs) 상단 주석이 소유합니다. 옮긴 문서 자신의 상대 링크가 새
자리에서 깨지는지와 Markdown 밖의 상대 경로(import 등)는 세지 않으므로, 그것을 보는 test를 suite에 넣습니다.

## 7. Implementation readiness promotion

계획이 상세하다는 사실과 바로 구현할 수 있다는 판정은 분리합니다. Canonical status lifecycle은 다음과 같습니다.

- `draft`: baseline, decision 또는 phase contract를 아직 작성하는 중
- `proposed`: 검토 가능한 계획이지만 implementation readiness evidence가 아직 불완전함
- `implementation-ready`: 아래 promotion gate를 current evidence로 통과함
- `blocked`: 구현 결과를 바꾸는 OQ, 권한 또는 외부 의존성이 해결되지 않음
- `completed`: 구현과 acceptance evidence가 모두 확인됨

`proposed`에서 `implementation-ready`로 승격하려면 다음을 모두 확인합니다.

1. current branch, HEAD, working tree와 protected user-owned path를 검사합니다.
2. tracked target은 `git check-ignore -v <path>`와 `git ls-files --error-unmatch <path>` 등으로 실제 tracking 상태를
   확인합니다. Ignored target을 tracked artifact로 만들 계획이라면 allowlist·이동·삭제 책임과 정확한 verification을 해당
   Phase가 소유합니다. Normalized evidence는 이를 `trackingMigration`으로 연결하며 현재 ignored 상태를 이미 allowlisted인
   것처럼 바꾸지 않습니다.
3. `tracked-only` evidence와 로컬 도구·계정·설치 상태를 구분합니다. 구현에 필요한 local evidence를 확인할 수 없으면
   `local-runtime-gap`으로 기록하고 승격하지 않습니다. 로컬 evidence는 portable repository fact로 표현하지 않습니다.
4. tool-specific configuration은 higher-level runtime instruction, 명시적 호출 인자, project config, user config와
   default 사이의 실제 precedence를 확인합니다. 문서 설명만으로 live runtime precedence를 단정하지 않습니다.
5. 모든 enforcement claim에 다음 strength 중 하나와 실제 owner를 기록합니다.
   - `deterministic-static`: test, schema 또는 script가 같은 입력에 기계적으로 판정
   - `advisory-policy`: 문서 지침이며 runtime 강제가 아님
   - `model-mediated`: agent가 evidence를 바탕으로 판단
   - `native-runtime`: 현재 host/runtime/provider가 실행 시 강제 (Codex는 해당 adapter의 예)
   - `human-judgment`: 뜻·확인 주체·기록은 [lifecycle state machine](../lifecycle-state-machine.md#확인-주체와-강도), plan에서
     쓰는 claim은 [Frontend plan authoring](./frontend.md#visual-and-component-boundary)
6. proposed 계획의 미실행 acceptance는 unchecked `required`로 유지합니다. Evidence가 없는 항목을 passed 또는 완료
   checkbox로 표현하지 않습니다.
7. tracked source를 수정하는 단계는 complete Phase contract를 가지거나 같은 계획의 explicit shared owner table을
   참조해야 합니다.
8. 구현 결과를 바꾸는 blocking OQ가 없고, 비차단 gap은 owner·필요 evidence·revisit trigger를 가집니다.
9. 새로 작성하는 계획은 [Plan references](./references.md) 검사 위반이 0입니다. 이 문법 전부터 있던 계획은
   `--report-only` 건수를 기록하고 고친 참조부터 문법을 따릅니다. Readiness reviewer([계획 리뷰 등급](../session-continuity.md#계획-초안-staging과-promote)
   P3)가 검사 출력으로 확인합니다
   (`model-mediated`).
10. Plan이 고정하는 비가역 결정(pack 규칙. Pack 밖 결정은 plan이 비가역 여부를 적습니다)마다 Owner 명시 확인(질문 도구 답
    또는 사용자 입력 원문)이 있고 상태가 `validated`입니다. `unknown`·`provisional`이면 승격하지 않습니다
    ([Discovery](./discovery.md#비가역-확인-gate)).

계획이 커질 때 invariant는 durable owner에 once 기록하고 plan에서는 link합니다. 같은 결정·행렬을 여러 Phase에
복사하지 않으며, current code와 drift가 발견되면 구현 전에 baseline과 영향받는 Phase만 갱신합니다.
선행·순서·Owner 결정 방식처럼 여러 절이 쓰는 관계도 owner 절 하나에만 값을 적고 다른 절은 그 절을 가리킵니다.

### Normalized readiness evidence

[Readiness policy](../../../../scripts/agents/common/plan-readiness-policy.mjs)는 Markdown 계획을 직접 파싱하거나 구현을 실행하지
않는 read-only advisory validator입니다. Reviewer는 계획과 repository evidence를 다음 입력으로 명시적으로 매핑합니다.

| Plan evidence                         | Normalized input            |
| ------------------------------------- | --------------------------- |
| status와 evidence 범위                | `status`, `evidenceSurface` |
| branch, HEAD, working tree, local gap | `baseline`                  |
| tracked/local-only target와 migration | `targetPaths`               |
| concurrency와 precedence              | `configuration`             |
| enforcement strength와 owner          | `enforcementClaims`         |
| mutating Phase contract               | `phases`                    |
| required/passed acceptance evidence   | `acceptance`                |
| blocking OQ와 handoff                 | `openQuestions`             |
| 비가역 결정과 Owner 확인              | `decisions`                 |

Validator가 green이어도 입력 자체가 Markdown과 current repository를 정확히 반영했는지는 별도 reviewer가 확인합니다.
Normalized JSON은 durable duplicate plan이 아니라 bounded test fixture 또는 review input이며, validator 결과만으로 mutation
authority가 생기지 않습니다.

## 8. Branch and PR execution strategy

구현 가능한 계획은 [Branch and PR strategy](../../github/branch-and-pr-strategy.md)에 따라 다음을 명시합니다.

- current baseline과 fresh integration branch
- 구현 시작 전에 생성할 bounded branch 또는 naming rule
- PR target과 dependent merge order
- 서로 독립적으로 review·검증·rollback 가능한 PR unit
- direct `dev`·`main` mutation 금지와 existing working-tree 보호
- provider·credential·production처럼 branch 밖에서 승인할 external gate
- `dev` 대상 PR과 `main` 승격의 issue 연결·종료 규칙은 [GitHub collaboration guide](../../github/collaboration.md#pull-request)를
  따릅니다.

Plan 작성 자체는 implementation 권한이 아니므로 branch 생성을 강제하지 않습니다. 구현이 시작될 때 branch preflight를
실행합니다. 여러 단계의 계획을 하나의 long-lived branch에 누적하지 않고 dependent unit은 선행 PR merge 후 fresh
integration branch에서 시작합니다.

## 9. Phase contract

각 Phase는 다른 fresh session이 해당 Phase만 실행해도 범위와 stop condition을 이해할 수 있어야 합니다.

```text
Phase N — outcome-oriented title
objective
preconditions and dependency
branch / PR target / dependent merge condition
owned files / non-owned files
implementation work
contract, policy, data or runtime work
tests and evidence
acceptance
excluded work
rollback or forward-fix
checkpoint fields
```

- dependency가 있는 단계를 병렬로 위장하지 않습니다.
- behavior가 보호되지 않은 cleanup/refactor는 지금 있는 그 behavior의 regression test를 먼저 둡니다.
- 기존 test를 바꾸거나 지우는 Phase는 그 test가 지키던 동작, 바꾸는 이유, 대신 지킬 test를 적고 구현 전에 Owner 확인을
  받습니다.
- Phase 0은 필요할 때 policy/contract/red guard/baseline을 고정합니다.
- 웹 조사, metric 축적 대기, account 생성 대기는 implementation Phase로 만들지 않습니다.
- 완료는 phase label이 아니라 observable outcome과 fresh verification으로 판정합니다.
- Phase의 구현 내용은 결정(무엇을, 왜)으로 적고 코드 본문은 알고리즘과 원천에서 고정한 문구에만 둡니다. 시각 품질 claim의
  탐색 단계는 의도한 예외로, 방향을 확정하기 전에는 구현 결정 대신 회차 기록을 둡니다
  ([Frontend plan authoring](./frontend.md#visual-and-component-boundary)).

## 10. Verification matrix

각 claim을 가장 작은 증거와 연결합니다.

| Claim                                     | Required evidence                                   |
| ----------------------------------------- | --------------------------------------------------- |
| behavior preserved or changed as intended | targeted unit/integration regression                |
| public contract aligned                   | shared schema + producer/consumer tests             |
| boundary improved                         | architecture/import/caller evidence                 |
| runtime or migration safe                 | fresh baseline + rehearsal/migration evidence       |
| user journey works                        | component/Storybook/E2E as applicable               |
| release ready                             | target-specific evidence, not local rehearsal alone |
| visual quality accepted                   | `W-DESIGN` 확정 기록                                |

시각 품질 확정 기록과 확인 주체는 [lifecycle state machine](../lifecycle-state-machine.md#확인-주체와-강도)의 `W-DESIGN`이
소유하고, 판정 규칙은 [Frontend plan authoring](./frontend.md#visual-and-component-boundary)이 소유합니다.

Targeted test를 먼저 실행하고 영향 범위에 따라 lint, typecheck, build, static analysis, E2E를 확장합니다.

효과가 불확실한 사용자-facing 결과는 구현 verification과 value validation을 나눕니다. 기존 Outcome·Acceptance·Evidence에
가설, 적절한 관찰 방법, keep/change/stop 판단 owner를 연결합니다. 미래 사용자/production 관찰은 owner·trigger·필요 근거가
있는 handoff로 분리하고, 미관측 이익을 완료 근거로 쓰지 않습니다. 기술 변경마다 analytics나 실험을 강제하지 않습니다.
여러 owner를 잇거나 중요한 결정·학습이 있는 경우에만 짧은 evidence map을 사용합니다. 예시와 완료 주장의 구분은
[Development lifecycle](../development-lifecycle.md)이 소유합니다.

구현 후 독립 검토가 필요한지는 [QA workflow](../qa.md)의 의미 기반 trigger와 snapshot-bound packet/result를 따릅니다.
필수 검토/runner가 없으면 safe local work와 merge readiness를 분리하고 gap을 남깁니다. 이는 위 implementation-readiness
review를 없애거나 두 검토를 하나의 PASS로 합치는 규칙이 아닙니다. QA matrix를 계획마다 복제하지 않습니다.

구현·리뷰 기준: [swe.md S5](../review-criteria/swe.md#s5-계약-호환성), [swe.md S6](../review-criteria/swe.md#s6-보호-test), [swe.md S12](../review-criteria/swe.md#s12-동작계약을-고정하는-test)

## 11. AI-readable architecture without AI-specific layers

계획은 다음을 선호합니다.

- bounded owner와 canonical naming
- owner-local invariant와 transaction boundary
- narrow public contract와 explicit error semantics
- current caller와 persistence/runtime path
- mechanically enforced architecture and regression tests
- 큰 작업을 나눈 작고 review 가능한 phase와 single write owner

다음은 피합니다.

- diff가 작다는 이유만으로 설계 대안 고르기(phase를 작게 나누는 것은 전달 단위다)
- agent가 읽기 쉽다는 이유로 domain invariant를 중앙 god file로 이동
- 모든 동작을 Strategy/Factory/class hierarchy로 추상화
- 호출부 없는 미래 확장 layer
- 여러 child가 같은 파일이나 global plan을 소유
- 긴 transcript와 raw prompt를 durable context로 저장

구현·리뷰 기준: [swe.md S4](../review-criteria/swe.md#s4-책임-경계와-결합도), [swe.md S9](../review-criteria/swe.md#s9-가독성), [swe.md S10](../review-criteria/swe.md#s10-예측-가능성), [swe.md S11](../review-criteria/swe.md#s11-응집도와-중복-trade-off)

## 12. Checkpoint and final report

Checkpoint는 objective, branch/HEAD, changed/staged files, verification, next action, blocker만 유지합니다. 최종 보고는
Added/Updated/Deleted, 책임 변화, 실제 검증 결과, 남은 risk·gap 순서로 작성합니다.
