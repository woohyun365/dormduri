// The words of the exception screens for a screen or the whole service that could not load (app/error.tsx,
// app/global-error.tsx). The sentences the old recovery view showed keep their words; home is the way out
// beside the retry (Owner C5-HF2 on the exception screens: "Arrival 처럼 더 디자인을 다듬기를 원해"). Tests and stories import these
// instead of repeating the words.
export const errorCopy = {
  route: {
    title: '화면을 불러오지 못했어요',
    description: '잠시 후 다시 시도해 주세요. 입력한 내용이나 오류 정보는 화면에 표시하지 않아요.',
    actionLabel: '다시 시도',
    recoveringLabel: '다시 불러오는 중',
    liveMessage: '화면을 다시 불러오고 있어요.',
  },
  global: {
    title: '서비스를 불러오지 못했어요',
    description: '일시적인 문제일 수 있어요. 페이지를 새로고침해 주세요.',
    actionLabel: '새로고침',
    recoveringLabel: '새로고침',
    liveMessage: '',
  },
  homeLabel: '홈으로',
} as const;

export type ErrorScope = 'route' | 'global';
