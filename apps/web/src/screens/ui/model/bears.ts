// The nine bears a member may stand for themselves with (Owner 2027-01-01), in the order they are chosen from. The first is
// everyone's until they choose another.
export const bearNames = [
  'plain',
  'headphones',
  'nightcap',
  'glasses',
  'mug',
  'leaf',
  'panda',
  'beanie',
  'hoodie',
] as const;

export type BearName = (typeof bearNames)[number];

export const defaultBear: BearName = 'plain';

/** What a screen reader calls each of them. */
export const bearLabels: Readonly<Record<BearName, string>> = {
  plain: '기본',
  headphones: '헤드폰',
  nightcap: '잠옷 모자',
  glasses: '안경',
  mug: '머그컵',
  leaf: '나뭇잎',
  panda: '판다',
  beanie: '털모자',
  hoodie: '후드티',
};
