# Profile

`apps/web/src/screens/profile`은 다섯 탭 가운데 프로필의 화면과 renderer 중립 model을 소유합니다([다섯 탭의 틀](../README.md#다섯-탭의-틀)). 아직 어느 route도 쓰지 않습니다. 화면 계층 공통
규칙(구조, import, lint, token)은 [새 화면 계층 README](../README.md)를 따릅니다.

## 곰두리 변경

- 회원은 아홉 곰두리 가운데 하나로 자신을 나타냅니다. 고르지 않으면 첫째입니다(Owner 2027-01-01). 이름과 차례는 `ui/model/bears.ts`입니다.
- 바꾸는 창(`BearWindow`)은 지금 고른 얼굴을 크게 보이고, 아홉 얼굴에서 고른 뒤 '변경하기'를 눌러야 바뀝니다. 가진 곰두리 그대로 누르면 보내지 않고 닫습니다.
- 창은 고른 것만 기억합니다. 저장과 그 결과(`change`: 기다림, 보내는 중, 실패)는 창을 여는 쪽이 넘깁니다. 보내는 동안에는 창이 닫히지 않습니다.
- 얼굴은 radio입니다. 화살표 키로 고르고, 화면 읽기 프로그램은 저마다의 이름을 듣습니다. 낮은 화면에서는 얼굴만 스크롤하고 제목과 단추는 그대로 있습니다.
- 지키는 검사: `components/BearWindow.test.tsx`(고르기, 취소, 보내는 중), `e2e/storybook/bear-window.storybook.ts`(좁은 화면, 큰 글자, 낮은 화면, 키보드).
