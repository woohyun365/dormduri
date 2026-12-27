# Member feedback API module architecture

이 문서는 `apps/api/src/engagement/member-feedback`의 server-side boundary map이다. 회원 의견을 누가 답했는지 남기지 않고 건수로만 모은다
([data-retention.md DR-R28](../../../../../docs/policies/data-retention.md)).

## Public boundary

- `MemberFeedbackModule`: provider wiring만 있고 route와 export는 없다. app module이 import한다.
- `memberFeedbackDisposalTask`(`retention/`): provider가 아닌 상수라 lifecycle이 import한다.

## Directory responsibilities

- `commands/`: 답 하나를 그 기간의 건수에 더하는 `CountFeedbackAnswerCommand`. 조사(`survey`)·질문(`question`)·보기(`choice`) code를 받으므로
  다른 조사도 이 command를 쓴다.
- `policies/`: 답을 어느 기간에 셀지 정하는 순수 규칙(`feedback-period.policy.ts`).
- `withdrawal-reason/`: 탈퇴 이유를 세는 구현을 account-lifecycle의 port(`account-deletion-reason.port.ts`)에 등록한다.
- `retention/`: 끝난 지 3년이 지난 기간을 건수와 함께 지우는 파기 작업.

## Hard rules

- 회원 id, 답한 시각, 자유 문장을 받지도 저장하지도 않는다. log와 지표에 고른 보기를 남기지 않는다.
- 기간과 건수는 Serializable transaction 하나에서 쓴다. 겹쳐 온 답은 충돌한 쪽이 다시 돌아 빠짐없이 센다.
- 결과를 읽는 것은 백오피스 API다. 이 module에 읽는 route를 두지 않는다.

## Useful verification

```bash
pnpm --dir apps/api exec vitest run --config ./vitest.config.unit.ts src/engagement/member-feedback
pnpm --dir apps/api exec vitest run --config ./vitest.config.integration.ts --maxWorkers=1 \
  test/integration/engagement/member-feedback/withdrawal-reason.integration.spec.ts
```
