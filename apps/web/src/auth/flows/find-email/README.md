# Web email finding

`apps/web/src/auth/flows/find-email`은 공개 이메일 찾기(`/find-email`)의 controller입니다. 로그인한 사람의 redirect, 단계 상태, BFF
호출을 소유하고, 화면과 문구, 칸 검사는 [`@/screens/auth`](../../../screens/auth/README.md)가 소유합니다. 코드 발급과 메일 발송, 로그인
이메일을 답하는 일은 API가 소유합니다([인증 정책](../../../../../../docs/policies/authentication.md) AU-R160·AU-R161).

## 흐름

| 단계          | 여기서 하는 일                                                            | 다음으로 가는 조건 |
| ------------- | ------------------------------------------------------------------------- | ------------------ |
| 1 복구 이메일 | 주소 형식만 검사하고 인증 코드 요청(`useEmailCode`, 비밀번호 찾기와 같음) | 요청 성공          |
| 2 인증 코드   | 코드 확인. 여섯째 숫자에서 바로 확인                                      | 맞는 코드          |
| 찾은 이메일   | 로그인 이메일을 보이고 로그인과 비밀번호 찾기로 잇는 link를 둠            | —                  |

- 로그인한 사람은 도착 화면(`AUTH_ARRIVAL_PATH`)으로 가고, 로그인 상태 확인이 오래 걸려도 흐름은 그대로입니다.
- 어떤 답에도 그 주소가 등록된 복구 이메일인지 말하지 않습니다.
- 입력한 주소, 코드, 찾은 로그인 이메일은 이 page의 상태와 요청 본문에만 있습니다. 화면 주소, cookie, browser 저장소에 두지 않으므로
  새로고침하면 처음부터 합니다.
- '로그인하기'를 누를 때만 찾은 로그인 이메일을 로그인 화면의 이메일 칸으로 넘깁니다(Owner 2026-12-29). 탭의 메모리(`../../foundLoginEmail.ts`)로만
  넘기고 로그인 화면이 한 번 쓰면 지웁니다. 새 탭으로 열거나 '비밀번호 찾기'로 가면 넘기지 않습니다.

## 검사

- controller: `__tests__/FindEmailPageClient.test.tsx`. BFF: `src/app/api/auth/__tests__/recovery-email-routes.test.ts`.
