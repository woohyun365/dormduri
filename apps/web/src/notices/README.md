# notices

`/notices` 전용 공지사항 page boundary다.

## 책임

- `GET /api/notices`, `GET /api/notices/:noticeId` BFF를 통해 global 1:N 공지 list/detail을 읽는다.
- 띠 묶음(`GET /api/notices/banner`)과 회원 닫기 기록(`/api/notices/dismissals`) BFF route는 있고, 띠와 공지 창 화면은 아직 없다.
- 공지 preview와 본문을 표시하되, 개인 알림함이나 support ticket 본문과 섞지 않는다.
- `/notices`는 public route다. 로그인 여부와 무관하게 공개 공지만 읽고, 개인 알림·문의 상태는 조회하지 않는다.
- HomeTab은 공지사항 목록/상세/error를 fetch하지 않고 `/notices` 진입 CTA만 제공한다.
- Admin 공지 작성/CMS는 이 boundary의 책임이 아니다.

## 구조

- `api/`: page-local BFF client와 shared contract parse.
- `components/`: 공지 list/article/chip UI.
- `model/`: 날짜/필터/view model mapper.
- `__tests__/`: client와 mapper/API 회귀 테스트.
