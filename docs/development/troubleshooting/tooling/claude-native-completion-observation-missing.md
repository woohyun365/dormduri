# 트러블슈팅: Claude native task 완료 시 `no-completion-observation`

**상태**: Current
**마지막 검증 환경**: Claude Code CLI 2.1.283(정산 거부)·2.1.286(hand-back 뒤 알림)·2.1.289(child transcript 64 MiB 한도는 fixture test로만 확인, live 확인은 merge 뒤 새 세션), 일반 `claude --permission-mode auto`, 비동기 Agent 완료
**현재 owner**: [Claude Code adapter](../../agent-workflows/adapters/claude-code.md)

## 증상

Child가 끝났는데 `node scripts/htyc.mjs claude:native complete --task <taskId> --input <JSON file>`가 다음 오류로 거부됩니다.

```text
no-completion-observation
```

`node scripts/htyc.mjs claude:native settle --task <taskId>`는 같은 상태를 다음 문구로 거부합니다.

```text
cannot settle yet (no-completion-observation): wait for the completed task-notification, then settle
```

`no-completion-observation`과 함께 `stopped-task-settlement-failed: <사유>`가 나오면 Stop은 기록됐지만 정산이 그 사유로
거부된 것입니다. Observation이 invalid이고 `unattributable-change:<path>`나 `post-completion-*-drift`가 나올 수도 있습니다.
Write 범위가 빈 task는 의존 집합 밖 변경으로는 이 사유가 나오지 않고 결과 `dependencyJudgment`에 기록만 남습니다(저장소 전체
판정이면 나옵니다).

## 원인

먼저 `.artifacts/state/claude-native/<taskId>/`의 기록으로 원인을 구분합니다.

| 기록                                                      | 원인                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `task.json`만 있음                                        | 아직 dispatch하지 않은 정상 등록 상태이거나, dispatch했는데 hook이 실행되지 않았습니다. 후자는 [hook 장애](./claude-native-hook-failure-and-completion-refusal.md)를 확인합니다. 호출하지 않을 등록은 child가 실행되지 않았음을 확인한 뒤 `release --task <taskId> --not-dispatched`로 취소합니다. 취소한 task는 호출할 수 없고 완료로 쓰지 않습니다.                                                                                                                                                                                                                                                                                                         |
| `attempt.json`은 있고 `launch.json` 없음                  | 호출이 거부됐거나 비동기 시작이 거부됐습니다. Child 없이 오류만 돌아온 호출이면 같은 task를 다시 부릅니다([registry 4단계](../../agent-workflows/adapters/claude-native-registry.md)). Hook 문구가 `async launch model mismatch: expected <A>, observed <B>`이면 정확한 판(`exactModel`)으로 등록했는데 다른 모델로 시작했거나, 시작 응답에 모델 이름이 없습니다. 실제 child 종료를 확인해 `release --task <taskId> --ended`로 해제합니다. 정확한 판이 필요하면 본 세션 모델을 그 판으로 맞춘 뒤 새로 등록합니다.                                                                                                                                             |
| `launch.json`은 있고 `stop.json` 없음                     | Child가 아직 실행 중이거나 SubagentStop이 오지 않았습니다.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `stop.json`은 있고 `completion.json` 없음                 | 부모 transcript에 같은 child·tool의 `task-notification completed`가 아직 없거나 부모 transcript를 읽을 수 없습니다. Child transcript가 64 MiB를 넘거나(`transcript byte limit: <bytes> > <limit>`), prompt가 다르거나, 모델 이름이 없거나, 정확한 판으로 등록했는데 다른 모델이 있거나, 아직 flush되지 않은 경우도 같습니다. `complete`는 이 사유를 `stopped-task-settlement-failed`로 보여 줍니다.                                                                                                                                                                                                                                                           |
| `completion.json`이 있지만 invalid                        | 등록부터 정산 사이에 child write 범위 밖 파일이 바뀌면 `unattributable-change:<path>`입니다. Parent 수정인지 구분할 수 없어 거부합니다([Parent 동시 쓰기](./claude-native-parent-concurrent-write.md)). Write 범위가 빈 task는 의존 집합 밖 경로의 `unattributable-change`만 정산에서 빠집니다.                                                                                                                                                                                                                                                                                                                                                               |
| Child가 HTTP 429 등 quota·capacity 오류로 멈춤            | 그 child를 SendMessage로 재개하면 hook이 `bound child resume requires a new registered Agent task`로 거부하고, 정산은 `no-completion-observation`입니다. Quota 실패는 재시도 대상이 아니라 즉시 인계합니다([Recovery ceiling](../../agent-workflows/orchestration.md#recovery-ceiling)). 스스로 다시 부르거나 다른 모델로 바꾸지 않고 사용자에게 알립니다. 한도가 풀리면 실제 종료를 확인해 `release --task <taskId> --ended`로 해제하고, Parent 작성 변경의 리뷰는 같은 `specFile`을 다시 `prepare`해 부릅니다. 그사이 입력이 바뀌어 등록이 거부되면 새 `review-run`을, native subject 리뷰는 새 review를 합니다. 결과가 없으므로 리뷰 회차로 세지 않습니다. |
| `stop.json` 없음, `pending-stops/` 기록은 있음(원인 미상) | 관측 한 번(2026-11-04): reviewer 정산이 `no-completion-observation`으로 거부됐고 그 task 디렉터리에 `stop.json`이 없었지만 같은 child의 `claude-native/pending-stops/<sessionId>-<agentId>.json`은 있었습니다(cwd는 저장소 root). 원인은 찾지 못했습니다. 그 task를 `release --task <taskId> --ended`로 해제하고 새 review의 새 1회차로 다시 리뷰합니다. 관측 기록은 손으로 만들지 않습니다.                                                                                                                                                                                                                                                                  |

비동기 Agent는 PostToolUse의 `async_launched`만으로 완료되지 않습니다. 완료 알림 전에 complete를 호출하면 관측이 없습니다.
부모 transcript는 줄 단위로 읽어 크기 상한이 없고, child ID와 task marker가 있는 행만 파싱합니다.
Child transcript 한도(`CHILD_TRANSCRIPT_BYTE_LIMIT`, 64 MiB)는 메모리 보호입니다. 그 아래에서는 크기와 관계없이 전체 bytes와 모든 행의
session·child id, 첫 prompt, assistant 행 모델, hand-back 전달을 검사합니다. 관측된 가장 긴 child는 화면 그림을 많이 읽은
reviewer의 40.2 MB였습니다.
Claude Code가 쓴 harness 행(`isVirtual`·`isMeta` 표시가 있거나 model이 `<synthetic>`처럼 꺾쇠로 감싼 값인 행. 2.1.347부터 REPL 안
도구 호출이 이 모양으로 남음)은 모델·effort·hand-back·최종 응답의 근거에서 빠집니다. Model이 쓴 행이 하나 이상 있고 모두 모델
이름이어야 하며, harness 행에 실제 모델 이름이 있으면 그것도 쓴 모델로 기록합니다. 정확한 판으로 등록한 task는 모두 그 판이어야
합니다. 거부 사유는
`transcript model mismatch: expected <모델 또는 a model name>; model rows <수>, unexpected <값>×<수>; harness rows <수> (<값>×<수>)`처럼 걸린 값과 행
수를 적습니다. 마지막 응답 행(가상 행 제외)이 harness 행(API 오류 등)이면 끊긴 child로 보고
`transcript ends with harness row: <값>`으로 거부합니다. 새 판이 표시도 꺾쇠도 없는 값을 쓰면 이 사유로 드러나니 그 값과 행 모양을
evidence에 남기고 정산 도구를 고치는 이슈로 넘깁니다.
`--resume`한 세션의 알림 행은 `sessionId`가 등록 세션이고 `session_id`가 새 process ID입니다. 등록 세션의 transcript 파일 안에서
행 `sessionId`가 일치하면 이 차이는 정산을 막지 않습니다.

## 해결

1. 완료 알림(`tool-use-id`가 있고 `<status>completed</status>`인 것)이 온 뒤에 settle 또는 complete를 다시 실행합니다. Child의 최종 보고(hand-back)가 알림보다 먼저 도착해도
   알림까지 기다립니다. `stop.json`만으로는 정산되지 않습니다. 기다리는 turn은 아래 [hand-back 뒤 완료 알림이 오지 않음](#hand-back-뒤-완료-알림이-오지-않음)을 따릅니다. 같은 Stop에 한해 지연 flush를 재검사합니다.
2. Child가 끝나면 **파일을 편집하기 전에** 먼저 정산합니다. 이미 편집했다면 그 관측은 되돌리지 말고 invalid로 기록한 뒤,
   필요하면 새 task로 다시 실행합니다.
3. 부모 transcript를 읽을 수 없으면 새 세션에서 새로 등록합니다. 사본이나 수동 JSON으로 정산하지 않습니다.
   `stopped-task-settlement-failed: transcript byte limit: <bytes> > <limit>`은 child transcript가 한도를 넘은 것입니다. 결과를 쓰지
   말고 조사 범위를 나눈 task로 다시 위임합니다. Transcript에서 결과를 손으로 추출해 정산하지 않습니다.
4. 거부 사유를 PASS로 바꾸지 않고 evidence에 그대로 남깁니다.

## hand-back 뒤 완료 알림이 오지 않음

증상: 비동기 child(예: `knu_reviewer`)의 hand-back 메시지가 Lead에게 먼저 오고, Lead가 "알림을 기다린다"는 text만 남기고 turn을
끝냅니다. 그 뒤 완료 알림이 새 turn을 시작하지 않아 정산이 멈춘 것처럼 보이고, 알림은 사용자의 다음 입력과 함께 옵니다.

원인(관측, CLI 2.1.286, 2026-10-01 한 세션 7회): Hand-back turn에서 tool을 호출한 4회는 hand-back 약 0.5초 뒤 알림이 tool 결과에
붙어 같은 turn에 왔습니다. Text로만 끝낸 3회는 알림 행이 4~6초 뒤 transcript에 기록됐지만 Lead turn을 시작하지 않았고, Lead는
다음 사용자 입력 뒤에야 알림을 보고 이어 갔습니다. 저장소 hook은 완료를 기록할 뿐 Lead turn을 시작하지 않습니다. 하네스 전달 방식의 공식 설명은 찾지 못했습니다(추론).

해결:

1. hand-back을 받은 turn은 text로 끝내지 않고 finding 재현·source 확인 같은 tool 작업으로 이어 갑니다. 이때 정산은 시도하지
   않습니다.
2. 알림이 그 turn에 오면 바로 `settle --task <taskId>`로 정산하고 판정까지 진행합니다.
3. 이미 turn이 끝났다면 사용자의 다음 입력과 함께 온 알림을 확인한 뒤 정산합니다.

알림 없이 정산하지 않습니다. 완료 알림은 hand-back과 달리 registry가 완료 관측으로 쓰는 증거이므로 이 요구를 완화하지 않습니다.

## 검증

```bash
node --test scripts/ci/agents/claude/claude-native-session.test.mjs \
  scripts/ci/agents/claude/claude-native-session-groups-and-models.test.mjs
```

`async stop/notification association`과 `unseen-dispatch check` 테스트가 알림 전 거부, 알림 후 정산, 128 MiB를 넘는 부모
transcript에서의 정산을 고정합니다. `a 5 MiB child transcript settles in the background`와 `a child transcript over the limit is
refused`가 child transcript 한도를 고정합니다. `a resumed session notification settles`와 `complete names the stopped-task settlement failure`
테스트가 resume 알림 수락과 정산 실패 사유 표시를 고정합니다. 범위 밖 변경은 `unattributable change: *` 테스트가 고정합니다.

## 참고

- [Claude Code adapter의 비동기 완료 수집](../../agent-workflows/adapters/claude-native-registry.md)
- [Subagents: run in background](https://code.claude.com/docs/en/sub-agents)
