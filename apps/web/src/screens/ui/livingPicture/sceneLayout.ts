// Where things are in a picture, in the pixels of its original file: the living scene lights the lamps, closes the
// eyes and moves the leaves at these places. A new picture needs new places.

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

/** For what a picture does not show. */
export const nowhere: Point = [-9999, -9999];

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
