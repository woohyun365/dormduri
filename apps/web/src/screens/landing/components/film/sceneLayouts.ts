// Where things are in the landing's pictures (components/sceneArt.ts), in the pixels of each original
// file: the living scene lights the lamps, closes the eyes and moves the leaves at these places, and the
// room hangs the two answers over the bears' heads. A new picture needs new places.

type Point = readonly [x: number, y: number];
/** An eye: its center, then its half width and height. */
type Eye = readonly [x: number, y: number, width: number, height: number];

export interface SceneLayout {
  size: Point;
  /** How large things are against the night's wide picture. */
  unit: number;
  lampLeft: Point;
  lampRight: Point;
  moon: Point;
  earLeft: Point;
  earRight: Point;
  mug: Point;
  windowFrom: Point;
  windowTo: Point;
  /** The heights the floor runs between, and the widths the two sides end and begin. */
  floor: Point;
  sides: Point;
  headLeft: Point;
  headRight: Point;
  leavesLeft: Point;
  leavesRight: Point;
  /** The point the view goes into. */
  center: Point;
  book: Point;
  eyes: readonly [Eye, Eye, Eye, Eye];
}

// For what a picture does not show.
const nowhere: Point = [-9999, -9999];

const nightWide: SceneLayout = {
  size: [1672, 941],
  unit: 1,
  lampLeft: [70, 394],
  lampRight: [1619, 396],
  moon: [988, 112],
  earLeft: [1418, 389],
  earRight: [1549, 368],
  mug: [1601, 480],
  windowFrom: [600, -60],
  windowTo: [1205, 348],
  floor: [590, 941],
  sides: [540, 1200],
  headLeft: [262, 410],
  headRight: [1490, 380],
  leavesLeft: [205, 190],
  leavesRight: [1560, 205],
  center: [905, 205],
  book: [1508, 440],
  eyes: [
    [205, 396, 3.6, 4.7],
    [246.5, 412, 4, 4.8],
    [1469, 389.5, 4, 4.8],
    [1515.5, 382, 3.8, 4.5],
  ],
};

const nightTall: SceneLayout = {
  size: [941, 1672],
  unit: 0.67,
  lampLeft: [46, 1046],
  lampRight: [904, 1070],
  moon: [560, 800],
  earLeft: [764, 1067],
  earRight: [856, 1055],
  mug: [894, 1118],
  windowFrom: [326, 700],
  windowTo: [680, 1048],
  floor: [1210, 1672],
  sides: [290, 670],
  headLeft: [177, 1056],
  headRight: [815, 1056],
  leavesLeft: [110, 850],
  leavesRight: [860, 860],
  center: [508, 870],
  book: [828, 1098],
  eyes: [
    [137, 1048, 2.5, 3.3],
    [165.7, 1058.7, 2.9, 3.4],
    [803, 1067, 2.6, 3.3],
    [835.5, 1061.8, 2.6, 3.1],
  ],
};

const dawnWide: SceneLayout = {
  size: [1916, 821],
  unit: 0.95,
  lampLeft: [20, 250],
  lampRight: [2600, 396],
  moon: nowhere,
  earLeft: nowhere,
  earRight: nowhere,
  mug: [1858, 372],
  windowFrom: nowhere,
  windowTo: nowhere,
  floor: [500, 821],
  sides: [470, 1450],
  headLeft: [142, 310],
  headRight: [1698, 205],
  leavesLeft: [150, 170],
  leavesRight: [1815, 140],
  center: [958, 420],
  book: nowhere,
  eyes: [
    [152, 326, 4.6, 5.6],
    [197, 320, 4.6, 5.6],
    [1716, 210, 4.6, 5.8],
    [1743, 201, 4, 5.4],
  ],
};

const dawnTall: SceneLayout = {
  size: [1122, 1402],
  unit: 0.62,
  lampLeft: [10, 760],
  lampRight: [1900, 396],
  moon: nowhere,
  earLeft: nowhere,
  earRight: nowhere,
  mug: [1095, 955],
  windowFrom: nowhere,
  windowTo: nowhere,
  floor: [1040, 1402],
  sides: [290, 850],
  headLeft: [155, 922],
  headRight: [1015, 775],
  leavesLeft: [80, 430],
  leavesRight: [1085, 660],
  center: [561, 820],
  book: nowhere,
  eyes: [
    [162.5, 942, 3, 3.8],
    [197.5, 936, 3, 3.8],
    [1028.5, 779.5, 3, 3.8],
    [1053, 770, 2.8, 3.6],
  ],
};

export type SceneName = 'night' | 'dawn';

export const sceneLayouts: Record<SceneName, { wide: SceneLayout; tall: SceneLayout }> = {
  night: { wide: nightWide, tall: nightTall },
  dawn: { wide: dawnWide, tall: dawnTall },
};

/** How much larger than its box the moving picture is drawn, so that its edges never show. */
export const overscan = 1.035;

/** Where a point of a picture is, in a box the picture covers from its bottom edge. */
export function pointInBox(
  { size }: SceneLayout,
  box: { width: number; height: number },
  [x, y]: Point,
) {
  const scale = Math.max(box.width / size[0], box.height / size[1]) * overscan;
  const below = size[1] - y - ((overscan - 1) * 0.3 * size[1]) / overscan;
  return { x: (x - size[0] / 2) * scale + box.width / 2, y: box.height - below * scale };
}
