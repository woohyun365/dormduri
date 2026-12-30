/** Why the value of a row cannot change now. */
export type RowLock = {
  readonly reason: string;
  /** The help center can change it: the row has the way to write to it. */
  readonly ask?: boolean;
};

export const lockedRowCopy = {
  /** For a screen reader, after the row's name and value. */
  locked: '바꿀 수 없음',
  ask: '문의하기',
} as const;
