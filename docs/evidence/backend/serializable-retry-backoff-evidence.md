# Serializable retry backoff evidence

> **Audience:** human-to-human portfolio, onboarding, and engineering discussion reference.
> 이 문서는 재시도 규칙의 owner가 아닙니다. 현재 재시도 횟수·대기·소진 응답은
> [platform/database README](../../../apps/api/src/platform/database/README.md#serializable-transaction-재시도)가 소유합니다.

같은 요청을 동시에 보냈을 때 직렬화 충돌 재시도를 다 쓰고 500이 나던 문제의 측정 방법, 원인, 대안, 수정 전후 측정을 기록합니다.
요청 수·응답 status·시간은 §2의 명령이 남긴 요청 log로 다시 산출합니다.

## 1. 문제와 관측

API의 mutation은 대부분 공통 helper `runSerializableTransaction`으로 돌고, 이 helper는 직렬화 충돌(SQLSTATE 40001)이 나면
transaction을 다시 실행했습니다. 그런데 같은 요청을 동시에 두 번 보내는 통합 test가 CI에서 가끔
`expected 201 "Created", got 500 "Internal Server Error"`로 실패했습니다.

- 신고: Monorepo CI run `47393439195` attempt 1. 같은 commit에서 실패한 job만 다시 돌린 attempt 2는 통과했습니다.
- 차단: Monorepo CI run `48607366547`. Web build 의존성 하나만 바꾼 PR이었습니다.

북마크와 매칭 해제도 같은 helper를 씁니다. 로컬에서는 같은 test를 60번씩 반복해도 실패가 없어(§3) 원인을 바로 볼 수 없었습니다.

## 2. 측정 방법과 재현 명령

CI와 로컬의 차이를 commit 속도로 보고, 일회용 PostgreSQL 18에 `commit_delay`를 걸어 느린 commit을 흉내 냈습니다. 이 설정은
commit을 disk에 쓰기 전에 정한 시간만큼 기다리게 합니다. 그 DB에서 동시 요청 통합 test 네 개(같은 신고 2건, 같은 차단 2건,
서로 차단 2건, 같은 북마크 2건)를 60번씩 반복합니다.

```bash
docker run -d --rm --name retry-evidence-pg -p 127.0.0.1:55703:5432 \
  -e POSTGRES_DB=dormduri -e POSTGRES_USER=dormduri_dev -e POSTGRES_PASSWORD=dormduri_dev_password \
  postgres:18.7-alpine postgres -c commit_siblings=0 -c commit_delay=10000

DATABASE_URL='postgresql://dormduri_dev:dormduri_dev_password@127.0.0.1:55703/dormduri?schema=public' \
  pnpm --dir apps/api exec vitest run --config ./vitest.config.integration.ts --maxWorkers=1 \
  --testTimeout=600000 --repeats=59 test/integration/social-safety -t 'concurrent|replay는 idempotent' > measure.log

rg -c '"operation":"http_request".*"statusCode":5' measure.log   # 5xx 응답 수, 없으면 출력 없음
```

- 한 번 측정에 요청 480건입니다(test 4개 × 60번 × 2건). 시간은 요청 log의 `durationMs`이고, p95는 작은 값부터 세어
  95% 자리의 값입니다.
- `commit_delay` 단위는 마이크로초입니다. 10000은 10ms, 30000은 30ms, 0은 지연 없음입니다.
- 수정 전은 `apps/api/src/platform/database/prisma.service.ts`만 `a3de04b2` 판으로 되돌려 쟀습니다. 대안은 그 파일의 기본 시도 수
  `maxRetries`와 `serializable-transaction-retry.ts`의 `RETRY_BACKOFF_BASE_MS`만 바꿔 쟀습니다.

## 3. Baseline (`a3de04b2`, 2026-12-12)

| 요청                     | 5xx(10ms) | p50/p95(10ms) | 5xx(30ms) | p50/p95(30ms) |
| ------------------------ | --------- | ------------- | --------- | ------------- |
| 같은 신고 2건            | 1/120     | 49/89ms       | 1/120     | 82/125ms      |
| 차단 2건(같은 대상·서로) | 0/240     | 58/104ms      | 0/240     | 73/120ms      |
| 같은 북마크 2건          | 4/120     | 45/73ms       | 13/120    | 84/131ms      |

지연이 없을 때는 5xx가 0/480이었습니다. 5xx는 모두 500이었고, CI에서 관측한 신고 실패와 같은 test에서 같은 문구로 났습니다. 차단은 이
측정에서 나지 않았지만 CI에서는 관측됐습니다.

## 4. 원인

1. 두 요청이 같은 행을 읽고 씁니다. PostgreSQL은 둘 중 하나를 직렬화 충돌로 취소합니다.
2. 취소는 이긴 transaction이 commit을 끝내기 **전에** 일어날 수 있습니다. 측정 중 PostgreSQL log에 남은 취소 사유는 모두
   `Canceled on identification as a pivot`이었습니다(`docker logs retry-evidence-pg`).
3. Helper는 기다리지 않고 바로 다시 시작했습니다. 이긴 transaction은 아직 commit을 쓰는 중이라 같은 상대와 다시 충돌합니다.
4. 시도 세 번이 이긴 쪽의 commit 한 번 안에서 모두 끝나면 마지막 충돌 오류가 그대로 나가고, 오류 매핑상 500이 됩니다.

측정도 이 설명과 맞습니다. 지연이 없으면 실패가 없었고, 지연을 10ms에서 30ms로 늘리자 5xx가 5건에서 14건으로 늘었습니다.

## 5. 대안과 기각

| 정책                    | 5xx(10ms) | 5xx(30ms) | 판단 | 이유                                                                     |
| ----------------------- | --------- | --------- | ---- | ------------------------------------------------------------------------ |
| 3번, 대기 없음(수정 전) | 5/480     | 14/480    | 기각 | 문제의 원인입니다.                                                       |
| 4번, 대기 없음          | 1/480     | 12/480    | 기각 | 한 번 더 시도해도 같은 commit 안에서 끝날 수 있습니다.                   |
| 3번, 기준 대기 50ms     | 0/480     | 0/480     | 기각 | 이 측정에서는 차이가 없고, 100ms 지연에서는 7/300이 실패했습니다.        |
| 4번, 기준 대기 50ms     | 0/480     | 0/480     | 채택 | 넷째 시도는 세 번 모두 충돌한 요청에만 생겨 다른 요청을 늦추지 않습니다. |

- 세 번과 네 번은 commit 지연을 100ms로 늘린 비교에서 갈렸습니다. 같은 신고 4건, 같은 차단 4건, 같은 북마크 2건과 4건, 양쪽 매칭
  해제와 메시지 전송을 각각 동시에 60번씩 실행했습니다. 기준 대기 50ms에서 하나라도 실패한 실행이 세 번은 7/300, 네 번은
  0/300이었습니다.
- 기준 대기 50ms는 첫 충돌 뒤 25~50ms, 다음 충돌 뒤 50~100ms, 그다음 100~200ms 안에서 무작위로 기다린다는 뜻입니다. 무작위로
  나누는 까닭은 동시에 진 요청들이 같은 때에 다시 부딪히지 않게 하려는 것입니다.
- 대기는 transaction 밖에서 합니다. 기다리는 동안 DB 연결을 잡지 않습니다.
- 호출부마다 upsert나 advisory lock으로 합치기는 재지 않고 기각했습니다. Helper를 부르는 파일이 50개이고, 매칭 해제와 메시지
  전송처럼 한 행으로 합칠 수 없는 경쟁에는 맞지 않습니다.

그래도 모든 시도가 충돌하면 500 대신 503 `TRANSACTION_RETRY_EXHAUSTED`와 `Retry-After: 1`로 답합니다. 그 transaction이 저장한 것이 없어
같은 요청을 다시 보낼 수 있습니다. 한 요청이 transaction을 여러 개 쓰면 먼저 끝난 것의 저장은 남습니다. 신고와 함께 차단하기에서 마지막
결과 기록만 소진되는 경우는 다시 보내면 중복 없이 끝나는지 통합 test로 확인합니다.

## 6. 수정 전후 측정 (2026-12-12)

| 요청                     | commit 지연 | 5xx 수정 전 → 후 | p50/p95 수정 전 | p50/p95 수정 후 |
| ------------------------ | ----------- | ---------------- | --------------- | --------------- |
| 같은 신고 2건            | 10ms        | 1/120 → 0/120    | 49/89ms         | 77/142ms        |
| 차단 2건(같은 대상·서로) | 10ms        | 0/240 → 0/240    | 58/104ms        | 65/150ms        |
| 같은 북마크 2건          | 10ms        | 4/120 → 0/120    | 45/73ms         | 66/118ms        |
| 합계                     | 10ms        | 5/480 → 0/480    | 51/99ms         | 66/142ms        |
| 같은 신고 2건            | 30ms        | 1/120 → 0/120    | 82/125ms        | 116/187ms       |
| 차단 2건(같은 대상·서로) | 30ms        | 0/240 → 0/240    | 73/120ms        | 79/152ms        |
| 같은 북마크 2건          | 30ms        | 13/120 → 0/120   | 84/131ms        | 82/165ms        |
| 합계                     | 30ms        | 14/480 → 0/480   | 78/125ms        | 80/168ms        |

5xx는 0이 됐고, 그 대신 충돌한 요청이 늦어져 전체 p95가 10ms 지연에서 99ms → 142ms, 30ms 지연에서 125ms → 168ms로 늘었습니다. 이 측정의
요청은 모두 같은 때에 보낸 짝이 있어 충돌이 평소보다 잦습니다. 충돌하지 않은 요청에는 대기가 없습니다.

회귀 보호:

- Helper unit test가 시도 수와 대기 시간을 가짜 시계로 확인하고, 통합 test가 실제 PostgreSQL 충돌에서 재시도 성공과 소진을 확인합니다.
- 신고·차단·북마크 통합 test가 소진 때 503·`Retry-After`·저장 0건과, 다시 보냈을 때의 성공을 확인합니다.
- 비밀번호 변경·재설정, 회원가입, session 갱신 unit test가 소진 오류를 다른 실패로 바꾸지 않는지 확인합니다.

## 7. 한계와 재측정 조건

- 로컬 단일 장비에서 쟀고, HTTP 측정은 요청 2건의 경합뿐입니다. `commit_delay`는 느린 disk를 흉내 낸 값이고 CI나 운영의 commit 시간이 아닙니다.
- 실패가 드문 경로는 이 표본으로 차이를 말할 수 없습니다. 신고의 1/120 → 0/120이 그렇습니다.
- 시도 세 번과 네 번의 차이는 HTTP 480건 측정에 나타나지 않았고, §5의 100ms 비교에서만 나타났습니다. 그 비교는 command를 직접
  부르는 일회성 test로 쟀고 저장소에 남기지 않아, §2 명령으로는 다시 만들 수 없습니다.
- 모든 시도가 충돌할 가능성은 남습니다. 이때의 응답이 503입니다.
- 시도 수, 대기 시간, PostgreSQL major 판, helper의 격리 수준이 바뀌면 §2 명령으로 다시 잽니다.

## 8. Interview map

- 재시도가 있는데 왜 500이 났나: §4. 재시도 세 번이 이긴 쪽의 commit보다 빨리 끝났습니다.
- 로컬에서 안 나는 실패를 어떻게 재현했나: §2. `commit_delay`로 commit만 늦췄습니다.
- 왜 시도 수만 늘리지 않았나: §5의 "4번, 대기 없음" 행.
- 무엇을 대가로 냈나: §6. 충돌한 요청의 응답이 늦어졌습니다.
- 무엇이 아직 측정되지 않았나: §7.
