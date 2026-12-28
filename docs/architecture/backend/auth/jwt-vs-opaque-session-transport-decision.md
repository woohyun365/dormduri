# Opaque session transport 결정

**상태**: Accepted / current

## 결정

사용자 인증 transport는 JWT offline verification 대신 DB-backed opaque access/session token을 사용한다.
클라이언트에는 뜻이 없는 token만 전달하고 DB에는 hash만 저장한다.

갱신이 주는 새 token은 바로 앞 갱신 token과 session에 둔 임의 값(`renewalSeed`)으로 만든다. 새 token이 쓰이기 전에 같은
앞 token으로 다시 물으면 같은 답을 준다. 언제까지 다시 주는지는 [authentication.md](../../../policies/authentication.md)의
`AU-R45`·`AU-R85`가 정한다(#1605, Owner 확인 2026-12-28).

## 선택 근거

- 계정 삭제, password 변경, logout-all, session reuse 탐지를 즉시 반영해야 한다.
- Protected request가 결국 DB session state를 확인하므로 JWT claim을 별도로 유지할 이점이 작다.
- Session revoke와 renewal rotation의 source of truth를 PostgreSQL 한 곳에 유지할 수 있다.
- 아직 측정되지 않은 병목을 이유로 Redis/cache를 인증 authority에 선행 도입하지 않는다.
- 갱신의 답을 다시 만들 수 있으면 token을 저장하지 않고도 같은 답을 줄 수 있다. 새 token을 암호화해 저장하는 방식은 관리할
  key가 늘고 DB에 되돌릴 수 있는 token이 남아 고르지 않았다.

## 현재 경계

| 책임                       | 현재 owner                                          |
| -------------------------- | --------------------------------------------------- |
| opaque token 생성·hash     | `apps/api/src/user/auth/sessions/opaque-token.ts`   |
| 갱신이 주는 token 만들기   | `apps/api/src/user/auth/sessions/renewed-tokens.ts` |
| session issue/renew/revoke | `apps/api/src/user/auth/sessions/`                  |
| route guard                | `apps/api/src/user/auth/access/`                    |
| 접근 선언과 token 추출     | `apps/api/src/platform/security/access/`            |
| actor context projection   | `apps/api/src/user/auth/application/`               |
| cookie/BFF transport       | `apps/web/src/app/api/_bff/auth/`                   |
| TTL·공개 정책              | `docs/policies/authentication.md`                   |

## 불변식

- Raw access/renewal token은 영속화하거나 log에 남기지 않는다. `renewalSeed`만으로는 token을 만들 수 없다.
- Access token 만료와 session family absolute TTL은 별도 의미를 가진다.
- Renewal은 rotation과 reuse detection을 유지한다.
- Redis는 authority가 아니며, 실제 point lookup 병목이 관측될 때만 보조 계층으로 별도 결정한다.
