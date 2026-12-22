# Support API module architecture

Support 도메인의 server-side boundary map이다. 이 문서는 다음 세션이 `apps/api/src/support`의 support ticket, appeal intake, FAQ, notification handoff 책임과 수정 위치를 빠르게 파악하기 위한 orientation note다.

## Public boundary

- `SupportModule`: support ticket/FAQ HTTP API provider wiring을 제공한다. 외부 도메인에 production provider를 export하지 않는다.
- `support tickets`: 계정/시즌/매칭/신고 관련 사용자 문의 thread를 소유한다. 사용자는 본인 ticket만 list/detail/reply할 수 있다.
- `appeals`: 제재·임시조치·신고 처리 결과에 대한 이의 신청 intake를 `APPEAL` category와 `appealCategory` metadata로 접수한다. 판단은 incident-enforcement/review owner가 소유한다.
- `FAQ`: 노출 위치(Support Center·Landing) 하나로 거른 published FAQ read model을 제공한다. 질문 하나는 Support Center에 배치된 것만 연다. `published=false` 또는 그 위치에 배치되지 않은 article은 public API에서 not found 또는 list 제외로 fail-closed 한다.
- `support notifications`: notification outbox/repository/command concrete를 직접 import하지 않고 `NOTIFICATION_WRITER` port로 pointer-only in-app notification을 요청한다.

## Directory responsibilities

- `application/`: `SupportService` controller-facing facade. Ticket command/query/FAQ query에만 위임한다.
- `commands/`: ticket 생성(작성 한도·FAQ 출발 기록), 본인 ticket의 이메일 회신 켜기·끄기, user message append, operator reply, resolve/close write use case. Ticket/message/status/notification 변경은 transaction 안에서 처리한다.
- `queries/`: own/operations ticket list/detail, FAQ published read model, cursor encode/decode owner, and the open appeal read that account deletion uses as a hold source. `support-ticket-subject.reader.ts`는 알림이 붙이는 본인 문의 제목을 여러 문의에 한 번에 읽는다(받는 회원 본인의 문의만). `notifications/support-notification-subject.registration.ts`가 이 reader를 알림 module의 `NOTIFICATION_SUBJECT_READERS` port에 module 초기화 때 등록하고, 알림 module은 support를 import하지 않는다.
- `cache/`: 공개 FAQ 답을 instance마다 30초 다시 쓰는 `SupportFaqCache`. query 앞에 두고 회원 data는 담지 않는다.
- `policies/`: status transition, support payload privacy, ownership helper, 문의 작성 한도(`support-ticket-rate-limit.policy.ts`, [SC-R3](../../../../docs/policies/support-communication.md)). Notification internals나 Prisma mutation을 넣지 않는다.
- `repositories/`: `SupportTicket`, `SupportTicketMessage`, `SupportFaqArticle`, `SupportFaqPlacement` persistence owner. Notification/report/enforcement 판단을 하지 않는다.
- `presenters/`: ticket/message/FAQ response allowlist projection. Ticket list/detail root에 email/raw support body/RRPD payload를 노출하지 않는다.
- `notifications/`: `NOTIFICATION_WRITER` adapter. 문의를 이동 대상으로 두고 payload는 상태·분류·시각만 포함한다. 접수는 서비스, 답변·해결은 운영팀이 보낸 알림이다. 원천 사건은 접수, 답변 하나(메시지 id), 상태가 바뀐 해결·닫힘 한 번이고, 이미 그 상태인 문의를 다시 해결하면 알림을 쓰지 않는다(`docs/policies/notification-inbox.md` NI-R12·NI-R13).
- `contracts/`: shared/API support contract behavior regression spec.
- `composition/`: `SupportModule` provider/export grouping.
- `errors/`: user-facing support error contract.

## Hard rules

- Support production code는 retained vault/RRPD disclosure internals를 직접 import하지 않는다.
- Support production code는 `notifications/outbox`, `notifications/commands` concrete를 import하지 않는다. Generic `NOTIFICATION_WRITER` port만 사용한다.
- Support notification payload에는 support body, reply body, email, raw appeal detail, RRPD payload를 넣지 않는다.
- Email reply는 ticket별 optional consent field로만 저장한다. Email provider delivery는 mail delivery owner가 소유한다.
- Appeal intake는 review 요청이지 제재 outcome mutation이 아니다.
- 사용자 API에는 운영 route가 없다. 사용자 session은 운영 권한을 주지 않으며, 운영자 답변·해결은 백오피스가 운영자 신원·권한·감사와 함께 둔다.
- support API module은 Web rendering/hook/page/component를 소유하지 않는다.

## Architecture guard

- Root production TypeScript file은 `support.module.ts`, `support.controller.ts`만 허용한다.
- Contract spec은 `contracts/support-contract.spec.ts`가 소유한다.
- Public FAQ placement/read-path guard는 `apps/api/test/architecture/domains/support-boundary.spec.ts`가 고정한다.
- Support root production file boundary, retained vault import guard, notification concrete import guard는 `apps/api/src/architecture/social-safety/social-safety-boundary.spec.ts`가 고정한다.
- Route access matrix는 `apps/api/test/architecture/security/auth-access-route-matrix.spec.ts`가 고정한다.
- Prisma model/index guard는 architecture social-safety persistence spec이 고정한다.

## Where to change

- HTTP route parsing/delegation: `support.controller.ts`.
- Controller-facing facade: `application/support.service.ts`.
- Ticket create/user message/operator reply/resolve transaction behavior: `commands/`.
- Ticket list/detail and FAQ read behavior: `queries/`.
- Ticket/message/FAQ article/placement persistence shape: `repositories/`.
- Status transition and payload privacy rule: `policies/`.
- User-facing response projection: `presenters/`.
- In-app support notification handoff: `notifications/support-notification.service.ts`.
- Shared request/response contracts: `packages/shared/src/support/contract.ts` and `contracts/support-contract.spec.ts`.
- FAQ 처음 문안: migration `support_faq_first_copy`가 모든 DB에 한 번 넣는다. 같은 문안을 개발 DB에 맞추는 seed는 `apps/api/prisma/seed-data/reference/support-faq-seed-data.js`이고, 둘이 같은지는 `test/operations/reference-data/support-faq-reference-data.spec.ts`가 지킨다.
- Persistence schema/migration SQL: `packages/database/prisma/schema.prisma` and `packages/database/prisma/migrations/`.

## Route matrix

- Public FAQ:
  - `GET /api/support/faq`
  - `GET /api/support/faq/:articleId`
- Protected user ticket API:
  - `POST /api/support/tickets`
  - `GET /api/support/tickets`
  - `GET /api/support/tickets/:ticketId`
  - `POST /api/support/tickets/:ticketId/messages`
  - `PATCH /api/support/tickets/:ticketId/email-reply-consent`

## Useful verification

```bash
pnpm --dir apps/api exec vitest run --config ./vitest.config.unit.ts --maxWorkers=50% \
  src/support \
  test/architecture/domains/support-boundary.spec.ts \
  test/operations/database/social-safety-prisma-baseline.spec.ts \
  test/architecture/security/auth-access-route-matrix.spec.ts \
  src/architecture/module-boundary.spec.ts
pnpm api:typecheck
pnpm --dir apps/api exec eslint <changed support files without apps/api prefix>
git diff --check
```
