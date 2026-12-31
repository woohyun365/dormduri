// The words of the exception screens for a screen or the whole service that could not load (app/error.tsx,
// app/global-error.tsx). Only the title tells the two apart; both say in one line that the
// trouble may pass and ask for a reload (Owner 2026-12-12: the line on hiding what was typed and
// the error read awkwardly, so it went, chosen "빼고 두 화면 같게"; on one line since Owner 2026-12-30). The reload is the one action (Owner 2026-12-12
// "'새로고침' 하나"); home is the logo on top. Tests and stories import these instead of repeating the words.
export const errorCopy = {
  route: { title: '화면을 불러오지 못했어요' },
  global: { title: '서비스를 불러오지 못했어요' },
  description: '일시적인 문제일 수 있어요. 새로고침해 주세요.',
  reloadLabel: '새로고침',
  reloadingMessage: '새로고침하고 있어요.',
} as const;

export type ErrorScope = 'route' | 'global';
