# Codex effort routing

[Codex adapter](./codex.md)의 `## Reasoning effort routing` 세부입니다. Parent-high 운영과 quality stop은 진입 문서가
소유합니다.

## Effort routing 세부

Reasoning routing은 Parent와 child를 분리합니다. Parent effort는 사용자가 session에서 선택하며 repository는 Parent
effort를 계산하거나 변경했다고 보고하지 않습니다. 사용자가 고른 Parent model은 multi-agent 엔진도 정합니다(catalog v2 model은 V2,
`gpt-5.6-luna` 같은 catalog v1 model은 V1). 위임은 V2 Parent에서만 되며 project hook이 로드된 세션에서는 V1 root의 spawn을 [hook guard](./codex-native-registry.md#subagent-hook-guardrail과-완료-관측)가 막습니다.

1. Pass 1은 intent, authority, impact risk, candidate shape만 정합니다.
2. Direct/deterministic work 또는 Medium child보다 직접 수행이 저렴한 work는 child-free로 유지합니다.
3. Pass 2는 current ContextPack의 source/fact/predicate evidence를 정규화하고 child 계층과 역할 변형을 판정합니다(effort는 그 역할의 pin).
4. 모든 boundedness predicate가 positive evidence로 확인되면 Medium, mandatory state/trust/concurrency/migration signal 또는
   structural deep composite가 확인되면 XHigh, 그 외 substantial work는 High입니다.

Child model은 profile이 정합니다. Admission을 통과한 bounded 읽기는 GPT-6.2 Sol, 고정 입력 추출은 GPT-6 Luna이고
([후보 표](./codex-model-profiles.md#quality-gated-model-advice)), 독립 리뷰는 GPT-6.2 Sol, 그 밖의 child는 GPT-6 Astra입니다. Child effort는 `medium | high | xhigh`이고 역할 파일이 정합니다.
각 `.codex/agents` 역할은 `model_reasoning_effort`를 pin하고 이 값이 spawn의 explicit effort보다 우선하므로, Parent는 effort
인자가 아니라 역할을 골라 effort를 정합니다. Routing은 Pass 2 계층과 impact로 역할 변형과 `profileId`를 함께 출력합니다.
`effort`는 그 역할이 pin한 값이고 spawn model은 profile의 model입니다. Candidate가 없을 때의 배정은 다음과 같습니다.

| 작업                                       | Medium    | High            | XHigh    | Impact high |
| ------------------------------------------ | --------- | --------------- | -------- | ----------- |
| 읽기·조사(`knu_explorer`·`knu_researcher`) | `_medium` | 기본 역할(high) | `_xhigh` | `_xhigh`    |

독립 리뷰는 계층과 무관하게 `knu_reviewer`(xhigh)와 `review`이고, 표의 칸은 `astra-fallback`입니다. `review`는 GPT-6.2 Sol, `astra-fallback`은 Astra입니다. 구현·디버깅·test는
child 경로가 없어 Lead가 맡습니다(`bounded-child` 요청은 spawn 없이 `lead-task-kind` gap). `_medium`·`_xhigh` 변형의 prompt·sandbox는
기본 역할과 같고 이름·설명·effort만 다르며 test가 이를 결속합니다. Keyword, path, file count, LOC, broad verification
하나만으로 계층을 올리지 않으며 같은 fact를 여러 composite category로 중복 계산하지 않습니다. Role 이름 자체는 live runtime
지원 증거가 아닙니다. 호출 시점의 역할·(역할, model) 쌍·fork는 [hook guard](./codex-native-registry.md#subagent-hook-guardrail과-완료-관측)가 검사합니다. Low와 `max/ultra`는 일반 repository child route에 사용하지 않습니다. Low 역할도 없습니다.
실패한 lane의 재시도는 한 번입니다. 결과 품질 실패는 같은 역할로 사다리 한 단 위 model(Luna → 6.2 Sol, 6.2 Sol 읽기 → Astra)에서,
근거·도구 실패와 위 단이 없는 assignment lane(6.2 Sol reviewer, Astra `astra-fallback`)은 같은 contract에서 approach만 바꿔 실행하며 연쇄 상향은 없습니다([Recovery ceiling](../request-intake/orchestration-recovery.md#recovery-ceiling)).
Role routing을 증명하지 못하면 역할을 prompt label로 가장하지 않고 single/sequential fallback을 사용합니다.

Dispatch descriptor는 contract에서 `spawnArguments`(역할, profile model, 역할 pin effort, `fork_turns: none`)를 정하고, leader가
보고하는 runtime evidence를 받지 않습니다. Host가 실제로 받은 역할·model은 호출 시점에 hook guard가 검사하고, 완료는 hook 기록을
lane 계약과 대조합니다([Native dispatch gate](../request-intake/orchestration-recovery.md#native-dispatch-gate)).

### Predicate ID 정의

Pass 2 claim의 숫자 predicate ID 정의입니다(#608). Medium은 M-01~M-15가 모두 `confirmed`이고 XHigh signal과 structural deep
composite가 없을 때이고, XHigh는 X-01~X-10이나 직접 XHigh domain predicate(`routing-policy.mjs`의
`DIRECT_XHIGH_DOMAIN_PREDICATES`) 가운데 하나라도 `confirmed`이거나 structural deep composite일 때입니다. 그 lane의
`claims[].facts`가 가리키는 fact(현재 ContextPack source에 연결됨)가 그 뜻을 보일 때만 `confirmed`입니다. Keyword·path·파일
수·LOC만으로는 `confirmed`가 아니고, 근거가 없으면 `unknown`, 반대 근거가 있으면 `rejected`입니다. 두 표의 ID는
`routing-policy.mjs`의 `MEDIUM_PREDICATES`·`XHIGH_PREDICATES`와 같고 test가 이를 묶습니다.

M 묶음(boundedness, 모두 `confirmed`여야 Medium):

| ID   | 뜻                        | `confirmed` 기준(fact가 보이는 것)                                                                  |
| ---- | ------------------------- | --------------------------------------------------------------------------------------------------- |
| M-01 | 대상 고정                 | 읽을 대상(파일·절·명령 출력)이 delivery·`sources`에 이름으로 있고 lane이 대상을 찾아 정하지 않는다  |
| M-02 | 질문 하나                 | objective가 질문·산출물 하나이고 lane이 하위 질문을 새로 만들지 않는다                              |
| M-03 | 근거 있음                 | 답의 근거 source가 지금 판에 있고 읽혔다                                                            |
| M-04 | 해석·설계 선택 없음       | 원문 값·대응을 옮기면 답이 되고 새 설계·정책 선택이 남지 않는다                                     |
| M-05 | 관측 가능한 완료 기준     | acceptance가 결과 항목과 근거 줄로 셀 수 있게 적혀 있다                                             |
| M-06 | 독립 확인                 | Parent나 reviewer가 같은 원문으로 결과를 대조할 방법이 있다(`verifies`에 `independentCheck`)        |
| M-07 | 쓰기 없음                 | 쓰기 범위가 없고 실행이 저장소·운영 상태를 바꾸지 않는다                                            |
| M-08 | 외부 근거 불필요          | 근거가 모두 저장소 안이다(외부 provider·최신 웹·dependency 조회 없음)                               |
| M-09 | 다른 lane 독립            | 입력이 delivery 안에 완결되고 선행 child 결과나 다른 owner 결정을 기다리지 않는다                   |
| M-10 | contract·persistence 불변 | 질문이 API·공개 contract·persistence 변경이나 그 판정을 다루지 않는다                               |
| M-11 | 동시성 추론 없음          | 답이 순차 흐름·정적 값만 다루고 동시성·transaction 추론이 없다                                      |
| M-12 | trust 판정 없음           | 질문이 인증·인가·trust boundary 판정을 다루지 않는다                                                |
| M-13 | 이행 판정 없음            | 질문이 schema·data migration·backfill·혼합 판 호환 판정을 다루지 않는다                             |
| M-14 | 한 단계 완료              | delivery 입력만으로 한 단계에 끝난다(반복 탐색·순차 하위 단계 없음)                                 |
| M-15 | 범위 밖은 반환            | 범위 밖 근거가 필요하면 확장하지 않고 gap으로 Parent에 돌려준다는 stop·handoff 조건이 packet에 있다 |

X 묶음(mandatory signal, 하나라도 `confirmed`면 XHigh):

| ID   | 뜻(분류)                                    | `confirmed` 기준(fact가 보이는 것)                                                   |
| ---- | ------------------------------------------- | ------------------------------------------------------------------------------------ |
| X-01 | 지속 상태 전이(state)                       | 답이 저장된 상태의 전이 규칙·갱신 순서 정합을 판정해야 한다                          |
| X-02 | 동시성·경합(concurrency)                    | 답이 동시 실행·경합(lock, transaction isolation, 중복 재시도)의 결과를 판정해야 한다 |
| X-03 | schema·data 이행(migration)                 | 답이 schema 변경, data migration·backfill과 그 되돌림 순서를 판정해야 한다           |
| X-04 | 인증·인가 경계(trust)                       | 답이 인증·인가·session·권한 판정 경계를 판정해야 한다                                |
| X-05 | 비밀값·민감 정보(trust)                     | 답이 credential·비밀값·개인정보의 생성·저장·노출·폐기를 판정해야 한다                |
| X-06 | 되돌릴 수 없는 effect(state)                | 답이 외부 전송·삭제·결제처럼 되돌릴 수 없는 effect와 commit 순서를 판정해야 한다     |
| X-07 | 여러 구성 요소 lifecycle(state·concurrency) | 답이 여러 process·service·job에 걸친 lifecycle·순서·일관성을 판정해야 한다           |
| X-08 | 혼합 판 rollout(migration)                  | 답이 배포 중 옛 판과 새 판이 함께 도는 호환(rollout·flag 전환)을 판정해야 한다       |
| X-09 | cache·복제 일관성(state)                    | 답이 cache·replica·projection의 stale·일관성을 판정해야 한다                         |
| X-10 | 정책 집행·남용 방지(trust)                  | 답이 rate limit·abuse 방지·보안 정책 집행의 우회 가능성을 판정해야 한다              |

직접 XHigh domain predicate(`BE-01-concurrency-transaction` 등)는 이름이 뜻을 담고 domain에 묶입니다. X는 domain을 가리지
않는 같은 뜻이고 둘을 함께 claim할 수 있습니다.
