# Report intake slice

`reports/`는 사용자 신고 접수 원장과 회원이 보는 내 신고 목록·상세를 소유하는 독립 slice다. 검토 시작과 결정, account sanction, participant visibility projection mutation은 dedicated review/enforcement/projection owners가 담당한다.

## Public boundary

- `POST /api/reports`: target context, canonical report reason, optional block action, false report disclaimer를 받아 신고를 접수한다.
- Create response는 접수 상태 `RECEIVED`만 반환한다. 이미 검토 중인 신고에 합쳐진 재전송도 같다.
- 새 신고는 회원당 24시간에 10건까지다([신고 정책](../../../../../docs/policies/incident-enforcement.md) 신고 한도). 넘으면 429 `REPORT_RATE_LIMITED`에 `retryAt`과 `Retry-After`를 준다. 합쳐진 재전송은 세지 않는다.
- `GET /api/reports`: 본인 신고 목록. `progress`(열림·처리 완료), 접수한 해(`year`, 한국 시간), `seasonId` 또는 `seasonScope=OUTSIDE_SEASON`으로 거른다. 시즌 밖은 시즌이 없거나 시즌 행이 없어진 신고다.
- `GET /api/reports/:reportId`: 본인 신고 하나의 단계·단계 시각·큰 범위 결과, 본인이 보낸 내용, 이 신고를 가리키는 가장 늦은 본인 이의 문의. 남의 신고와 없는 신고는 같은 404다.
- 목록과 상세의 `targetNickname`은 신고 당시 닉네임이다. 접수 때 저장한 닉네임이 없는 신고는 지금 시즌 프로필의 닉네임, 그것도 없으면 null이다. 상대가 탈퇴했으면 `targetWithdrawn`이 true이고 닉네임은 null이다. '님'과 닉네임 대신 보일 문구는 Web이 붙인다. 저장하는 알림에는 닉네임을 싣지 않고, 알림함을 읽을 때 같은 값을 붙인다(`notifications/report-notification-name.registration.ts`).
- 신고에는 파일을 첨부하지 않는다. 첨부 칸이 든 요청은 400이다.

## Target matrix

| targetType       | 의미                                                                                         | 대표 시나리오                                      |
| ---------------- | -------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `PROFILE`        | 현재 시즌에서 reporter가 볼 수 있는 상대 profile/user pointer를 신고한다.                    | 허위 profile, 부적절한 자기소개, 생활패턴 mismatch |
| `MATCH_REQUEST`  | reporter가 당사자인 match request pointer를 신고한다.                                        | 매칭 요청 과정의 괴롭힘/차별/위협 신고             |
| `CHAT_THREAD`    | reporter가 active member인 OPEN/READ_ONLY thread pointer를 신고한다.                         | 특정 대화방 전체의 반복 괴롭힘/위협 신고           |
| `CHAT_MESSAGE`   | reporter가 볼 수 있는 thread의 message pointer를 신고한다. Raw body는 제외.                  | 특정 메시지의 개인정보 노출/성희롱/위협 신고       |
| `SUPPORT_TICKET` | report intake API에서는 지원하지 않는다. Support escalation은 support/review owner가 다룬다. | 운영/지원 응대 escalation 또는 support review 감사 |

## Directory map

- `report.module.ts`: slice provider composition만 담당한다.
- `report.controller.ts`: route, auth actor, body parse만 담당한다.
- `application/report-intake.service.ts`: HTTP-facing thin facade.
- `commands/`: report intake write orchestration. Report success와 optional block result를 분리한다.
- `resolvers/`: report target context resolver. Profile/match request는 social-safety intake가 매핑하고, chat thread/message는 `CHAT_REPORT_TARGET_CONTEXT_PORT`에 위임한다. Chat/message body나 retained payload를 읽지 않고 pointer와 신고 당시 닉네임(`targetDisplayName`)만 snapshot한다.
- `policies/`: risk/열린 상태/신고 한도 pure policy. 상태 목록과 회원 단계·결과 규칙은 `@repo/safety-util`이 소유한다.
- `queries/`: 본인 신고 목록·상세 read model과 신고한 상대의 표시명(`report-target-name.query.ts`). 운영자 queue/detail/review read model은 백오피스 API가 소유한다.
- `repositories/`: `ReportCase`/`ReportCaseEvent` persistence. 본인 이의 문의는 `safety/queries/member-appeal.query.ts`로 읽는다.
- `retention/`: retention reference bridge와 계정 삭제가 보존 판정 입력으로 읽는 열린 신고 조회. Retained vault disclosure internals import 금지.
- `notifications/`: reporter receipt notification handoff. Raw report detail/body는 payload에 넣지 않는다.
- `presenters/`: receipt·목록·상세 response allowlist. 위험 등급, 운영 결과 `DISMISSED`, 상대에게 내린 조치를 담지 않는다.
- report contract regression spec은 `packages/safety/contract/test/contracts`가 소유한다. Root social-safety contract spec에 report assertion을 남기지 않는다.
- `errors/`: probing-safe user-facing error mapping.

## Hard rules

- Report intake는 participant `hiddenByAdminAt`, `hiddenReasonCode`, `deactivatedAt`를 직접 변경하지 않는다.
- Report intake는 account sanction/enforcement action을 만들지 않는다.
- Report intake는 target의 RRPD raw payload를 복원하지 않는다.
- Optional block 실패 또는 active match block reject는 report 접수를 rollback하지 않고 `optionalActionResult`와 event로만 기록한다.
- Report intake는 위험 등급이나 사유에 따른 후보 event를 만들지 않는다. 고위험 신고는 백오피스 API가 `riskTier`와 `status`로 집계한다.
- Review outcome/enforcement status/event는 dedicated review/enforcement/projection owners가 확장한다.

## Where to change

- API shape/response allowlist: `packages/safety/contract/src/report.ts` + `presenters/`.
- Report contract regression: `packages/safety/contract/test/contracts/report-contract.spec.ts`.
- Target pointer resolution: `resolvers/report-target-context.resolver.ts`; chat thread/message target 검증은 chat `reports/` port 구현.
- Risk/신고 한도 policy: `policies/`. 상태·전이·회원 결과: `packages/safety/util/src/report-status.ts`.
- Reporter receipt notification handoff: `notifications/`.
