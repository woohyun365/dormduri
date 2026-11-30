# Codex preflight diagnostics

[Codex adapter](./codex.md)의 reference입니다. `codex:preflight`의 resume 진단 필드와 identity·bounded read 규칙을
담습니다. 계획 재개 진단을 해석할 때 읽습니다. 진입 명령은 진입 문서의
[Repository workflow entry](./codex.md#repository-workflow-entry)가 소유합니다.

## Diagnostic contract

**Codex 전용 호환 계약**입니다. 다른 host에 이 필드·CLI를 요구하지 않습니다.
`pnpm codex:preflight` 또는
`node scripts/agents/codex/session-preflight.mjs --resume --plan <repository-relative-plan> --json`이 소비합니다.
탐색은 공통 reader의 `.plans`입니다.
Source caller 전환은 local plan 파일 이동의 완료 증거가 아니며, 이동은 별도 owner receipt로 확인합니다.

`schemaVersion: 2`의 기존 CLI 옵션과 `resume.plan.{path,exists}`는 유지합니다.
Fresh 모드의 `resume`은 `null`입니다. `activePlans`는 canonical `.plans`의
active 상태만 포함합니다. `planDiscovery.complete/issues`는 불완전한 탐색을 드러내며, unknown·duplicate ID·종료 상태를 active로 추천하지 않습니다.
선택한 canonical 계획은 `resume.planBinding`으로 공통 lifecycle 결과를 제공합니다. 불명확한 metadata는 `unknown`입니다. 과거 inventory용 `unspecified`는 더 이상 출력하지 않습니다.

Resume의 추가 필드는 다음과 같습니다.

```text
resume.diagnostics
  taskId / taskIdSource: plan-id | unknown
  planStatus
  limitations[]
```

### Identity

- metadata(`- Status:`·`- Plan ID:`) 읽기 규칙은 공통 reader(`plan-store.mjs` `readPlan`)가 소유합니다([Session continuity](../session-continuity.md)).
- `--plan`이 없으면 저장된 기억에서 현재 작업을 추론하거나 추천하지 않습니다.
- 이동/삭제된 계획은 missing으로 남깁니다. 전역 archive 검색, 자동 경로 재작성이나 task alias를 만들지 않습니다.
  명시적으로 선택한 `finished/` 경로는 읽을 수 있습니다.

### Bounded reads and failure handling

- Plan은 lexical 및 realpath containment, symlink·owner-directory·일반 파일 여부를 확인합니다.
  안전하지 않은 `--plan`은 CLI 오류입니다.
- `plan-metadata-unknown`은 조사 이유이지 state 변경 명령이 아닙니다.
- Preflight는 전역 설정을 쓰거나 정리하지 않습니다. 자동 실행/dispatch 권한도 없습니다.
