# Landing

`apps/web/src/screens/landing`은 미인증 사용자가 처음 보는 공개 랜딩(`/` route)의 화면, 문구, 정책 고지 배치, 최소 상호작용을
소유합니다. route 파일(`src/app/page.tsx`)은 공개 entry `index.ts`의 `LandingScreen`만 렌더링하고, 요청마다 법적 문서 개정 예고와
랜딩 FAQ를 읽어 넘깁니다(아래 개정 예고 띠, 자주 묻는 질문). 화면 계층 공통 규칙(구조,
import, lint, token)은 [새 화면 계층 README](../README.md)를 따릅니다.

## 제품 책임

- 서비스 가치 제안과 가입·로그인 행동을 제공합니다.
- 학교 공식 서비스가 아닌 독립 운영 서비스라는 사실을 첫 화면과 footer에서 알립니다.
- 학교 시스템 미연동, 기숙사 배정·호실 선택 미보장, 생활패턴 설문 면책, 개인정보 공개 주의, 신고·문의 위치를 알아두세요 목록에서
  알립니다.
- 시즌이 학기마다 열리는 기간이고 후보 보기·대화·매칭 신청이 시즌 중에만 열린다는 점을 설명합니다. 지금 시즌 상태는 보이지 않고
  시즌 API를 부르지 않습니다.
- 개인정보 처리방침·이용약관에 시행 예정 판이 공지되어 있으면 header 위 띠에 문서마다 한 줄로 알립니다(법이 정한 개정 고지).
- 자주 묻는 질문은 운영자가 랜딩에 보이도록 게시한 FAQ입니다. 랜딩이 부르는 API는 공개 열람 개정 예고
  (`/api/legal/revision-notices`)와 이 FAQ(`/api/support/faq?surface=LANDING`) 둘입니다.
- 랜딩은 이용 권한을 판단하지 않습니다. 기능 허용·거부는 API와 도메인 정책이 판단합니다.
- 로그인한 사람은 랜딩 대신 도착 화면으로 갑니다(Owner 2026-12-18). 로그인 cookie가 있는 요청을 [`src/proxy.ts`](../../proxy.ts)가
  `AUTH_ARRIVAL_PATH`([Auth](../auth/README.md))로 보내므로, 이 화면은 로그인 상태를 읽지 않고 로그인·가입 행동을 늘 그립니다.
- 랜딩은 늘 자기 문서로 열립니다. 다른 화면에서 `/`로 가는 link와 랜딩에서 나가는 link는 client 이동(`next/link`)이 아니라 일반
  link이고, 가입을 그만두고 나갈 때도 문서를 새로 엽니다(`leaveForLanding`). 로그인한 뒤 뒤로·앞으로 이동이 랜딩을 router 기억에서
  되살리지 않고 다시 요청해 위 판정을 받게 하기 위해서입니다.
- 방문 통계(Cloudflare Web Analytics)를 이 화면에서만 불러옵니다(`components/LandingVisitAnalytics.tsx`, build 때
  `NEXT_PUBLIC_CLOUDFLARE_WEB_ANALYTICS_TOKEN`이 없으면 아무것도 넣지 않음, SPA 자동 추적 끔). 목적·항목·수탁자는 결정 기록
  [`sec.privacy.landing-visit-analytics`](../../../../../docs/architecture/decisions/security-privacy.md#secprivacylanding-visit-analytics)이,
  보존은 [data-retention.md DR-R2](../../../../../docs/policies/data-retention.md)가 소유하고, 처리방침 고지(제2조·제4조·제8조)를 바꾸지 않고 수집 항목이나 범위를 넓히지 않습니다.

## 페이지 순서

`LandingScreen`이 아래 순서로 조합합니다. 섹션은 `components/sections/`에 하나씩 있습니다.

0. `RevisionNoticeBand`(`@/screens/ui/frame`, 도착 화면과 함께 씀): 개정 예고가 있을 때만. 아래 개정 예고 띠
1. `Header`: 로고(홈 `/` 링크. 이 페이지에서 누르면 새로고침 없이 맨 위로 가고 주소의 #섹션을 지움), 로그인, 시작하기(가입의 헤더 줄임말). 글자를 크게 키워 한 줄에 들지 않으면 두 link가 로고 아래 줄로 내려갑니다
2. `HeroSection`(`#hero`): 제목, 본문, 질문 상자, 가입 행동, 첫 화면 고지 두 줄
3. `BeforeSection`(`#before`): 무엇이 다른가요. 커뮤니티 게시판 글과 서비스 화면을 겹친 두 창
4. `RoomSection`: 누르는 방. 생활 습관 다섯을 고르면 두 곰의 방과 머리 위 답이 바뀝니다
5. `ItemsSection`(`#items`): 생활패턴 항목과 나·상대 카드 겹쳐 보기
6. `StepsSection`(`#search`·`#chat`·`#match`): 01 찾기 · 02 대화 · 03 매칭과 단계마다 휴대폰 예시 화면 둘. 단계 표시는 순서와 현재 단계만
   보이고 링크가 아닙니다
7. `SeasonSection`(`#season`): 시즌 설명, 한 해의 달 아래 시즌 이름, 시즌 기능 고지
8. `NoticesSection`(`#notices`): 알아두세요 다섯 줄
9. `FaqSection`(`#faq`): 자주 묻는 질문과 고객센터(`/support`) link. 질문이 없으면 절이 없습니다
10. `ClosingSection`: 마지막 제목과 가입 행동
11. `Footer`(`#landing-footer`): 서비스(로그인·공지사항·고객센터)·약관과 정책·서비스 외부 문의, 독립 운영 고지

## Source of truth

| 주제                                              | Source                                                                                                          |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 서비스 책임, 비공식 서비스 고지, 호실 선택 미보장 | `docs/policies/service-boundary.md`                                                                             |
| 공개 안내와 개인 문의 경계                        | `docs/policies/support-communication.md`                                                                        |
| 시즌 상태와 기능 허용·제한                        | `docs/policies/season-lifecycle.md`                                                                             |
| 접근 자격과 학교 이메일 인증                      | `docs/policies/access-eligibility.md`                                                                           |
| 프로필 탐색·매칭·대화 정책                        | `docs/policies/roommate-searching.md`, `docs/policies/matching-lifecycle.md`, `docs/policies/chat-lifecycle.md` |
| 개인정보·보관 안내                                | `docs/policies/data-retention.md`                                                                               |

화면 문구가 공식 정책과 충돌하면 정책 문서를 우선하고 랜딩 문구를 고칩니다.

## 디렉터리 책임

| 위치                   | 책임                                                                               |
| ---------------------- | ---------------------------------------------------------------------------------- |
| `index.ts`             | 공개 entry. 기능 밖은 이 파일만 import합니다                                       |
| `LandingScreen.tsx`    | 페이지 조합(어두운 판 하나, OS 색 설정을 따르지 않음)                              |
| `components/sections/` | 섹션 하나씩                                                                        |
| `components/`          | 섹션이 쓰는 부품, 페이지 frame(`LandingFrame`), hook, 그림(`art/`)                 |
| `components/film/`     | 하룻밤으로 이어지는 그림: 스크롤 재기, 장면 계산, 그림 속 자리, 멈춤(아래 하룻밤)  |
| `model/`               | 문구(`landingCopy`), 고지 원본(`landingPolicyCopy`)과 배치, 예시 답. 순수 data     |
| `__stories__/`         | Storybook `Landing/Page` · `Sections` · `Components`                               |
| `*.test.tsx`           | 그 source 옆 test. `LandingScreen.test.tsx`가 페이지 조합·고지 위치·행동 링크 검사 |

## 고지 규칙

- `model/landingPolicyCopy.ts`가 고지 일곱 개의 문장, 정책 원본(`docs/policies/*.md`), 보일 영역(`requiredSurface`)을 소유합니다.
  `scripts/ci/contracts/policy-source-links.test.mjs`가 원본 경로가 있는지 확인합니다. 법적 문서 화면 footer도 보이는 독립 서비스
  고지(`service_independent_notice`)의 글자는 두 화면이 함께 쓰는 원본 `src/screens/ui/model/serviceNotices.ts`에 있고, 이 항목은 그
  글자를 import합니다. 글자 고정 규칙·원본 정책 경로·보일 영역은 그대로 이 파일이 소유합니다.
- 면책 고지 넷(`service_independent_notice`·`school_system_not_connected`·`room_selection_not_guaranteed`·
  `lifestyle_survey_disclaimer`)은 법적 책임 문구라 글자를 바꾸지 않습니다. 서비스 이름이 바뀌면 주어 이름만 바꾸고 Owner가
  전후 대조를 확인합니다. 그 밖의 글자를 바꿔야 하면 전문가 검토를 먼저 받습니다.
- 나머지 셋은 뜻을 지키는 범위에서 다듬을 수 있습니다. 바꾸는 절차는 아래 "고지·사실 문구를 바꿀 때"입니다.
- 보일 영역은 `LANDING_SURFACE_SECTION_IDS`의 element id(`hero`·`notices`·`season`·`landing-footer`)이고, 섹션이 같은 상수로 id를
  답니다. `LandingScreen.test.tsx`가 고지마다 그 영역에 문장이 있는지 확인합니다.
- 390×844 첫 화면에는 "학교 공식 서비스가 아닙니다"와 "기숙사 배정·호실 선택을 보장하지 않습니다"가 보입니다.

## 콘텐츠 규칙

- 화면 문구와 접근성 이름은 `model/landingCopy.ts`에 둡니다. 첫 화면 제목과 본문의 글자는 인증 화면의 그림 면과 함께 쓰는 원본
  `src/screens/ui/model/serviceIntro.ts`입니다. component에 글자를 직접 쓰지 않습니다. 같은 행동은 화면 어디서나 한
  이름입니다(가입: "학교 이메일로 시작하기"). 헤더만 320·360px 폭 때문에 "시작하기"를 씁니다(Owner 예외).
- 예시 화면과 예시 답(`model/demoData.ts`, 게시판 글 `examplePost`)에는 실제 사용자 정보·점수·결과를 쓰지
  않습니다. 예시라는 말은 화면에 적지 않고 화면 읽기 프로그램용 글에만 둡니다(Owner 2026-12-29: 랜딩의 화면은 당연히 예시로 보임). '나'의 답은 `exampleViewer` 하나이고 게시판 글의 체크리스트와 예시 화면이 함께 읽습니다.
- 서비스 화면의 예시(`components/ExampleScreen.tsx`, 자료는 `model/exampleScreens.ts`): 후보의 순서, 막대 길이, 항목의 맞음 표시는 지어내지 않고
  서비스의 궁합 계산(`@repo/profile-util`)이 냅니다. 점수를 숫자로 적지 않습니다. 화면 하나는 그림 하나(`role="img"`)라 화면 읽기 프로그램에는 한
  문장으로 읽히고 누를 것이 없습니다. 그 문장은 '예시 화면'으로 시작합니다. 로그인 뒤 화면이 만들어지면 이 파일의 `phones`와 `MainScreen`만 실제 그림으로 바꿉니다. 비어 있는 자리를
  두지 않습니다.
- FAQ의 질문과 답은 고객센터 FAQ의 게시본이 원본입니다(`apps/api/src/engagement/support`, 노출 자리 `LANDING`). 이 화면은 절 제목과 고객센터
  link 이름만 소유합니다.
- 서비스 외부 문의 주소는 링크가 아닌 글로 둡니다. 문의 이름·주소의 글자는 법적 문서 화면과 함께 쓰는 원본
  `src/screens/ui/model/serviceNotices.ts`에 있고 `landingCopy.ts`가 import합니다.
- footer의 처리방침 링크는 "개인정보 처리방침"이라는 명칭을 쓰고 이용약관 링크보다 굵게(`font-bold`) 그려 다른 고지와
  구분합니다([legal-basis.md LB-R1](../../../../../docs/policies/legal-basis.md)).
- 학교 마스코트·이름·상징색을 쓰지 않고, 가짜 숫자(이용자 수, 성공률)를 쓰지 않습니다.

## 고지·사실 문구를 바꿀 때

1. 문구 주인과 규칙 출처를 확인합니다. 고지는 `model/landingPolicyCopy.ts`, 그 밖 문구는 `model/landingCopy.ts`입니다. 독립 서비스
   고지와 문의 이름·주소의 글자는 `src/screens/ui/model/serviceNotices.ts`이고 법적 문서 화면도 함께 바뀝니다. 규칙이 정책
   문서(위 Source of truth)에서 오는지 다른 결정에서 오는지 적습니다.
2. 글자를 고정한 면책 넷과 표현을 다듬을 수 있는 문장을 가릅니다.
3. 바꿀 문장마다 전·후 문장, 뜻이 같은지, 정책 문서의 근거 줄을 대조표로 보이고 Owner 확인을 받습니다. Owner가 낸 문장도 같은
   표를 거칩니다.
4. 문구, `testAnchor`, 같은 문장을 확인하는 test·e2e를 함께 바꿉니다.

- 제품 사실(기능, 기간, 대상)은 정책 문서의 줄과 실제 화면 용어에 맞춥니다. 날짜·기간은 정책 표뿐 아니라 설계 근거와
  seed까지 확인합니다. FAQ 질문·답도 게시하기 전에 같은 대조를 합니다.
- 랜딩은 시즌 API를 부르지 않으므로 "지금 열린 시즌"처럼 실시간 상태를 말하지 않습니다. 개정 예고 띠는 공지된 판의
  적용일만 말합니다.
- 섹션별로 문구를 고친 뒤에는 화면 글 전체를 순서대로 읽어 같은 질문의 다른 답, 용어·표기 어긋남, 요약 반복을 찾습니다.

## 개정 예고 띠

- 입력: `/` route가 요청마다(`connection()`, `force-dynamic` 없음) 공개 열람 loader로 개정 예고를 읽어 `LandingScreen`의
  `revisionNotices`로 넘깁니다. 500ms 안에 API 답이 없으면 띠 없이 그립니다(Owner 2026-11-26: API가 멈추면 loader의 3초가 첫 응답을
  붙잡음). 이 Web이 보관한 사본(마지막 성공본)은 이미 시행된 판을 예고로 보일 수 있어 남기지도 쓰지도 않습니다
  (`lastSuccess: 'none'`).
- 보이는 것: 공개 주소가 있는 처리방침·이용약관만, 처리방침 → 이용약관 순으로 문서마다 한 줄입니다. 줄 고르기와 문구, 띠는 로그인 뒤
  도착 화면도 함께 써서 `@/screens/ui`에 있습니다(`model/revisionNotices.ts`·`frame/RevisionNoticeBand.tsx`). 줄 전체가 그 판으로
  가는 link(`/privacy?version=<versionKey>`)이고 '개정 예고', 적용일과 문서 이름을 담습니다. 문서 이름은 footer 링크 이름과
  같습니다(`LandingScreen.test.tsx`가 대조). 처리방침 줄은 이용약관 줄보다 굵습니다(LB-R1). 적용일
  표기와 판 주소도 `@/screens/ui/model/`의 공용 함수입니다.
- 자리와 모양: sticky header 위 전체 폭 띠이고 스크롤하면 사라지며 header는 맨 위에 붙습니다. 줄 모양은 막대 아래 공지 띠와
  같습니다. md(768)부터 '개정 예고'와 문장이 한 줄이고, 그 아래에서는 문장이 다음 줄이고(Owner 2026-12-27) 화살표가 줄의 오른쪽 끝에
  섭니다(Owner 2026-12-30). 띠가 있어도
  390×844 첫 화면에 첫 화면 고지 두 문장과 가입 행동이 보입니다. 개정 예고가 없으면 Landing은 띠가 없던 때와 같습니다(`Landing/Page` `Default` 전후
  캡처 hash 같음).

## 자주 묻는 질문

- 입력: `/` route가 개정 예고와 함께(동시에) FAQ를 읽어 `LandingScreen`의 `faqs`로 넘깁니다
  ([`src/support/server/landingFaq.ts`](../../support/server/landingFaq.ts)). 500ms 안에 답이 없거나 거절되면 질문이 없는 것으로 봅니다.
- 질문이 없으면 절을 그리지 않고 나머지는 그대로입니다. 순서는 운영자가 정한 랜딩 순서이고, 답은 줄바꿈을 살립니다.
- FAQ rich result용 구조화 data(JSON-LD)는 넣지 않습니다.

## 렌더링·상호작용·접근성

- 기본은 server render입니다. client 부분은 상호작용이나 browser API가 필요한 가장 작은 단위입니다: `LandingFrame`(스크롤 등장, 스크롤 재기와 그림 시작, 멈춤 상태),
  `HeroAsk`(질문 넘김과 이동), `BeforeStack`(겹친 창 앞뒤 전환), `RoomSection`(습관 고르기), `StatementFields`(카드 끌어 겹치기), `HomeLink`(header 로고를
  누르면 맨 위로), `@/screens/ui/frame`의 `DocumentBackground`(Landing을 보는 동안 `html`·`body` 배경을 frame 배경으로
  두고 떠나면 되돌림. 규칙은 [화면 root](../README.md#화면-root와-큰-창)).
- `/` route는 화면 끝까지 그립니다(`src/app/page.tsx`의 `viewport` export, `viewport-fit=cover`). iPhone 가로 화면의 센서 자리
  양옆도 Landing 배경이고, 글·버튼은 `px-gutter-safe`(gutter와 safe area inset 가운데 큰 값)로, footer 끝은 `pb-safe-area`로
  safe area 안에 둡니다. 다른 route의 viewport와 배경은 바꾸지 않습니다.
- 세로 휴대폰에서 hero는 첫 화면보다 6rem 길어 그림이 첫 화면 아래 끝을 넘습니다. iPhone Safari는 떠 있는 도구막대·home indicator
  아래도 페이지를 보여 주지만 그 자리는 어떤 viewport 단위에도 들지 않습니다.
- 움직임은 motion 줄이기에서 멈추거나 바로 끝납니다. 저절로 움직이는 것(질문 넘김, 그림, 방의 답)은 멈춤 버튼 하나로 모두 멈춥니다(WCAG 2.2.2).
  버튼은 첫 화면과 방에 있습니다.
- 글자 대비 4.5:1(큰 글자 3:1), 터치 타깃, `focus-visible:focus-ring`은 [Foundations](../../styles/tokens/README.md) token을 씁니다.
  임의 값(`-[…]`)과 raw 색은 lint error입니다.
- 질문 상자는 섹션 id로 갑니다(단계 표시는 이동하지 않습니다). 이동 대상 섹션은 id를 `landingSectionIds` 하나에서 받고, 질문 상자는 그 섹션으로
  focus도 옮깁니다(WCAG 2.4.3). `LandingScreen.test.tsx`가 질문마다 대상 섹션이 있는지와 focus 이동을 확인합니다.

## 하룻밤

그림 하나가 페이지 뒤에 서서 스크롤을 따라 밤에서 아침으로 이어집니다. 판정과 버린 안은
[`fe.ds.living-picture`](../../../../../docs/architecture/decisions/fe.md#fedsliving-picture)가 소유합니다.

- 그림을 움직이는 code는 인증 화면과 함께 쓰는 [살아 있는 그림](../README.md#살아-있는-그림)이고, `film/`은 스크롤이 정하는 장면과 두 그림의 자리만 가집니다.
- 첫 화면은 서버가 그린 `<img>`입니다. 문서를 다 읽은 뒤 browser가 한가할 때 `film/livingScene.ts`를 따로 받고, 그 그림을 WebGL texture로 써서
  화면 뒤에 고정한 canvas에 등불·눈·달·김을 그립니다. 첫 장면이 그려지면 root에 `data-living`이 붙고(`living:`) 섹션의 배경과 그림이
  물러납니다. 그전까지, 그리고 WebGL이 없거나 소프트웨어로만 그리거나 context를 잃으면 모든 섹션이 자기 그림과 배경으로 섭니다. 새 섹션도 이
  대비책 위에서 읽혀야 합니다.
- 스크롤을 재는 곳은 `film/landingFilm.ts` 하나입니다. 부품은 `data-film`으로 이름을 달고, 잰 값은 `--film-*` 변수(style은
  `styles/tokens/utilities.css`의 `film-*`), `useFilmWatch`, 장면으로 갑니다. 새 섹션이 스크롤을 쓰면 listener를 더하지 않고 여기에 이름을 더합니다.
- 글이 서로 자리를 바꾸는 곳은 스크롤이 바뀌는 때만 정하고, 바뀌는 움직임은 제 시간에 끝납니다. 어디에서 멈춰도 글이 겹친 채 남지 않습니다(Owner
  2026-12-31). 단계는 `data-film-step`(`ahead`·`here`·`behind`)이 말하고, 앞 단계가 `fade`의 절반(0.1초)에 사라진 뒤 다음 단계가
  `fade`(0.2초) 동안 나타납니다. PC의 나·상대 카드는 고정 구간의 3분의 2쯤에서 끝까지 겹칩니다. Keyboard가 카드 단추에 닿아 서는 자리(60%)에서는 아직 떨어져 있어, 읽힌 이름대로 겹쳐집니다. 단계 안에서 휴대폰이 천천히 도는 것은 스크롤을 따릅니다. 서버가
  그린 화면은 첫 단계만 보입니다.
- 스크롤로 흐려지거나 비켜난 자리에 keyboard focus가 들어오면 그 자리를 펴서 보입니다(카드와 방). header는 첫 화면 글이 닿기 전까지만 투명합니다.
- 그림이 뒤에 서 있어 글이 그 위를 지나갑니다. 밝은 달은 글이 지나는 동안만 구름에 가려 어두워지고, 그림은
  둘째 섹션의 첫 글이 보일 때 이미 어둡고, 방은 떠나는 동안 글 뒤 그늘을 되찾습니다. 그림이나 글의 자리를 바꾸면 맨 위와 방뿐 아니라
  스크롤하는 동안의 대비도 잽니다.
- 페이지를 연 채 motion 줄이기를 켜거나 끄면 그림을 그 설정으로 다시 시작합니다.
- 고정 화면(`film-track-*`)은 script가 있고 화면 높이가 35rem 이상일 때만 섭니다(`pinned:`). 단계와 카드의 스크롤 움직임은 motion 줄이기가 아닐
  때만입니다(`film:`·`film-cards:`). 그 밖에는 보통 흐름으로 위아래에 섭니다.
- 스크롤이 바꾸는 것은 만지는 순간 사람의 것이 됩니다. 두 창과 카드는 누르거나 끈 뒤로 스크롤이 손대지 않고, 방은 고르면 저절로 넘어가지 않습니다. 방의 단추에
  focus가 있는 동안에도 넘어가지 않습니다.
- 방의 '나'는 `exampleViewer`의 답이고 상대의 답은 `model/roomHabits.ts`에 있습니다. 말하는 문장은 설문의 답 값마다 짝지어,
  '나'의 답이 바뀌었는데 그 답의 문장이 없으면 typecheck가 막습니다. 고른 답은 누구의 답인지와 함께 화면 읽기
  프로그램에 읽히고(`role="status"`), 저절로 넘어간 답은 읽히지 않습니다. 답의 자리는 그림의 머리 좌표(`film/sceneLayouts.ts`)에서 나오므로 그림을
  바꾸면 이 좌표도 다시 잽니다.
- 그리는 양: 가만히 있을 때 초당 30장쯤, 스크롤과 전환 때만 화면 주사율, 멈춤·화면 밖·가린 탭에서는 0장입니다. canvas는 220만 픽셀까지이고, 기기가
  따라오지 못하면 해상도를 낮추다가 멈춘 그림으로 둡니다. 원본 그림(약 150KB)은 스크롤을 시작한 사람만 받고, 데이터 절약을 켠 기기는 받지 않습니다.
- 세로로 세운 태블릿은 넓은 그림의 가운데만 보여 곰이 보이지 않습니다. 답과 단추는 그대로 읽힙니다.

## SEO

- `/` route의 title, description, canonical, Open Graph, Twitter metadata는 `src/app/metadata.ts`가 관리합니다. 링크 미리보기
  이미지는 `src/app/link-preview.jpg`(1200×630 JPEG, 로고와 이름을 밤 배경에 둠)이고, 로고나 Landing 배경을 바꾸면 다시 만듭니다.
- `robots.ts`와 `sitemap.ts`는 공개 route(`/`는 개정 예고 때문에 요청 때 render)와 private·API route 경계를 구분합니다.

## 검증

test가 글자로 고정하는 문구는 정책 고지와 법이 정한 처리방침 링크 명칭뿐입니다([Intent 품질 기준](../../../../../docs/product/intent.md#품질-기준)). 그 밖 문구와 접근성 이름은 `model/landingCopy.ts`(서비스 이름은 `@/screens/ui/brand`의 `brandName`)에서 import하고, 그럴 수 없는
e2e는 랜드마크·링크 목적지·고지 문장으로 찾습니다. 섹션 순서와 DOM 구조도 고정하지 않습니다. 고지와 그 명칭 밖 문구 하나를 바꿔도
test가 깨지지 않아야 합니다.

| 검사                                                                                                                                                | 위치                                                                                                          |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| 조합·고지 위치·링크·예시 표식, 화면 문구에 내부 이름 없음                                                                                           | `LandingScreen.test.tsx`, `model/landingPolicyCopy.test.ts`                                                   |
| 예시 화면: 후보 순서·막대·맞음 표시가 궁합 계산과 같음, 숫자 점수 없음, 예시라고 읽는 한 문장                                                       | `model/exampleScreens.test.ts`, `LandingScreen.test.tsx`                                                      |
| 하룻밤: 스크롤에 따른 장면·방·단계 계산                                                                                                             | `components/film/filmLook.test.ts`                                                                            |
| 하룻밤: WebGL 없음, 그리는 양, 멈춤, 화면 밖, motion 줄이기, context 잃음, 원본 받기                                                                | `components/film/livingScene.test.tsx`                                                                        |
| 단계 바뀜: 여러 자리에 멈추기, 빠르게 지나기, 되돌아가기에서 두 단계가 함께 보이는 장면 없음, 질문 상자로 바로 가기, keyboard가 카드 단추에 닿은 때 | `apps/web/e2e/storybook/landing.storybook.ts`                                                                 |
| 방의 답 바뀜과 읽히는 글, 멈춤 버튼이 두 자리에 있음                                                                                                | `LandingScreen.test.tsx`                                                                                      |
| 하룻밤: 멈춤 버튼 하나로 그림·질문·방이 모두 멈춤, 설정 바뀜, focus가 간 자리를 폄, header 배경                                                     | `components/film/landingFilm.test.tsx`                                                                        |
| 실제 `/`: WebGL이 없으면 그림과 배경이 남음, 방을 keyboard로 고르고 되돌아감, header 배경                                                           | `apps/web/e2e/landing.spec.ts`                                                                                |
| 예시 답과 공유 schema                                                                                                                               | `model/comparePairs.test.ts`                                                                                  |
| 방문 통계 script: token 없음·있음(`spa:false`)·잘못된 형식                                                                                          | `components/LandingVisitAnalytics.test.tsx`(형식), `src/config/env.schema.test.ts`(공개 build 입력)           |
| Storybook 렌더·axe                                                                                                                                  | `pnpm --dir apps/web ci:storybook:build && pnpm --dir apps/web ci:storybook:visual`                           |
| route가 공개 entry만 렌더링, 개정 예고·FAQ를 요청 때 읽기·짧은 timeout·못 읽을 때                                                                   | `apps/web/src/app/page.test.ts`                                                                               |
| 이 계층 밖 `@/` import·동적 `import()` 없음(지운 skeleton·옛 기능 디렉터리 포함)                                                                    | `apps/web/eslint.config.mjs` 화면 계층 제품 파일 블록, `apps/web/test/architecture/presentation-lint.spec.ts` |
| 개정 예고 줄 고르기·띠 문구, 띠 줄과 link, 띠 없음                                                                                                  | `../ui/model/revisionNotices.test.ts`, `LandingScreen.test.tsx`                                               |
| 개정 예고 띠: 390×844 첫 화면, 320·1440px 가로 넘침, header 붙음, 처리방침 굵기                                                                     | `apps/web/e2e/storybook/landing.storybook.ts`                                                                 |
| 실제 `/`: 첫 화면 고지·주 행동 크기·focus·가로 넘침·목적지                                                                                          | `apps/web/e2e/landing.spec.ts`(`pnpm web:e2e`)                                                                |
| 실제 `/`: footer 처리방침 링크의 명칭과 이용약관 링크보다 굵은 계산 굵기                                                                            | `apps/web/e2e/landing.spec.ts`                                                                                |
| `html`·`body` 배경 설정과 되돌림                                                                                                                    | `../ui/frame/DocumentBackground.test.tsx`                                                                     |
| 실제 `/`: `viewport-fit=cover`·문서 배경, 법적 문서는 원래 값, 미리보기 이미지, FAQ JSON-LD 없음                                                    | `apps/web/e2e/landing.spec.ts`, `src/app/metadata.test.ts`                                                    |
| FAQ 절: 질문·고객센터 link, 질문이 없으면 절 없음                                                                                                   | `LandingScreen.test.tsx`                                                                                      |
| API와 DB를 띄운 `/`: 게시된 질문 순서와 펼침, 그 화면의 JSON-LD 없음                                                                                | `e2e/landing-faq.spec.ts`(`pnpm e2e:test`)                                                                    |
