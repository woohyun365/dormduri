# notifications

`apps/web/src/notifications`는 회원 알림의 controller와 안 읽은 수를 소유합니다. 화면은 [screens/notifications](../screens/notifications/README.md),
규칙은 [알림함 정책](../../../../docs/policies/notification-inbox.md), 응답과 실시간 event의 모양은
[`@repo/notifications-contract`](../../../../packages/notifications/contract/README.md)의 받는 schema입니다.

## 구조

| 파일                           | 책임                                                                                          |
| ------------------------------ | --------------------------------------------------------------------------------------------- |
| `NotificationsPageClient.tsx`  | 알림함(`/notifications`) controller                                                           |
| `NotificationWindow.tsx`       | 종 아래의 최근 알림 창 controller                                                             |
| `NotificationFeedProvider.tsx` | root layout에 서는 자리. 로그인한 page가 처음 따를 때 feed를, 종을 처음 누를 때 창을 내려받음 |
| `feed/notificationFeed.ts`     | document 하나에 하나인 feed: 안 읽은 수, 새로 온 알림, 다시 읽을 때                           |
| `hooks/useNotificationFeed.ts` | page가 feed를 따르고 그 수를 읽는 hook                                                        |
| `hooks/useSeenTarget.ts`       | 상세 page가 보여 준 문의·신고·조치의 알림을 읽음으로 함(`NI-R19`)                             |
| `hooks/useInbox.ts`            | 알림함과 창이 함께 쓰는 상태: 두 목록, 누른 줄, 모두 읽음, 새 알림                            |
| `hooks/useInboxList.ts`        | 목록 하나(전체·안 읽음)의 읽기, 더 보기, 다시 읽기                                            |
| `model/inboxPages.ts`          | 새 알림·다음 쪽·다시 읽은 목록을 화면의 목록에 합치는 순수 규칙                               |
| `api/notificationsApi.ts`      | BFF 호출                                                                                      |

## 규칙

- 원본은 서비스의 목록과 안 읽은 수입니다(`NI-R2`). 목록의 항목은 줄(`NI-R18`)입니다. 알림이 오면 같은 문의나 신고의 줄을 맨 위로 옮겨 그 알림으로
  바꾸고, 그런 줄이 없으면 맨 위에 한 번 더합니다. 안 읽은 같은 종류의 줄이면 그 줄의 개수에 하나를 더하고, 방금 누른 줄이면 하나부터 다시
  셉니다. 받은 알림만으로 줄을 다 알 수 없으면 목록을 다시 읽습니다(`needsReread`). 신고의 이름을 모를 때, 안 읽은 줄에 이어 올 때(다른 탭에서 읽었거나 다른 종류의 줄 아래 같은 종류가 있었을 수 있음), 아직 읽지 않은 다음 쪽에 줄이 있을 수 있을 때입니다. 안 읽은 수는 더하지 않고 다시 읽습니다. 그래서 같은
  event가 두 번 오거나 하나를 놓쳐도 수가 틀린 채 남지 않습니다. 목록을 읽는 사이에 온 알림은 그 답에 없어도 목록에 남습니다.
- 연결이 열릴 때마다, 숨겼던 탭으로 돌아올 때, 보이는 탭의 네트워크가 돌아올 때 수와 목록을 다시 읽습니다. 다시 읽기가 실패하면 보던 것을
  둡니다. 숨긴 탭은 네트워크가 돌아와도 다시 보일 때까지 연결하지 않습니다.
- websocket이 막혀도 알림함과 안 읽은 수는 그대로 동작하고 화면에 오류를 내지 않습니다. 연결 규칙은 [realtime](../realtime/README.md)입니다.
- 연결은 page를 옮겨도 이어지고, 따르는 page가 없어진 지 3초 뒤나 탭을 숨긴 지 1분 뒤에 닫습니다(회원 하나가 동시에 여는 연결에 상한이 있음).
- 막대에 알림 아이콘이 있는 page의 controller는 [`src/hooks`](../hooks/useUnreadNotifications.ts)의 `useUnreadNotifications(signedIn)`으로 안 읽은 수를 화면에 넘깁니다. server가 그리는
  page는 `SignedInGate`가 `UnreadCountContext`로 넘깁니다. provider가 없는 자리(test·story)에서는 수가 0이고 아무것도 요청하지 않습니다.
- 열어 둔 page를 새 알림에 맞춰 다시 읽는 controller는 [`src/hooks`](../hooks/useNotificationSignals.ts)의 `useNotificationSignals`를 씁니다. 안 읽은 수도 함께
  돌려줍니다. 지금은 문의 상세가 씁니다([Support](../screens/support/README.md#controller)).
- 로그인이 끝났거나 재동의가 필요하면 알림함은 그 화면으로 보냅니다. 다른 page는 쓰던 글을 잃지 않게 그대로 두고, 그 page의 다음 요청이
  보냅니다. 열어 둔 문의 상세는 새 알림이 오거나 놓친 것이 있을 때 스스로 다시 읽으므로 그 답에 따라 로그인이나 재동의 화면으로 가고, 그때
  쓰던 글은 남지 않습니다.
- 문의·신고·조치 상세는 자기 읽기의 답이 온 뒤, 화면에 있는 가장 새 소식의 때까지만 읽음으로 합니다(`NI-R19`). 이 기기에 남아 있던 내용을 먼저 그린
  동안에는 하지 않습니다. 안 읽은 알림이 있고 탭이 보일 때 한 번 보내고, 읽음이 된 것이 있으면 수와 열어 둔 창의 목록을 다시 읽습니다(`onSeen`). 실패해도 회원에게 알리지 않고 수나 탭이 바뀔 때 다시 보냅니다. 이용이 제한된
  회원은 알림함을 쓰지 않으므로 보내지 않습니다.
- 어느 때까지의 알림을 보여 준 셈인지는 [`src/hooks/seenTargets.ts`](../hooks/seenTargets.ts)가 정합니다. 상세 controller들이 함께 씁니다.
- 종 아래 창은 알림함과 같은 상태(`useInbox`)와 같은 기억을 씁니다. 창을 연 것만으로는 읽음으로 하지 않습니다.
- 누른 줄은 답을 기다리지 않고 읽음으로 그리고, 표시하지 못하면 되돌리고 그 줄 아래에 알립니다. 이때 목록과 안 읽은 수를 다시 읽습니다. 답만 못 받고
  서비스에는 표시됐을 수 있고, 그사이 같은 줄에 온 알림의 개수가 서비스와 다를 수 있기 때문입니다. 다시 읽은 줄이 읽음이면 실패를 알리지 않습니다.
- 안 읽은 수를 아직 모르면 막대에는 수가 없고, 알림함의 '안 읽음' tab도 0 대신 수를 비웁니다. 이때 '모두 읽음'은 목록에 안 읽은 줄이 있으면
  누를 수 있습니다.

## 검사

- feed·목록 규칙: `feed/notificationFeed.test.ts`, `model/inboxPages.test.ts`.
- 상세를 연 읽음: [`src/hooks/seenTargets.test.ts`](../hooks/seenTargets.test.ts), `hooks/useSeenTarget.test.tsx`.
- 알림함과 다른 page의 안 읽은 수: `notificationsPage.test.tsx`. 종 아래 창: `notificationWindow.test.tsx`.
- route와 내려받는 자리: [`src/app/notifications-routes.test.ts`](../app/notifications-routes.test.ts).
