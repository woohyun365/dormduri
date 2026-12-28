# QA workflow

인수 기준·독립성·증거 packet은 host 공통입니다. Codex의 독립 QA(`knu_reviewer`, `review` profile)는
[Codex adapter](./adapters/codex.md)와 [채택 결정](./agentic-architecture-decisions.md)이 소유하며,
Claude reviewer의 독립 검토로 그 requirement를 충족했다고 주장하지 않습니다. 반대로 Claude Code의 native
read-only 여부는 [Claude adapter](./adapters/claude-code.md)의 실제 permission/tool 관측이 필요합니다.

QA는 구현 역할이 아니라 완료 기준을 만들고, 변경의 안전성과 결과의 충족 여부를 검증하는 역할입니다.
사용자가 구현이나 테스트 보강까지 명시한 경우에만 제품 코드를 수정합니다.

공통 source priority, 사실·추론 구분과 handoff schema는 [Agent execution contract](./agent-execution-contract.md)를
따릅니다. 정책이 모호하거나 충돌하면 구현 결함과 구분해 정책 결정이 필요한 항목으로 보고합니다.

## Three verification questions

1. **Acceptance derivation**: 완료라고 판단하려면 무엇을 충족해야 하는가?
2. **Code review**: 이 변경을 머지해도 회귀·배선·계약 위험이 없는가?
3. **Acceptance verification**: 구현 결과가 정의한 조건을 실제로 만족하는가?

세 질문은 서로 대체하지 않습니다. 코드가 깔끔해도 요구사항을 만족하지 못할 수 있고, 테스트가 통과해도 잘못된
mock이나 assertion으로 false positive가 생길 수 있습니다.

## Review evidence

- finding은 심각도 순으로 문제 위치, 영향, 재현되는 사용자·시나리오를 적습니다.
- 테스트는 mock 정확성, false positive 가능성, 실제 계약을 보호하는 assertion인지 확인합니다.
- finding이 없으면 잔여 위험과 검증하지 못한 범위를 명시합니다.

## Execution evidence

위임·실행 결과를 기록할 때 다음을 지킵니다. 기록 형식과 저장 위치는 공통
[배치 규칙](../../../.artifacts/README.md#배치-규칙) 안에서 host adapter가 정합니다.

- 성공·실패·blocked를 같은 형식으로 남깁니다. 요청한 값·실제 값·관측 값이 어긋나면 그대로 두고 성공으로 바꾸지 않습니다.
- 성공은 acceptance, 필수 독립 QA와 기록된 모든 검사가 PASS일 때만 기록합니다.
- 관측하지 않은 값은 null로 둡니다. 시간·비용·재작업 횟수를 0으로 채우지 않습니다.
- 실행 전 거절·미지원은 실행하지 않은 gap이지 품질 실패가 아닙니다. 의도적으로 주입한 실패와 실제 실패를 구분하고,
  첫 시도 통과율 같은 집계는 실제 실행만으로 계산해 거절·주입 실패와 따로 셉니다.
- 확인된 사실과 원인 가설을 나눕니다. 원인이 확정되지 않으면 unknown이며 추론 실패로 단정하지 않습니다.
- 원문 prompt·transcript·환경 변수·credential·개인 정보는 넣지 않고 참조 ID로 연결합니다. 참조 ID에도 비밀을 넣지 않습니다.
- 기록 실패는 gap으로 보고하며 실행 권한이나 PASS를 만들지 않습니다.

## Independent review disposition

기존 [계획 readiness review](./plan-authoring/README.md#implementation-readiness-review)는 구현 전의 검토입니다.
변경 후 acceptance 검증은 별도로 판단합니다. 다음과 같은 **의미 있는 변경/근거**가 있으면 merge 전에 독립 검토의
결과와 남은 gap을 기록합니다.

- trust/authorization 경계, transaction/concurrency 불변 조건, schema/data migration
- 여러 surface의 public contract 또는 CI/security gate
- 테스트와 구현이 같은 잘못된 가정을 공유할 수 있다는 구체적 evidence

이 검토는 local 검사가 통과한 commit을 push해 draft PR을 연 뒤 그 head에서 hosted CI와 함께 받고, 결과(PASS 또는 BLOCKED·남은 gap과 그
근거)를 PR에 기록합니다. 검토 뒤 source가 바뀌면 아래 delta re-review(읽는 범위는 [리뷰 회차](#리뷰-회차)의 2회차 규칙)를 따르며, PASS 뒤
기계적 수정만 [PASS 뒤 처분](#pass-뒤-처분)으로 닫습니다. Push하고 PR을 여는 순서는 [PR과 merge](../github/branch-and-pr-strategy.md#pr과-merge),
push 횟수는 [Remote push budget](../github/branch-and-pr-strategy.md#remote-push-budget)을 따릅니다.

단순 경로명, diff 크기, commit 수, AI 사용 여부만으로 추가 reviewer를 요구하지 않습니다. 오탈자·포맷 변경이나 위 신호
없이 이미 검증 가능한 bounded 변경은 direct path로 targeted checks를 실행하고 `not-needed: 이유`를 남길 수 있습니다.
QA 절차 자체의 누락이 검증을 잘못 PASS시키는 변경은 단순 Markdown 오탈자가 아니므로 의미를 검토합니다.

| 검증 방식                | 증거와 한계                                                                                       |
| ------------------------ | ------------------------------------------------------------------------------------------------- |
| Self-review              | 구현 맥락을 가진 agent의 재검토; 역할 이름만 바꿔도 독립 검토는 아님                              |
| Context-isolated review  | 대화 이력을 상속하지 않는 새 reviewer context 또는 동등한 fresh-session handoff; 같은 모델도 가능 |
| Deterministic checks     | 실제 실행한 test/typecheck/CI 결과; reviewer의 문장으로 대체할 수 없음                            |
| Human / release approval | 해당 권한을 가진 owner의 결정; QA PASS가 대신하지 않음                                            |

독립성은 context 분리이지 정답 보장이 아닙니다. 실제 지원되는 launch 방식과 전달 입력을 기록하고, 숨겨진 runtime
attestation을 추측하지 않습니다. 현재 host adapter가 지원하는 fresh-context 경로를 사용하되 prompt에
builder transcript를 다시 붙이지 않습니다. **Codex native 예시로만**, 지원되는 surface의 `fork_turns: none`을 사용할 수 있습니다.
다른 host에 그 인자를 강제하지 않습니다. 필요한 독립 surface가 없으면 안전한 로컬 검증은 계속하고 `BLOCKED`/review gap을
남깁니다. 다른 독립 검토를 확보하기 전에는 merge-ready로 표현하지 않습니다. Model-mediated 절차는 권한 강제 장치가 아닙니다.

## Review criteria와 회차

독립 리뷰가 무엇을 기준으로 몇 회차에 판정하는지의 공통 규칙입니다. 변경 유형별 기준 항목은
[Review criteria](./review-criteria/README.md)가 소유하고, host adapter는 이 규칙을 자기 reviewer 실행에 연결합니다.

### Severity

| Severity   | 정의                                                                                                                                           |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `critical` | merge하면 보안·권한·데이터·production에 되돌리기 어려운 피해가 생김                                                                            |
| `high`     | 핵심 acceptance 미충족, 검증 gate 전체를 무력화하는 우회, public contract 파손                                                                 |
| `medium`   | 재현되는 결함이나 근거 결함으로 완료 판정이 틀릴 수 있음: 문서와 동작 불일치, 일부 경로의 조용한 통과, 보호 test·대조군 누락, 증거를 넘는 주장 |
| `low`      | 동작과 판정을 바꾸지 않는 개선: 표현, 일관성, 작은 중복, 비차단 risk 기록                                                                      |

- `critical`·`high`·`medium`이 **blocking**이며 PASS를 막습니다(공통 result validator). `low`만 남으면 PASS할 수 있습니다.
- 모든 finding에 기본 severity(`baseSeverity`)를 적습니다. 기준 항목이 있으면 그 항목의 값(기준 문서 값이 우선), 없으면 낮추기 전에
  본 등급입니다. 항목에 `등급 조건` 줄이 있으면 그 조건에 맞는 등급으로 매기고, 기본보다 높게 매기면 finding에 이유를 적습니다.
- 기본 severity보다 낮게 매기면 낮춤 근거(`downgrade`: 종류 `kind`, 이유 한 문장 `reason`, 위치 `location`)를 적습니다. 받는 종류는
  셋입니다: `no-behavior-change`(동작·판정·결과가 바뀌지 않음을 위치나 실행으로 보임), `covered-elsewhere`(이미 있는 다른 검사나
  방어가 막는 위치를 댐), `wording-only`(사람이 읽는 표현·주석만 어긋남). "초안이라서", "계획이 정해서", "나중에 고칠 예정이라서"만으로는
  낮추지 않습니다. 근거가 없거나 셋 밖이어도 결과를 버리지 않고, PASS면 Parent가 [확정](#pass-확정)합니다.
- Finding은 위치·재현·근거·영향을 먼저 쓰고 기본 severity, 낮춤 근거, severity 순서로 씁니다. Severity가 마지막입니다.
- 변경 전부터 있던 결함은 severity가 아니라 처분 값 `pre-existing`으로 기록합니다.

### Gate

위 [Independent review disposition](#independent-review-disposition)의 trigger를 충족한 변경은 **재현된 blocking finding 0과
acceptance coverage gap 0**이 merge 조건입니다. 보고된 blocking finding은 고쳐서 다음 회차에서 해소를 확인하거나, Parent가 재현되지
않음을 확인한 `path:line`이나 재현 출력을 근거로 기록하고 기각합니다. Host adapter는 이보다 엄격한 규칙을 둘 수 있습니다. Trigger가
없는 변경은 기존 `not-needed: 이유` 규칙을 따릅니다.

### 리뷰 회차

회차는 reviewer 실행 수가 아니라 같은 subject의 한 snapshot에 대한 리뷰 한 번입니다. 수정 뒤 새 snapshot을 리뷰하면 다음
회차입니다. Subject는 리뷰 대상 변경(같은 PR 또는 계획)이며, 고치려고 task를 새로 만들어도 같은 변경이면 같은 subject입니다.

- **1회차**는 넓게 봅니다. 확신이 낮은 blocking 후보도 근거와 함께 보고합니다. 기본 severity가 `low`인 결함은 중요한
  순서로 5건까지, `low`로 낮춘 결함은 모두 보고합니다.
  Trigger를 충족한 변경의 1회차는 같은 snapshot에 reviewer 여러 명을 둡니다. 구성(같은 범위 여러 명 또는 기준 항목 분담)과
  지원 범위는 host adapter가 정하며, 다중 reviewer를 지원하지 않는 host는 단일 reviewer로 리뷰하고 그 사실을 PR에 적습니다.
- **2회차부터**는 단일 독립 reviewer가 delta만 읽고 blocking finding과 `low`로 낮춘 결함을 보고합니다. 입력은 직전 회차의 blocking·미해소
  finding 목록, 직전 회차 snapshot 뒤의 수정 diff, 수정이 닿은 절·함수이고, reviewer는 그 finding의 해소 여부와 그 범위의 새
  blocking을 보고합니다. `low`로 낮춘 결함은 결함마다 finding 하나를 한 줄로 쓰고, 그 밖의 `low`는 결과
  `otherLowCount`에 개수만 적습니다. 수정이 직전 subject paths 밖 파일을 고치거나 새 파일을 만들었거나, 변경이
  [Independent review disposition](#independent-review-disposition)의 trigger를 충족하면 전 범위를 다시 읽습니다. Trigger
  충족은 Parent가 정해 회차 기록에 적고, diff 크기로는 정하지 않습니다. 결정적 검사는 1회차에 모두 돌고, 2회차부터는 이번
  고침이 닿는 것만 다시 돕니다(다음 항목). 같은 기계에서 무거운 결정적 검사(전체 suite 등)는 한 번에 한 판 돌립니다. 우선순위를
  낮춘 실행(macOS `taskpolicy -b`)은 세션 Owner가 고를 때만 쓰고, 그때 시간 상한은 2400초입니다. Pre-PR CI lane preflight 표가 `repoPolicy`·`agentWorkflow` 행을 고른 PR에서
  선택기 대상 suite는 매 회차 run plan의 local 목록만 돌리고, 나머지 대상 test는 증거 공백 행(runner evidence `gaps[]`, 받는 곳
  `ci`·`post-run`·`post-merge`·`none`)으로 남깁니다. 닫힌 미영향 test(agent workflow suite의 PR CI가 base index의 닫힌 trace로 빼는 test, run
  plan `closedUnaffected`)는 공백 행이 아닙니다. 두 행이 모두 꺼진 PR은 대상 suite도 run plan도 돌지 않습니다(대상 suite와 run plan은 host
  knu-review skill "Dispatch 전 단계" Runner 환경, KNU는 policy test 두 suite). Agent 표면을 바꾸지 않은 PR의 run plan은 local 목록이
  바뀐 test와 `--add` test뿐이고, 그 PR의 CI가 도는 대상 suite마다 받는 곳 `ci` 공백 행이 하나입니다. 회차 diff가 문서(`.md`)뿐이면(새·지운
  `.md` 없음, 그 문서를 글자로 가진 `scripts/` 파일 없음) 다시 돌 검사 가운데 앞 회차에 오래 걸린 code 검사 record는 앞 결과로
  리뷰를 먼저 보내고, 리뷰 중 다시 돌려 정산 전에 결과 단위로 대조합니다(Claude `review-run`만, [`/knu-review`](../../../.claude/skills/knu-review/SKILL.md)). 문서 검사·같은 유형 검색·evidence
  재현은 매 회차 다시 돕니다. 직전 회차 결과는 리뷰 입력으로 함께 줍니다.
- **2회차부터 다시 도는 검사**는 이번 고침이 닿는 것입니다. 직전 회차 head부터의 변경이 닿는 CI target은
  `evidence-selector ci-targets --base <직전 회차 head>`로 봅니다(host knu-review skill "Dispatch 전 단계" Runner 환경).
  - 매 회차 도는 것: 이번 고침의 RED와 회귀 전후, 바뀐 문서의 결정적 검사, 같은 유형 검색, 바뀐 경로의 formatting, 바뀐 project의
    lint·typecheck와 그 test, run plan의 local 목록, CI가 돌지 않는 검사(mutation, evidence 재현 등).
  - 돌지 않는 것: 직전 회차에 통과했고 그 뒤 변경이 닿지 않는 검사. 받는 곳 `ci` 공백 행에 "직전 회차에 통과, 그 뒤 변경이 닿지
    않음"을 적습니다(더 앞 회차에 통과하고 계속 닿지 않았으면 통과한 회차를 적음). 앞 회차 결과를 이번 회차 결과처럼 적지 않습니다.
  - 넓히는 것: lockfile, 공유 계약, `package.json`이 바뀌면 1회차 범위를 다시 돕니다. 인증, DB migration, 배포 설정이 바뀌면
    [관련 통합 test](../github/branch-and-pr-strategy.md#pre-pr-ci-lane-preflight)를 다시 돕니다.
- 모든 회차에서 finding 0건은 정상 결과입니다. 채우려고 finding을 만들지 않습니다.
- 여러 reviewer 중 한 명만 낸 blocking finding은 다수결로 버리지 않습니다. Parent가 재현해 반영하거나, 위 [Gate](#gate)대로
  근거를 기록하고 기각합니다. 한 명만 낸 비차단 finding은 처분 기록에 남깁니다.
- Parent는 회차마다 reviewer result와 finding별 재현·처분(adjudication)을 계획 증거 위치에 남기고, PR에는 회차 수·최종 verdict·
  처분 요약을 기록합니다.
- **같은 subject의 연속 non-PASS 회차가 3회에 이르면 quality stop**입니다. PASS가 나오면 다시 셉니다. 무인 계속을 멈추고
  Owner에게 다음 행동을 묻습니다. 이 상한은
  [maker-checker 기본 2회](./orchestration.md#pattern-selector)의 독립 리뷰 예외입니다. Quality stop에 이르거나 같은 뿌리의
  previously-missed blocking이 2회 이어졌다고 Parent가 판단하면 Owner에게 묻기 전에 원인 기록을 씁니다. 원인 기록은
  `review-stop-analysis.mjs`가 그 subject의 처분 기록에서 만든 표 파일(`review-stop-analysis/v1`: 회차별 verdict·blocking
  finding의 origin·위치·미판정 `raised` 수와 연속 non-PASS·previously-missed 연속·같은 위치 신호)에 Parent가 세 칸(뿌리
  `root`, 보장 수단 `guarantee`, 선택지 `options`와 권장 `recommended`)을 채운 것입니다. 선택지에는 보장 수단
  바꾸기(`change-guarantee`)와 범위 빼기(`drop-scope`)를 반드시 넣습니다. 사례 고침(`fix-case`)을 권장하려면 그 유형이 닫혀
  있음(집합의 원소를 모두 적고 각각의 관측 수단을 보임)을 `closure`에 적습니다. "더 없을 것"이라는 서술은 근거가 아닙니다.
  4회차부터 두 host 리뷰 등록은 직전 세 회차가 quality stop이면 세 칸을 채운 표 파일(`--stop-analysis`)이 있어야 등록하고,
  판정 입력과 거부 사유는 host adapter가 정합니다. "같은 뿌리 2회" 발동은 Parent 판단이고 등록이 강제하지 않습니다.

### PASS 확정

PASS 결과에 아래 줄이 있으면 Parent가 줄마다 처분해 확정한 뒤에만 그 PASS를 씁니다.

- 기본 severity가 `medium` 이상인데 `low`로 낸 finding. 낮춤 근거가 있어도 확정합니다.
- 기본 severity를 알 수 없는 `low` finding: `criteriaItem`이 기준 문서에 없는 값이거나, 항목이 없는데 `baseSeverity`도 없거나 네 등급
  밖입니다. 항목이 없고 `baseSeverity`를 `low`로 적은 finding은 확정하지 않습니다(한계. Claude 정산 출력 `lowWithoutCriterion`이 그 수).
- Severity가 `low`가 아닌 finding(`medium` 이상, 네 등급 밖, 값 없음). PASS에는 `low`만 남으므로 기본 severity와 관계없이 확정합니다.
- 미판정 줄 가운데 `boundary`가 `outside-scope`가 아닌 줄.

Parent가 severity를 `medium` 이상으로 올리거나 미판정 줄을 `raised`로 두면 그 PASS는 쓰지 못하고, 고친 뒤 다음 회차로 갑니다. 올린
PASS를 나중에 확정으로 되돌리지 않습니다. 1회차 그룹에서 확정 전이거나 올린 줄이 있는 PASS가 하나라도 있으면 다른 구성원의 PASS도 쓰지 않습니다. 받는
처분과 결정적 검사는 [처분 기록](./review-criteria/README.md#처분-기록)이, 정산 순서는 host adapter가 정합니다.

### PASS 뒤 처분

기본은 PASS한 snapshot을 그대로 merge하는 것입니다. 남은 `low`는 다음 처분 값 중 하나로 기록합니다.

| 처분               | 뜻                                                                                    |
| ------------------ | ------------------------------------------------------------------------------------- |
| `fixed-mechanical` | 같은 PR에서 아래 기계적 수정으로 고침                                                 |
| `deferred`         | 후속 작업으로 넘김(위치를 적음)                                                       |
| `rejected`         | 재현되지 않거나 기준과 맞지 않아 기각(확인한 `path:line`이나 재현 출력을 근거로 적음) |
| `pre-existing`     | 변경 전부터 있던 결함(필요하면 후속 작업)                                             |

**기계적 수정**은 실행 의미가 바뀌지 않는 수정입니다. 예: 오탈자, link·anchor, 표 정렬, 인용 줄 번호, 포맷. 그 변경을
판정하는 결정적 검사(문서 graph, format, test 등)가 통과하고 Parent가 diff와 검사 출력을 기록하면 재리뷰 없이 닫습니다. 판정할
검사가 없으면 기계적 수정으로 닫지 않습니다. 동작·조건·수치·규칙·test assertion·인용 근거가 바뀌는 수정은 의미 수정이며
다음 회차의 독립 리뷰를 받습니다.

### 계획 readiness 리뷰

계획 개정의 리뷰 여부와 입력 범위는 [계획 리뷰 등급](./session-continuity.md#계획-초안-staging과-promote)이 정합니다.
리뷰를 받는 등급(P2·P3)과 [계획 readiness review](./plan-authoring/README.md#implementation-readiness-review)에도 위
severity·gate·회차·처분 규칙을 적용합니다. 1회차 다중 reviewer는 적용하지 않고 단일 reviewer로 리뷰합니다. Readiness
PASS는 구현 뒤 QA PASS를 대신하지 않습니다.

## Reviewer와 runner의 책임

새 역할 설정을 일괄 설치하지 않고 [현재 orchestration 역할](./orchestration.md)을 재사용합니다.
공통 책임을 현재 host의 실제 역할·tool permission에 연결하며, Codex의 TOML이나 role ID를 다른 host의 전제로 삼지 않습니다.

| 책임                                               | 수행 주체                                          | 제한                                                                     |
| -------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------ |
| acceptance·negative case 도출, diff review         | context-isolated 독립 검토자                       | current requirement/source를 읽고 findings·snapshot·gap 반환; read-only  |
| test 작성·실행, cache/build/DB/browser 산출물 생성 | 권한 있는 parent 또는 별도 범위의 구현·검증 runner | 명시된 runner/write owner, 허용된 환경·출력 경로만 사용                  |
| 결과 통합·의견 차이 해결                           | parent                                             | current evidence와 scope로 판단; human/release authority를 대신하지 않음 |

Read-only 검토가 모든 test 실행을 허용하는 것은 아닙니다. cache, service, fixture DB나 screenshot을 만드는 명령은
side effect를 확인한 authorized runner에게 넘깁니다. Reviewer는 재현·테스트를 제안할 수 있지만 구현 checkout을 조용히
수정하지 않습니다. 회귀 테스트 추가가 필요하면 write ownership을 별도로 정하고 같은 파일에 두 writer를 두지 않습니다.
Role 파일/이름은 tool permission을 넓히지 않습니다. Codex에서 `knu_reviewer`를 사용하는 mapping은
[Codex delegation](./adapters/codex-delegation.md)을 확인하고, 다른 host는 [해당 adapter](./adapters/README.md)를 따릅니다.

## Portable QA packet

아래가 공통 QA 입력/결과의 단일 owner입니다. 실행 계약·plan·PR은 이곳을 참조하며 양식을 복제하지 않습니다.
필요한 포인터와 범위를 제공하되 raw transcript, secret, 불필요한 ignored memory는 넘기지 않습니다.
Codex↔Claude checker handoff의 방향·transport·finding 판정 경계는
[Cross-model handoff](./adapters/cross-model-handoff.md)가 이 packet을 재사용해 설명합니다.

같은 host의 context-isolated reviewer도 `same-host-independent-review` 방향으로 이 packet을 그대로 사용합니다. Host가
같다는 이유로 reviewer/builder 분리, fresh context, current snapshot, read-only scope와 acceptance coverage를 줄이지
않습니다. Reviewer의 `complete + FAIL`은 검토 작업이 정상 종료되어 finding을 반환했다는 뜻이지 builder 결과의 PASS가
아닙니다. `partial`·`denied`·`timed-out`·`cancelled` 또는 `BLOCKED`는 완료된 독립 QA로 승격하지 않습니다. Parent가
현재 source에서 finding을 재현·판정하고 builder 완료 여부를 결정합니다. Reviewer task 자체에 다시 독립 reviewer를
요구해 재귀시키지 않으며, 이 예외는 builder의 필수 QA를 생략하는 경로가 아닙니다.

```text
Input
  outcome / nonScope
  requirementSources[] / policy-publicContractSources[] / relevantOwners[]
  snapshot: baseSHA / headSHA / dirtyDiffDigest(if any) / untrackedInputDigests(if any)
  allowedReadPaths[] / doNotTouch[]
  environment / prerequisites / commands / runnerOwner
  permittedReadsAndTests / forbiddenMutations / permittedOutputPaths
  knownGaps / sanitizedEvidenceLinks[]

Result
  reviewedSnapshot / contextIsolationMethod
  acceptanceCoverage[]: criterion -> evidence or gap
  findings[]: path:line / reproduction / evidence / impact / criteriaItem(optional) / baseSeverity
    / downgrade(when lowered): kind, reason, location / severity / sameTypeLocations[](optional, path:line)
  unjudgedBehaviors[](optional, does not block PASS): behavior / reason / boundary(outside-scope | criteria-undecided)
  otherLowCount(optional, round 2 and later)
  commandsActuallyRun[]: runner / exit / observedResult / environment
  notRun[] / knownGaps[] / confidence
  verdict: PASS | FAIL | BLOCKED (scope and reason)
  nextAction / integrationOwner
```

Reviewer는 요구가 말하지 않은 동작을 intent·결정 기록과 합리적 사용자 기대로 판정하고, 판정하지 않고 둔 동작은
`unjudgedBehaviors`에 줄마다 이유와 분류(`boundary`)를 적습니다. `outside-scope`는 요청·기준 밖이고 `criteria-undecided`는 기준에
닿지만 판정하지 못한 것이며, 값이 없거나 둘 밖이면 `criteria-undecided`로 다룹니다. 계획·결속 표·code가 서로 어긋나는 사실은 미판정
줄이 아니라 finding으로 내고, runner evidence `gaps[]`에 받는 곳이 적힌 확인은 미판정 줄로 다시 쓰지 않습니다. 같은 유형의 결함이 다른 위치에도 있으면 그 finding의 `sameTypeLocations`에
`path:line`으로 적습니다. 두 필드는 선택이고 `unjudgedBehaviors`는 coverage gap·`knownGaps`와 달리 PASS를 막지 않으며, Parent가
정산 때 줄마다 처분합니다([PASS 확정](#pass-확정), 값은 [처분 기록](./review-criteria/README.md#처분-기록)). 미판정 줄을 처분할 때는 그 줄의 주장과 같은 원천(같은
명령 출력·같은 기록)을 쓰는 주장과 같은 문단의 주장을 한 번에 대조합니다. `raised`가 하나라도 있으면 그 문단 전체를 다시 대조한
뒤 다음 회차를 요청합니다. 대조한 주장과 결과는 처분 근거 log에 남깁니다. Reviewer가 읽을 intent·결정 기록·정책 문서·변경 등급 기록은
[리뷰어 입력](./review-criteria/README.md#리뷰어-입력)이 고릅니다.

1. 요구사항·현재 policy/public contract와 전체 in-scope source/diff를 먼저 제공해 reviewer가 acceptance를 도출하게 합니다.
   구현자의 solution rationale이나 self-PASS를 정답으로 주지 않습니다. 필요하면 요구사항을 재조사하고 policy OQ를 분리합니다.
2. 그 다음 실제 테스트 결과·known findings와 비교합니다. 중요한 실패·제약을 숨기지 않으며, 초기 verdict를 맞추도록 유도하지
   않습니다. Synthetic 평가의 예상 답은 reviewer packet 밖에 두지만 실제 변경의 알려진 결함을 은폐하는 방법으로 쓰지 않습니다.
3. SHA는 checkout과 실제 비교합니다. Dirty 변경이 있으면 base/head뿐 아니라 scoped diff, untracked 입력과 관련 guide/requirement의
   digest도 묶습니다. 같은 HEAD여도 파일이 변하면 같은 snapshot이 아닙니다. Digest는 내용 식별이지 runtime 권한 증명은 아닙니다.
4. Parent는 결과를 재현 가능한 증거와 대조합니다. Reviewer가 실행했다고 말한 것만으로 test PASS를 기록하지 않습니다.
   허용된 reader가 결과를 확인할 수 있도록 필요한 command/output 포인터를 제공하고, 실행하지 않은 검증은 그대로 남깁니다.

최종 fan-in은 **criterion → source/test → gap** 순서로 대조합니다. Child completed, self-PASS, 한 테스트 성공이나
테스트 개수는 전체 acceptance coverage가 아닙니다. 각 required criterion에 현재 snapshot의 근거가 있어야 하며, 중요한
누락·상충 finding·필수 미실행 검증은 gap으로 남겨 완료를 막습니다. 단순 구조/문구 검사로 semantic evidence의 진실성을
보장하지 않습니다. Future 관측처럼 현재 acceptance 밖인 항목은 분리해 handoff하고, 작은 direct 작업에 무조건 독립 child를
추가하지 않습니다. 재조회/재현과 불필요한 primary 중복의 구분은 [orchestration](./orchestration.md#primary-작업과-증거-재사용)을
따르며 필수 reviewer를 Parent self-review로 대체하지 않습니다.

Source/contract 또는 acceptance에 영향을 주는 요구사항·guide가 바뀌면 이전 리뷰는 해당 snapshot의 historical evidence입니다.
바뀐 가정과 영향 범위를 packet에 밝힌 delta re-review와 관련 regression을 수행한 후 새 snapshot을 기록합니다. Delta re-review는
[리뷰 회차](#리뷰-회차)의 다음 회차이므로 reviewer는 그 2회차 범위(delta와 전 범위로 돌아가는 조건)를 읽고 2회차 보고 범위대로
보고합니다. 무관한 metadata 수정으로
전체 suite를 자동 재실행하지 않지만, 기존 PASS를 새 코드의 PASS로 옮기지 않습니다. PASS 뒤 기계적 수정만
[PASS 뒤 처분](#pass-뒤-처분)으로 닫습니다.

의견이 다르면 parent가 현재 정책·source·재현 결과로 adjudication을 남깁니다. 해결되지 않은 중요한 정책 결정은 owner OQ,
필수 검증 부재는 BLOCKED, 재현된 결함은 FAIL입니다. 같은 rubric의 maker-checker 재검토는
[기존 bounded 반복 기준](./orchestration.md#pattern-selector)을 따르되 독립 리뷰의 회차 상한은 [리뷰 회차](#리뷰-회차)를 따르고,
해결되지 않으면 무한 reviewer/retry 대신 gap을 보고합니다.

계획 진행용 packet/result는 그 계획 단위의 `work/`(`.plans/<umbrella Plan ID>/<bounded Plan ID>/work/`)에 두고 script는
`resolveArtifactPath()`로 `.artifacts/tools/`에 씁니다([위치 모델](./workspace-layout.md#위치-모델), 이행 중 옛 모양 계획은
[이행](./workspace-layout.md#이행)). 다른 clone에 필요한 최종 근거는
PR/test/CI와 기존 Issue/owner docs로 연결합니다. 제품 디자인의 취향·reference fidelity 판정은 이 공통 양식에 필요한 별도
입력을 더하는 것이며, 기술 QA PASS가 사람의 시각적 방향 승인을 의미하지 않습니다.

## Verification strategy

위험과 변경 범위에 맞는 가장 작은 검증부터 실행합니다.

1. 변경 동작을 직접 보호하는 targeted test
2. 변경 파일 lint와 typecheck
3. 영향 범위 build 또는 integration test
4. 사용자 흐름에 필요한 Storybook, e2e, manual smoke

필요한 환경이나 권한이 없어 판정할 수 없을 때만 `BLOCKED`로 둡니다. 현재 단계에서 충분한 근거가 있으면
`PASS` 또는 `FAIL`을 판정하고, 더 큰 환경에서 확인할 항목은 별도 검증 공백으로 남깁니다.

`PASS`는 명시한 scope의 필요한 acceptance evidence가 충분할 때만 사용합니다. Finding이 없지만 필수 runner/reviewer 증거가
빠졌다면 PASS가 아닙니다. 이미 재현한 결함이 있으면 전체 실행이 불가능해도 그 결함은 FAIL로 보고하고 별도 blocked check를
병기합니다. Future production 관측처럼 current acceptance 밖의 항목은 [scoped Done](./development-lifecycle.md#scoped-done과-portable-evidence)에
따라 후속 handoff로 남깁니다. 모든 타입의 evidence gap이 현재 완료를 막는 것은 아닙니다.

Runner가 고른 검사만 local로 돌리고 나머지를 증거 공백 행(runner evidence `gaps[]`)으로 남긴 회차는, local 범위 증거가 충분하고
남은 공백 행이 모두 받는 곳 `ci`·`post-run`이면 판정이 `범위 PASS + CI 대기`이고, `post-merge` 행이 있고 `none` 행이 없으면
`범위 PASS + merge 뒤 확인`, `none` 행이 있으면 `범위 PASS + 공백`입니다.
수락 전 확인은 `ci` 행이면 같은 commit sha의 CI green, `post-run` 행이면 그 test의 background local 결과(merge 전 통과)입니다.
닫힌 미영향 test는 공백 행이 아니어서 이 판정에 들지 않고 수락 전 확인도 없습니다. 그 제외는 base index의 닫힌 읽기 trace에 근거한
관측 닫힘(`deterministic-static`)이고, 안전망은 `dev` push 전체 실행의 놓침 보고입니다
([Monorepo CI](../../architecture/platform/monorepo-ci.md#job-graph)).
merge는 그 확인 뒤이고([branch 전략 PR과 merge](../github/branch-and-pr-strategy.md#pr과-merge) 7), 확인이 실패하면 다음 회차
입력입니다. 선택은 관측 공간이 열린 최적화라 검사를 뺀 사실 자체로 정확성을 주장하지 않고, 이 수락 전 확인이 정확성을 지킵니다.

받는 곳 `post-merge`는 merge한 뒤에만 관측할 수 있는 확인입니다(예: 새 세션이 읽는 설정, `dev` push에서만 도는 job). 수락과 merge는
이 확인을 기다리지 않고, 함께 있는 `ci`·`post-run` 행은 merge 전에 닫습니다. 확인은 그 PR을 merge한 writer가 하고, 새 세션이 필요하면
그 checkout의 merge 뒤 첫 세션이 합니다. 결과는 그 PR 계획 증거의 `post-merge/` log와 merge 뒤 상태 정정 줄에 남기고, 실패하면 그
사실을 같은 자리에 적고 후속 수정으로 넘깁니다. 정해진 주체가 merge 뒤 실행해 관측할 수 없는 확인은 `none`입니다.

## Output

1. findings 또는 acceptance 결과
2. 사용한 근거와 검증 명령
3. 변경·브랜치 범위
4. 잔여 위험과 검증 공백

검증 결과를 별도 파일로 남기는 것은 장기 추적 가치가 있거나 사용자가 요청한 경우로 제한합니다.
