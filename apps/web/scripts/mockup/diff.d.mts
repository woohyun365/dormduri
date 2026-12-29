export type Box = {
  fill: string;
  radius: number;
  height: number;
  width: number;
  border: number;
  borderColor: string;
};
type Place = { text: string; x: number; y: number; width: number; height: number };
export type LetterItem = Place & {
  kind: 'text' | 'input';
  size: number;
  weight: number;
  color: string;
  /** The opaque color under the letters; null where it cannot be read (a picture, a gradient, opacity). */
  behind: string | null;
  box: Box;
};
export type ShapeItem = Place & {
  kind: 'icon' | 'image' | 'line' | 'column' | 'ground';
  color: string;
  strokeWidth: number;
  box?: undefined;
};
/** A small box without letters: a check box, a dot, the round ground of an icon. */
export type MarkItem = Place & { kind: 'mark'; color: string; strokeWidth: number; box: Box };
/** A place to press, with or without a fill of its own. */
export type TargetItem = Place & { kind: 'target'; box?: undefined };
export type ScreenItem = LetterItem | ShapeItem | MarkItem | TargetItem;

export type Difference = {
  text: string;
  prop: string;
  mock: string | number;
  real: string | number;
  note?: string;
  why?: string;
  answer?: string;
};
export type Screen = { name: string; rows: Difference[]; error?: string };
export type AcceptLine = {
  prop: string;
  mock: string | number;
  real: (string | number)[];
  why: string;
  answer: string;
};
export type AllowLine = {
  screen?: string;
  text: string;
  prop: string;
  mock: string | number;
  real: string | number;
  why: string;
  answer: string;
};
export type Config = {
  jobs?: Record<string, unknown>[];
  accept?: AcceptLine[];
  allow?: AllowLine[];
};

export const TOLERANCE: {
  left: number;
  width: number;
  gap: number;
  height: number;
  radius: number;
};
export const PROPS: string[];
export const ONLY_MOCK: string;
export const ONLY_REAL: string;
export function isPill(box: Pick<Box, 'radius' | 'height'>): boolean;
export function joinPieces(items: LetterItem[]): LetterItem[];
export function pairTexts(
  mock: LetterItem[],
  real: LetterItem[],
): {
  pairs: { mock: LetterItem; real: LetterItem }[];
  onlyMock: LetterItem[];
  onlyReal: LetterItem[];
};
export function compareScreens(mock: ScreenItem[], real: ScreenItem[]): Difference[];
export function configProblems(config: Config): string[];
export function explanationOf(
  config: Config,
  screen: string,
  difference: Difference,
): AcceptLine | AllowLine | undefined;
export function judge(
  config: Config,
  screens: Screen[],
): { screens: Screen[]; unused: (AcceptLine | AllowLine)[] };
export function unexplained(screen: Screen): Difference[];
export function exitCodeOf(screens: Screen[]): 0 | 1 | 2;
