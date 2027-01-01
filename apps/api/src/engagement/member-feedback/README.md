# Member feedback API module architecture

이 문서는 `apps/api/src/engagement/member-feedback`의 server-side boundary map이다. 회원 의견을 누가 답했는지 남기지 않고 기간별 건수로 모으고,
탈퇴할 때 직접 쓴 글은 기간만 함께 둔다([data-retention.md DR-R28·DR-R31](../../../../../docs/policies/data-retention.md)).

## Public boundary

- `MemberFeedbackModule`: provider wiring만 있고 route와 export는 없다. app module이 import한다.
- `memberFeedbackDisposalTask`·`memberFeedbackNoteDisposalTask`(`retention/`): provider가 아닌 상수라 lifecycle이 import한다.

## Directory responsibilities

- `commands/`: 답 하나를 그 기간의 건수에 더하는 `CountFeedbackAnswerCommand`. 조사(`survey`)·질문(`question`)·보기(`choice`) code를 받으므로
  다른 조사도 이 command를 쓴다. 센 기간의 id를 돌려준다. `KeepWithdrawalNoteCommand`는 글 하나를 그 기간에 둔다.
- `policies/`: 답을 어느 기간에 셀지 정하는 순수 규칙(`feedback-period.policy.ts`).
- `withdrawal-reason/`: 탈퇴 이유를 세고 글을 두는 구현과 지금 글을 받는지의 답을 account-lifecycle의 port(`account-deletion-reason.port.ts`)에 등록한다.
- `withdrawal-note/`: 지금 글을 받는지 답한다([account.md AC-R23](../../../../../docs/policies/account.md)). 시행 중인 처리방침의 보유기간 표에 글의 행이 있어야
  받는다. 판정과 답을 기억하는 시간은 compliance/legal의 `PrivacyPolicyRowsReader`가 하고, 화면의 읽기와 저장이 같은 답을 쓴다.
- `observability/`: 글을 저장하지 못한 횟수의 counter.
- `retention/`: 끝난 지 3년이 지난 기간을 건수와 함께 지우는 파기 작업과, 끝난 지 1년이 지난 기간의 글만 지우는 파기 작업.

## Hard rules

- 회원 id와 답한 시각을 받지도 저장하지도 않는다. log와 지표에 고른 보기와 글을 남기지 않는다.
- 글은 기간과 함께만 둔다. 시각이나 차례를 알 수 있는 열을 더하지 않고, 행의 번호는 무작위 UUID다.
- 글은 건수를 센 뒤 요청의 context 밖에서 저장하고 탈퇴는 기다리지 않는다. 실패만 지표와 오류 이름으로 남기고, 저장한 것은 log나 지표에 남기지 않는다.
- 글은 더하기만 한다. 이 API의 DB 역할은 글을 읽거나 지우지 못한다.
- 기간과 건수는 Serializable transaction 하나에서 쓴다. 겹쳐 온 답은 충돌한 쪽이 다시 돌아 빠짐없이 센다.
- 결과를 읽는 것은 백오피스 API다. 이 module에 읽는 route를 두지 않는다.

## Useful verification

```bash
pnpm --dir apps/api exec vitest run --config ./vitest.config.unit.ts src/engagement/member-feedback
pnpm --dir apps/api exec vitest run --config ./vitest.config.integration.ts --maxWorkers=1 \
  test/integration/engagement/member-feedback
```
