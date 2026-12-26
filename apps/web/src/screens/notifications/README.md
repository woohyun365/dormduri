# Notifications

`apps/web/src/screens/notifications`는 알림함(`/notifications`) 화면과 renderer 중립 model을 소유합니다. route와
controller([`src/notifications`](../../notifications/README.md))는 공개 entry `index.ts`만 import합니다. 화면 계층 공통 규칙은
[새 화면 계층 README](../README.md), 알림의 종류와 내용 규칙은
[notification-inbox.md](../../../../../docs/policies/notification-inbox.md)를 따릅니다.

## 제품 책임

- 최신순 목록을 한국 날짜의 묶음(오늘·어제·이번 주·이전, 주는 월요일부터) 아래에 두고 20개씩 더 봅니다.
- '안 읽음' tab은 서비스가 거른 목록이고, 그 수는 막대의 종과 같은 서비스의 수입니다. '전체' tab에는 수를 두지 않습니다.
- 줄에는 무슨 일인지, 문의 알림이면 본인 문의의 제목, 보낸 사람(서비스·운영팀·상대 회원)과 시각을 둡니다. 문의·신고·대화의 내용은 두지 않습니다.
- 문의 알림은 그 문의를, 신고 알림은 그 신고를 엽니다. 대화 알림은 아직 여는 화면이 없어 화살표 없이 읽음 표시만 합니다. 그 화면을 여는 변경이
  `model/notificationRows.ts`의 `pathOf`에 주소를 더합니다.
- 이 build가 모르는 종류는 여는 화면이 없는 일반 문장 한 줄입니다.
- 화면을 보는 동안 온 알림은 맨 위에 더하고 보조기술에 문장으로 알리며, 초점은 옮기지 않습니다. 더 보기로 불러온 쪽만 첫 줄로 초점을 옮깁니다.
- 알림 설정은 없습니다.

## 파일

| 파일                                 | 책임                                         |
| ------------------------------------ | -------------------------------------------- |
| `components/NotificationsScreen.tsx` | 화면: 두 목록, 모두 읽음, 더 보기, 읽기 상태 |
| `model/notificationRows.ts`          | 알림을 줄로 바꾸기, 날짜 묶음, 여는 주소     |
| `model/notificationCopy.ts`          | 화면 문구와 종류마다의 문장                  |

종류를 더하는 변경은 `notificationCopy.ts`의 문장, `notificationRows.ts`의 주소, `NotificationsScreen.tsx`의 아이콘을 함께 더합니다. 빠지면
typecheck가 실패합니다.

검사: `model/notificationRows.test.ts`, `components/NotificationsScreen.test.tsx`, Storybook `Notifications/Page/Inbox`.
