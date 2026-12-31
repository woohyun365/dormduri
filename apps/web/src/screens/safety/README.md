# Safety

`apps/web/src/screens/safety`는 회원의 신고·제재 기록(`/account/records`), 신고 하나와 조치 하나의 상세, 차단 관리(`/account/blocks`),
정지된 회원의 정지 안내와 탈퇴 요청(`/restricted`·`/restricted/withdrawal`) 화면과 renderer 중립 model을 소유합니다. route
파일(`src/app/account/records/**`·`src/app/account/blocks/**`·`src/app/restricted/**`)과
controller([`src/safety`](../../safety))는 공개 entry `index.ts`만 import합니다(`src/app/safety-routes.test.ts`). 화면 계층 공통 규칙은
[새 화면 계층 README](../README.md), 신고 단계·결과·조치 고지·이의 규칙은
[incident-enforcement.md](../../../../../docs/policies/incident-enforcement.md), 차단의 효과는
[matching-lifecycle.md](../../../../../docs/policies/matching-lifecycle.md)를 따릅니다.

## 제품 책임

- 신고·제재 기록은 고객센터 메뉴에서, 차단 관리는 내 정보에서만 엽니다(Owner 2026-12-28). 신고 하나와 조치 하나의 위 경로는 '고객센터 › 신고·제재
  기록 ›'이고, 막대에서는 기록이 고객센터, 차단 관리가 내 정보의 아이콘을 켭니다.
- 모든 화면은 로그인한 회원 본인의 기록만 보입니다. 없는 기록과 남의 기록은 같은 '찾을 수 없음' 화면입니다.
- 기록 화면은 위에 진행 중인 조치와 처리 중인 신고를 모두 두고, 끝난 기록은 시즌마다 한 줄로 모두 접습니다(Owner 2026-12-29. 가장 새 시즌만 펼치던 OUX-Q26을
  바꿈). 시즌의 목록은 그 줄을 펼칠 때 읽습니다. 시즌이 없는 기록(문의에 대한 신고 등)은 끝의 '시즌 밖' 줄입니다.
- 시즌의 목록은 신고(접수한 때)와 조치(만든 때)를 새것부터 한 줄로 섞어 20개씩 보입니다. 서비스는 두 목록을 따로 주므로
  `model/seasonRecords.ts`가 합칩니다. 아직 읽지 않은 쪽의 줄이 위로 끼어들 수 있는 줄은 그쪽을 읽을 때까지 보이지 않습니다.
- 신고의 제목은 신고한 종류와 신고 당시 닉네임입니다. 알림과 함께 쓰는 [`../ui/model/reportNames.ts`](../ui/model/reportNames.ts)가 만듭니다. API는 닉네임과 탈퇴 여부만 주고 '님'은 화면이 붙입니다(Owner 2026-12-29). 상대가 탈퇴했으면 '탈퇴한 사용자'이고 '님'을 붙이지 않습니다. 목록과 두 상세의 줄은
  `model/recordNames.ts`가 만듭니다.
- 신고 상세는 가로 한 줄의 단계와 날짜, 큰 범위의 결과(조치함·조치 없음)만 말합니다. 상대에게 내린 조치의 종류·기간은 말하지 않습니다. 검토를 거치지
  않고 끝난 신고는 그 단계를 그리지 않습니다.
- 조치의 범위와 근거는 서비스가 code로 주고 글은 `model/safetyCopy.ts`가 code마다 갖습니다. 근거는 명사로 끝냅니다(Owner 2026-12-31).
- 조치 상세는 제목 바로 아래에서 상태와 풀리는 날을 먼저 말합니다(Owner 2026-12-28).
- 조치 이름은 여섯입니다(Owner RP8-Q3, `model/safetyCopy.ts` `measureLabels`). 계약에 남은 옛 값 넷은 새로 쓰이지 않아 공통 말로 읽습니다.
- 이의 신청은 대상과 종류를 고정한 문의 작성 화면으로 갑니다. 글 가림은 임시 제한, 그 밖의 조치는 이용 제한 조치, 신고는 신고 처리
  결과입니다. 이미 보냈으면 그 문의와 상태를 대신 보입니다.
- 이의 신청 칸은 신고 상세와 조치 상세가 같은 부품 하나(`AppealPart`)를 쓰고 정지 안내는 자기 칸을 둡니다. 보내기 전은 단추, 보낸 뒤는 그 문의를 여는 줄입니다(Owner 2026-12-29). 세 화면 모두 보내기 전에는 작성 화면을, 보낸 뒤에는 그 문의를 엽니다.
- 이의 신청은 조치마다 한 번입니다(IE-R9). 신고 결과에는 이 제한이 없어 줄의 안내에 적지 않습니다. 화면은 낸 이의의 상태만 말하고 결정의 내용은 그 문의에서 읽게 합니다.
- 정지 안내는 이용이 정지된 회원이 닿는 첫 화면입니다(AU-R164). 제목이 정지 상태를 말하고, 이유·범위·시작일·종료일·근거의 다섯 줄, 이의 신청 하나, 정지 중에 할 수 있는 일을 둡니다
  (Owner 2026-12-31). 끝이 정해지지 않은 정지와 영구 정지는 종료일 자리에 회색 글을 둡니다. 조치를 읽지 못하면 제목과
  할 수 있는 일은 남기고 다섯 줄 자리에서 읽지 못했다고 알립니다. 신고인·신고 내용·위반 정도·운영자 기록은 보이지 않습니다. 정지가 끝났거나 풀린 회원이 열면 도착 화면으로 보냅니다.
- 정지된 회원의 화면은 모두 `@/screens/ui/nav` `restrictedFrame`의 틀입니다. 위 줄에는 로그아웃만 있고 로고는 정지 안내로 갑니다.
  session 확인이 답하기 전에는 이 탭의 앞 확인이 알린 정지로 그립니다. 알린 적이 없으면 정지 안내는 불러오는 중만
  보이고, 회원 모두가 여는 화면은 보통 틀로 시작합니다.
- 정지된 회원의 탈퇴는 요청입니다(IE-R8). 화면은 개인정보 요청 문의를 하나 만들고 그 문의를 엽니다. 계정을 바로 지우지 않습니다. 모양은
  '탈퇴하기'와 같은 이름과 설명의 줄(`FactRows`)이고 상자가 없습니다(Owner 2026-12-30). 정지와 영구 정지의 글이 같아
  session 확인을 기다리지 않고 처음부터 모두 보입니다. 확인이 답하기 전에 보내면 그 답을 기다렸다가, 정지된 회원일 때만 보냅니다(Owner 2026-12-31).
  보내기 단추는 확인 칸을 체크하기 전까지 꺼진 모양이고 이유는 화면 읽기 프로그램에만 말합니다([회원 화면의 틀](../README.md#회원-화면의-틀)).
- 차단 관리는 20개씩 읽고, 줄마다 '차단 해제' 단추를 둡니다. 누르면 창이 적어 둔 이유와 함께 해제할지 묻습니다. 적지 않았으면 이유 줄이 없습니다(Owner 2026-12-29).
  해제는 한 번에 하나만 합니다. 그동안 창은 열린 채 단추와 Esc를 받지 않고, 끝나면 닫힙니다. 해제했다는 말은 알약이 하고, 하지 못했다는 말은 목록 위에 남습니다.
  더 이상 볼 수 없는 회원은 이름 없이 남습니다.

## 화면

| 파일                                     | 책임                                                                      |
| ---------------------------------------- | ------------------------------------------------------------------------- |
| `components/RecordsScreen.tsx`           | 기록: 진행 중인 것, 시즌마다 한 줄로 접은 지난 기록                       |
| `components/ReportDetailScreen.tsx`      | 신고 하나: 단계, 결과, 이의, 내가 보낸 내용                               |
| `components/MeasureDetailScreen.tsx`     | 조치 하나: 기간, 사유, 근거, 이의                                         |
| `components/BlocksScreen.tsx`            | 차단 목록: 줄마다 해제, 확인 창, 실패                                     |
| `components/RestrictedScreen.tsx`        | 정지 안내: 조치 내용, 이의 신청, 지금 할 수 있는 일                       |
| `components/WithdrawalRequestScreen.tsx` | 정지된 회원의 탈퇴 요청: 확인할 내용, 동의, 보내기                        |
| `components/RecordParts.tsx`             | 두 상세의 칸(이름과 값, 이의 신청), '찾을 수 없음'                        |
| `model/safetyAnswers.ts`                 | API 답을 화면 값으로 바꿈, 조치마다의 이의 종류                           |
| `model/restriction.ts`                   | 정지 안내의 값: 계정을 막은 조치 고르기, 이의의 상태, 함께 진행 중인 조치 |
| `model/recordNames.ts`                   | 기록의 줄과 상세의 제목, 그 아래 한 줄                                    |
| `model/seasonRecords.ts`                 | 시즌 줄, 두 목록을 한 순서로 합치기, 다음에 읽을 목록 고르기              |

- 해제하면 알약이 알리고 초점은 화면 제목으로, 실패하면 그 이유로 갑니다. 창을 닫으면 누른 단추로 돌아옵니다.

## controller

[`src/safety`](../../safety)의 page client가 로그인 gate 뒤에서 BFF를 부릅니다(`api/safetyApi.ts`). 문의 상세가 이의 대상의 제목과 link를
얻는 `hooks/useAppealedRecord.ts`도 여기 있습니다. 정지 안내와 탈퇴 요청은 `hooks/useRestrictedOnly.ts`로 정지되지 않은 회원을 내보냅니다.

## 검사

- model unit: `model/*.test.ts`(시즌 줄, 다음 쪽 경계, 같은 시각, 조치 이름, 이의 종류).
- component: `components/*.test.tsx`. controller: `src/safety/safetyPages.test.tsx`, 로그인 뒤 이의 주소 `src/safety/appealReturn.test.ts`,
  정지 안내와 탈퇴 요청 `src/safety/restrictedPages.test.tsx`.
- Storybook: `Safety/Page/<화면>`.
