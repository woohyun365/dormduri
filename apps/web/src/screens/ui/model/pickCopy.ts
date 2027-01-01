// The words of picking rows of a list to delete them, the same on every list (fe.ds.windows-and-notices). `unit` is what
// the list counts its rows in.
const ofUnit = { 건: '건을', 개: '개를' } as const;
export type PickUnit = keyof typeof ofUnit;

export const pickCopy = {
  start: '지우기',
  all: '전체 선택',
  none: '선택 해제',
  cancel: '취소',
  remove: (count: number, unit: PickUnit) => (count === 0 ? '지우기' : `${count}${unit} 지우기`),
  question: '선택한 항목을 지울까요?',
  confirm: '지우기',
  removing: '지우는 중',
  removed: (count: number, unit: PickUnit) => `${count}${ofUnit[unit]} 지웠어요`,
  failed: '지우지 못했어요',
  again: {
    refused: '잠시 후 다시 시도해 주세요.',
    unreached: '네트워크를 확인한 뒤 다시 시도해 주세요.',
  },
} as const;
