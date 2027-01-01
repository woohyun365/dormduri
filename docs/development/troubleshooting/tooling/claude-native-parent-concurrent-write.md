# 트러블슈팅: Claude native task 정산이 `unattributable-change`로 거부됨

**상태**: Current
**마지막 검증 환경**: Claude Code CLI 2.1.283, 일반 `claude --permission-mode auto`, `node scripts/htyc.mjs claude:native`
**현재 owner**: [Claude Code adapter](../../agent-workflows/adapters/claude-code.md)

## 증상

Child가 끝난 뒤 `completion.json`이 invalid이고, `node scripts/htyc.mjs claude:native complete --task <taskId> --input <JSON file>`도 같은
사유로 거부됩니다. 오류에는 바뀐 경로가 함께 표시됩니다.

```text
unattributable-change:docs/example.md
native-observation-required
```

주로 child가 실행되는 동안 Parent(Lead)가 다른 파일을 편집하거나 format·생성 명령을 실행했을 때 나타납니다.

## 원인

Collector는 등록 시점과 정산 시점의 파일 목록을 비교합니다. 대상은 저장소의 tracked·비ignored 파일과 task의 read 범위
파일입니다. 이 차이는 누가 바꿨는지 알려 주지 않습니다. 같은 checkout에서 Parent와 child가 쓰면 두 변경을 구분할 수 없습니다.

- Child의 write 범위 안 변경만 child 변경(`changedPaths`)으로 기록합니다.
- Write 범위 밖 변경은 child 것으로 기록하지 않고 `unattributable-change:<path>`로 거부합니다. 수정·새 파일·삭제가 모두
  해당합니다. KNU child는 모두 읽기 전용이고, 읽기 전용 child는 정산 때 의존 집합(read 범위, packet read path, 결속
  입력, transcript가 보인 읽기) 안 변경만 거부하고 밖 변경은 `dependencyJudgment`에 기록만 남깁니다
  ([registry 8단계](../../agent-workflows/adapters/claude-native-registry.md)).
- Child가 멈춘 뒤의 변경은 `post-completion-file-drift`·`post-completion-source-drift`로도 나타납니다. 읽기 전용 child는 의존 집합
  안 변경이 있을 때만 나타납니다.

### File guard가 막는 경우와 막지 못하는 경우

PreToolUse `Edit|Write|NotebookEdit` hook(`native-session.mjs --hook --file-guard`)은 Subagent(`agent_id` 있음)가 native
evidence(`.artifacts/state/claude-native/**`)를 쓰는 경우만 deny합니다. 대소문자 변형과 link도 같은 경로로 봅니다. Parent(main
thread)의 쓰기는 대상이 이 checkout의 열린 review packet이 결속한 경로이거나 launch 뒤 완료·release 전 native task가 정산에서
`unattributable-change`로 대조하는 경로(쓰기 소유 밖이고 tracked·비ignored이거나 그 task `readScope`가 이름 붙인 파일)일 때만
`ask`(확인 창, 사유에 review·task id, 결속 종류, 다음 행동)로 묻고 그 밖은 막지 않습니다. 확정 대기 중인
packet([정산 결과 파일과 packet 닫힘](../../agent-workflows/adapters/claude-same-host-review.md#정산-결과-파일과-packet-닫힘))은 열려
있어도 이 판정에서 뺍니다. Child가 끝났는데 완료가 기록되지 않은
task는 `node scripts/htyc.mjs claude:native release --task <taskId> --ended`로 닫아야 그 확인이 멈춥니다.

Hook은 `allow`를 반환하지 않고, 오류가 나면 exit 1로 끝나 편집을 막지 않습니다. Bash·기타 도구의 쓰기, hook 부재·오류, 1 MB를
넘는 payload, 대상이 아직 없는 파일을 가리키는 끊어진 link(link 위치로 판정)는 막지 못합니다. Hook이 제한 시간을 넘긴
저장도 Code Mode를 포함해 그대로 진행합니다([운영 보장과 제한](../../agent-workflows/adapters/claude-native-registry.md#운영-보장과-제한)).

Parent 쓰기는 정산 때 collector가 `unattributable-change`로 거부합니다(읽기 전용 child는 의존 집합 안 변경만).

Child의 evidence 쓰기 쪽은 다릅니다. `.artifacts`는 ignored라 collector 목록에 없어 `unattributable-change`로 잡히지 않습니다.
이 경우의 보장은 `complete`의 `responseDigest` 결속·형식 검사와 Lead의 판정입니다.

## 해결

1. 등록부터 정산까지 Parent는 tracked·비ignored 경로를 수정하지 않습니다. Parent 메모와 증거는 ignored 경로(`.artifacts/`·`.plans/`)에 둡니다. 단 reviewer task는 ignored 리뷰 입력도 결속하므로
   `review` 생성부터 그 reviewer 정산과 연결 builder 완료까지 리뷰 read path(디렉터리 포함) 아래 ignored 파일도 바꾸지 않고, 그 기간의
   메모·result·처분 기록·재현 로그는 리뷰 read path 밖에 둡니다.
2. 완료 알림이 오면 **파일을 편집하기 전에** 먼저 정산합니다.
3. 이미 거부됐다면 기록을 고치거나 지우지 않습니다. 표시된 경로가 Parent 변경인지 확인하고, 필요하면 새 task를 등록해 다시
   실행합니다. 거부 사유를 PASS로 바꾸지 않습니다.

## 검증

```bash
node --test scripts/ci/agents/claude/claude-native-session.test.mjs \
  scripts/ci/agents/claude/claude-native-session-groups-and-models.test.mjs
```

`unattributable change: *` 세 테스트가 read 범위 안 수정·새 파일·삭제의 거부와 `changedPaths` 제외를 고정합니다.
`a commit * after a read-only child stopped` 테스트가 정지 뒤 변경의 drift 판정을 고정합니다. `file guard *` 테스트가 subagent의
native evidence 쓰기 deny, lease 기록과 무관한 main thread 쓰기 허용, 일반 작업의 비차단, 오류의 exit 1을 고정합니다.

## 참고

- [Claude Code adapter의 등록·정산 절차](../../agent-workflows/adapters/claude-native-registry.md)
- [완료 관측 누락](./claude-native-completion-observation-missing.md)
