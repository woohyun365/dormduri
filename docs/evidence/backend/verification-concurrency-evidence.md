# Verification concurrency evidence

> **Audience:** human-to-human portfolio, onboarding, and engineering discussion reference.
> 이 문서는 인증 code 규칙의 owner가 아닙니다. 현재 규칙은 [인증 정책](../../policies/authentication.md) `AU-R93`이, transaction helper는
> [platform/database README](../../../apps/api/src/platform/database/README.md#lock으로-순서를-지키는-read-committed-transaction)가 소유합니다.

여러 사람이 동시에 인증 code를 요청하면 일부가 503으로 끝나던 문제의 재현 방법, 원인, 대안, 수정 전후 측정을 기록합니다. 같은 원인으로
동시 가입이 실패하던 문제는 §8에 적습니다.

## 1. 문제와 관측

Code 요청은 사람·목적별 advisory lock을 잡은 Serializable transaction이었습니다. 부하 시험 준비 중 가입 code 40건을 한 IP에서 동시에
보내자 6~12건이 503 `TRANSACTION_RETRY_EXHAUSTED`였고, 요청마다 IP를 달리하면 0건이었습니다(#1385, 2026-12-21). 한 IP의 실패는 관련
table에 3만 행씩 넣은 뒤에도 6~16건이었습니다.
학교 Wi-Fi처럼 IP 하나를 함께 쓰는 사람들만의 문제로 보였습니다.

## 2. 측정 방법과 재현 명령

실제 PostgreSQL 18에 서로 다른 40명의 요청을 `Promise`로 함께 시작하고, 실패한 요청 수와 재시도 수를 셉니다. DB 연결 pool은 제품 기본값
6입니다. IP와 table 크기를 바꾼 네 조건, HTTP 요청, code 확인을 한 spec이 잽니다. 실패하면 test 출력의 `failed`(실패한 요청의
사유)와 `retry`(재시도 수)가 측정값입니다.

```bash
docker run -d --rm --name verification-evidence-pg -p 127.0.0.1:55704:5432 \
  -e POSTGRES_DB=dormduri -e POSTGRES_USER=dormduri_dev -e POSTGRES_PASSWORD=dormduri_dev_password \
  postgres:18.7-alpine

# 수정 전을 잴 때만: 두 repository를 수정 전 판으로 되돌립니다.
git checkout 559fbe2b -- apps/api/src/auth/verification/request/auth-verification-request.repository.ts \
  apps/api/src/auth/verification/challenge/auth-verification-challenge.repository.ts

DATABASE_URL='postgresql://dormduri_dev:dormduri_dev_password@localhost:55704/dormduri?schema=public' \
  pnpm --dir apps/api exec vitest run --config ./vitest.config.integration.ts --maxWorkers=1 \
  test/integration/auth/verification/verification-concurrency.integration.spec.ts
```

## 3. Baseline (`559fbe2b`, 2026-12-22)

40건 중 503이 된 수입니다. 같은 명령을 다섯 번 돌린 값입니다.

| 조건                           | 503 (다섯 번)  |
| ------------------------------ | -------------- |
| 빈 table, 서로 다른 IP         | 14·13·12·11·10 |
| 빈 table, 한 IP                | 18·10·12·19·10 |
| 3만 행, 서로 다른 IP           | 0·0·0·0·0      |
| 3만 행, 한 IP                  | 19·12·13·11·12 |
| HTTP 가입 code 요청, 한 IP     | 16·8·11·13·13  |
| Code 확인·틀린 횟수 기록(80건) | 1·2·1·3·3      |

3만 행 조건은 처음 관측과 같은 모습입니다. 그러나 table이 비어 있으면 IP가 달라도 같은 비율로 실패했습니다. 서비스를 막 연 때가 이
조건에 가깝습니다.

## 4. 원인

1. PostgreSQL의 Serializable은 읽은 범위를 predicate lock으로 기억하고, index로 읽으면 그 범위가 행이 아니라 **index page**입니다
   ([Serializable Isolation Level](https://www.postgresql.org/docs/18/transaction-iso.html#XACT-SERIALIZABLE)).
2. Transaction은 요청 기록 둘(재요청 간격, 사람별 한도)과 대기 code를 읽은 뒤 같은 table에 씁니다. 다른 사람의 새 행이 내가 읽은 page에
   들어오면, 행이 겹치지 않아도 서로 읽고 쓴 것이 되어 한쪽이 취소됩니다.
3. 어느 page가 겹치는지는 table 크기와 planner가 고른 index가 정합니다. 읽는 문장을 Serializable transaction에서 실행하고
   `pg_locks`의 `SIReadLock`을 보면 다음과 같습니다.

| 읽기                              | 빈 table                               | 3만 행, 대기 code 2%               |
| --------------------------------- | -------------------------------------- | ---------------------------------- |
| 재요청 간격(`requestIpKey` index) | 모두 한 page                           | IP가 같으면 한 page, 다르면 흩어짐 |
| 사람별 한도(`subjectKey` index)   | 모두 한 page                           | 사람마다 흩어짐                    |
| 대기 code                         | 상태·시각 index의 한 page와 table page | 사람 index로 읽어 흩어짐           |

Key는 HMAC이라 table이 크면 사람마다 다른 page에 놓입니다. 그래서 큰 table에서는 IP로 찾는 읽기 하나만 한 page에 모이고, 한 IP에서만
실패했습니다. 대기 code가 하나도 없는 통계에서는 planner가 상태 index를 골라 3만 행이어도 IP와 무관하게 실패했습니다.

## 5. 대안과 기각

| 대안                                        | 판단 | 이유                                                                         |
| ------------------------------------------- | ---- | ---------------------------------------------------------------------------- |
| 재시도 횟수·간격을 늘림                     | 기각 | 충돌이 그대로라 동시 요청이 늘면 다시 소진되고, 이긴 요청도 늦어집니다.      |
| IP index를 지움                             | 기각 | 일회성 비교에서 빈 table은 IP와 무관하게 계속 실패했습니다(회차마다 6~14건). |
| Lock을 먼저 잡는 Read Committed transaction | 채택 | 같은 사람의 순서는 lock이 이미 지키고, 다른 사람의 page는 충돌이 아닙니다.   |

Read Committed로 낮춰도 되는 근거는 셋입니다.

- 재요청 간격과 한도를 정하는 요청 기록은 같은 lock을 잡은 발급만 더합니다. Lock을 얻은 뒤의 문장은 앞 요청이 commit한 기록을 봅니다.
- 메일 발송 결과는 lock 없이 code와 메일 상태를 바꿀 수 있지만, 갱신마다 상태 조건이 있어 먼저 끝난 쪽만 반영됩니다. 발송 쪽은
  Serializable로 남아 있어 겹치면 다시 읽습니다.
- Code 확인과 틀린 횟수 기록은 조건부 갱신 한 문장입니다.

## 6. 수정 전후 측정 (2026-12-22)

| 조건                       | 503 수정 전 | 503 수정 후 | 재시도 수정 전 | 재시도 수정 후 |
| -------------------------- | ----------- | ----------- | -------------- | -------------- |
| 빈 table, 서로 다른 IP     | 60/200      | 0/200       | 93~97          | 0              |
| 빈 table, 한 IP            | 69/200      | 0/200       | 91~102         | 0              |
| 3만 행, 서로 다른 IP       | 0/200       | 0/200       | 0~2            | 0              |
| 3만 행, 한 IP              | 67/200      | 0/200       | 92~103         | 0              |
| HTTP 가입 code 요청, 한 IP | 61/200      | 0/200       | -              | 0              |
| Code 확인·틀린 횟수 기록   | 10/400      | 0/400       | 100~119        | 0              |

재시도는 회차마다 센 수의 범위입니다. HTTP 조건의 수정 전 재시도는 세지 않았습니다.

회귀 보호:

- 위 spec이 다섯 목적의 code 요청과 code 확인에서 실패와 재시도가 모두 0인지 봅니다. 재시도까지 세므로 503이 우연히 나지 않은 회차도 잡습니다.
- 같은 사람의 동시 요청 10건은 한 IP에서 하나만, 여러 IP에서 사람별 한도 5건까지만 받고 대기 code는 하나만 남는지 봅니다. Lock을 빼면
  이 두 test가 실패합니다.
- 앞 code의 메일 수락과 새 요청이 겹쳐도 앞 code가 유효하거나 끝난 상태로만 남는지 봅니다.

## 7. 한계와 재측정 조건

- 로컬 단일 장비와 instance 하나로 쟀습니다. 운영 서버에서의 전후 비율은 재지 않았습니다.
- CPU를 일부러 밀리게 한 한 회차에서 code 확인 80건 가운데 6건이 충돌 재시도 없이 실패했습니다. 평소 0.3초에 끝나는 test가 5.2초
  걸렸습니다. 뒤에 event loop를 일부러 붙잡아 다시 재니 실패는 모두 `P2028`(정해진 시간 안에 transaction을 시작하지 못함)이었습니다.
  Prisma transaction의 연결 대기 상한 2초가 pool의 상한 5초보다 짧았기 때문입니다. 80건을 동시에 확인할 때 50ms마다 40~49ms를 붙잡으면
  12~41건이 실패했고, 상한을 5초로 맞춘 뒤에는 같은 조건에서 0건이었습니다(조건마다 한 번, 2026-12-23, #1428). 연결을 5초 넘게 못 얻으면
  여전히 실패합니다.
- §4의 page 관측, §5의 IP index 비교, 위 event loop 측정은 일회성 probe로 쟀고 저장소에 두지 않아 §2 명령으로는 다시 만들 수 없습니다.
  상한이 2초로 돌아가면 `apps/api/test/integration/platform/prisma-pool.integration.spec.ts`가 실패합니다.
- 비밀번호 재설정 제출과 메일 발송 결과 기록은 Serializable로 남아 있습니다. 여러 사람이 이 단계를 동시에 끝낼 때의 충돌은 재지 않았습니다.
- 격리 수준, 읽는 문장, index, PostgreSQL major 판이 바뀌면 §2 명령으로 다시 잽니다.

## 8. 가입 제출의 같은 문제 (#1707, 2027-01-02)

가입 제출도 grant lock을 잡은 Serializable transaction이었습니다. 회원이 거의 없을 때 서로 다른 40명이 함께 가입을 끝내면 일부가 503
`TRANSACTION_RETRY_EXHAUSTED`를 받았습니다. 서비스를 막 연 때가 이 조건입니다.

```bash
# §2의 일회용 DB를 씁니다. 수정 전을 잴 때만 가입 command를 되돌립니다.
git checkout 5a12cd3c2 -- apps/api/src/user/account-lifecycle/registration/signup.command.ts

DATABASE_URL='postgresql://dormduri_dev:dormduri_dev_password@localhost:55704/dormduri?schema=public' \
  pnpm --dir apps/api exec vitest run --config ./vitest.config.integration.ts --maxWorkers=1 \
  test/integration/user/auth/signup-concurrency.integration.spec.ts -t '서로 다른 40명'
```

| 40명이 동시에 가입 (다섯 번) | 수정 전 (`5a12cd3c2`) | 수정 후   |
| ---------------------------- | --------------------- | --------- |
| 503을 받은 사람              | 0·20·0·0·0            | 0·0·0·0·0 |
| 충돌 재시도                  | 23·106·10·36·15       | 0·0·0·0·0 |

503은 회차마다 나지 않지만 재시도는 모든 회차에 났습니다. 그래서 회귀 test는 503과 재시도가 모두 0인지 봅니다.

**원인.** 가입은 계정, 프로필, 닉네임, 학적, 동의, 세션, 보안 사건을 여러 table에 쓰면서 외래 key와 unique 확인, 재가입 제한, 이을 기록을
읽습니다. 회원이 적으면 이 읽기가 모든 가입에 같은 index page이거나 index 전체입니다.

- 수정 전 가입 여섯 건의 `SIReadLock`을 보니 계정과 프로필의 기본 key, 동의 기록, grant index는 같은 page를, 재가입 제한과 이을 기록
  index는 전체를 여섯 건이 함께 기억했습니다(일회성 관측).
- PostgreSQL log에서 취소된 문장은 동의 기록·보안 사건·세션의 INSERT, 계정 조회, COMMIT에 걸쳐 있었습니다. 한 table의 문제가 아니라서
  읽기 하나를 고치는 것으로는 없어지지 않습니다.

**고침.** 가입을 Read Committed로 낮추고, Serializable이 대신 지켜 주던 겹침을 하나씩 다른 수단으로 지킵니다.

| 겹치는 일                    | 지키는 수단                                                                                           |
| ---------------------------- | ----------------------------------------------------------------------------------------------------- |
| 같은 grant로 두 번 가입      | 첫 문장의 advisory lock과 grant의 조건부 소비                                                         |
| 같은 이메일, 같은 닉네임     | unique 제약                                                                                           |
| 같은 이메일의 탈퇴           | 계정 행을 넣는 문장이 탈퇴의 commit을 기다리고, 재가입 제한과 이을 기록은 그 뒤에 읽습니다.           |
| 이어질 차단을 상대가 푸는 일 | 가입은 이을 차단 행을 `FOR SHARE`로 잠그고, 풀기는 그 행을 조건부로 갱신한 뒤에 이어진 행을 지웁니다. |

가입이 읽기만 하는 다른 행은 단과대, 약관 판, 차단한 회원의 탈퇴 여부입니다. 이 행들은 지키는 수단을 두지 않았습니다. 가입과 겹쳐 바뀌어도
가입이 먼저 끝난 것과 결과가 같기 때문입니다. 약관 게시와 철회, 차단한 회원의 탈퇴는 새 회원의 행을 읽고 판단하지 않고, 단과대를 바꾸는 제품
code는 없습니다.

재시도를 늘리는 안은 §5와 같은 이유로, 가입 transaction 안의 읽기를 밖으로 빼는 안은 외래 key와 unique 확인의 읽기가 그대로 남아
기각했습니다.

회귀 보호는 위 spec입니다. 가입을 Serializable로 되돌리거나, 재가입 제한을 계정 행보다 먼저 읽거나, `FOR SHARE`를 빼거나, 풀기에서 이어진
행을 지우지 않으면 해당 test가 실패하는 것을 하나씩 바꿔 확인했습니다.

로컬 단일 장비와 instance 하나의 값이고, 비밀번호 hash는 미리 만들어 transaction이 겹치게 했습니다. 운영에서의 비율은 재지 않았습니다.

## 9. Interview map

- 서로 다른 사람의 요청이 왜 충돌했나: §4. 행이 아니라 index page를 읽은 것으로 기억합니다.
- 왜 처음에는 한 IP의 문제로 보였나: §4. Table이 크면 IP index의 page만 겹칩니다.
- 격리 수준을 낮춰도 안전한 이유는: §5의 근거 셋.
- 가입에서는 격리 수준 대신 무엇이 겹침을 막나: §8의 표.
- 무엇이 아직 측정되지 않았나: §7.
