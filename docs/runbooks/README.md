# Product and service runbooks

`docs/runbooks`는 운영자가 제품·서비스 정책을 반복 적용하거나 제품 동작을 검증하는 절차를
소유한다. 일회성 조사 기록은 `.local-docs/analysis/`에 둔다.

- [`season-operation.md`](./season-operation.md): 시즌 운영 절차
- [`legal-publication.md`](./legal-publication.md): 법적 문서 첫 게시·이전 판 기록·개정·철회와 공개 열람 확인
- [`notice-publication.md`](./notice-publication.md): 공지 작성·예약·게시·수정·내림과 회원 화면 확인
- [`rrpd-disclosure.md`](./rrpd-disclosure.md): 탈퇴한 회원의 제한 보존 개인정보 열람·반출·보존 걸기와 풀기, key 관리, 실패한 보관
  확인과 월 점검
- [`observability/`](./observability/): API/Auth workload와 제품 metric 검증
- [`auth-session.md`](./auth-session.md): 로그인 비밀번호 검증 포화와 renewal token 재사용 경보의 조사·대응

Infrastructure 배포, DB, 관측 stack과 그 incident·rollback 절차는 그 infra 구성 요소의 `runbooks/`(`infra/release/runbooks/`,
`infra/database/runbooks/`, `infra/observability/runbooks/`, `infra/rehearsal/runbooks/`)가 소유한다. 제품 기능(로그인·session, 공개 법적 문서
읽기)의 incident 대응은 이 디렉터리가 소유한다.
Production release는 `infra/release/runbooks/production-release-readiness.md`에서 시작하고 실제
component 결과의 집계와 최종 판정은
`infra/release/runbooks/production-release-evidence.md`의 형식으로
[실제 값의 기록 위치](../../infra/release/runbooks/production-release-evidence.md#실제-값의-기록-위치)에 남긴다.
