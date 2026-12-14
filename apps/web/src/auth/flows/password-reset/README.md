# Web password reset

`apps/web/src/auth/flows/password-reset`은 공개 비밀번호 찾기의 controller입니다. 로그인한 사람의 redirect, 단계 상태를 들고 시각을
넘기는 일과 인증 만료, BFF 호출을 소유하고, 화면과 문구, 단계와 전환·실패 변환 같은 순수 규칙은
[`@/screens/auth`](../../../screens/auth/README.md)가 소유합니다. 코드 발급과 메일 발송, 비밀번호 변경과 session 종료는 API가, 인증 증명 cookie는 BFF가 소유합니다. 로그인한 사람의 비밀번호
변경은 이 흐름이 아닙니다.

## 흐름

| 단계          | 여기서 하는 일                                                                                                                         | 다음으로 가는 조건 |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| 1 학교 이메일 | 인증 코드 요청·확인(`useEmailCode`, 가입과 같음). 확인되면 바로 다음 단계                                                              | 이메일 인증        |
| 2 새 비밀번호 | 조건과 확인 입력을 검사하고 저장 요청                                                                                                  | 저장 성공          |
| 변경 완료     | 새 비밀번호로 다시 로그인하라고 알리고 로그인으로 보냄(`/login?reset=success`). 이 주소를 바꿔, 뒤로 가기로 재설정에 돌아오지 않습니다 | —                  |

- 로그인 상태를 확인하는 동안에도 첫 단계를 쓸 수 있습니다. 로그인한 사람은 도착 화면(`AUTH_ARRIVAL_PATH`)으로 가고, 확인하지 못하면
  주의 한 줄만 두고 흐름은 그대로입니다.
- 어떤 답에도 그 이메일로 가입한 계정이 있는지 말하지 않습니다. 코드 화면은 메일을 보냈다고 하지 않고 요청한 주소만 보입니다.
- 새 비밀번호를 보내기 전에 진행 중인 로그인 상태 확인을 끊습니다. 늦게 온 확인 응답이 방금 지운 auth cookie를 다시 쓸 수 있습니다.

## 실패와 복구

API 실패는 문구가 아니라 error code로 나눕니다(`@/screens/auth` `mapPasswordResetFailure`).

| 실패                                             | 복구                                                                     |
| ------------------------------------------------ | ------------------------------------------------------------------------ |
| 새 비밀번호가 거절됨(지금 비밀번호와 같음, 조건) | 새 비밀번호 칸에 이유를 두고 초점을 옮김                                 |
| 이메일 인증 만료·없음                            | 이메일만 남기고 1단계부터. 이유를 form 위에 두고 초점을 옮김             |
| 요청 반복 제한(429)                              | 남은 시간을 단추에 두고 그동안 쉼. 입력은 그대로                         |
| 처리 용량 초과(503)                              | 시간 없이 '잠시 후'라고 하고 서비스가 준 시간만 단추를 쉼. 입력은 그대로 |
| 연결·서버 실패                                   | 입력을 그대로 두고 단추를 켜 둠                                          |

- 이메일 인증의 유효 시간은 계약 상수(`AUTH_VERIFICATION_GRANT_TTL_SECONDS`, 15분)입니다. 지난 뒤 저장을 누르면 서비스에 묻지 않고
  바로 만료로 다룹니다.
- 인증 코드·새 비밀번호·인증 증명은 이 탭의 memory와 HttpOnly cookie에만 있습니다. 저장소와 주소에 쓰지 않고, 새로고침하면 1단계부터
  시작합니다.

## 파일

| 파일                                                          | 책임                                                                                   |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `PasswordResetPageClient.tsx`                                 | 로그인한 사람의 redirect, 지금 단계 고르기                                             |
| `steps/EmailStep.tsx`, `steps/PasswordStep.tsx`               | 단계마다 화면 하나에 상태와 동작을 잇는 component. 새 비밀번호는 `PasswordStep`만 가짐 |
| `hooks/usePasswordResetFlow.ts`                               | 단계 reducer(`@/screens/auth` `passwordResetFlowReducer`)를 돌리고 인증 시각을 넘김    |
| `../../hooks/useEmailCode.ts`, `../../hooks/useSubmitWait.ts` | 코드의 요청·재전송 대기·확인, 제출 실패의 대기 시간. 가입과 함께 씀                    |

## BFF

| 경로                             | 책임                                                                               |
| -------------------------------- | ---------------------------------------------------------------------------------- |
| `app/api/auth/send-reset-code`   | 인증 코드 요청 전달. 계정이 있는지와 무관하게 같은 답                              |
| `app/api/auth/verify-reset-code` | 인증 코드 확인 전달. 통과하면 인증 증명을 HttpOnly cookie로만 둠                   |
| `app/api/auth/reset-password`    | 인증 증명으로 새 비밀번호 저장. 끝났거나 증명이 더는 쓸모없으면 증명 cookie를 지움 |

## 검사

- `__tests__/PasswordResetPageClient.test.tsx`: 실제 단계 화면으로 본 전체 흐름, 실패마다의 복구, 만료, 늦은 응답, 두 번 누르기, 로그인 상태.
- `__tests__/passwordResetStorage.guard.test.ts`: 이 흐름의 code가 browser 저장소와 주소에 쓰지 않음.
- `../../hooks/__tests__/`: 코드 요청·확인(`useEmailCode.dom.test.ts`), 대기 시간(`useSubmitWait.dom.test.ts`).
- 화면과 순수 규칙: [`@/screens/auth`](../../../screens/auth/README.md)의 검사 절.
- BFF: `app/api/auth/__tests__/password-reset-route.test.ts`.

## 기준

인증 코드·비밀번호·session은 [`docs/policies/authentication.md`](../../../../../../docs/policies/authentication.md), 계정은
[`docs/policies/account.md`](../../../../../../docs/policies/account.md)가 원본입니다. 화면 문구와 충돌하면 정책을 따르고 문구와 test를
고칩니다.
