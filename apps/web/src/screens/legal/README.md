# Legal

`apps/web/src/screens/legal`은 공개 법적 문서 화면 `/privacy`(개인정보 처리방침)와 `/terms`(이용약관)를 소유합니다. route 파일
(`src/app/{privacy,terms}/page.tsx`·`not-found.tsx`)은 공개 entry `index.ts`만 렌더링합니다. 화면 계층 공통 규칙(구조, import,
lint, token)은 [새 화면 계층 README](../README.md)를 따릅니다. 문서 본문을 그리는 부품은 가입·재동의 문서 창과 함께 쓰므로
`@/screens/ui/legal`에 있습니다. 문서 읽기(공개 열람 API, 마지막 성공본, load 상태)와 가입 동의 화면은
[Web legal](../../legal/README.md)이 소유합니다.

## 제품 책임

- 문서 본문은 게시된 판의 section 그대로입니다. 순서와 글자를 바꾸지 않고 줄이거나 숨기지 않습니다. 표를 이름과 값으로 풀 때 같은
  이름과 값이 되풀이되면 한 번만 쓰고, 빠지는 글자는 없습니다(아래 '표').
- 한 page는 한 판입니다. 시행 중 판은 문서 주소(`/privacy`·`/terms`)에서, 시행 예정 판과 이전 판은
  `?version=<versionKey>`(시행일 `YYYY-MM-DD`)에서 엽니다. 어느 판이 시행 중인지, 무엇이 바뀌었는지는 API가 답하고 화면은 다시
  계산하지 않습니다.
- 비로그인으로 엽니다. route는 요청마다 읽고(`force-dynamic`), load 상태 넷을 화면으로 바꿉니다.

  | load 상태                                            | 화면                                                                                                                                                               |
  | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
  | 게시본(`published`)                                  | 문서 화면                                                                                                                                                          |
  | 마지막으로 확인한 판(`last-success`)                 | 문서 화면과 맨 위 status 안내(보관한 판이라는 한 문장, 그 아래 확인 시각 줄, KST)                                                                                  |
  | 없는 판(`version-not-found`, 판 주소)                | HTTP 404와 없는 판 화면. 문서 요청은 Proxy가 먼저 찾아 route가 서버 HTML로 그리고, client 이동(RSC)은 route가 `notFound()`를 부르고 segment `not-found.tsx`가 그림 |
  | 불러올 수 없음(그 밖, 지금 판 주소의 '없는 판' 포함) | 문서 없음 화면                                                                                                                                                     |

  빈 화면은 내지 않습니다(처리방침 지속 게재). 판 주소가 아닌 지금 판 주소에서 '없는 판'이 오면 '지금 판 보기'가 자기 주소로 돌지
  않게 문서 없음 화면을 냅니다.

- 보인 문서에는 사용자 문구가 아닌 출처 표시 `<span hidden data-dormduri-legal-source="published|last-success">`가 있습니다. Web
  배포 smoke(`infra/user-host/ssm/deploy.sh`)는 두 문서가 `published`일 때만 새 Web을 남깁니다. 메시지 화면(없는 판·문서 없음)에는
  출처 표시가 없습니다.

## 화면

- 흰 배경의 밝은 판(`components/LegalFrame.tsx`, `data-palette="light"`)이고 A4 문서처럼 읽힙니다.
- shell(`components/shell/`): header에 로고(홈 `/`, 이 화면의 유일한 홈 link), 두 문서 전환을 둡니다. 지금 문서는 이름 아래 가는 선으로 표시하고 색 배경을 두지 않습니다(Owner 2026-12-26). 글자를 크게 키우면 두 이름이 위아래로 놓입니다. '이전 화면으로'는 제목 앞 화살표입니다(`components/LegalTitle.tsx`). 두 문서
  전환은 방문 기록을 바꾸므로(replace) '이전 화면으로'와 브라우저 뒤로 가기는 Legal에 들어오기 전 화면으로 갑니다. '이전 화면으로'는
  두 문서 주소를 같은 자리로 넘기고(`@/screens/ui/controls`의 `BackButton`), 직접 열었거나 외부에서 왔으면 홈으로 갑니다. header는
  lg부터 붙고 그 아래에서는 스크롤로 사라집니다. footer는 문의 주소와 독립 서비스 고지 한 줄입니다.
- 한 열입니다(본문 최대 860px, `components/LegalFrame.tsx`의 `legalColumn`, Owner 2026-12-28). 글꼴은 Pretendard(`font-auth`)이고
  `src/app/{privacy,terms}/layout.tsx`가 싣습니다. 본문은 17px(`text-body-lg`)입니다.
- 순서: 안내(다른 판·새 판 공지·마지막으로 확인한 판) → 제목 → 시행일 고르기와 문서 도구 → 주요 변경(판 주소에서만) → 주요 내용 → 목차
  → 본문 → 이전 판과 달라진 조항(판 주소에서만) → 최종 수정일 한 줄. 이 문서가 무엇인지 설명하는 서문은 화면 읽기 프로그램에만
  말합니다.
- 상자로 묶지 않고 여백과 얇은 선으로 나눕니다. 상태는 색 글자로 적습니다. 새 법적 문서 화면도 이 모양을 따릅니다(Owner 2026-12-28).
- 시행일 고르기(`components/VersionPicker.tsx`): 보고 있는 판의 시행일이 단추이고, 누르면 모든 판의 시행일과 맨 아래 '판 목록' link가
  나옵니다(LB-R6, Owner 2026-12-28). script가 없어도 열리는 `<details>`이고, Esc와 바깥 누름, 초점이 나가면 닫힙니다. 인쇄물에는 시행일만
  남습니다.
- 안내: 시행 중 판 화면은 새 판이 공지되어 있으면 '새 판 공지'와 그 판 link를 냅니다. link는 md부터 문장 뒤에 오고 그 아래에서는
  다음 줄입니다. 시행 예정 판·이전 판 화면은 맨 위에 그 판이 무엇인지 알리고 '지금 판 보기'를 둡니다. 첫 문장은 제목 옆, 다음
  문장과 link는 각자 새 줄에서 시작합니다. 안내의 link는 안에서 끊기지 않습니다(Owner 2026-11-26).
- 문서 도구(`components/DocumentTools.tsx`): 인쇄와 링크 복사입니다. sm부터 시행일 고르기의 오른쪽, 그 아래에서는 다음 줄입니다. 링크를
  복사하면 단추가 2초 동안 '복사했습니다'로 바뀌고 화면 읽기 프로그램에는 따로 알립니다. 브라우저가 복사를 막으면 단추 아래에
  알립니다(Owner 2026-12-26).
- 변경 요약(LB-R10, `components/DocumentIntro.tsx`): 판 주소(`?version=`)에서만 보입니다. 백오피스가 쓴 글이고 화면은 글자를 빼거나 바꾸지 않고 나누기만 합니다
  (`toLegalChangeSummaryView`). 글에 `주요 변경:`이 있으면 그 앞 문장은 보통 글, 뒤는 '주요 변경' 제목 아래 문장(`…다.`)마다 한
  항목인 목록입니다. 없으면 '변경 요약' 제목 한 줄 아래에 글이 옵니다. 제목은 하나이고 뒤에 오는 '주요 내용'과 같은
  모양입니다(Owner 2026-11-26·2026-12-28).
- 조항 대조표(`components/VersionComparison.tsx`): 변경 요약처럼 판 주소에서만 보입니다. 문서 주소에는 둘 다 없고
  판 목록의 한 줄이 그 판 주소를 엽니다(LB-R10, Owner 2026-12-26·2026-12-28). 바뀐·더한·뺀 조항만 원래 순서로 싣고, 조항마다 '이전 판'·'이 판' 두 칸을 둡니다
  (lg부터 좌우). 칸 안은 본문과 같은 renderer이고 heading 단계를 절 h2 아래로 내리며 목차에 넣지 않습니다. 바뀐 조항이 없으면
  한 줄, 첫 판이면 절이 없고, 불러올 수 없으면 안내 한 줄이며 문서는 그대로 냅니다. 변경 요약 안 '변경 내용 보기'가 절로 갑니다.
- 판 목록(`LegalVersionsScreen.tsx`, `/privacy/versions`·`/terms/versions`): 판마다 시행일, 판 번호와 마지막 적용일(지금 적용하는 판과 시행
  예정인 판은 그 표시), 주요 변경 앞 두 개와 '외 N가지'를 보입니다. 한 줄에 link는 하나이고 그 판 주소를 엽니다(Owner 2026-12-28). 가장 오래된
  판이 1판이고 '주요 변경'을 나눠 적지 않은 판(첫 판)은 변경 요약을 그대로 한 줄로
  보입니다. 자료는 문서 주소와 같은 응답의 판 목록이라 API가 답하지 않으면 마지막으로 확인한
  판의 목록을 냅니다.
- 목차(`TocOpen`)는 조 제목만 담고 본문 앞에 펼쳐져 있으며 md부터 두 줄입니다(Owner 2026-12-28).
- 목차 이동은 방문 기록을 쌓지 않고(`replaceState`) 주소 #만 바꾸며 그 heading에 focus를 둡니다. 주소 #로 열면 load와 글꼴 뒤에 한
  번 더 맞춥니다. lg에서 heading은 sticky header 아래에 옵니다.
- 표(`ui/model/legalDocument.ts`의 `toLegalTableView`, `ui/legal/DocumentTable.tsx`): 이름과 값으로 풀어 위에서 아래로 읽고, 휴대전화에서
  가로로 밀지 않습니다(Owner 2026-12-28). 두 칸 표는 이름과 값, 한 회사가 여러 줄에 되풀이되는 표(재수탁자)는 회사마다 묶음, 나머지는 줄마다
  첫 칸을 이름으로 둡니다. 묶음 안에서 모든 줄이 같은 값(공개 주소)은 회사 이름 아래에 한 번 씁니다. 칸 이름은 화면에 남깁니다. 이 규칙이
  모르는 모양의 표는 게시된 표 그대로 그리고, 넓으면 자기 영역 안에서만 가로로 스크롤합니다(`ui/legal/ScrollRegion.tsx`).
- 인쇄하면 header·footer·목차·문서 도구를 숨기고 본문 전체를 냅니다. 시행일과 최종 수정일은 남습니다.
- 안내·주의 callout과 화면 안내는 색만이 아니라 굵은 글 label로 구분합니다.
- 움직이는 효과는 없습니다.

## 문구 규칙

- 화면 문구와 접근성 이름은 `model/legalScreenCopy.ts` 상수입니다. test는 글자를 고정하지 않고 이 상수를 가져옵니다.
- 문구는 문서 본문과 같은 합니다체입니다. 한 화면이 한 문서이고 판의 효력을 알리는 안내가 법적 고지이기 때문입니다
  ([fe.ds.copy-style](../../../../../docs/architecture/decisions/fe.md#fedscopy-style)의 법적 문서 화면 예외).
- 처리방침 이름은 법정 명칭 "개인정보 처리방침"입니다(header link, `/privacy` 탭 제목, [LB-R1](../../../../../docs/policies/legal-basis.md)).
  header의 처리방침 link는 이용약관 link보다 굵습니다. 이 두 글자는 test가 글자로 고정합니다
  ([fe.ds.copy-authority](../../../../../docs/architecture/decisions/fe.md#fedscopy-authority)).
- 사용자 문구에 plan·issue·내부 경로·raw id·판 key·내부 상태 이름을 쓰지 않습니다. 판 key는 주소에만 씁니다. 날짜는
  `@/screens/ui/model/legalDates`의 '2026년 11월 20일' 표기이고, 확인 시각은 KST '2026년 11월 25일 18:30'입니다.
- 문의 주소와 독립 서비스 고지는 Landing과 함께 쓰는 원본 `src/screens/ui/model/serviceNotices.ts`에서 가져옵니다.

## 입력과 model

- 화면 입력은 공개 열람 계약(`@repo/legal-contract`)입니다.
  - `page`: `/page` 답. 보이는 판, 판 목록, 공지된 새 판
  - `source`: `published`, 또는 `last-success`와 확인 시각
  - `comparison`: 판 주소에서 그 판의 `/comparison` 답. 읽지 못하면 `null`이고, 문서 주소에서는 넣지 않습니다
- `model/legalDocumentModel.ts`는 이 입력을 화면 model로 바꾸는 순수 함수입니다(본문 block과 heading id, 목차, 판 목록 줄, 안내,
  대조표 상태). 판 주소는 `src/screens/ui/model/legalAddress.ts`가 Landing 개정 예고 띠와 함께 만듭니다.
- 이 화면의 제품 파일은 `@/legal/**`(옛 화면·data 읽기)을 import하지 않습니다(동적 `import()` 포함). 화면 계층 제품 파일의
  `@/screens/**` 밖 import를 막는 lint(`apps/web/eslint.config.mjs`, [화면 계층 import 규칙](../README.md#import-규칙))가 확인합니다.

## client 부품

client 부품은 시행일 고르기(`VersionPicker`), 문서 도구(`DocumentTools`), 주소 # 맞춤(`InitialHashJump`), 대조표 link(`HeadingLink`),
`@/screens/ui/legal`의 목차(`Toc`)와 표 영역(`ScrollRegion`), `@/screens/ui/controls`의 '이전 화면으로'입니다. 나머지는 server에서 그립니다.
React Compiler는 이 디렉터리의 component를 모두 compile합니다(건너뛴 파일 없음, 2026-11-26).

## Storybook

`Legal/Page` story 20개가 두 문서의 상태를, `Legal/Versions` story 4개가 판 목록 화면의 상태를 보입니다.

- 기본, 마지막으로 확인한 판, 새 판 공지, 판이 여섯 개(처리방침만)
- 달라진 조항 열기(처리방침만, 시행 중 약관은 첫 판), 시행 예정 판 보기, 이전 판 보기, 대조표 불러올 수 없음
- 없는 판, 문서 없음, section 종류 견본
- 표를 푸는 모양 넷은 `UI/Legal document`가 보입니다
- 판 목록 화면(`Legal/Versions`): 판이 여섯 개, 새 판 공지, 첫 판, 마지막으로 확인한 판 목록

입력은 `__stories__/storyDocuments.ts`가 개발 seed(`@/legal/test-support/`, story·test만 import)로 만든 계약 모양이고, 공유 schema로
parse합니다. 시행 예정 처리방침은 seed의 첫 개정 초안입니다. seed에 이용약관 판이 하나라서, 이용약관의 시행 예정·이전 판은 같은
본문에 날짜만 바꾼 표시용 견본입니다. section 종류 견본(`__stories__/sectionKindSample.ts`)은 render 범위용 짧은 글입니다.
story 안 link는 `__stories__/storyLinks.tsx`가 그 주소를 보이는 story로 이어 줍니다(Storybook 전용).

## 검사

| 무엇                                                                                                                                                       | 어디                                                                                                          |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| 본문 글자와 순서 보존, 목차, 표를 푸는 규칙(모르는 표는 그대로)                                                                                            | `src/screens/ui/model/legalDocument.test.ts`, `src/screens/ui/legal/DocumentBody.test.tsx`                    |
| 입력 → 화면 model(판 목록, 안내, 대조표, 문구)                                                                                                             | `model/legalDocumentModel.test.ts`                                                                            |
| 화면(본문·대조표 글자, h1, 읽는 순서, 목차, label, 날짜, 최종 수정일, 안내, 대조표 상태, 인쇄·링크 복사, 메시지 화면, header, 로고, 출처 표시)             | `LegalDocumentScreen.test.tsx`                                                                                |
| 시행일 고르기(모든 판, 판 목록 link, 닫기)                                                                                                                 | `components/VersionPicker.test.tsx`                                                                           |
| 판 목록 화면(판 번호, 마지막 적용일, 지금 판, 주요 변경, 한 줄에 link 하나, 경로, 마지막으로 확인한 판)                                                    | `LegalVersionsScreen.test.tsx`                                                                                |
| route(공개 entry import, load 상태별 화면, Proxy 표시(없는 판 화면, API가 답하지 않은 판의 보관본만 읽기), `notFound()`, 탭 제목)                          | `src/app/legal-routes.test.tsx`·`legal-version-list-routes.test.tsx`                                          |
| 화면 계층 밖 `@/` import 없음(옛 화면 부품·data 읽기 포함)                                                                                                 | `apps/web/eslint.config.mjs` 화면 계층 제품 파일 블록, `apps/web/test/architecture/presentation-lint.spec.ts` |
| '이전 화면으로' 판단, 판 주소·날짜                                                                                                                         | `src/screens/ui/model/backTarget.test.ts`·`legalAddress.test.ts`                                              |
| 흐름: 문서 전환과 돌아가기, 목차 이동, 좁은 화면·320px·인쇄, 없는 판 404(JS 없이 서버 HTML 포함), load 상태(요청마다 읽어 API를 못 읽을 때 확인 시각 표시) | `apps/web/e2e/legal.spec.ts`(Web-only, 마지막 성공본 fixture)                                                 |
| API 게시본, 판 목록·대조표                                                                                                                                 | `e2e/legal.spec.ts`(최상위 e2e, local·Docker)                                                                 |
| 렌더·axe, heading·callout label 계산 style                                                                                                                 | `apps/web/e2e/storybook/stories.storybook.ts`·`legal.storybook.ts`                                            |
