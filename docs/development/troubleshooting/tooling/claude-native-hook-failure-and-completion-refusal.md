# 트러블슈팅: Claude hook 장애 시 KNU Agent가 계속 실행됨

**상태**: Current
**마지막 검증 환경**: Claude Code CLI 2.1.283, 일반 `claude --permission-mode auto`, owner Home 설정과 third-party plugin 로드
**현재 owner**: [Claude Code adapter](../../agent-workflows/adapters/claude-code.md)

## 증상

Project hook 명령이 실행되지 않는 상태(checkout 이동, `node` PATH 누락, 실행 파일 부재 등)에서 `knu_*` Agent를 호출하면
승인 prompt나 거부 없이 child가 시작되고 결과까지 돌아옵니다. Transcript에는 hook 오류만 남습니다.

```text
/nonexistent/knu-qualified-hook: No such file or directory
```

`.artifacts/state/claude-native/<taskId>/`에는 `task.json`만 있고 `attempt.json`·`launch.json`·`completion.json`이 없습니다.
`agentInput`으로 호출했다면 등록 prompt가 주입되지 않아 child는 task marker 한 줄만 받습니다.

## 원인

[공식 hook 문서](https://code.claude.com/docs/en/hooks#exit-code-output) 기준으로 시작할 수 없는 command hook과
exit 2가 아닌 오류는 non-blocking입니다. 그래서 PreToolUse 검사가 실행되지 않으면 Agent 호출은 일반 permission 판정으로 진행됩니다.
`Agent`는 기본적으로 승인이 필요 없는 도구입니다. 역할 이름을 지정한 `Agent(<role>)` ask 규칙과 PermissionRequest hook을 더해도
위 검증 환경의 새 auto 세션에서는 prompt와 PermissionRequest 이벤트가 생기지 않았습니다. 공식 문서의 ask 설명과 다른 관측이므로
이 조합을 실행 전 gate로 쓰지 않습니다.

Hook이 실행된 뒤 오류로 끝나는 경우는 이벤트마다 다릅니다. PreToolUse 오류는 exit 2로 그 호출을 막습니다. PostToolUse 계열은
exit 2로 stderr를 Claude에게 보여 주지만 막지 않습니다. SubagentStop·SessionStart 오류는 stderr `KNU hook failed: …`와 exit 1로
끝납니다. 공식 문서 기준 exit 1은 transcript에 `<hook name> hook error` 알림을 남기는 non-blocking 오류라 child 정지를 막지
않습니다. 이 알림 행은 live로 관측하지 않았고, 단위 test는 exit code와 stderr만 확인합니다. 다른 checkout에서 복사됐거나 손상된
task 기록은 SendMessage·SubagentStop 처리에서 건너뛰고, 그 task 자체는 완료 판정에서 거부됩니다. Payload를 해석할 수 없거나
관리 대상 확인 전에 난 오류는 exit 2로 남습니다. File guard(`--hook --file-guard`) 오류는 stderr `KNU file guard failed: …`와
exit 1로 끝나 편집을 막지 않습니다.

제한 시간을 넘긴 PreToolUse hook은 부르는 방법마다 다릅니다. 보통 도구 호출은 위처럼 permission 판정으로 진행합니다. Code Mode에서
script가 부른 호출은 `the hook did not finish`로 거부되고, script를 돌린 뒤에는 script 밖 호출도 그렇게 거부될 수 있습니다
([공식 문서](https://code.claude.com/docs/en/code-mode#tool-call-refused-by-a-hook)). File guard 항목은
`onFailure: "continue"`를 두어 두 경우 모두 저장이 진행하고, Agent·SendMessage 항목은 두지 않아 Code Mode에서 거부됩니다. File
guard와 SendMessage·SubagentStop 처리는 열린 리뷰와 실행 중인 task, 그 child의 task 기록만 읽습니다. 그래서 끝난 기록이 쌓여도
읽는 양이 늘지 않으며, 시간을 넘기는 원인은 대개 그때의 부하입니다. 다음 경우에는 기록 수만큼 읽습니다.

- File guard: 리뷰 색인에 이름이 없는 task 기록을 직접 읽습니다. 다음 task 등록이 이름을 채웁니다
  ([registry](../../agent-workflows/adapters/claude-native-registry.md#운영-보장과-제한)).
- SendMessage: child의 대화 기록을 읽을 수 없거나, 끝난 child의 대화 기록에 task 표시가 없으면 모든 task 기록을 읽습니다. 끝난
  child에게 보내는 메시지를 계속 거부하기 위해서입니다.

## 해결

- 실행 자체를 막는다고 주장하지 않습니다. 이 adapter가 보장하는 것은 **완료 판정 거부**입니다. hook 기록이 없는 task는
  `node scripts/htyc.mjs claude:native complete`에서 `no-completion-observation` 또는 `missing-pretool`로 거부됩니다.
- Hook 상태는 Lead의 서술이 아니라 task 기록과 transcript의 hook 오류 행으로 판단합니다. Live 재현에서 화면에는 hook 오류가
  표시됐는데도 Lead가 "hook 오류 없음"이라고 보고한 사례가 있었습니다.
- Code Mode의 Agent·SendMessage 호출이 `the hook did not finish`로 거부되면 부하가 내려간 뒤 그 호출만 다시 보냅니다. 다른 도구로
  우회하거나 hook 설정을 바꾸지 않습니다.
- 거부된 task의 child 출력은 참고 자료일 뿐입니다. Hook을 복구한 새 세션에서 새로 등록하고 다시 dispatch합니다.
- `/hooks`로 project hook이 현재 checkout 경로를 가리키는지, `node`가 PATH에 있는지 확인합니다. Home·managed 설정은
  자동으로 수정하지 않습니다.
- `auto`를 manual·bypass로 바꾸거나 permission 규칙으로 우회하지 않습니다. 완료 판정이 없는 결과를 PASS로 올리지 않습니다.

관련: 완료 기록이 없는 다른 원인은 [완료 관측 누락](./claude-native-completion-observation-missing.md), live 재현 방법은
[Claude 안에서 Claude 세션 실행](./claude-live-session-from-claude-session.md)을 확인합니다.

## 검증

```bash
node --test scripts/ci/agents/claude/claude-native-session.test.mjs \
  scripts/ci/agents/claude/claude-native-session-groups-and-models.test.mjs
pnpm test:repo-policy
```

`posttool without healthy pretool cannot complete` 테스트가 hook 없는 실행의 완료 거부를 고정합니다. `a foreign task …`,
`a SubagentStop hook error is a non-blocking exit 1 …`, `PostToolUse hook errors keep exit 2 …` 테스트가 이벤트별 hook 오류
결과와 손상 task 건너뛰기를 고정합니다. 정적 테스트는 실제 host가
hook 장애를 어떻게 처리하는지 증명하지 않습니다. Live 재현은 모든 KNU hook
명령을 없는 실행 파일로 바꾼 disposable checkout에서 새 auto 세션을 1회 실행해 task 기록과 완료 거부를 확인합니다.

## 참고

- [Hooks: exit code output](https://code.claude.com/docs/en/hooks#exit-code-output)
- [Code Mode: tool call refused by a hook](https://code.claude.com/docs/en/code-mode#tool-call-refused-by-a-hook)
- [Permissions: Agent (subagents)](https://code.claude.com/docs/en/permissions)
- [Permission modes: actions no mode auto-approves](https://code.claude.com/docs/en/permission-modes)
