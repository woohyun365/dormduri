# Notifications

`apps/web/src/screens/notifications`는 알림함(`/notifications`) 화면, 종 아래의 최근 알림 창과 renderer 중립 model을 소유합니다. route와
controller([`src/notifications`](../../notifications/README.md))는 공개 entry `index.ts`만 import합니다. 화면 계층 공통 규칙은
[새 화면 계층 README](../README.md), 알림의 종류와 내용 규칙은
[notification-inbox.md](../../../../../docs/policies/notification-inbox.md)를 따릅니다.

## 제품 책임

- 최신순 목록을 한국 날짜의 묶음(오늘·이번 주·이전, 주는 월요일부터, Owner 2026-12-28) 아래에 두고 20개씩 더 봅니다. 월요일에 보는 어제는 이전입니다.
- '안 읽음' tab은 서비스가 거른 목록이고, 그 수는 막대의 종과 같은 서비스의 수입니다. '전체' tab에는 수를 두지 않습니다.
- 줄은 무엇에 대한 일인지로 시작하는 한 문장과 시각입니다(Owner 2026-12-28). 굵은 앞부분은 본인 문의의 제목, 본인 신고 기록에 보이는 신고 종류와
  상대 이름, 대화 상대의 닉네임입니다. 문의·신고·대화의 내용은 두지 않습니다.
- 같은 문의나 같은 신고의 알림은 한 줄입니다(`NI-R18`). 줄은 가장 새 알림의 문장이고, 답변이 둘 이상이면 문장에 개수를 넣습니다.
- 줄 앞의 원(48px)은 종류의 그림이고, 대화는 상대 닉네임의 첫 글자입니다. 그림은 꾸밈이라 대체 글이 없고, 종류는 문장이 말합니다. 보낸 사람(서비스·운영팀)은
  화면 읽기 프로그램만 읽습니다.
- 안 읽은 줄은 옅은 바탕(`unread-weak`), 오른쪽 점, 브랜드 색 시각으로 보이고 화면 읽기 프로그램은 '안 읽음'을 먼저 읽습니다. 줄을 상자나 선으로 나누지
  않습니다. 바탕은 휴대전화에서 화면 폭 가득이고, md부터 모서리가 둥근 띠입니다. 화면의 바탕은 `layer-plain`(밝은 화면에서 흰색)입니다.
- 창은 전체 목록의 최근 다섯 줄을 알림함과 같은 줄로 보이고, '모두 읽음'과 알림함으로 가는 link를 둡니다. 여는 것만으로는 읽음이 되지 않습니다. 열고
  닫는 동작과 창의 틀은 [회원 머리](../README.md#회원-머리)의 종(`@/screens/ui/nav`)이 갖습니다.
- 문의 알림은 그 문의를, 신고 알림은 그 신고를, 조치와 닉네임 안내는 그 조치를 엽니다. 대화 알림은 아직 여는 화면이 없어 누르면 읽음 표시만 합니다. 그 화면을 여는 변경이
  `model/notificationRows.ts`의 `pathOf`에 주소를 더합니다.
- 이 build가 모르는 종류는 여는 화면이 없는 일반 문장 한 줄입니다.
- 화면을 보는 동안 온 알림은 맨 위에 더하고 보조기술에 문장으로 알리며, 초점은 옮기지 않습니다. 더 보기로 불러온 쪽만 첫 줄로 초점을 옮깁니다.
- 제목 오른쪽의 '모두 읽음' 옆 '지우기'로 줄을 골라 지웁니다([골라 지우기](../README.md#회원-화면의-틀), `NI-R20`). 안 읽은 줄도 고르고, 모인 줄은 통째로 지웁니다. 열린 tab의 읽힌 줄에서
  고르며, tab을 바꾸면 고르기가 끝납니다. 종 아래 창에는 없습니다.
- 알림 설정은 없습니다.

## 파일

| 파일                                      | 책임                                     |
| ----------------------------------------- | ---------------------------------------- |
| `components/NotificationsScreen.tsx`      | 알림함: 두 목록, 더 보기, 읽기 상태      |
| `components/NotificationWindowScreen.tsx` | 종 아래 창: 최근 다섯 줄, 읽기 상태      |
| `components/NotificationRows.tsx`         | 두 화면이 함께 쓰는 줄, 모두 읽음        |
| `components/kindMarks.ts`                 | 종류마다의 그림과 원의 색                |
| `model/notificationRows.ts`               | 알림을 줄로 바꾸기, 날짜 묶음, 여는 주소 |
| `model/notificationCopy.ts`               | 화면 문구와 종류마다의 문장              |

신고 이름은 신고 기록과 같은 [`../ui/model/reportNames.ts`](../ui/model/reportNames.ts)가 만듭니다.

종류를 더하는 변경은 `notificationCopy.ts`의 문장, `notificationRows.ts`의 주소, `kindMarks.ts`의 그림과 원의 색을 함께 더합니다. 빠지면
typecheck가 실패합니다.

## 그림

`components/art/`의 그림 12개는 Codex CLI의 그림 생성으로 이 서비스에 맞게 새로 만든 것입니다(2026-12-28, Owner가 고른 '입체 물건'). 원본 PNG에서 흰 바탕을 지우고
34px 자리의 네 배 남짓인 144px webp(3~6KB)로 줄였습니다. 새 종류의 그림도 같은 모양(한 물건, 정면, 울트라마린과 크림색 바탕에 뜻의 색 하나, 글자 없음)으로 만듭니다.

검사: `model/notificationRows.test.ts`, `components/NotificationsScreen.test.tsx`, Storybook `Notifications/Page/Inbox`·`Notifications/Window/Bell`. 창은 `src/notifications/notificationWindow.test.tsx`가 봅니다.
