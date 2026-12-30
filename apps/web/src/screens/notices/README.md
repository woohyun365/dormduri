# Notices

`apps/web/src/screens/notices`는 공지 목록(`/notices`)·상세(`/notices/[noticeId]`)와 다른 화면 위에 뜨는 띠·창의 화면과 renderer 중립
model을 소유합니다. route 파일(`src/app/notices/**`)과 controller([`src/notices`](../../notices/README.md))는 공개 entry `index.ts`만
import합니다(`src/app/notices-routes.test.ts`). 화면 계층 공통 규칙은 [새 화면 계층 README](../README.md), 중요도가 정하는 표시 자리와
닫기 기억은 [알림함 정책](../../../../../docs/policies/notification-inbox.md)의 `NI-R7`·`NI-R8`을 따릅니다.

## 제품 책임

- 목록과 상세는 로그인 없이 엽니다. 누구에게나 한 열이고, 로그인하지 않은 사람에게는 막대에 지금 주소로 돌아오는 로그인 link를
  보입니다. 막대의 로고는 `/`로 갑니다.
- 목록은 최신 순 스무 개씩이고 게시한 달로 묶습니다. 줄마다 종류와 날짜, 제목, 요약을 둡니다(Owner 2026-12-28). 종류는 주소(`?severity=`)로 고릅니다. 계약에 없는 종류는 전체로 봅니다. 게시를 앞둔 법적 문서 개정이
  있으면 막대 위에 랜딩·도착 화면과 같은 개정 예고 띠를 둡니다.
- 띠는 한 번에 하나이고 중요, 점검, 확인 필요 순입니다. 막대와 같은 바탕의 한 줄(휴대폰은 종류와 제목의 두 줄)이고 종류 글자에만 색을
  씁니다. 줄을 누르면 그 공지로 가고, 더 있으면 "외 n건"으로 목록에 갑니다. 요약은 목록에 있습니다. 안내(`INFO`)는 목록에만 있습니다.
- 창은 중요 공지만, 도착 화면에서만 엽니다. 머리 줄, 본문, 단추 줄로 나뉘고 공지 본문 전체를 보입니다. 긴 글은 본문만 스크롤합니다. 모든 폭에서 화면 가운데에 서고 높이는
  640px과 화면 높이에서 96px을 뺀 값 가운데 작은 쪽을 넘지 않습니다(Owner 2026-12-29). 낮은 화면과 눕힌 휴대폰에서는 96px 대신 32px을 뺍니다. 두 조건이 겹치면
  공지 창은 16px을 뺍니다.
  본문을 읽지 못한 공지는 요약과 '공지 보기' link를 보입니다.
- '닫기'(마지막 공지)와 머리 줄의 ✕, '다시 보지 않기', Esc·뒤로 가기, '공지 보기'는 기억이 서로 달라 callback도 나뉩니다. 마지막 공지를
  '다시 보지 않기'로 끝내면 앞에서 넘긴 공지는 '닫기'의 callback으로 알립니다. 무엇을 기억하는지는 controller가 정합니다.
- 점검 공지는 상세와 띠에 점검 시작과 끝을 한국 시각으로 보입니다. 목록에서는 요약이 말합니다. 게시가 언제 끝나는지는 어디에도 보이지 않습니다(Owner 2026-12-29).

## 화면

| 파일                                | 책임                                                    |
| ----------------------------------- | ------------------------------------------------------- |
| `components/NoticesScreen.tsx`      | 목록: 종류 link, 빈 상태, 더 보기, 막대 위 개정 예고 띠 |
| `components/NoticeDetailScreen.tsx` | 공지 하나: 종류·게시일, 점검 시간, 본문 문단, 고친 시각 |
| `components/NoticeBody.tsx`         | 공지 본문 문단. 상세와 창이 함께 씀                     |
| `components/NoticeRows.tsx`         | 달로 묶은 공지 행과 상세 옆 목록(2xl부터)의 행          |
| `components/KindNav.tsx`            | 종류 link                                               |
| `components/NoticeBand.tsx`         | 막대 아래 띠                                            |
| `components/NoticeWindow.tsx`       | 도착 화면 위 창. 열 때 받은 공지와 본문을 끝까지 넘김   |
| `components/noticeLook.ts`          | 띠와 창이 쓰는 종류마다의 아이콘                        |

- 띠를 닫으면 초점은 다음 띠의 닫기 단추에 남고, 마지막 띠였으면 화면 제목으로 갑니다(`useFocusPageTitle`).
- 띠는 이름이 있는 영역이고 알림(`alert`)이 아닙니다. 화면을 열 때부터 있는 내용이라 읽어 주기를 끊지 않습니다.
- 운영 화면의 띠는 화면이 받지 않습니다. layout의 provider가 틀(`ServicePage`)의 기본 띠로 넣습니다(`ui/frame/standingNotice.ts`).

## model

| 파일                     | 책임                                                  |
| ------------------------ | ----------------------------------------------------- |
| `model/noticeRows.ts`    | 화면이 그리는 모양, 주소의 종류, 띠와 창에 드는 공지  |
| `model/noticeAnswers.ts` | API 답을 그 모양으로 바꿈(날짜, 점검 시간, 고친 시각) |
| `model/noticeCopy.ts`    | 화면 문구(해요체)와 종류 이름                         |

## 검사

- model: `model/noticeRows.test.ts`. 화면: `components/*.test.tsx`(종류 link, 빈 상태, 띠와 초점, 창을 끝내는 갈래와 본문).
- controller와 route: [`src/notices`](../../notices/README.md#검사), `src/app/notices-routes.test.ts`, `src/app/notices/page.test.ts`.
- Storybook: `Notices/Page/<화면>`. 띠와 창은 `OnPages`입니다.
