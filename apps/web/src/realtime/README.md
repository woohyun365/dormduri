# realtime

`apps/web/src/realtime`은 브라우저가 사용자 API의 실시간 연결을 열고 지키는 방법을 소유합니다. 무엇을 받아 무엇을 할지는 부르는
기능([notifications](../notifications/README.md))이 정합니다. 계약은 `@repo/shared/realtime`, server 쪽 규칙은
[API realtime](../../../api/src/platform/realtime/README.md), 경로 결정은 [BFF 결정 기록](../../../../docs/architecture/decisions/bff.md)입니다.

- `realtimeConnection.ts`: namespace 하나의 websocket 연결. `realtimeApi.ts`: ticket 받기와 연결 실패 신호.
- 연결마다 새 ticket을 씁니다. ticket은 한 번만 쓰이므로 Socket.IO의 자동 재연결은 끕니다.
- 실패하거나 끊기면 2초, 8초, 20초, 60초(앞뒤로 절반까지 흩음) 뒤에 다시 하고, 그래도 안 되면 5분 동안 쉽니다. 쉰 뒤에는 page를 옮기거나
  탭으로 돌아올 때 다시 시작합니다. 1분 넘게 이어진 연결만 처음부터 다시 셉니다.
- server가 기다리라고 한 시간(`REALTIME_RATE_LIMITED`, ticket 429)은 그만큼 기다립니다.
- `SESSION_ENDED`는 새 ticket을 곧바로 한 번 받아 봅니다(이 브라우저가 새 session을 가졌을 수 있음). `RECONSENT_REQUIRED`·
  `ACCOUNT_RESTRICTED`와 ticket의 401·403은 다시 연결하지 않습니다.
- 연결이 열린 것으로 보는 때는 붙은 지 1초 뒤입니다. server가 ticket을 확인하고 회원의 방에 넣는 일이 그 사이에 끝나, 그 뒤 다시 읽으면
  빠지는 event가 없습니다.
- 연결 실패는 이유마다 document에 한 번만 알리고 회원을 식별하는 값을 싣지 않습니다. 기기가 offline이면 세지 않습니다.

검사: `realtimeConnection.test.ts`, `realtimeApi.test.ts`.
