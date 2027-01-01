# Support

`apps/web/src/screens/support`는 고객센터(`/support`) 화면과 renderer 중립 model을 소유합니다. route 파일(`src/app/support/**`)과
controller([`src/support`](../../support))는 공개 entry `index.ts`만 import합니다(`src/app/support-routes.test.ts`). 화면 계층 공통
규칙(구조, import, lint, token)은 [새 화면 계층 README](../README.md), 문의 분류·상태·한도·이의 규칙은
[support-communication.md](../../../../../docs/policies/support-communication.md)를 따릅니다.

## 제품 책임

- 고객센터(`/support`)는 로그인 없이 엽니다. 주제를 고른 주소(`/support/faq?category=`)와 질문 하나의 주소(`/support/faq/[id]`)도 같은 화면입니다. 내 문의(`/support/inquiries`), 작성
  (`/support/inquiries/new`), 상세(`/support/inquiries/[id]`)는 로그인한 회원만 엽니다.
- 회원이 여는 홈과 내 문의에는 신고·제재 기록과 함께 고객센터 메뉴가 있습니다. 문의 하나의 위 경로는 1024px보다 좁을 때 '고객센터 › 내 문의 ›'입니다
  ([회원 머리](../README.md#회원-머리)).
- 내 문의는 1024px부터 목록과 고른 문의를 나란히 둡니다(Owner 2027-01-01, [목록과 상세](../README.md#목록과-상세)). 고른 문의가 없으면 오른쪽에 그림과 한 줄을 둡니다. 작성 화면은 한 열입니다.
- 목록은 '진행 중'과 '닫힌 문의'로 나누고 묶음마다 따로 더 읽습니다. 줄이 없는 묶음은 이름도 없고, 닫힌 문의의 줄에는 상태를 적지 않습니다(Owner 2027-01-01).
- 닫힌 문의는 골라 지웁니다([골라 지우기](../README.md#회원-화면의-틀), [SC-R9](../../../../../docs/policies/support-communication.md)). 열어 둔 문의를 지우면 목록 주소로 돌아갑니다. 이용이 제한된 회원에게는 '지우기'가 없습니다.
- 고객센터는 질문을 찾는 화면입니다(Owner 2026-12-28). 찾기 칸이 가장 크고, 그 아래 질문 주제와 그 자리에서 펼치는 질문을 둡니다. 주제는
  1024px부터 왼쪽 열, 그보다 좁으면 고른 주제의 이름을 눌러 여는 목록입니다. 찾기는 읽어 둔 질문의 제목·답·주제 안에서 띄어쓰기를 가리지 않고 거르고
  서비스에 묻지 않습니다. 찾는 동안에는 고른 주제와 상관없이 모든 질문을 보고, 주제를 고르면 찾는 말을 지웁니다.
- 문의하는 길은 질문 끝의 '찾는 답이 없나요?' 하나입니다. 휴대전화에서는 그 단추가 화면 아래에 섭니다. 로그인하지 않은 사람에게는 로그인하고 문의하는
  길과 문의 메일을, 재동의를 기다리는 회원에게는 문의하는 길과 문의 메일을 보입니다. 이용이 제한된 회원에게는 없습니다. 회원 자신의 문의는 이 화면에서 읽지 않습니다(Owner 2026-12-29).
- 질문 하나의 주소는 그 질문을 주제 안에서 펼칩니다. 고객센터에 없는 질문이면 없다고 알리고 모든 질문을 보입니다.
- 문의 분류와 이의 신청 종류는 나란한 낱말에서 고르고, 고른 것만 브랜드 색입니다(Owner 2026-12-28).
- 작성 화면은 마지막에 펼친 질문(`faq`)과 분류(`category`)를 주소로 받습니다. 이의 신청도 같은 화면이고 주소가 대상(`related`)과
  종류(`appeal`)를 정합니다. 대상이 있으면 분류를 바꾸지 않으며, 대상과 종류가 다 있으면 종류도 그 하나입니다(기록 화면이 이의를 그 종류로 찾습니다). 알 수 없는 값은
  버리고 빈 form으로 엽니다(`model/inquiryAddress.ts`).
- 이의 신청은 신고나 조치의 상세에서만 시작합니다. 작성 화면의 분류에는 이의 신청이 없고, 대상이 없는 이의 주소는 기록
  화면(`/account/records`, 정지된 회원은 정지 안내)을 대신 엽니다. 조치마다 한 번이라(IE-R9) 이미 낸 이의가 있으면 그 이의를
  엽니다. 그 이의를 읽지 못한 때만 이미 신청했다고 알립니다.
- 이용이 정지된 회원에게는 정지 중에 받는 분류([SC-R7](../../../../../docs/policies/support-communication.md))만 보이고, 화면은
  정지된 회원의 틀(`@/screens/ui/nav` `restrictedFrame`)로 그립니다. 정지 중에는 알림을 열 수 없어 보낸 뒤의 말은 알림을 말하지 않습니다. 쓰는 사이 정지가
  확인되면 분류만 바꾸고 적던 글과 초점은 그대로 둡니다.
- 보내면 form 자리를 그 문의 상세가 대신하고(`?sent=1`), 보냈다는 말은 알약이([창과 안내](../README.md#창과-안내)), 다음에 올 일은 상세의 한 줄이 알립니다. 뒤로 가도 보낸 form으로 돌아오지 않습니다.
- 상세는 제목과 추가 문의 칸을 제자리에 두고 대화 칸만 움직입니다(Owner 2027-01-01). 처음 글을 제목 아래에 상자 없이, 그 뒤의 글을 '답변' 아래에 쓴 차례로 둡니다. '문의 내용'이라는 이름은 화면 읽기 프로그램에만 둡니다. 운영팀의 답변은 왼쪽, 회원의 추가 문의는 오른쪽 말풍선입니다
  ([SC-R8](../../../../../docs/policies/support-communication.md)). 답변 수는 운영팀의 답변만 세고, 뒤에 온 글이 없으면 '답변'을 그리지
  않습니다.
- 대화가 대화 칸보다 길면 마지막 글에서 엽니다(Owner 2026-12-30). 마지막 글이 맨 위에서도 보이거나, 이의 결과가 위에 있거나 방금 보냈으면 맨 위에서
  엽니다. 방법은 [대화를 여는 자리](../README.md#대화를-여는-자리)에 있습니다.
- 상세를 열어 둔 사이 운영팀이 답변하거나 해결하거나 닫으면 그 내용과 상태가 새로고침 없이 그 자리에 나타나고, 화면 읽기 프로그램이
  알립니다. 다시 읽지 못하면 보던 화면이 그대로입니다. 대화의 끝을 보고 있으면 새 답변을 따라가고, 위를 읽고 있으면 움직이지 않습니다.
  새 답변이 보이지 않는 곳에 붙으면 아직 보지 않은 첫 답변으로 가는 단추가 대화 칸 가장자리에 뜨고, 온 답변이 모두 한 번씩 보이면 사라집니다. 화면째 움직일 때는 화면 가장자리(위쪽이면 붙은
  막대 아래)에 뜨고, 막대에 가린 답변은 보인 것으로 치지 않습니다(`components/NewAnswerButton.tsx`).
- 새 제목은 50자까지입니다. 전에 쓴 더 긴 제목은 목록에서 두 줄까지 보입니다. 상세의 고정한 제목도 두 줄까지이고, 넘칠 때만 대화 칸 맨 위에 제목을 모두 적습니다. 새 문의로 이어 쓸 때는 긴 제목을
  자르지 않고 칸에 옮기고, 줄여야 보낼 수 있다고 처음부터 알립니다.
- 내용은 문의와 추가 문의가 1,000자, 이의 신청이 2,000자까지입니다(SC-R8, Owner 2026-12-29). 쓴 글자 수는 문의하기에서는 늘,
  추가 문의 칸에서는 900자부터 보입니다.
- 추가 문의 칸은 어느 폭에서나 한 줄로 시작해 일곱 줄쯤까지 늘고 둥근 화살표 단추가 칸 안 오른쪽에 있습니다(Owner 2026-12-29). 폭이 바뀌어도 쓰던
  글과 초점이 남습니다. Enter는 줄바꿈입니다.
- 추가 문의는 닫히지 않은 문의에만 씁니다. 닫힌 문의는 추가 문의 칸 자리를 잠근 모양으로 두고 그 아래에서 새 문의로 안내합니다. 쓰는 사이 닫히면 보냈든 아니든 쓰던 글과 초점이 같은
  칸에 그대로 남고(비어 있어도 초점이 있으면 칸이 남음), 단추가 그 글을 새 문의로 옮깁니다(분류·제목도 함께. 글은 주소에 싣지 않습니다). 조치에 대한 이의는 한 번뿐이라 새 문의로 옮기지 않습니다.
- 열린 탈퇴 요청의 상세는 맨 아래에 '탈퇴 요청 철회하기'를 둡니다([SC-R4](../../../../../docs/policies/support-communication.md), Owner 2026-12-31). 이용 제한이 끝난
  회원에게도 있습니다. 창에서 한 번 더 확인한 뒤에만 보내고, 철회하면 닫힌 문의와 회원이 남긴 철회 글을 보이며 초점을 그 글로 옮깁니다(문의를 다시
  읽지 못해 옮길 글이 없으면 닫혔다고 말하는 자리로). 운영팀이 이미 실행했거나 철회하지 못했으면 이유를 단추 바로 위에 두고 문의는 열린 채로 둡니다.
- 남의 문의와 지운 문의는 같은 '찾을 수 없음' 화면입니다.
- 신고 내역과 이용 제한 내역은 이 화면에 없습니다([Safety](../safety/README.md)). 이의 문의의 상세는 그 신고나 조치의 제목과 그 화면으로
  가는 link를 둡니다. 읽는 동안에는 그 줄을 비워 두고, 읽지 못하면 이의 종류 이름만
  보입니다.

## 화면

| 파일                                  | 책임                                                                         |
| ------------------------------------- | ---------------------------------------------------------------------------- |
| `components/SupportHomeScreen.tsx`    | 고객센터: 찾기, 주제, 주소가 정한 질문 펼치기, 문의하는 길                   |
| `components/FaqSearch.tsx`            | 찾기 칸. 거르는 규칙은 `model/faqTopics.ts`                                  |
| `components/InquiriesScreen.tsx`      | 내 문의: 두 묶음과 고른 문의의 틀, 더 보기, 골라 지우기, 휴대전화의 문의하기 |
| `components/InquiryFormScreen.tsx`    | 문의·이의 작성: 칸마다 이유, 보내지 못한 이유                                |
| `components/InquiryDetailScreen.tsx`  | 문의 하나: 본문, 답변과 추가 문의, 이의 대상                                 |
| `components/WithdrawalCancelPart.tsx` | 열린 탈퇴 요청의 철회 단추, 확인 창, 하지 못한 이유                          |
| `components/CategoryNav.tsx`          | 질문 주제: 왼쪽 열과 좁은 화면의 목록                                        |
| `components/FaqList.tsx`              | 펼치는 질문 목록(`details`)                                                  |
| `components/InquiryRows.tsx`          | 문의 행: 상태와 마지막 글 시각                                               |
| `components/WaysToWrite.tsx`          | 질문 뒤의 문의하는 길: 작성 화면, 공개 주소와 응답 시간                      |

- 단추는 작성 한도 동안에만 꺼집니다. 비운 칸이 있으면 누를 때 칸마다 이유를 두고 첫 칸으로 초점을 옮깁니다.
- 보내지 못하면 쓴 글을 그대로 두고 이유로 초점을 옮깁니다. 이유는 단추 바로 위에 섭니다. 작성 한도를 넘으면 다시 보낼 수 있는 시각을 말하고(분은 올림)
  그때까지 단추를 꺼 둡니다. 때가 되면 글을 거두고 단추를 켜며, 글에 있던 초점은 단추로 옮깁니다(`src/support/hooks/useSendLimit.ts`).
- 보낸 추가 문의, 닫혀서 보내지 못한 추가 문의 칸처럼 누른 단추가 사라지는 자리에서는 결과로 초점을 옮깁니다.
- 1024px보다 좁으면 상세를 연 동안 목록을 읽지 않습니다. 이용이 제한된 회원의 상세에는 어느 폭에서나 목록이 없습니다.

## model

| 파일                        | 책임                                                                                                                               |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `model/supportRows.ts`      | 화면이 그리는 질문·문의·글의 모양과 상태의 색 뜻                                                                                   |
| `model/supportAnswers.ts`   | API 답을 그 모양으로 바꿈                                                                                                          |
| `model/supportTime.ts`      | 다시 보낼 수 있는 시각. 날짜와 지난 시간은 `screens/ui/model/seoulTime.ts`                                                         |
| `model/faqTopics.ts`        | 질문이 있는 주제와 찾기: 제목·답·주제에서 띄어쓰기를 가리지 않고 거름                                                              |
| `model/inquiryAddress.ts`   | 작성·FAQ 주소의 query 읽기와 만들기                                                                                                |
| `model/inquiryForm.ts`      | 작성 form의 처음 값, 빈 칸과 긴 제목, 요청 만들기, 거절을 화면 자리로 바꿈                                                         |
| `model/withdrawalCancel.ts` | 탈퇴 요청 철회의 상태, 거절이 뜻하는 것, 문구                                                                                      |
| `model/supportCopy.ts`      | 화면 문구와 분류·상태·이의 종류 이름. 말투는 [`fe.ds.copy-style`](../../../../../docs/architecture/decisions/fe.md#fedscopy-style) |

## controller

[`src/support`](../../support)의 page client가 상태를 정해 화면에 넘깁니다.

- 회원 화면 셋은 설정 화면과 같은 gate(`@/components/GatedPage`)로 로그인과 재동의를 확인하고, 읽거나 보내다 401을 받으면 지금 주소로
  돌아오는 로그인 화면으로 보냅니다. 그때 쓰던 글은 남지 않습니다.
- 내 문의의 `layout`(`InquiriesLayout.tsx`)이 `InquiriesPageClient`로 틀과 목록을 그리고, 고른 문의는 그 안의 `InquiryDetailPageClient`입니다. 문의를 옮겨 열어도 목록은 한 번만 읽습니다.
- 열어 둔 상세는 `hooks/useOpenInquiry.ts`가, 목록은 `InquiriesPageClient`가 서비스와 맞춥니다. 상세가 읽은 것과 추가 문의를 보낸 일은 `inquiryList.ts`로 목록에 알립니다. 이 문의를 가리키는 알림이 오거나 알림 feed가 놓친 것이 있을 수
  있다고 알리면(`onStale`) 문의를 다시 읽습니다. 다른 문의의 알림에는 목록만 다시 읽습니다. 알림을 받지 않는 정지된 회원은 탭이나 네트워크가
  돌아올 때와 추가 문의를 보낸 뒤에 다시 읽습니다. 주기적으로 묻지는 않습니다.
- 다시 읽기(`hooks/useOpenRead.ts`)는 한 번에 하나이고, 그 사이의 신호는 모아서 끝난 뒤 한 번만 더 읽습니다. 보내는 일과 겹친 읽기의 답은
  버리고 다시 읽어, 방금 보낸 글이 사라지지 않습니다. 쓰던 칸은 위에 글이 붙어도 화면의 같은 자리에 둡니다
  ([`drawAroundBox`](../ui/form/drawAroundBox.ts)).
- 상세가 보여 준 소식까지의 알림은 읽음이 됩니다(`NI-R19`, [notifications](../../notifications/README.md#규칙)). 열어 둔 상세에 새로 온 소식도 화면에
  나타나면 읽음입니다.
- 고객센터는 누구도 다른 화면으로 보내지 않습니다. session 확인이 끝날 때까지는 server가 본 로그인 cookie가 어느 모양을 그릴지
  정합니다(`server/mayBeSignedIn.ts`, [`useOpenPageVisitor`](../../hooks/useOpenPageVisitor.ts)). 좁은 화면에서 주제를 고르면 목록이 자기 방문 기록을 되돌린 뒤에
  옮깁니다(`afterWindowReturn`). 함께 하면 Next.js가 그 이동을 버립니다.
- BFF 호출은 [Web auth](../../auth/README.md)의 `signedInRequest`입니다. BFF가 `Retry-After` header를 넘기지 않아 한도 거절의 시각은
  본문 `retryAt`으로 읽습니다.
- 랜딩 FAQ를 읽는 server loader(`server/landingFaq.ts`)도 이 디렉터리에 있습니다. 규칙은 [Landing](../landing/README.md)입니다.

## 검사

- model unit: `model/supportModel.test.ts`(주소 읽기와 되만들기, 빈 칸 순서, 요청 모양, 거절, 시각, 이의 대상).
- 화면: `components/*.test.tsx`(질문 주소, 찾기, 이의 form, 칸 이유와 초점, 상세의 상태별 자리).
- controller: `src/support/supportPages.test.tsx`(로그인 상태마다 문의하는 길, 주제 고르기, 더 보기, 작성 결과, 추가 문의·닫힘, 닫힌 문의 지우기, 느린 연결, 401).
- 탈퇴 요청의 철회: `src/support/withdrawalCancel.test.tsx`(창에서 답하기 전에는 보내지 않음, 닫힌 모습과 초점, 거절, 다시 시도, 철회할 것이 없는 문의).
- 열어 둔 상세: `src/support/openInquiry.test.tsx`(알림과 놓친 신호, 겹친 읽기, 쓰던 글·초점, 닫힘, 정지된 회원, 옆 목록), 문의를 옮겨 열 때의 목록은
  `src/support/inquiriesLayout.test.tsx`와 `inquiryList.test.ts`, 실제 browser의 칸 자리와
  단추는 `apps/web/e2e/storybook/inquiry-thread.storybook.ts`, 운영자의 답변까지는 `e2e/ops/inquiry.spec.ts`.
- route: [`src/app/support-routes.test.ts`](../../app/support-routes.test.ts)(공개 entry만 import, 회원 화면만 gate,
  [fe.comp.route-entry-import-guard](../../../../../docs/architecture/decisions/fe.md#fecomproute-entry-import-guard)).
- 보호 주소와 로그인 복귀: `src/proxy.test.ts`, `src/app/protected-paths.test.ts`, `../auth/model/loginRedirectAllowList.test.ts`.
- Storybook: `Support/Page/<화면>`.
