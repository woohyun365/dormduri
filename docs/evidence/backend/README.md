# Backend evidence

API의 HTTP·runtime·성능 개선 근거 기록입니다. 현재 규칙과 동작은 owner 문서가 소유합니다.

- HTTP adapter·trust proxy·응답 동작: [platform/http](../../../apps/api/src/platform/http/README.md)
- Log·metrics route template: [platform/observability](../../../apps/api/src/platform/observability/README.md)
- Transaction 재시도: [platform/database](../../../apps/api/src/platform/database/README.md#serializable-transaction-재시도)
- 실시간 연결·전달: [realtime](../../../apps/api/src/realtime/README.md)
- BE 설계 결정: [BE 결정 기록](../../architecture/decisions/be.md)

| 문서                                                                            | 기록                                                                                                                                                              |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [HTTP adapter evidence](./http-adapter-evidence.md)                             | Express에서 NodeAdapter로 바꾼 작업의 처리량·요청당 CPU 전후, go/no-go 판정, 응답 동작 전후, lockfile·보안 하한 변화, 기각한 대안                                 |
| [Serializable retry backoff evidence](./serializable-retry-backoff-evidence.md) | 같은 요청을 동시에 보냈을 때 직렬화 충돌 재시도를 다 쓰고 500이 나던 문제의 재현 방법, 원인, 대안 비교, 재시도 사이 대기를 넣은 전후의 5xx 수와 응답 시간         |
| [Verification concurrency evidence](./verification-concurrency-evidence.md)     | 여러 사람이 동시에 인증 code를 요청하거나 가입하면 503이 나던 문제의 재현 방법, index page 단위 충돌이라는 원인, 대안 비교, 격리 수준을 바꾼 전후의 503·재시도 수 |
| [Realtime platform evidence](./realtime-platform-evidence.md)                   | 닫힌 채팅의 실시간 등록을 풀기 전후의 DB 호출 수, instance 둘의 DB 연결 수, session이 끝난 뒤 열린 연결이 끊기기까지의 시간, 기각한 대안                          |
