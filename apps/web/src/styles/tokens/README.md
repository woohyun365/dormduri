# 돔두리 시각 값 token

새 화면 계층([`src/screens`](../../screens/README.md))의 색·글자·간격·폭·radius·타깃·focus·motion 값의 판단·근거·사용 규칙을
소유합니다. **값은 token JSON에만 둡니다.** 이 문서에 숫자를 옮겨 적은 곳은 판단 근거를 보이는 값이고, 다르면 JSON이 맞습니다.
기존 화면(`globals.css` theme, [`knu.css`](../knu.css))은 이 token을 쓰지 않고 바뀌지 않습니다. 예외로 기존 화면 header는 새 계층의 공유
부품인 서비스 로고(`@/screens/ui/brand`)를 import하므로, 그 로고 안에서만 이 token이 쓰입니다.

token은 지금 새 화면 계층에 있는 화면(공개 랜딩)이 쓰는 것만 둡니다. Auth·Legal·Main 같은 화면을 새 계층으로 만들 때 그 화면이
필요한 역할을 더합니다(아래 "token 추가와 이름"). Storybook `Foundations` 문서(`__stories__/*.mdx`)가 이 token을 견본과 함께
보입니다.

## 파일과 생성

| 파일                                     | 책임                                                                                                           |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `knu.resolver.json`                      | DTCG Resolver 2025.10 문서. set 순서(primitive → semantic → component)와 `motion`·`spacing`·`palette` modifier |
| `primitive.tokens.json`                  | 기본(라이트) 색 ramp 값. semantic·component가 alias로만 읽고 CSS로 내보내지 않습니다                           |
| `semantic.tokens.json`                   | 화면이 쓰는 역할과 기본 값: 색(라이트), type scale, 글꼴, 간격, 폭, radius, duration, easing                   |
| `component.tokens.json`                  | 터치 타깃과 focus ring                                                                                         |
| `palette-dark.tokens.json`               | `palette: dark` 문맥의 색 역할 값과 그 ramp                                                                    |
| `motion-reduced.tokens.json`             | `motion: reduced` 문맥 값(duration 0ms)                                                                        |
| `spacing-steady.tokens.json`             | `spacing: steady` 문맥 값(보통 글자 크기에서의 간격을 px로)                                                    |
| `build-tokens.mjs`, `build-tokens.d.mts` | 생성기(Node ESM, `node:` 모듈만 사용)와 test용 타입 선언                                                       |
| `tokens.generated.css`                   | 생성 결과. 직접 고치지 않습니다                                                                                |
| `utilities.css`                          | token을 묶는 `@utility`(focus ring, 깊이, 등장 효과, safe area 여백, 단추가 붙은 입력 칸)                      |
| `__stories__/`                           | Storybook `Foundations` 문서(MDX)와 계산값 견본(`Samples/Tokens`·`Samples/Palettes`)                           |

- JSON을 고친 뒤 `apps/web`에서 `node src/styles/tokens/build-tokens.mjs`로 CSS를 다시 만들고 함께 commit합니다. 원본과 생성
  결과가 다르면 `__tests__/build-tokens.test.ts`의 drift test가 `pnpm check`(web test)를 실패시킵니다.
- 지원 형식은 쓰는 것만입니다: color(`colorSpace: "srgb"`, `components`, `alpha` 1, `hex`가 components와 일치), dimension(`px`·`rem`),
  duration(`ms`), cubicBezier, fontFamily, fontWeight, number, 전체 값 alias `{group.token}`, 그룹 `$type` 상속, `$root` token.
  모르는 `$type`·속성·형식, 반투명 색, 순환·없는 alias, 같은 CSS 이름으로 가는 두 token은 생성 실패입니다.
- 출력: Tailwind namespace(`color`·`text`·`font`·`radius`·`spacing`·`container`·`ease`) token은 `@theme`, 다른 변수를 참조하는
  글꼴은 `@theme inline`, namespace가 없는 token(duration, focus ring 두께·offset)은 `:root` 변수입니다. `primitive` root는
  내보내지 않습니다. `text.<단계>.$root`는 `--text-<단계>`, 같은 단계의 `line-height`·`font-weight`는 Tailwind 하위 속성
  `--text-<단계>--line-height`·`--font-weight`가 됩니다. `spacing.$root`는 `--spacing`(배수 기준)입니다.
- `$extensions["knu-roommate"]`: fontFamily token의 `cssVariables`는 글꼴 이름을 글꼴 CSS 변수로 바꿔 씁니다. modifier의
  `cssContexts`는 문맥을 CSS 조건에 연결합니다.
  - `motion.reduced` → `@media (prefers-reduced-motion: reduce)`의 `:root` override.
  - `spacing.steady` → `@media (max-width: 17.5rem)` 안 `[data-spacing='steady']`. 폭은 `utilities.css`의 `large-text` variant와 같고
    test가 대조합니다.
  - `palette.dark` → `[data-palette='dark']`와 `@media (prefers-color-scheme: dark)` 안 `[data-palette='auto']`,
    `palette.light`(기본) → `[data-palette='light']`. 한 문맥에 조건을 여럿(배열) 줄 수 있고, media 안 선택자 조건은 그 media가
    맞을 때만 그 선택자에 문맥 값을 씁니다.
  - 선택자 조건에 `"nestable": "true"`를 주면 그 선택자는 같은 modifier의 다른 문맥이 바꾸는 token을 모두 씁니다. 그래서 다른
    문맥 안에 겹쳐도 바깥 값이 남지 않습니다(어두운 페이지 안 밝은 게시판 창 `light`, 밝은 페이지 안 밤 그림 히어로 `dark`).
    기본 문맥은 nestable 선택자만 가질 수 있고, 그 선택자는 기본 값을 씁니다.
  - 조건이 없는 기본이 아닌 문맥, nestable 조건에 media를 함께 쓴 것, 글꼴처럼 `@theme inline`인 token의 override는 생성
    실패입니다.
- Tailwind 기본 theme은 지우지 않고 더하기만 합니다(기존 화면이 씁니다). `--spacing`은 기본과 같은 0.25rem을 이 원본이 다시 정합니다.

## 값의 판단

### 색

모든 색은 불투명입니다. 색 방향은 랜딩 디자인에서 고른 D 울트라마린 하나입니다. 기본 값이 라이트이고,
`data-palette="dark"` 안에서 다크 값으로 바뀝니다. `data-palette="auto"`는 브라우저·OS가 어두운 화면을 고를 때
(`prefers-color-scheme: dark`) 다크 값, 아니면 라이트 값입니다. 역할 이름은 두 문맥에서 같습니다.

| 묶음         | 역할                                                                                      | 쓰는 곳                                                                                              |
| ------------ | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| 층           | `layer-basement`, `layer-default`, `layer-floating`, `layer-plain`                        | page 바탕 → 그 위 panel·card → 떠 있는 면, 상자 없는 page의 바탕                                     |
| 탭 화면      | `layer-shell`                                                                             | 탭 화면의 바탕                                                                                       |
| 판           | `layer-panel-lit`, `layer-panel`, `control-fill-panel`, `stroke-panel`, `fg-subtle-panel` | 탭 화면의 판(`panel-surface`)의 위쪽과 아래쪽, 그 안의 단추와 선, 흐린 글자                          |
| 떠 있는 탭   | `layer-glass`, `layer-glass-chosen`                                                       | 유리에 섞는 색, 고른 탭이 서는 밝은 바탕                                                             |
| 곰두리       | `bear-<색>`                                                                               | 회원 곰두리 얼굴의 원 바탕                                                                           |
| 글자         | `fg-neutral`, `fg-muted`, `fg-quiet`, `fg-brand`, `fg-on-brand`                           | 본문 → 보조 글자 → 설명 글자, 강조 글자·링크, 주 행동 위 글자                                        |
| 옅은 글자    | `fg-subtle`, `fg-subtle-large`                                                            | 입력 안내처럼 없어도 되는 글자. `-large`는 24px(`title-2`)부터의 글자와 글자 옆 작은 그림에만 씁니다 |
| 선           | `stroke-neutral`, `stroke-subtle`, `stroke-focus`                                         | control 경계, 장식 구분선, focus 표시                                                                |
| 브랜드       | `brand-solid`, `brand-weak`, `brand-stroke`                                               | 주 행동 배경, 옅은 강조 면, 주 행동 테두리                                                           |
| 옅은 control | `control-fill`, `control-fill-floating`                                                   | 선 없이 면으로 그리는 입력 칸과 회색 단추(회원 화면), 창 안의 같은 면                                |
| 알림         | `unread-weak`, `mark-<뜻>`, `fg-on-mark-positive`                                         | 안 읽은 알림의 면, 종류 그림이 서는 원, 그 원 위 닉네임 글자                                         |
| 형광펜 표시  | `annotation-marker`, `fg-on-annotation`                                                   | 그린 화면 속 손 표시와 그 위 글자. 두 문맥에서 같습니다                                              |
| 떠 있는 안내 | `layer-notice`                                                                            | 어느 화면 위에나 뜨는 연결 안내의 면                                                                 |
| 말풍선       | `layer-bubble`                                                                            | 막힌 줄의 이유를 말하는 작은 말풍선의 면                                                             |
| 반전 띠      | `layer-inverse`, `fg-on-inverse`, `fg-on-inverse-muted`                                   | 반전 면과 그 위 글자                                                                                 |
| 사진·빈 자리 | `media-scrim`, `fg-on-media`, `placeholder-fill`                                          | 그림 위 scrim과 글자, 빈 자리의 면(막대의 바탕). 이 면에는 글자를 두지 않습니다                      |
| 편지         | `letter-paper`, `letter-shade`, `fg-on-letter(-muted)`                                    | 찾은 이메일을 적는 편지의 종이와 그림자, 그 위 글자(두 문맥에서 같습니다)                            |
| 창 단추      | `window-close`, `window-minimize`, `window-zoom`                                          | 그린 브라우저 창의 macOS 창 단추. 상태 역할이 아니고 글자를 올리지 않습니다                          |
| 상태         | `fg-<상태>`, `<상태>-weak·stroke`, `danger-solid`, `fg-on-danger`                         | 상태 글자, 옅은 면, 칸·알림 경계, 되돌릴 수 없는 행동 면과 그 위 글자                                |

- 회원 화면의 회색 글자는 하는 일로 나눕니다(Owner 2026-12-29). 제목 아래에 이어 읽는 문단(질문의 답, 탈퇴로 달라지는 것, 공지 목록의 요약)과 단추
  안의 회색 글자·그림은 `fg-muted`, 다른 글에 딸린 글(설명 한 줄, 날짜, 경로, 구역 이름, 글자 수, 보조 글자 링크, 고르지 않은 메뉴와 탭)은
  `fg-quiet`입니다. 줄 끝의 화살표와 자물쇠, 찾기 칸의 돋보기, 화면 읽기 프로그램이 읽지 않는 질문 앞 Q는 글자가 아니라 그림이라(1.4.11, 3:1) `fg-subtle-large`입니다.
- 입력 안내는 흰 바탕과 옅은 칸 위에서 기준을 지키는 가장 옅은 값입니다(Owner 2026-12-29). 24px보다 작은 글자는 `fg-subtle`(4.5:1), 24px부터는
  `fg-subtle-large`(3:1)이고 큰 칸의 안내도 두께는 500입니다. 다크에서는 두 값이 같습니다.
- 다크 문맥은 층·글자·선·브랜드 면·반전 띠·사진 자리·창 단추 값을 바꿉니다. 주 행동 면과 그 위 글자(`brand-solid`·`fg-on-brand`),
  형광펜 표시, 그림 위 글자는 두 문맥에서 같습니다.
- `layer-plain`은 상자 없이 줄과 글만 있는 화면(알림, 설정과 그 아래 화면, 도착, 재동의, 이용 제한, 없는 주소)의 바탕입니다. 라이트에서 흰색, 다크에서 `layer-basement`와 같은 값입니다(Owner 2026-12-28).
- `layer-shell`은 탭 화면의 바탕입니다(Owner 2027-01-01). 밝은 화면의 값은 `layer-basement`와 같고, 어두운 화면의 값은 떠 있는 것의 그림자가 보이도록 `layer-basement`보다 밝은 남색입니다(Owner 2027-01-03).
  그 위 글자의 대비는 `__tests__/build-tokens.test.ts`가 따로 봅니다.
- 탭 화면의 판은 라이트에서 흰색입니다. 다크에서는 면이 바탕보다 밝고 위(`layer-panel-lit`)에서 아래(`layer-panel`)로 어두워지며 가장자리가
  빛납니다(Owner 2027-01-03). 다크의 판은 회색 단추와 가는 선의 색과 거의 같으므로, 판 안의 `control-fill`, `control-fill-floating`, `stroke-subtle`, `fg-subtle`은 `panel-surface`가 `-panel`이 붙은 값으로 바꿉니다.
- `layer-bubble`은 라이트에서 흰색이고 어두운 화면에서 아래 층보다 밝습니다(Owner 2026-12-29).
- 창과 펼친 목록(`layer-floating`) 안의 회색 면은 `control-fill-floating`입니다. 어두운 화면에서 `control-fill`은 창보다 어두워 구멍처럼 보입니다(Owner 2026-12-29). 창의 상자에 `on-floating`을
  걸면 그 안의 `bg-control-fill`이 이 값이 되므로 부품은 class를 바꾸지 않습니다.
- `layer-notice`는 어두운 화면에서 아래 층보다 밝습니다. 그 위 글자는 `fg-on-inverse`와 `fg-on-inverse-muted`입니다.
- `mark-<뜻>`은 알림 종류의 원 바탕이고 그림을 받치는 장식입니다. 문의 `inquiry`, 신고 `report`, 조치 `measure`, 풀림과 대화 `positive`, 닉네임·프로필
  `profile`입니다. 상태 역할의 옅은 면보다 진해 흰 바탕 위에서 원이 보입니다. 라이트의 안 읽은 줄 위에서는
  `mark-profile`과 그 면의 밝기가 비슷해 원의 가장자리가 거의 보이지 않습니다. 뜻은 문장이 전하므로 대비 짝으로 재지 않습니다.
- `bear-<색>`은 회원 곰두리 얼굴의 원 바탕입니다(`@/screens/ui/bear`). 지금 값은 `mark-<뜻>`과 같지만 뜻이 없는 장식이라 이름을 나눕니다. 대비 짝으로 재지 않습니다.
- 그림 속 묘사 색(형광펜 표시, 창 단추)은 UI 의미 역할과 이름을 나눕니다. 한 값을 두 쓰임이 나눠 쓰면 한쪽을 고칠 때 다른 화면이
  함께 바뀝니다.
- 상태 역할은 인증 화면이 처음 보이며 더했습니다. `<상태>`는 막는 상태 `danger`(칸 오류·요청 실패), 막지 않는 주의 `caution`, 통과한
  확인 `positive`입니다. 글자·옅은 면·경계는 셋 모두, solid는 `danger`만 있습니다. 다른 상태의 solid가 필요한 화면이 대비 짝과
  함께 더합니다. 신호등 채도를 피하고, 상태는 색만으로 전하지 않고 글·아이콘을 함께 둡니다. 알림 상자에는
  경계가 없고 옅은 면과 그림으로 뜻을 전합니다(Owner 2026-12-29). `caution-stroke`·`positive-stroke`는 상태 표시(`StatusBadge`)의 경계입니다. `danger-solid`·`fg-on-danger`는
  두 문맥에서 같습니다.
- OS 색 설정 따름: 인증·계정·설정·내 정보·고객센터·공지 화면 root는 `data-palette="auto"`와 `scheme-light-dark`(`color-scheme: light dark`)를 겁니다. CSS
  media 조건이라 script 없이 첫 그림부터 설정을 따르고, native control(select·scrollbar)도 같은 판입니다. auto는 page root와, page 밖 root layout에
  뜨는 연결 안내(`@/screens/ui/connection`)에만 겁니다. 다른 palette 문맥 안에 두면 라이트 설정에서 바깥 문맥 값이 남습니다. 그 안의 그림 면처럼 한 판으로 고정할 곳은 nestable
  `dark`·`light`와 `scheme-dark`·`scheme-light`를 함께 겁니다.

대비 짝은 `__tests__/build-tokens.test.ts`가 두 문맥 모두에서 token 값으로 WCAG 2.2 공식에 따라 판정합니다(1.4.3 글자 4.5:1, 24px부터 3:1,
1.4.11 UI 요소 3:1). `Foundations/Samples/Palettes`가 같은 짝의 계산값을 보입니다.

| 앞                                                                                                            | 뒤                                                     | 기준  |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ----- |
| `fg-neutral`, `fg-muted`, `fg-quiet`, `fg-brand`                                                              | 네 층                                                  | 4.5:1 |
| `fg-neutral`, `fg-muted`, `fg-quiet`, `fg-brand`                                                              | `layer-shell`                                          | 4.5:1 |
| `fg-danger`                                                                                                   | `layer-shell`                                          | 4.5:1 |
| `stroke-focus`, `brand-solid`(고른 판의 가장자리)                                                             | `layer-shell`                                          | 3:1   |
| `fg-neutral`, `fg-muted`, `fg-quiet`, `fg-brand`, `fg-danger`, `fg-subtle-panel`, `fg-positive`, `fg-caution` | `layer-panel-lit`, `layer-panel`, `control-fill-panel` | 4.5:1 |
| `stroke-focus`                                                                                                | `layer-panel-lit`, `layer-panel`, `control-fill-panel` | 3:1   |
| `fg-on-brand`                                                                                                 | `brand-solid`                                          | 4.5:1 |
| `fg-neutral`, `fg-muted`, `fg-quiet`, `fg-brand`                                                              | `brand-weak`, `unread-weak`                            | 4.5:1 |
| `fg-on-mark-positive`                                                                                         | `mark-positive`                                        | 4.5:1 |
| `fg-on-annotation`                                                                                            | `annotation-marker`                                    | 4.5:1 |
| `fg-on-inverse`, `fg-on-inverse-muted`                                                                        | `layer-inverse`, `layer-notice`                        | 4.5:1 |
| `fg-on-media`                                                                                                 | `media-scrim`                                          | 4.5:1 |
| `fg-on-letter`, `fg-on-letter-muted`                                                                          | `letter-paper`                                         | 4.5:1 |
| `fg-neutral`, `fg-brand`                                                                                      | `layer-bubble`                                         | 4.5:1 |
| `stroke-focus`                                                                                                | `layer-bubble`                                         | 3:1   |
| `fg-subtle`                                                                                                   | `layer-default`, `layer-plain`                         | 4.5:1 |
| `fg-subtle-large`                                                                                             | `layer-default`, `layer-plain`                         | 3:1   |
| `fg-neutral`, `fg-muted`, `fg-quiet`                                                                          | `control-fill`                                         | 4.5:1 |
| `fg-subtle`                                                                                                   | `control-fill`                                         | 4.5:1 |
| `stroke-focus`, `danger-stroke`                                                                               | `control-fill`                                         | 3:1   |
| `fg-neutral`, `fg-muted`, `fg-quiet`                                                                          | `control-fill-floating`                                | 4.5:1 |
| `fg-danger`                                                                                                   | `control-fill-floating`                                | 4.5:1 |
| `stroke-focus`                                                                                                | `control-fill-floating`                                | 3:1   |
| `stroke-focus`                                                                                                | 네 층                                                  | 3:1   |
| `brand-stroke`                                                                                                | `unread-weak`                                          | 3:1   |
| `stroke-neutral`, `brand-stroke`                                                                              | `layer-default`, `layer-basement`                      | 3:1   |
| `fg-<상태>`                                                                                                   | 네 층, 자기 `<상태>-weak`                              | 4.5:1 |
| `fg-neutral`                                                                                                  | 세 `<상태>-weak`                                       | 4.5:1 |
| `fg-on-danger`                                                                                                | `danger-solid`                                         | 4.5:1 |
| `<상태>-stroke`                                                                                               | `layer-default`, `layer-basement`                      | 3:1   |

- `stroke-subtle`은 장식 구분선이라 기준이 없습니다. 선으로 그리는 control의 경계에는 `stroke-neutral`을 씁니다. 흰 바탕(`layer-plain`) 위의
  입력 칸은 선 대신 `control-fill` 면으로 그릴 수 있고(Owner 2026-12-29), 주 행동 곁의 단추는 모두 선 없이 그 면입니다(Owner 2026-12-29). 면과 바탕의
  밝기 차이는 3:1보다 작으므로 칸은 위에 늘 보이는 이름표가, 단추는 그 글자가 자리와 뜻을 전합니다. focus에는 `stroke-focus`, 칸의 오류에는
  `danger-stroke` 선을 보입니다. 이름표를 숨기는 칸은 선을 둡니다.
- 그림·그라디언트·opacity·filter 위 글자는 axe가 판정하지 못하거나(incomplete) 잘못 판정합니다. 글자만 투명하게 한 캡처에서 글자
  상자 안 가장 불리한 픽셀(밝은 글자면 가장 밝은 픽셀)과 글자 색으로 대비를 재고, 배치·문구·그림 높이가 바뀌면 다시 잽니다. 그림 위
  scrim은 4.5:1을 넘는 가장 옅은 값으로 정합니다.
- 위 표에 없는 글자·배경 조합을 처음 쓰는 화면은 그 짝을 test와 Palettes 견본에 더합니다.

### 글자(type scale)

단계표는 크기마다 줄 간격을 짝지어 둡니다. 크기는 rem이라 사용자 글자 크기 설정과 200% 확대를 따릅니다. `text-<단계>` 하나가 크기와
줄 간격을 함께 걸고, `/tight` 같은 이름 줄 간격이나 `leading-*`으로 바꾸지 않습니다.

| 단계                                  | px / 줄 간격                   | 쓰임                                                 |
| ------------------------------------- | ------------------------------ | ---------------------------------------------------- |
| `label`, `body-sm`                    | 13 / 1.5, 15 / 1.5             | 안 읽어도 되는 글, 설명·날짜·작은 고지·표            |
| `body`                                | 17 / 1.5                       | 본문, 줄 이름                                        |
| `body-lg`                             | 17 / 1.75                      | 끝까지 읽는 긴 문서(법적 문서)의 본문                |
| `chip`, `choice`                      | 16 / 1.5, 18 / 1.5             | 나란히 놓인 짧은 답, 한 줄에 하나씩 선 답            |
| `title-3`, `title-2`, `title-1`       | 20 / 1.4, 24 / 1.35, 28 / 1.3  | section·card·page 제목                               |
| `page`                                | 36 / 1.3                       | 768px부터의 회원 화면 제목(그보다 좁으면 `title-1`)  |
| `display-3`, `display-2`, `display-1` | 32 / 1.25, 40 / 1.2, 48 / 1.15 | 랜딩 같은 큰 제목. weight 700이 단계에 들어 있습니다 |

- 새 단계를 더하기보다 가까운 단계를 먼저 씁니다.

### 글꼴

- `font-body`: Noto Sans KR → Apple SD Gothic Neo → Malgun Gothic → sans-serif. 새 화면 root 요소에 겁니다. 큰 제목도 같은 글꼴입니다.
- weight는 400·500·600·700(`font-normal`·`font-medium`·`font-semibold`·`font-bold`)을 씁니다. 800(`font-extrabold`)은 회원 화면의 제목(`ui/frame/pageTitleText`,
  Owner 2026-12-28)과 제목처럼 큰 세 말(내 정보의 닉네임, 1024px보다 좁은 고객센터의 고른 질문 주제, 편지에 적은 찾은 이메일)에만 씁니다. variable 한 벌이라 weight 수가 받는
  파일 수와 무관합니다.
- 회원 화면의 굵기(Owner 2026-12-29): 600은 딸린 글이나 칸을 이끄는 이름과, 줄에서 먼저 읽히는 짧은 말입니다(둘째 줄이 있는 목록의 제목, 구역
  이름, 칸 이름, 줄 끝의 값, 상태 말(`StatusWord`)과 종류 말, 말풍선 위 이름, 작은 단추(`secondaryButton`), 고르는 조각). 700은 스스로 제목이거나 지금 고른 것,
  큰 단추(`tall*Button`)입니다(`title-*` 제목, 제목으로만 읽는 공지 목록의 제목, 펼친 질문, 고른 메뉴와 탭). 한 줄짜리 줄의 이름과 닫힌 질문은
  500입니다. 본문과 설명은 400입니다.
- 고르지 않은 것의 굵기는 자리마다 다릅니다. 고객센터의 메뉴(`ActivityMenu`)와 탭(`tabLine`)은 500, 설정의 왼쪽 메뉴(`AccountMenu`)는 400입니다. 고객센터 왼쪽의 질문
  주제(`CategoryNav`)는 고른 것도 600이고 색으로 구분합니다. 여기에 적지 않은 자리의 굵기는 그 부품의 class가 정합니다.
- 인증 화면은 묻는 것 하나가 크게 서서 위의 줄 이름 규칙과 다릅니다. 고르는 줄(`ChoiceRows`, `Select look="row"`), 혼자 서는 글자 link(`textLink`)와 지킨 비밀번호
  규칙(`PasswordRules`)은 600, 6자리 코드(`CodeBoxes`)와 동의 화면의 '모두' 줄은 700입니다. 동그란 체크의 항목 이름은 400이고, 아래에 설명이 딸리면 600입니다.
- 글꼴 파일은 저장소의 [`../fonts`](../fonts/README.md)에 있고 외부 글꼴 서버에서 받지 않습니다(`../fontSources.test.ts`).
  [`../fonts.ts`](../fonts.ts)가 stylesheet를 걸고 root layout이 `<html>`에 변수 class를 둡니다. preload는 latin 파일 하나이고 한글
  slice는 unicode-range로 쓰일 때 받습니다. 글꼴이 오기 전 영문과 숫자는 크기를 맞춘 Arial(`Noto Sans KR Fallback`)이 자리를 지키고,
  fallback 목록은 글꼴을 받기 전·실패했을 때 macOS·Windows 한국어 글꼴로 보이게 합니다.
- 기존 화면의 body 글꼴(Arial)과 `--font-sans`(Geist, [`../geistFonts.ts`](../geistFonts.ts))는 그대로입니다. Geist로 그리는 화면이 없어
  Geist는 preload하지 않습니다(Owner 2027-01-01).
- `font-auth`: Pretendard Variable → Apple SD Gothic Neo → Malgun Gothic → sans-serif. 인증·계정·설정·내 정보·고객센터·공지·법적 문서 화면 root에만 겁니다(나머지
  새 화면은 `font-body`). 글꼴은 npm `pretendard` 1.3.9의 dynamic-subset(woff2 92조각, unicode-range)을
  `../fonts/pretendard`에 SIL OFL 1.1 고지([`LICENSE.txt`](../fonts/pretendard/LICENSE.txt))와 함께 두고, [`../authFont.ts`](../authFont.ts)가 그
  stylesheet를 import합니다. 제품 code에서는 그 화면들의 route layout만 그 module을 import하므로 랜딩·404는 Pretendard
  파일을 받지 않고(`../authFont.imports.test.ts`), 그 화면들도 글자가 쓰는 조각만 받습니다. 외부 CDN 글꼴은 쓰지
  않습니다. 글꼴 이름을 그대로 쓰는 token이라 `@theme`에 값이 들어갑니다.

### 간격·폭·radius·깊이

- 간격은 4px 격자입니다(`--spacing` 0.25rem, `p-4` 같은 배수, 반 단계는 `0.5` 배수). 화면 좌우 여백 `gutter`(20px),
  section 간격 `section`(40px)·`section-desktop`(64px)은 이름 token으로 둡니다.
- 화면 끝까지 그리는 page(`viewport-fit=cover`, Landing route)는 글·버튼 좌우 여백에 `px-gutter-safe`(gutter와 safe area
  inset 가운데 큰 값), 아래 끝에 `pb-safe-area`(home indicator 자리)를 씁니다. `env()`는 token 값이 될 수 없어 `utilities.css`의
  `@utility`로 둡니다. cover가 아니면 inset이 0이라 `px-gutter`와 같습니다.
- 폭: `max-w-page`(1152px)는 page 본문, `max-w-content`(1080px)는 랜딩 section 안 내용, `max-w-reading`(640px)은 회원 화면의 한 열과 긴 글 읽기 폭입니다. 랜딩의 글과 질문 칸은 `max-w-180`(720px)입니다.
- 화면 위 창의 높이: `max-h-window`는 화면의 85%이고 창이 서는 층의 남은 자리보다 크지 않습니다. 글을 읽는 창이
  md부터 씁니다. 고르는 창(612px)과 중요 공지 창(640px, `notice-window-height`)은 화면 높이에서 96px을 뺀 값도 넘지 않습니다(Owner 2026-12-29).
  낮은 화면과 눕힌 휴대폰에서는 96px 대신 32px을 뺍니다. 두 조건이 겹치면 공지 창은 16px을 뺍니다. 더 긴 내용은 창 안에서
  스크롤합니다. 상단 막대 아래에 매달린 창(종의 최근 알림)은 막대와 아래 여백을 뺀 `max-h-bar-window`입니다. `dvh`와 `min()`은 token 값이 될 수
  없어 둘 다 `utilities.css`의 `@utility`로 둡니다.
- 낮은 화면: `short:`는 높이 320px 이하(400% 확대한 화면, 작은 휴대폰을 눕힌 화면)입니다. 화면 위 창의 여백과 머리줄을 줄이는 데만 씁니다.
- 한 화면에 한 가지를 묻는 화면: `airy:`는 높이 720px 이상입니다. 그보다 낮으면 간격을 줄여, 주소 줄이 보이는 휴대폰(390×664)에서도 단추와 약관 link가
  첫 화면에 듭니다. `low:`는 높이 600px 이하로, 위쪽 그림이 좁은 띠가 되는 화면입니다. 띠에서 그림을 잡는 자리는 `band-picture`, 다음과 앞 질문이
  들어오는 움직임은 `question-next`·`question-back`입니다.
- 눕힌 휴대폰: `on-side:`는 높이 216~480px에 폭 560px 이상인 화면입니다. 화면 위 창에만 씁니다. 창 둘레의 여백을 줄이고, 고를 것이
  있는 확인 창은 넓혀서 두 단추를 나란히 두고 고를 것을 두 칸씩 둡니다. `short:`와 겹치는 높이에서는 `on-side:`가 이기고, 창 위의 여백을 더 줄입니다.
- 붙는 막대: `bar-stays:`는 높이 480px(30rem) 이상인 화면입니다. 서비스 화면의 막대가 위에 붙는 때와 같습니다.
- 막대의 탭: `tabs-on-top:`은 1024px 이상이고 탭 화면의 폭이 글자 크기의 60배 이상일 때입니다. page의 글자만 키워도 탭이 아래로 내려갑니다.
- 큰 글자: `large-text:`는 화면 폭이 글자 크기의 17.5배보다 좁을 때(휴대폰에서 글자 설정을 크게 키운 화면)입니다. `data-spacing="steady"`를
  단 요소 안에서는 그때 간격·아이콘·누를 자리를 보통 글자 크기의 px로 두어 글자만 커집니다. 상단 막대, 띠와 중요 공지 창에 씁니다.
  모서리도 보통 글자 크기의 px로 두어, 커진 모서리가 창 안의 글과 단추를 자르지 않습니다. 화면 위 창과 끝났다는 알약에도 씁니다.
- page의 글자만 키운 화면: media query는 page의 글자 크기를 모르므로 `large-text:`가 켜지지 않습니다. 그때도 지켜야 하는 자리는 둘 가운데 하나를 씁니다. `cramped:`는 가장 가까운 `@container`가
  글자 크기의 15배보다 좁을 때이고(이메일 찾기의 편지와 단추, 신고의 단계, 이용 제한의 이름과 값, 확인된 이메일, 비밀번호 규칙, 탈퇴의 이름과 글), `cramped-low:`는 그러면서 높이도 18배보다 낮은 창이고(더 물을 것이 있는 확인 창), `phone-fit`(화면의 뿌리)과 `service-bar`는 휴대폰에서 간격·여백·누를 자리·창의 모서리가 화면 폭의
  정한 몫보다, `text-title-1`과 `text-display-3`이 일곱 글자 낱말이 한 줄에 드는 크기보다, `question-title`(확인 창의 제목)은 `text-title-3`이 여덟 글자 낱말과 물음표가 한 줄에 드는 크기보다 커지지 않게 합니다. 보통 글자 크기에서는 모두 아무것도 바꾸지 않습니다. `bar-count`는 막대 아이콘의 숫자 크기(보통 13px)로 배지와 함께 커집니다.
- 확대한 화면: `enlarged:`는 폭 384px 이하이면서 높이 320px 이하(PC 화면을 400%로 확대한 화면)입니다. 중요 공지 창의 단추 줄 여백을 줄여 단추 셋을 한 줄에 두고
  본문의 자리를 지키는 데만 씁니다.
- radius는 역할별로 고정합니다: `rounded-input`(4px), `rounded-control`(8px), `rounded-panel`(12px), `rounded-action`(14px, 화면의 할 일 하나인 큰 단추, Owner 2026-12-30),
  `rounded-sheet`(16px), 한 줄에 하나씩 선 답의 `rounded-choice`(20px, Owner 2027-01-02), 화면 가운데에 서는 창과 흰 판의 `rounded-window`(24px, Owner 2026-12-29). 둥근
  pill은 `rounded-full`입니다. 한 줄이면 알약이고 늘어나면 모서리만 둥근 추가 문의 칸은 `rounded-composer`(누르는 칸 높이의 절반)입니다.
- 떠 있는 탭의 면은 유리 같은 `floating-surface`입니다(Owner 2027-01-02, 2027-01-03). 아래의 색과 모양이 조금만 흐리게(4px) 비치는 `layer-glass` 58%(어두운 화면 72%)에
  빛나는 가장자리와 그림자를 둡니다. 어두운 화면의 그림자는 어두운 바탕에서도 보이도록 더 진합니다. 유리에 연한 파란색이 섞여 흰 판 위에서도 구분됩니다. OS에서 투명도를 줄이면 비치지 않습니다.
- 유리 위의 탭(`floating-tab`)은 뒤로 무엇이 지나가도 이름이 읽히도록 고르지 않은 이름이 `fg-neutral`이고, 고른 탭과 키보드의 초점이 선 탭, 마우스를 올린 탭은 `layer-glass-chosen` 86%(어두운 화면 92%)의
  바탕 위에 섭니다. 초점 선은 그 바탕 안쪽에 그립니다. 막대 가운데의 바탕은 탭의 폭을 채웁니다. 화면 아래(`tab-dock`)의 바탕은 70×58px 타원으로, 화면이 넓어져도 그대로이고 한 칸이 그보다 좁은
  화면에서만 칸에 맞추며, 글자를 키우면 이름이 모두 그 위에 서도록 모서리가 덜 둥글어집니다. 유리와 바탕의 몫은 까만 그림과 흰 그림 위에서도 이름이 4.5:1을 넘는 값입니다. 이 값들이나 `layer-shell`, 탭 이름의
  색을 바꾸면 이름의 대비를 다시 잽니다.
- 그림자는 창 틀·카드·흰 판·떠 있는 안내와 탭, 글자에만 씁니다. `utilities.css`의 `depth-card`·`depth-panel`(판 전체는 `panel-surface`, 고른 답은 `picked-panel`)·`depth-window`·`depth-popover`·`depth-notice`·`depth-glow`·
  `text-lift`·`text-glow`, 오려 낸 그림의 `depth-letter`이고, 그림자 색은 scrim 역할을 투명도와 섞어 palette를 따릅니다. 화면은 Tailwind `shadow-*`를 쓰지 않습니다.

### 타깃·focus

- 판정은 WCAG 2.2 AA입니다. 터치 타깃은 최소 24×24 CSS px(`target-min`, 2.5.8)이고, 주 행동은 돔두리 목표 44×44(`target-primary`,
  2.5.5 AAA 값)입니다. 예: `min-h-target-min`, `size-target-primary`. 입력 칸과 화면의 주요
  단추는 54px 하나(`min-h-control`, Owner 2026-12-29)입니다.
- focus 표시는 `focus-visible:focus-ring`으로 겁니다. `focus-ring`은 `stroke-focus` 색, 두께 2px, offset 2px의 outline입니다
  (돔두리 목표, 2.4.13 AAA 값). offset이 있어 ring은 층 배경 위에 그려지므로 층과의 대비(3:1)로 판정합니다. 반전 면·그림 위에서는
  `focus-on-inverse`·`focus-on-media`가 ring 색을 그 면 위 글자 색으로 바꿉니다. 화면 끝이나 창 테두리에 붙어 바깥 ring이 잘리는 면(창
  안에서 스크롤하는 본문)은 ring을 안쪽에 그리는 `focus-visible:focus-ring-inset`을 씁니다. 빨간 단추의 안쪽 ring은 `focus-on-danger-solid`로 글자 색을 씁니다. 밑줄 하나로 그린 칸은 그 줄이 focus 색이 됩니다. 오류인 칸은
  focus도 빨간색 하나입니다(`focus-on-danger`, Owner 2026-12-29). 빨간 선과 파란 선을 함께 긋지 않습니다. 밑줄 칸은 오류인 동안 초점이 있어도 줄이 굵어지지 않습니다. 자리는 글자
  커서가, 고르는 칸은 화살표 색이 알려 줍니다. 진짜 칸이 안 보이는 인증 코드는 적을 자리에 커서를 그립니다. focus를 가리는 overflow 배치를 두지 않습니다. 위에
  붙는 막대를 두면 그 높이만큼 page의 `scroll-padding`을 주어 옮긴 focus가 막대 아래에 서게 하고, 막대 안의 link에는 같은 크기의 음수
  `scroll-margin`을 주어 focus가 page를 움직이지 않게 합니다(`service-bar`, 한 화면에 하나씩 묻는 화면의 `step-bar`). Firefox는 일부라도 보이는 것은 옮기지 않아 focus가 막대에 조금
  걸칠 수 있고, 여러 줄 칸은 어느 browser나 글을 쓸 줄만 옮겨 칸의 위쪽이 막대에 걸칠 수 있습니다. 완전히 가리지 않으므로 그대로 둡니다(Owner
  2026-12-30).

### breakpoint와 reflow

- Tailwind 기본 breakpoint를 그대로 씁니다. Mobile/Desktop 경계는 `lg`(64rem, 1024px)이고 split-presentation도 `lg`에서 바꿉니다.
- 검증 폭은 320·390·767·768·834·1023·1024·1280·1440px입니다. 바꾸는 breakpoint는 직전·직후 폭(예: `md`의 767·768)을 함께 보고,
  태블릿 세로(834)를 넣습니다. 320px에서 가로 scroll 없이 읽혀야 합니다(1.4.10).
- 높이도 봅니다. 기본 390×844에 더해 짧은 휴대폰(360×640·375×667처럼 700px 이하)에서 첫 화면 고지와 그림 위 글자 대비를 다시
  확인합니다. 그림이 든 첫 화면은 높이가 짧을 때 먼저 무너집니다.

### 한국어 줄바꿈

- 문장 요소: `break-keep wrap-anywhere`(어절 단위로 줄을 바꾸고 긴 URL·영문은 넘치지 않게 끊습니다).
- 제목: `text-balance`, 긴 본문: `text-pretty`. 지원하지 않는 browser는 무시합니다.

### motion

- duration은 `fade`(200ms)·`fold`(260ms)·`slow`(320ms)·`reveal`(560ms)·`band`(720ms)·`stagger`(80ms)·`settle`(1800ms), easing은 `ease-standard`·
  `ease-emphasized`입니다. duration은 utility가 없는 `:root` 변수라 style·`@utility`에서 `var(--duration-…)`로 읽습니다.
- 사용자가 motion 줄이기를 켜면 모든 duration이 0ms가 되어 움직임이 바로 끝납니다. section 글자는 스크롤로 들어올 때 흐림에서
  또렷해지고(`reveal-soft`), 처음 그린 화면과 대비 검사는 최종 상태를 봅니다. token 밖 시간의 예외와 이유는 Foundations/Motion이
  소유합니다.

## token 추가와 이름

- 새 token은 그것을 처음 쓰는 화면이 semantic(또는 component) 층에 더하고(다크 값이 다르면 `palette-dark.tokens.json`에도), 이 문서의
  해당 묶음에 판단을 적고, CSS를 다시 만듭니다. 새 글자·배경 조합은 대비 짝 test와 Palettes 견본에 더합니다.
- 화면이 더 쓰지 않게 된 token은 지웁니다. 견본(`Samples/Tokens`)의 값이 바뀌면 계산값 기준 파일도 다시 만듭니다
  ([`e2e/README.md`](../../../e2e/README.md)).
- 이름은 역할이고 값이 아닙니다(`fg-muted`, `radius-panel`). Tailwind 기본 theme 이름과 기존 `globals.css` theme 이름(`primary`,
  `muted`, `border` 등)과 겹치지 않게 짓습니다. 새 화면 lint가 그 이름들을 막습니다([`screens/README.md`](../../screens/README.md)).
