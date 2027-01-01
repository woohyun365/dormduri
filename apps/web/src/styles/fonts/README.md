# 글꼴 파일

회원 Web이 쓰는 글꼴입니다. build, Storybook, 화면 모두 외부 글꼴 서버에 묻지 않습니다
([`../fontSources.test.ts`](../fontSources.test.ts)).

| 폴더           | 글꼴                                   | 받은 곳과 판                              | 거는 module                            |
| -------------- | -------------------------------------- | ----------------------------------------- | -------------------------------------- |
| `noto-sans-kr` | Noto Sans KR variable (100~900), 124개 | Google Fonts `notosanskr` v40, 2027-01-01 | [`../fonts.ts`](../fonts.ts)           |
| `geist`        | Geist variable (100~900), 5개          | Google Fonts `geist` v5, 2027-01-01       | [`../geistFonts.ts`](../geistFonts.ts) |
| `geist-mono`   | Geist Mono variable (100~900), 6개     | Google Fonts `geistmono` v6, 2027-01-01   | [`../geistFonts.ts`](../geistFonts.ts) |
| `pretendard`   | Pretendard Variable, 92개              | npm `pretendard` 1.3.9 dynamic-subset     | [`../authFont.ts`](../authFont.ts)     |

- 모두 SIL OFL 1.1이고 고지는 폴더마다 `LICENSE.txt`에 있습니다. Google Fonts 글꼴의 고지는 `google/fonts` 저장소의 `ofl/<글꼴>/OFL.txt`입니다.
- 파일은 글자 범위(unicode-range)로 나뉘어 있어 browser는 화면의 글자가 쓰는 파일만 받습니다. 받은 파일의 내용과 범위는 고치지 않습니다.

## Google Fonts 글꼴을 다시 만드는 방법

1. woff2를 받는 browser의 User-Agent로 `https://fonts.googleapis.com/css2?family=<이름>:wght@100..900&display=swap`을 받습니다. 이름은
   `Noto+Sans+KR`, `Geist`, `Geist+Mono`입니다.
2. CSS가 가리키는 woff2를 모두 `woff2/`에 받습니다. 이름은 번호가 있는 조각이 `<글꼴>.subset.<번호>.woff2`, 나머지가 CSS 주석의 이름을 쓴 `<글꼴>.<주석>.woff2`(예: `NotoSansKR.latin.woff2`)입니다.
3. CSS의 주소를 `./woff2/<파일>`로 바꾸고 `@font-face`의 순서는 그대로 둡니다. 범위가 겹치는 글자는 뒤의 것이 쓰입니다.
4. 끝의 `<글꼴> Fallback`(글꼴이 오기 전에 쓰는 Arial의 크기 맞춤)과 변수 class를 지킵니다. 맞춤 값은 `next/font`가 같은 글꼴에 만들던
   값이고, 글꼴의 높이가 바뀐 판이면 다시 계산합니다.
5. 표의 판과 날짜를 고칩니다.
